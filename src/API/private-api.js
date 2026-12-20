import * as Helpers from "../helpers/helpers.js";
import * as Utilities from "../helpers/utilities.js";
import * as PileUtilities from "../helpers/pile-utilities.js";
import * as SharingUtilities from "../helpers/sharing-utilities.js";
import ItemPileSocket from "../socket.js";
import SETTINGS from "../constants/settings.js";
import CONSTANTS from "../constants/constants.js";
import Transaction from "../helpers/transaction.js";
import { SYSTEMS } from "../systems.js";
import ChatAPI from "./chat-api.js";

const preloadedFiles = new Set();

// The requesting user is the one who started the action; handlers run on a GM client whatever user that is.
function holderCreation(userId) {
	const user = game.users.get(userId) ?? null;
	return { allowCreate: !!user?.isGM, user };
}

// The currency handlers move money only, so any holder in their item deltas was created to receive it.
function withoutCreatedHolders(itemDeltas) {
	return itemDeltas.filter(delta => !PileUtilities.isCurrencyHolder(delta.item));
}

export default class PrivateAPI {

	static async _addItems(targetUuid, items, userId, {
		removeExistingActorItems = false, skipVaultLogging = false, interactionId = false
	} = {}) {

		const mutation = await Transaction.queueInventoryMutation(async () => {
			const targetActor = Utilities.getActor(targetUuid);

			const transaction = new Transaction(targetActor);

			let holderMoves = [];
			if (removeExistingActorItems) {
				const keptHolderIds = PileUtilities.getHolderIdsKeptOnReplace(targetActor);
				const existingItems = PileUtilities.getActorItems(targetActor).filter(item => !keptHolderIds.has(item.id));
				holderMoves = PileUtilities.getKeptHolderMoves(targetActor, keptHolderIds, existingItems.map(item => item.id));
				await transaction.appendItemChanges(existingItems, { remove: true });
			}

			await transaction.appendItemChanges(items);

			const { itemsToUpdate, itemsToCreate } = transaction.prepare(); // Prepare data

			const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_ADD, targetActor, itemsToCreate, itemsToUpdate, interactionId);
			if (hookResult === false) return false; // Call pre-hook to allow user to interrupt it

			if (holderMoves.length) await targetActor.updateEmbeddedDocuments("Item", holderMoves);
			const saved = await this._commitTransactions([transaction], userId);
			if (!saved) return false;
			return { ...saved[0], targetActor };
		});
		if (mutation === false) return false;
		const { itemDeltas, targetActor } = mutation;

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ITEM.ADD, targetUuid, itemDeltas, userId, interactionId);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.ADD_ITEMS,
			target: targetUuid,
			items: itemDeltas,
			userId: userId,
			interactionId: interactionId
		});

		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLog(targetActor, {
				userId, items: itemDeltas, withdrawal: false
			});
		}

		return itemDeltas;

	}

	static async _removeItems(targetUuid, items, userId, { skipVaultLogging = false, interactionId = false } = {}) {

		const mutation = await Transaction.queueInventoryMutation(async () => {
			const targetActor = Utilities.getActor(targetUuid);

			const transaction = new Transaction(targetActor);

			await transaction.appendItemChanges(items, { remove: true });

			const { itemsToUpdate, itemsToDelete } = transaction.prepare();

			const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_REMOVE, targetActor, itemsToUpdate, itemsToDelete, interactionId);
			if (hookResult === false) return false;

			const saved = await this._commitTransactions([transaction], userId);
			if (!saved) return false;
			return { ...saved[0], targetActor };
		});
		if (mutation === false) return false;
		const { itemDeltas, targetActor } = mutation;

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ITEM.REMOVE, targetUuid, itemDeltas, userId, interactionId);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.REMOVE_ITEMS,
			target: targetUuid,
			items: itemDeltas,
			userId: userId,
			interactionId: interactionId
		});

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(targetUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(targetUuid);
		}

		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLog(targetActor, {
				userId, items: itemDeltas, withdrawal: true
			});
		}

		return itemDeltas;

	}

	static async _transferItems(sourceUuid, targetUuid, items, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const transfer = await Transaction.queueInventoryMutation(async () => {
			const sourceActor = Utilities.getActor(sourceUuid);
			const targetActor = Utilities.getActor(targetUuid);

			for (const data of items) {
				const { _id, id } = data.item ?? data;
				if (!sourceActor.items.get(_id ?? id)) {
					throw Helpers.custom_error("The requested item is no longer in the source pile.");
				}
			}
			const sourceTransaction = new Transaction(sourceActor);
			if (SYSTEMS.DATA.ITEM_TYPE_HANDLERS) {
				let newItems = [];
				for (const data of items) {
					const itemData = data?.item ?? data;
					const item = sourceActor.items.get(itemData._id ?? itemData.id);
					const handler = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.TRANSFER, item.type);
					if (!handler) continue;
					const handlerItems = await handler({ item, items: newItems });
					if (Array.isArray(handlerItems)) newItems = handlerItems;
				}
				newItems.forEach(newItem => {
					if (items.some(item => (item?.id ?? item?.item?._id) === newItem._id)) return;
					items.push({
						id: newItem._id,
						flags: undefined,
						quantity: Utilities.getItemQuantity(newItem)
					})
				})
			}
			await sourceTransaction.appendItemChanges(items, { remove: true });

			const sourceUpdates = sourceTransaction.prepare();
			for (const { item, quantity } of sourceUpdates.itemDeltas) {
				if (Utilities.hasItemQuantity(item) && -quantity > Utilities.getItemQuantity(sourceActor.items.get(item._id))) {
					throw Helpers.custom_error("The source pile no longer has the requested quantity.");
				}
			}

			const targetTransaction = new Transaction(targetActor);
			await targetTransaction.appendDeltas(sourceTransaction);
			const targetUpdates = targetTransaction.prepare();

			const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_TRANSFER, sourceActor, sourceUpdates, targetActor, targetUpdates, interactionId);
			if (hookResult === false) return false;
			const result = await Transaction.commitTransfer(sourceTransaction, targetTransaction);
			return { ...result, sourceActor, targetActor };
		});
		if (transfer === false) return false;
		const { itemDeltas, sourceActor, targetActor } = transfer;

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ITEM.TRANSFER, sourceUuid, targetUuid, itemDeltas, userId, interactionId);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_ITEMS,
			source: sourceUuid,
			target: targetUuid,
			items: itemDeltas,
			userId: userId,
			interactionId: interactionId
		};

		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);

		const itemPileUuid = sourceIsItemPile ? sourceUuid : targetUuid;
		const itemPile = sourceIsItemPile ? Utilities.getToken(sourceUuid) : Utilities.getToken(targetUuid);

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		} else if (PileUtilities.isItemPileLootable(itemPile)) {
			if (PileUtilities.isItemPileEmpty(itemPile)) {
				await SharingUtilities.clearItemPileSharingData(itemPile);
			} else {
				await SharingUtilities.setItemPileSharingData(sourceUuid, targetUuid, {
					items: itemDeltas
				});
			}
		} else if (!skipVaultLogging && (PileUtilities.isItemPileVault(sourceActor) || PileUtilities.isItemPileVault(targetActor))) {
			const pileActor = sourceIsItemPile ? sourceActor : targetActor;
			const actorToLog = sourceIsItemPile ? targetActor : sourceActor;
			await PileUtilities.updateVaultLog(pileActor, {
				userId, actor: actorToLog, items: itemDeltas, withdrawal: sourceIsItemPile
			});
		}

		return itemDeltas;

	}

	static async _transferAllItems(sourceUuid, targetUuid, userId, {
		itemFilters = false, skipVaultLogging = false, interactionId = false
	} = {}) {

		const transfer = await Transaction.queueInventoryMutation(async () => {
			const sourceActor = Utilities.getActor(sourceUuid);
			const targetActor = Utilities.getActor(targetUuid);

			const itemsToTransfer = PileUtilities.getActorItems(sourceActor, { itemFilters }).map(item => item.toObject());

			const sourceTransaction = new Transaction(sourceActor);
			await sourceTransaction.appendItemChanges(itemsToTransfer, { remove: true });
			const sourceUpdates = sourceTransaction.prepare();

			const targetTransaction = new Transaction(targetActor);
			await targetTransaction.appendDeltas(sourceTransaction);
			const targetUpdates = targetTransaction.prepare();

			const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_TRANSFER_ALL, sourceActor, sourceUpdates, targetActor, targetUpdates, userId);
			if (hookResult === false) return false;
			const result = await Transaction.commitTransfer(sourceTransaction, targetTransaction);
			return { ...result, sourceActor, targetActor };
		});
		if (transfer === false) return false;
		const { itemDeltas, sourceActor, targetActor } = transfer;

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ITEM.TRANSFER_ALL, sourceUuid, targetUuid, itemDeltas, userId, interactionId);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_ALL_ITEMS,
			source: sourceUuid,
			target: targetUuid,
			items: itemDeltas,
			userId: userId,
			interactionId: interactionId
		};
		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);
		const itemPileUuid = sourceIsItemPile ? sourceUuid : targetUuid;
		const itemPile = sourceIsItemPile ? Utilities.getToken(sourceUuid) : Utilities.getToken(targetUuid);

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		} else if (!skipVaultLogging && (PileUtilities.isItemPileVault(sourceActor) || PileUtilities.isItemPileVault(targetActor))) {
			const pileActor = sourceIsItemPile ? sourceActor : targetActor;
			const actorToLog = sourceIsItemPile ? targetActor : sourceActor;
			await PileUtilities.updateVaultLog(pileActor, {
				userId, actor: actorToLog, items: itemDeltas, withdrawal: sourceIsItemPile
			});
		}

		return itemDeltas;
	}

	static async _updateCurrencies(targetUuid, currencies, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const targetActor = Utilities.getActor(targetUuid);

		const transaction = new Transaction(targetActor, holderCreation(userId));

		const currenciesToUpdate = PileUtilities.getPriceFromString(currencies, PileUtilities.getCurrencyList(targetActor)).currencies
			.filter(currency => Helpers.isRealNumber(currency.quantity) && currency.quantity >= 0);

		await transaction.appendCurrencyChanges(currenciesToUpdate, { set: true });

		const { documentChanges, itemsToCreate, itemsToUpdate } = transaction.prepare(); // Prepare data

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.CURRENCY.PRE_UPDATE, targetActor, documentChanges, itemsToCreate, itemsToUpdate, interactionId);
		if (hookResult === false) return false; // Call pre-hook to allow user to interrupt it

		const saved = await this._commitTransactions([transaction], userId);
		if (!saved) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas } = saved[0];

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.CURRENCY.UPDATE, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.UPDATE_CURRENCIES,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		});

		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLogFromDeltas(targetActor, {
				userId, items: withoutCreatedHolders(itemDeltas), attributes: attributeDeltas, currencyDeltas
			});
		}

		return { itemDeltas, attributeDeltas, currencyDeltas };

	}

	static async _addCurrencies(targetUuid, currencies, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const targetActor = Utilities.getActor(targetUuid);

		const transaction = new Transaction(targetActor, holderCreation(userId));

		const currenciesToAdd = PileUtilities.getPriceFromString(currencies, PileUtilities.getCurrencyList(targetActor)).currencies
			.filter(currency => Helpers.isRealNumber(currency.quantity) && currency.quantity > 0);

		await transaction.appendCurrencyChanges(currenciesToAdd);

		const { documentChanges, itemsToCreate, itemsToUpdate } = transaction.prepare(); // Prepare data

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.CURRENCY.PRE_ADD, targetActor, documentChanges, itemsToCreate, itemsToUpdate, interactionId);
		if (hookResult === false) return false; // Call pre-hook to allow user to interrupt it

		const saved = await this._commitTransactions([transaction], userId);
		if (!saved) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas } = saved[0];

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.CURRENCY.ADD, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.ADD_CURRENCIES,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		});

		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLog(targetActor, {
				userId, items: withoutCreatedHolders(itemDeltas), attributes: attributeDeltas, currencyDeltas, withdrawal: false
			});
		}

		return { itemDeltas, attributeDeltas, currencyDeltas };

	}

	static async _removeCurrencies(targetUuid, currencies, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const targetActor = Utilities.getActor(targetUuid);

		const transaction = new Transaction(targetActor, holderCreation(userId));

		const priceData = PileUtilities.getPriceFromString(currencies, PileUtilities.getCurrencyList(targetActor))
		const secondaryPrices = priceData.currencies.filter(currency => currency.secondary && currency.quantity);
		const overallCost = priceData.overallCost;

		const paymentData = PileUtilities.getPaymentData({
			purchaseData: [{ cost: overallCost, quantity: 1, secondaryPrices }], buyer: targetActor
		});

		const payments = paymentData.finalPrices.filter(currency => currency.quantity);
		const change = paymentData.buyerChange.filter(currency => currency.quantity);
		await transaction.appendCurrencyChanges(payments, { remove: true });
		await transaction.appendCurrencyChanges(change);

		const { documentChanges, itemsToUpdate, itemsToDelete } = transaction.prepare(); // Prepare data

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.CURRENCY.PRE_REMOVE, targetActor, documentChanges, itemsToUpdate, interactionId, itemsToDelete);
		if (hookResult === false) return false; // Call pre-hook to allow user to interrupt it

		const saved = await this._commitTransactions([transaction], userId);
		if (!saved) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas } = saved[0];

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.CURRENCY.REMOVE, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.REMOVE_CURRENCIES,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		});

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(targetUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(targetUuid);
		}

		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLog(targetActor, {
				userId, items: withoutCreatedHolders(itemDeltas), attributes: attributeDeltas, currencyDeltas, withdrawal: true
			});
		}

		return { itemDeltas, attributeDeltas, currencyDeltas };

	}

	static async _transferCurrencies(sourceUuid, targetUuid, currencies, userId, {
		skipVaultLogging = false, exact = false, interactionId = false
	} = {}) {

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const priceData = PileUtilities.getPriceFromString(currencies, PileUtilities.getCurrencyList(sourceActor));

		let payments = priceData.currencies.filter(currency => currency.quantity > 0);
		let change = [];
		let received = payments;
		if (!exact) {
			const secondaryPrices = priceData.currencies.filter(currency => currency.secondary && currency.quantity);
			const paymentData = PileUtilities.getPaymentData({
				purchaseData: [{ cost: priceData.overallCost, quantity: 1, secondaryPrices }], buyer: sourceActor
			});
			payments = paymentData.finalPrices.filter(currency => currency.quantity);
			change = paymentData.buyerChange.filter(currency => currency.quantity);
			received = paymentData.sellerReceive.filter(currency => currency.quantity);
		}

		const sourceTransaction = new Transaction(sourceActor, holderCreation(userId));
		await sourceTransaction.appendCurrencyChanges(payments, { remove: true });
		await sourceTransaction.appendCurrencyChanges(change);
		const sourceUpdates = sourceTransaction.prepare();

		const targetTransaction = new Transaction(targetActor, holderCreation(userId));
		await targetTransaction.appendCurrencyChanges(received);
		const targetUpdates = targetTransaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.CURRENCY.PRE_TRANSFER, sourceActor, sourceUpdates, targetActor, targetUpdates, interactionId);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([sourceTransaction, targetTransaction], userId);
		if (!saved) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas } = saved[1];

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.CURRENCY.TRANSFER, sourceUuid, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_CURRENCIES,
			source: sourceUuid,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		};

		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);

		const itemPileUuid = sourceIsItemPile ? sourceUuid : targetUuid;
		const itemPile = sourceIsItemPile ? Utilities.getToken(sourceUuid) : Utilities.getToken(targetUuid);

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		} else if (PileUtilities.isItemPileLootable(itemPile)) {
			if (PileUtilities.isItemPileEmpty(itemPile)) {
				await SharingUtilities.clearItemPileSharingData(itemPile);
			} else {
				await SharingUtilities.setItemPileSharingData(sourceUuid, targetUuid, {
					items: withoutCreatedHolders(itemDeltas), attributes: { ...attributeDeltas, ...currencyDeltas }
				});
			}
		} else if (!skipVaultLogging && (PileUtilities.isItemPileVault(sourceActor) || PileUtilities.isItemPileVault(targetActor))) {
			const sourceIsVault = PileUtilities.isItemPileVault(sourceActor);
			const pileActor = sourceIsVault ? sourceActor : targetActor;
			const actorToLog = sourceIsVault ? targetActor : sourceActor;
			await PileUtilities.updateVaultLog(pileActor, {
				userId, actor: actorToLog, items: withoutCreatedHolders(itemDeltas), attributes: attributeDeltas, currencyDeltas, withdrawal: sourceIsVault
			});
		}

		return { itemDeltas, attributeDeltas, currencyDeltas };

	}

	static async _transferAllCurrencies(sourceUuid, targetUuid, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const currencyList = PileUtilities.getCurrencyList();
		const sourceCurrencyList = PileUtilities.getActorCurrencies(sourceActor, { currencyList, includeHolders: true });

		const sourceTransaction = new Transaction(sourceActor);
		await sourceTransaction.appendCurrencyChanges(sourceCurrencyList, { remove: true });
		const sourceUpdates = sourceTransaction.prepare();

		const targetTransaction = new Transaction(targetActor, holderCreation(userId));
		await targetTransaction.appendDeltas(sourceTransaction);
		const targetUpdates = targetTransaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.CURRENCY.PRE_TRANSFER_ALL, sourceActor, sourceUpdates, targetActor, targetUpdates, interactionId);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([sourceTransaction, targetTransaction], userId);
		if (!saved) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas } = saved[1];

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.CURRENCY.TRANSFER_ALL, sourceUuid, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_ALL_CURRENCIES,
			source: sourceUuid,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		};
		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);
		const itemPileUuid = sourceIsItemPile ? sourceUuid : targetUuid;
		const itemPile = sourceIsItemPile ? Utilities.getToken(sourceUuid) : Utilities.getToken(targetUuid);

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		} else if (!skipVaultLogging && PileUtilities.isItemPileVault(itemPile)) {
			const pileActor = sourceIsItemPile ? sourceActor : targetActor;
			const actorToLog = sourceIsItemPile ? targetActor : sourceActor;
			await PileUtilities.updateVaultLog(pileActor, {
				userId, actor: actorToLog, items: withoutCreatedHolders(itemDeltas), attributes: attributeDeltas, currencyDeltas, withdrawal: sourceIsItemPile
			});
		}

		return { itemDeltas, attributeDeltas, currencyDeltas };

	}

	static async _setAttributes(targetUuid, attributes, userId, { skipVaultLogging = false, interactionId = false } = {}) {

		const targetDocument = Utilities.getDocument(targetUuid);

		const transaction = new Transaction(targetDocument, holderCreation(userId));
		await transaction.appendAttributeChanges(attributes, { set: true, ownValue: true });
		const changes = transaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ATTRIBUTE.PRE_SET, targetDocument, changes.documentChanges, interactionId, changes);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([transaction], userId);
		if (!saved) return false;
		const committed = saved[0];
		const attributeDeltas = { ...committed.attributeDeltas, ...committed.currencyDeltas };

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ATTRIBUTE.SET, targetUuid, attributeDeltas, userId, interactionId);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.SET_ATTRIBUTES,
			target: targetUuid,
			attributes: attributeDeltas,
			userId: userId,
			interactionId: interactionId
		});

		const targetActor = Utilities.getActor(targetUuid);
		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLogFromDeltas(targetActor, { userId, attributes: attributeDeltas });
		}

		return attributeDeltas;

	}

	static async _addAttributes(targetUuid, attributes, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const targetDocument = Utilities.getDocument(targetUuid);

		const transaction = new Transaction(targetDocument, holderCreation(userId));
		await transaction.appendAttributeChanges(attributes);
		const changes = transaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ATTRIBUTE.PRE_ADD, targetDocument, changes.documentChanges, interactionId, changes);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([transaction], userId);
		if (!saved) return false;
		const committed = saved[0];
		const attributeDeltas = { ...committed.attributeDeltas, ...committed.currencyDeltas };

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ATTRIBUTE.ADD, targetUuid, attributeDeltas, userId, interactionId);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.ADD_ATTRIBUTES,
			target: targetUuid,
			attributes: attributeDeltas,
			userId: userId,
			interactionId: interactionId
		});

		const targetActor = Utilities.getActor(targetUuid);
		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLog(targetActor, {
				userId, attributes: attributeDeltas, withdrawal: false
			});
		}

		return attributeDeltas;

	}

	static async _removeAttributes(targetUuid, attributes, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const targetDocument = Utilities.getDocument(targetUuid);

		const transaction = new Transaction(targetDocument, holderCreation(userId));
		await transaction.appendAttributeChanges(attributes, { remove: true, ownValue: true });
		const changes = transaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ATTRIBUTE.PRE_REMOVE, targetDocument, changes.documentChanges, interactionId, changes);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([transaction], userId);
		if (!saved) return false;
		const committed = saved[0];
		const attributeDeltas = { ...committed.attributeDeltas, ...committed.currencyDeltas };

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ATTRIBUTE.REMOVE, targetUuid, attributeDeltas, userId, interactionId);

		await this._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.REMOVE_ATTRIBUTES,
			target: targetUuid,
			attributes: attributeDeltas,
			userId: userId,
			interactionId: interactionId
		});

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(targetUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(targetUuid);
		}

		const targetActor = Utilities.getActor(targetUuid);
		if (!skipVaultLogging && PileUtilities.isItemPileVault(targetActor)) {
			await PileUtilities.updateVaultLog(targetActor, {
				userId, attributes: attributeDeltas, withdrawal: true
			});
		}

		return attributeDeltas;

	}

	static async _transferAttributes(sourceUuid, targetUuid, attributes, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const sourceDocument = Utilities.getDocument(sourceUuid);
		const targetDocument = Utilities.getDocument(targetUuid);

		const sourceTransaction = new Transaction(sourceDocument);
		await sourceTransaction.appendAttributeChanges(PileUtilities.resolveAttributeAmounts(sourceDocument, attributes), { remove: true });
		const sourceUpdates = sourceTransaction.prepare();

		const targetTransaction = new Transaction(targetDocument, holderCreation(userId));
		await targetTransaction.appendDeltas(sourceTransaction);
		const targetUpdates = targetTransaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ATTRIBUTE.PRE_TRANSFER, sourceDocument, sourceUpdates.documentChanges, targetDocument, targetUpdates.documentChanges, interactionId, sourceUpdates, targetUpdates);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([sourceTransaction, targetTransaction], userId);
		if (!saved) return false;
		const committed = saved[1];
		const attributeDeltas = { ...committed.attributeDeltas, ...committed.currencyDeltas };

		await ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.CALL_HOOK, CONSTANTS.HOOKS.ATTRIBUTE.TRANSFER, sourceUuid, targetUuid, attributeDeltas, userId, interactionId);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_ATTRIBUTES,
			source: sourceUuid,
			target: targetUuid,
			attributes: attributeDeltas,
			userId: userId,
			interactionId: interactionId
		};
		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);

		const itemPileUuid = sourceIsItemPile ? sourceUuid : targetUuid;
		const itemPile = sourceIsItemPile ? Utilities.getToken(sourceUuid) : Utilities.getToken(targetUuid);

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		} else if (PileUtilities.isItemPileLootable(itemPile)) {
			if (PileUtilities.isItemPileEmpty(itemPile)) {
				await SharingUtilities.clearItemPileSharingData(itemPile);
			} else {
				await SharingUtilities.setItemPileSharingData(sourceUuid, targetUuid, {
					attributes: attributeDeltas
				});
			}
		} else if (!skipVaultLogging && (PileUtilities.isItemPileVault(sourceActor) || PileUtilities.isItemPileVault(targetActor))) {
			const pileActor = sourceIsItemPile ? sourceActor : targetActor;
			const actorToLog = sourceIsItemPile ? targetActor : sourceActor;
			await PileUtilities.updateVaultLog(pileActor, {
				userId, actor: actorToLog, attributes: attributeDeltas, withdrawal: sourceIsItemPile
			});
		}

		return attributeDeltas;

	}

	static async _transferAllAttributes(sourceUuid, targetUuid, userId, {
		skipVaultLogging = false, interactionId = false
	} = {}) {

		const sourceDocument = Utilities.getDocument(sourceUuid);
		const targetDocument = Utilities.getDocument(targetUuid);

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const sourceAttributes = PileUtilities.getActorCurrencies(sourceDocument).filter(entry => entry.type === "attribute");
		// Only the actors' own values move. A currency without an actor store, on either side, lives on holders, which
		// move as items.
		const attributesToTransfer = sourceAttributes.filter(attribute => {
			return !PileUtilities.isHolderOnlyCurrency(sourceDocument, attribute.path)
				&& !PileUtilities.isHolderOnlyCurrency(targetActor, attribute.path)
				&& foundry.utils.hasProperty(targetActor, attribute.data.path);
		}).map(attribute => ({ path: attribute.data.path, quantity: attribute.quantity }));

		const sourceTransaction = new Transaction(sourceDocument);
		await sourceTransaction.appendDocumentChanges(attributesToTransfer, { remove: true });
		const sourceUpdates = sourceTransaction.prepare();

		const targetTransaction = new Transaction(targetDocument, holderCreation(userId));
		await targetTransaction.appendDeltas(sourceTransaction);
		const targetUpdates = targetTransaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ATTRIBUTE.PRE_TRANSFER_ALL, sourceDocument, sourceUpdates.documentChanges, targetDocument, targetUpdates.documentChanges, interactionId);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([sourceTransaction, targetTransaction], userId);
		if (!saved) return false;
		const { attributeDeltas } = saved[1];

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ATTRIBUTE.TRANSFER_ALL, sourceUuid, targetUuid, attributeDeltas, userId, interactionId);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_ALL_ATTRIBUTES,
			source: sourceUuid,
			target: targetUuid,
			attributes: attributeDeltas,
			userId: userId,
			interactionId: interactionId
		};
		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);

		const itemPileUuid = sourceIsItemPile ? sourceUuid : targetUuid;

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		}

		return attributeDeltas;

	}

	static async _transferEverything(sourceUuid, targetUuid, userId, { itemFilters = false, interactionId } = {}) {

		const transfer = await Transaction.queueInventoryMutation(async () => {
			const sourceActor = Utilities.getActor(sourceUuid);
			const targetActor = Utilities.getActor(targetUuid);

			const itemsToTransfer = PileUtilities.getActorItems(sourceActor, { itemFilters }).map(item => item.toObject());

			// Items move with what they hold, so only money outside the source's items moves as money.
			const itemIds = sourceActor.items.map(item => item.id);
			const sourceCurrencies = PileUtilities.getActorCurrencies(sourceActor, { includeHolders: true, excludeHolders: itemIds });

			const itemCurrenciesToTransfer = sourceCurrencies
				.filter(currency => currency.type === "item")
				.map(currency => ({ id: currency.id, quantity: currency.quantity }));

			const attributesToTransfer = sourceCurrencies.filter(entry => entry.type === "attribute");

			const sourceTransaction = new Transaction(sourceActor);
			await sourceTransaction.appendItemChanges(itemsToTransfer, { remove: true });
			await sourceTransaction.appendItemChanges(itemCurrenciesToTransfer, {
				remove: true, type: "currency"
			});
			await sourceTransaction.appendCurrencyChanges(attributesToTransfer, { remove: true, excludeHolders: itemIds });
			const sourceUpdates = sourceTransaction.prepare();

			const targetTransaction = new Transaction(targetActor, holderCreation(userId));
			await targetTransaction.appendDeltas(sourceTransaction);
			const targetUpdates = targetTransaction.prepare();

			const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PRE_TRANSFER_EVERYTHING, sourceActor, sourceUpdates, targetActor, targetUpdates, interactionId);
			if (hookResult === false) return false;
			const result = await Transaction.commitTransfer(sourceTransaction, targetTransaction);
			return { ...result, sourceActor, targetActor };
		});
		if (transfer === false) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas, sourceActor, targetActor } = transfer;

		await ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.CALL_HOOK, CONSTANTS.HOOKS.TRANSFER_EVERYTHING, sourceUuid, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_EVERYTHING,
			source: sourceUuid,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		};
		await this._executeItemPileMacro(sourceUuid, macroData);
		await this._executeItemPileMacro(targetUuid, macroData);

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(sourceUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(sourceUuid);
		}

		return {
			itemsTransferred: itemDeltas, attributesTransferred: attributeDeltas, currenciesTransferred: currencyDeltas
		};

	}

	static async _combineItemPiles(targetUuid, sourceUuids, userId, {
		itemFilters = false,
		targetItemPileFlags = false,
		interactionId
	} = {}) {

		const sourceActors = sourceUuids.map(Utilities.getActor);
		const targetActor = Utilities.getActor(targetUuid);

		const targetTransaction = new Transaction(targetActor, holderCreation(userId));

		const sourceTransactions = [];
		for (const sourceActor of sourceActors) {

			const itemsToTransfer = PileUtilities.getActorItems(sourceActor, { itemFilters })
				.map(item => item.toObject());

			// Items move with what they hold, so only money outside the source's items moves as money.
			const itemIds = sourceActor.items.map(item => item.id);
			const sourceCurrencies = PileUtilities.getActorCurrencies(sourceActor, { includeHolders: true, excludeHolders: itemIds });

			const itemCurrenciesToTransfer = sourceCurrencies
				.filter(currency => currency.type === "item")
				.map(currency => ({ id: currency.id, quantity: currency.quantity }));

			const attributesToTransfer = sourceCurrencies.filter(entry => entry.type === "attribute");

			const sourceTransaction = new Transaction(sourceActor);
			await sourceTransaction.appendItemChanges(itemsToTransfer, { remove: true });
			await sourceTransaction.appendItemChanges(itemCurrenciesToTransfer, {
				remove: true, type: "currency"
			});
			await sourceTransaction.appendCurrencyChanges(attributesToTransfer, { remove: true, excludeHolders: itemIds });
			const sourceUpdates = sourceTransaction.prepare();

			await targetTransaction.appendDeltas(sourceTransaction);

			sourceTransactions.push({ transaction: sourceTransaction, updates: sourceUpdates });

		}

		const targetUpdates = targetTransaction.prepare();
		const sourceUpdates = sourceTransactions.map(data => data.updates)

		const combineHookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PRE_COMBINE_ITEM_PILES, sourceActors, sourceUpdates, targetActor, targetUpdates, interactionId);
		if (combineHookResult === false) return false;
		// Legacy alias kept for back-compat; listeners that need to distinguish
		// combine from transfer-everything should subscribe to PRE_COMBINE_ITEM_PILES.
		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PRE_TRANSFER_EVERYTHING, sourceActors, sourceUpdates, targetActor, targetUpdates, interactionId);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([...sourceTransactions.map(data => data.transaction), targetTransaction], userId);
		if (!saved) return false;
		const { itemDeltas, attributeDeltas, currencyDeltas } = saved.at(-1);

		if (targetItemPileFlags) {
			const flags = PileUtilities.cleanFlagData(foundry.utils.mergeObject(PileUtilities.getActorFlagData(targetActor), targetItemPileFlags));
			await PileUtilities.updateItemPileData(targetActor, flags);
		}

		await ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.CALL_HOOK, CONSTANTS.HOOKS.COMBINE_ITEM_PILES, sourceUuids, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);
		await ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.CALL_HOOK, CONSTANTS.HOOKS.TRANSFER_EVERYTHING, sourceUuids, targetUuid, itemDeltas, attributeDeltas, userId, interactionId, currencyDeltas);

		const macroData = {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRANSFER_EVERYTHING,
			sources: sourceUuids,
			target: targetUuid,
			items: itemDeltas,
			attributes: attributeDeltas,
			currencies: currencyDeltas,
			userId: userId,
			interactionId: interactionId
		};
		await Promise.allSettled(sourceUuids.map(uuid => this._executeItemPileMacro(uuid, {
			...macroData,
			source: uuid
		})));
		await this._executeItemPileMacro(targetUuid, { ...macroData, source: false });

		const tokensToDelete = sourceUuids
			.filter(PileUtilities.shouldItemPileBeDeleted)
			.map(Utilities.getToken)
			.map(Utilities.getDocument)
			.filter(Boolean)
			.reduce((acc, doc) => {
				acc[doc.parent.id] ??= [];
				acc[doc.parent.id].push(doc.id);
				return acc;
			}, {});

		for (const [sceneId, tokenIds] of Object.entries(tokensToDelete)) {
			const scene = game.scenes.get(sceneId);
			if (scene) await scene.deleteEmbeddedDocuments("Token", tokenIds);
		}

		return {
			itemsTransferred: itemDeltas, attributesTransferred: attributeDeltas, deletedTokens: tokensToDelete
		};

	}

	/**
	 * Saves the transactions together (Transaction.commitAll). When a document refuses one of its new items, nothing is
	 * saved, and the user who asked is told which items were refused.
	 *
	 * @returns {Promise<Array<object>|false>}   Each transaction's deltas, in order
	 */
	static async _commitTransactions(transactions, userId) {
		const results = await Transaction.commitAll(transactions);
		if (results) return results;
		const refusing = transactions.find(transaction => transaction.refused.length);
		const data = {
			actor: refusing.document.name,
			items: [...new Set(refusing.refused.map(item => item.name))].join(", ")
		};
		if (!userId || userId === game.user.id) {
			Helpers.custom_warning(game.i18n.format("ITEM-PILES.Errors.ItemsRefused", data), true);
		} else {
			ItemPileSocket.executeAsUser(ItemPileSocket.HANDLERS.WARN_USER, userId, "ITEM-PILES.Errors.ItemsRefused", data);
		}
		return false;
	}

	static async _commitDocumentChanges(documentUuid, {
		documentChanges = {}, itemsToUpdate = [], itemsToDelete = [], itemsToCreate = []
	} = {}) {
		const targetDocument = Utilities.getDocument(documentUuid);
		if (!foundry.utils.isEmpty(documentChanges)) {
			await targetDocument.update(documentChanges);
		}
		const createdItems = itemsToCreate.length
			? await targetDocument.createEmbeddedDocuments("Item", itemsToCreate, {
				keepId: true,
				keepEmbeddedIds: true
			})
			: [];
		if (itemsToUpdate.length) await targetDocument.updateEmbeddedDocuments("Item", itemsToUpdate);
		if (itemsToDelete.length) await targetDocument.deleteEmbeddedDocuments("Item", itemsToDelete);
		return createdItems.map(item => item.toObject());
	}

	/**
	 * If not given an actor, this method creates an item pile at a location, then adds an item to it.
	 *
	 * If a target was provided, it will just add the item to that target actor.
	 *
	 * If an actor was provided, it will transfer the item from the actor to the target actor.
	 *
	 * @param {String} userId
	 * @param {String} sceneId
	 * @param {String/Boolean} [sourceUuid=false]
	 * @param {String/Boolean} [targetUuid=false]
	 * @param {Object/Boolean} [position=false]
	 * @param {Number/Boolean} [elevation=false]
	 * @param {String} [level]               The scene level (Foundry v14+) to create a new pile on
	 * @param {Object} [itemData=false]
	 *
	 * @returns {sourceUuid: string/boolean, targetUuid: string/boolean, position: object/boolean, itemsDropped: array }
	 */
	static async _dropItems({
		userId, sceneId, sourceUuid = false, targetUuid = false, itemData = false, position = false, elevation = false, level = undefined
	} = {}) {

		// Items without a source actor are created from nothing, which only GMs may do.
		if (!sourceUuid && !game.users.get(userId)?.isGM) return false;

		let itemsDropped;
		const levelOverride = level ? { level } : {};

		foundry.utils.setProperty(itemData.item, game.itempiles.API.ITEM_QUANTITY_ATTRIBUTE, itemData?.quantity ?? 1);
		let containerItems = [itemData.item];
		const item = foundry.utils.fromUuidSync(itemData.uuid) ?? itemData.item;
		const handler = item ? Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.TRANSFER, item.type) : false;
		if (handler) {
			const handlerItems = await handler({ item, items: containerItems });
			if (Array.isArray(handlerItems)) containerItems = handlerItems;
		}
		const items = containerItems.map(item => ({
			item,
			flags: undefined,
			quantity: Utilities.getItemQuantity(item)
		}));

		// If there's a source of the item (it wasn't dropped from the item bar)
		if (sourceUuid) {

			// If there's a target token, add the item to it, otherwise create a new pile at the drop location
			if (targetUuid) {
				itemsDropped = await this._transferItems(sourceUuid, targetUuid, items, userId);
			} else {

				itemsDropped = (await this._removeItems(sourceUuid, items, userId)).map(item => {
					item.quantity = Math.abs(item.quantity)
					Utilities.setItemQuantity(item.item, Math.abs(item.quantity), true);
					return item;
				});
				targetUuid = await this._createItemPile({
					sceneId, position, items: itemsDropped, tokenOverrides: {
						elevation: elevation || foundry.utils.fromUuidSync(sourceUuid)?.elevation || 0,
						...levelOverride
					}, checkContainers: false,
					itemsMoved: true
				})
			}

			// If there's no source (it was dropped from the item bar)
		} else {

			// If there's a target token, add the item to it, otherwise create a new pile at the drop location
			if (targetUuid) {
				itemsDropped = await this._addItems(targetUuid, items, userId);
			} else {
				targetUuid = await this._createItemPile({
					sceneId,
					position,
					items: items.map(data => data.item),
					tokenOverrides: { elevation: elevation || 0, ...levelOverride }
				});
			}

		}

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.ITEM.DROP, sourceUuid, targetUuid, itemsDropped, position);

		return { sourceUuid, targetUuid, position, itemsDropped };

	}

	static async _createItemPile({
		sceneId = null,
		position = false,
		actor = false,
		createActor = false,
		items = false,
		tokenOverrides = {},
		actorOverrides = {},
		itemPileFlags = {},
		folders = false,
		itemsMoved = false
	} = {}) {

		let returns = {};

		let pileActor;

		if (createActor) {

			const pileDataDefaults = PileUtilities.getPileActorDefaults({ ...itemPileFlags, enabled: true });

			const actorData = {
				name: actor || "New Item Pile",
				type: Helpers.getSetting("actorClassType"),
				img: "icons/svg/item-bag.svg"
			};

			if (folders) {
				const folder = await Utilities.createFoldersFromNames(folders);
				if (folder) {
					actorData.folder = folder.id;
				}
			}

			pileActor = await Actor.create(actorData);

			const prototypeTokenData = foundry.utils.mergeObject({
				name: "Item Pile",
				actorLink: false,
				bar1: { attribute: "" },
				vision: false,
				displayName: 50,
				[CONSTANTS.FLAGS.PILE]: pileDataDefaults,
				[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(), ...Helpers.getSetting(SETTINGS.TOKEN_FLAG_DEFAULTS)
			}, tokenOverrides)

			const actorUpdate = foundry.utils.mergeObject({
				[CONSTANTS.FLAGS.PILE]: pileDataDefaults,
				[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(),
				prototypeToken: prototypeTokenData,
			}, actorOverrides)

			await pileActor.update(actorUpdate);

		} else if (!actor) {

			const defaultItemPileId = Helpers.getSetting(SETTINGS.DEFAULT_ITEM_PILE_ACTOR_ID);
			pileActor = game.actors.get(defaultItemPileId);

			if (!pileActor) {

				Helpers.custom_notify("A Default Item Pile has been added to your Actors list. You can configure the default look and behavior on it, or duplicate it to create different styles.")

				let pileDataDefaults = PileUtilities.getPileDefaults();

				pileDataDefaults.enabled = true;
				if (foundry.utils.isEmpty(itemPileFlags)) {
					pileDataDefaults.deleteWhenEmpty = true;
					pileDataDefaults.displayOne = true;
					pileDataDefaults.showItemName = true;
					pileDataDefaults.overrideSingleItemScale = true;
					pileDataDefaults.singleItemScale = 0.75;
				}

				pileDataDefaults = foundry.utils.mergeObject(pileDataDefaults, itemPileFlags);

				const actorData = {
					name: "Default Item Pile", type: Helpers.getSetting("actorClassType"), img: "icons/svg/item-bag.svg"
				};

				if (folders) {
					const folder = await Utilities.createFoldersFromNames(folders);
					if (folder) {
						actorData.folder = folder.id;
					}
				}

				pileActor = await Actor.create(actorData);

				await pileActor.update({
					[CONSTANTS.FLAGS.PILE]: pileDataDefaults,
					[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(),
					prototypeToken: {
						name: "Item Pile",
						actorLink: false,
						bar1: { attribute: "" },
						vision: false,
						displayName: 50,
						[CONSTANTS.FLAGS.PILE]: pileDataDefaults,
						[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(), ...Helpers.getSetting(SETTINGS.TOKEN_FLAG_DEFAULTS)
					}
				})

				await game.settings.set(CONSTANTS.MODULE_NAME, SETTINGS.DEFAULT_ITEM_PILE_ACTOR_ID, pileActor.id);

			}

		} else {

			pileActor = await foundry.utils.fromUuid(actor);

			if (!pileActor) {
				throw Helpers.custom_error("Could not find actor with UUID " + actor);
			}

		}

		if (items) {
			for (let i = 0; i < items.length; i++) {
				let itemData = items[i]?.item ?? items[i];
				itemData = new Item.implementation(itemData);
				itemData = itemData.toObject();
				if (SYSTEMS.DATA.ITEM_TRANSFORMER) {
					itemData = await SYSTEMS.DATA.ITEM_TRANSFORMER(itemData);
				}
				items[i] = itemData;
			}
		} else {
			items = []
		}

		items = items ? items.map(item => {
			return item.item ?? item;
		}) : [];
		items = PileUtilities.normalizeHolderItems(pileActor, items, { moved: itemsMoved });

		const pileType = itemPileFlags.type ?? PileUtilities.getActorFlagData(pileActor).type;
		if (PileUtilities.isMerchantPileType(pileType)) {
			items = items.map(itemData => PileUtilities.clearHolderSaleFlags(itemData));
		}

		const addItemsToLinkedActor = async () => {
			if (!items.length || !pileActor.prototypeToken.actorLink) return;
			await Helpers.hooks.runWithout(async () => {
				const newItems = PileUtilities.assignVaultPositions(pileActor, Utilities.ensureValidIds(pileActor, items));
				await pileActor.createEmbeddedDocuments("Item", newItems, { keepId: true, keepEmbeddedIds: true });
			});
		};

		if (position && sceneId) {

			let pileData = PileUtilities.getActorFlagData(pileActor);
			pileData.enabled = true;
			pileData = foundry.utils.mergeObject(pileData, itemPileFlags);

			let overrideData = foundry.utils.mergeObject({
				...position,
				...tokenOverrides,
				...Helpers.getSetting(SETTINGS.TOKEN_FLAG_DEFAULTS)
			}, {});

			if (!pileActor.prototypeToken.actorLink) {

				overrideData[CONSTANTS.ACTOR_DELTA_PROPERTY] = actorOverrides;

				const data = { data: pileData, items: [...items] };

				for (let index = 0; index < data.items.length; index++) {
					data.items[index] = new Item.implementation(data.items[index]);
				}

				const overrideImage = foundry.utils.getProperty(overrideData, "texture.src")
					?? foundry.utils.getProperty(overrideData, "img");
				const overrideScale = foundry.utils.getProperty(overrideData, "texture.scaleX")
					?? foundry.utils.getProperty(overrideData, "texture.scaleY")
					?? foundry.utils.getProperty(overrideData, "scale");

				const scale = PileUtilities.getItemPileTokenScale(pileActor, data, overrideScale);

				overrideData = foundry.utils.mergeObject(overrideData, {
					"texture.src": PileUtilities.getItemPileTokenImage(pileActor, data, overrideImage),
					"name": PileUtilities.getItemPileName(pileActor, data, overrideData?.name)
				});
				foundry.utils.mergeObject(overrideData, PileUtilities.getItemPileTokenScaleUpdate(pileActor, scale));

			}

			const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_CREATE, overrideData, items);
			if (hookResult === false) return false;

			await addItemsToLinkedActor();

			const tokenData = (await pileActor.getTokenDocument(overrideData)).toObject();

			const cleanItemPileConfig = PileUtilities.cleanFlagData(pileData);
			Utilities.deleteProperty(tokenData, CONSTANTS.FLAGS.PILE);
			foundry.utils.setProperty(tokenData, CONSTANTS.FLAGS.PILE, cleanItemPileConfig);
			if (!pileActor.prototypeToken.actorLink) {
				Utilities.deleteProperty(tokenData, CONSTANTS.ACTOR_DELTA_PROPERTY + "." + CONSTANTS.FLAGS.PILE);
				foundry.utils.setProperty(tokenData, CONSTANTS.ACTOR_DELTA_PROPERTY + "." + CONSTANTS.FLAGS.PILE, cleanItemPileConfig);
			}

			const scene = game.scenes.get(sceneId);

			const [tokenDocument] = await scene.createEmbeddedDocuments("Token", [tokenData]);

			if (items.length && !pileActor.prototypeToken.actorLink) {
				new Promise(async (resolve) => {
					await Helpers.wait(250);
					await Helpers.hooks.runWithout(async () => {
						const newItems = Utilities.ensureValidIds(tokenDocument.actor, items);
						await tokenDocument.actor.createEmbeddedDocuments("Item", newItems, {
							keepId: true,
							keepEmbeddedIds: true
						});
					});
					resolve();
				});
			}

			returns["tokenUuid"] = Utilities.getUuid(tokenDocument);

		} else {

			await addItemsToLinkedActor();

		}

		returns["actorUuid"] = pileActor.uuid;

		return returns;

	}

	static async _turnTokensIntoItemPiles(targetUuids, pileSettings = {}, tokenSettings = {}) {

		const tokenUpdateGroups = {};
		const actorUpdateGroups = {};

		for (const targetUuid of targetUuids) {

			const target = foundry.utils.fromUuidSync(targetUuid);

			let targetItemPileSettings = PileUtilities.getActorFlagData(target);

			const defaultItemPileId = Helpers.getSetting(SETTINGS.DEFAULT_ITEM_PILE_ACTOR_ID);
			const defaultItemPileActor = game.actors.get(defaultItemPileId);
			if (defaultItemPileActor) {
				const defaultItemPileSettings = PileUtilities.getActorFlagData(defaultItemPileActor);
				targetItemPileSettings = foundry.utils.mergeObject(targetItemPileSettings, defaultItemPileSettings);
			}

			let specificPileSettings = foundry.utils.mergeObject(targetItemPileSettings, pileSettings);
			specificPileSettings.enabled = true;

			const targetItems = PileUtilities.getActorItems(target, { itemFilters: specificPileSettings.overrideItemFilters });
			const targetCurrencies = PileUtilities.getActorCurrencies(target, { currencyList: specificPileSettings.overrideCurrencies });

			const data = { data: specificPileSettings, items: targetItems, currencies: targetCurrencies };

			let specificTokenSettings = Helpers.isFunction(tokenSettings) ? await tokenSettings(target) : foundry.utils.deepClone(tokenSettings);

			const overrideImage = foundry.utils.getProperty(specificTokenSettings, "texture.src")
				?? foundry.utils.getProperty(specificTokenSettings, "img");
			const overrideScale = foundry.utils.getProperty(specificTokenSettings, "texture.scaleX")
				?? foundry.utils.getProperty(specificTokenSettings, "texture.scaleY")
				?? foundry.utils.getProperty(specificTokenSettings, "scale");

			const scale = PileUtilities.getItemPileTokenScale(target, data, overrideScale);

			specificTokenSettings = foundry.utils.mergeObject(specificTokenSettings, {
				"texture.src": PileUtilities.getItemPileTokenImage(target, data, overrideImage),
				"name": PileUtilities.getItemPileName(target, data, specificTokenSettings?.name)
			});
			foundry.utils.mergeObject(specificTokenSettings, PileUtilities.getItemPileTokenScaleUpdate(target, scale));

			const sceneId = targetUuid.split('.')[1];
			const tokenId = targetUuid.split('.')[3];

			if (!tokenUpdateGroups[sceneId]) {
				tokenUpdateGroups[sceneId] = []
			}

			tokenUpdateGroups[sceneId].push({
				"_id": tokenId, ...specificTokenSettings, [CONSTANTS.FLAGS.PILE]: specificPileSettings
			});

			if (target.isLinked) {
				if (actorUpdateGroups[target.actor.id]) continue;
				actorUpdateGroups[target.actor.id] = {
					"_id": target.actor.id, [CONSTANTS.FLAGS.PILE]: specificPileSettings
				}
			}
		}

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_TURN_INTO, tokenUpdateGroups, actorUpdateGroups);
		if (hookResult === false) return false;

		await Actor.updateDocuments(Object.values(actorUpdateGroups));

		for (const [sceneId, updateData] of Object.entries(tokenUpdateGroups)) {
			const scene = game.scenes.get(sceneId);
			await scene.updateEmbeddedDocuments("Token", updateData, { animate: false });
		}

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.PILE.TURN_INTO, tokenUpdateGroups, actorUpdateGroups);

		return targetUuids;

	}

	static async _revertTokensFromItemPiles(targetUuids, tokenSettings) {

		const actorUpdateGroups = {};
		const tokenUpdateGroups = {};

		for (const targetUuid of targetUuids) {

			let target = foundry.utils.fromUuidSync(targetUuid);

			let specificPileSettings = PileUtilities.getActorFlagData(target);
			specificPileSettings.enabled = false;

			const sceneId = targetUuid.split('.')[1];
			const tokenId = targetUuid.split('.')[3];

			if (!tokenUpdateGroups[sceneId]) {
				tokenUpdateGroups[sceneId] = [];
			}

			const specificTokenSettings = Helpers.isFunction(tokenSettings) ? await tokenSettings(target) : foundry.utils.deepClone(tokenSettings);

			tokenUpdateGroups[sceneId].push({
				"_id": tokenId, ...specificTokenSettings, [CONSTANTS.FLAGS.PILE]: specificPileSettings
			});

			if (target.isLinked) {
				if (actorUpdateGroups[target.actor.id]) continue;
				actorUpdateGroups[target.actor.id] = {
					"_id": target.actor.id, [CONSTANTS.FLAGS.PILE]: specificPileSettings
				}
			}
		}

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_REVERT_FROM, tokenUpdateGroups, actorUpdateGroups);
		if (hookResult === false) return false;

		await Actor.updateDocuments(Object.values(actorUpdateGroups));

		for (const [sceneId, updateData] of Object.entries(tokenUpdateGroups)) {
			const scene = game.scenes.get(sceneId);
			await scene.updateEmbeddedDocuments("Token", updateData, { animate: false });
		}

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.PILE.REVERT_FROM, tokenUpdateGroups, actorUpdateGroups);

		return targetUuids;

	}

	static async _updateItemPile(targetUuid, newData, { interactingTokenUuid = false, tokenSettings = false } = {}) {

		const targetActor = Utilities.getActor(targetUuid);
		const interactingToken = interactingTokenUuid ? Utilities.getToken(interactingTokenUuid) : false;

		const oldData = PileUtilities.getActorFlagData(targetActor);

		const data = foundry.utils.mergeObject(foundry.utils.deepClone(oldData), foundry.utils.deepClone(newData));

		const diff = foundry.utils.diffObject(oldData, data);

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_UPDATE, targetActor, data, interactingToken, tokenSettings);
		if (hookResult === false) return false;

		await Helpers.wait(15);

		await PileUtilities.updateItemPileData(targetActor, data, tokenSettings);

		if (PileUtilities.isItemPileContainer(targetActor, data)) {
			if (diff?.closed === true) {
				await this._executeItemPileMacro(targetUuid, {
					action: CONSTANTS.MACRO_EXECUTION_TYPES.OPEN_ITEM_PILE,
					source: interactingTokenUuid,
					target: targetUuid
				});
			}
			if (diff?.locked === true) {
				await this._executeItemPileMacro(targetUuid, {
					action: CONSTANTS.MACRO_EXECUTION_TYPES.LOCK_ITEM_PILE,
					source: interactingTokenUuid,
					target: targetUuid
				});
			}
			if (diff?.locked === false) {
				await this._executeItemPileMacro(targetUuid, {
					action: CONSTANTS.MACRO_EXECUTION_TYPES.UNLOCK_ITEM_PILE,
					source: interactingTokenUuid,
					target: targetUuid
				});
			}
			if (diff?.closed === false) {
				await this._executeItemPileMacro(targetUuid, {
					action: CONSTANTS.MACRO_EXECUTION_TYPES.OPEN_ITEM_PILE,
					source: interactingTokenUuid,
					target: targetUuid
				});
			}
		}

		return ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.UPDATED_PILE, targetUuid, diff, interactingTokenUuid);
	}

	static _updatedItemPile(targetUuid, diffData, interactingTokenUuid) {

		const target = Utilities.getToken(targetUuid);

		const interactingToken = interactingTokenUuid ? foundry.utils.fromUuidSync(interactingTokenUuid) : false;

		if (foundry.utils.isEmpty(diffData)) return false;

		const data = PileUtilities.getActorFlagData(target);

		Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.UPDATE, target, diffData, interactingToken)

		if (PileUtilities.isItemPileContainer(target, data)) {
			if (diffData?.closed === true) {
				Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.CLOSE, target, interactingToken)
			}
			if (diffData?.locked === true) {
				Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.LOCK, target, interactingToken)
			}
			if (diffData?.locked === false) {
				Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.UNLOCK, target, interactingToken)
			}
			if (diffData?.closed === false) {
				Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.OPEN, target, interactingToken)
			}
		}
	}

	static async _deleteItemPile(targetUuid) {
		const target = Utilities.getToken(targetUuid);
		if (!target) return false;
		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_DELETE, target);
		if (hookResult === false) return false;
		return target.document.delete();
	}

	/* -------- PRIVATE ITEM PILE METHODS -------- */

	/**
	 * Checks whether a given item pile would need to update its images, text, and/or scale
	 *
	 * @param {foundry.abstract.Document} doc
	 * @param {object} changes
	 * @param {boolean} force
	 * @returns {*}
	 * @private
	 */
	static async _evaluateItemPileChange(doc, changes = {}, force = false) {
		const diff = foundry.utils.diffObject(doc, changes);
		const duplicatedChanges = foundry.utils.deepClone(diff);
		const target = doc?.token ?? doc;
		if (!Helpers.isResponsibleGM()) return;
		if (!force && !PileUtilities.shouldEvaluateChange(target, duplicatedChanges)) return;
		const targetUuid = target.uuid;
		return Helpers.debounceManager.setDebounce(targetUuid, async (uuid) => {
			if (!Utilities.getDocument(uuid)) return;
			const deleted = PileUtilities.shouldItemPileBeDeleted(uuid);
			if (deleted) return;
			await Helpers.hooks.runWithout(async () => {
				await PileUtilities.updateItemPileData(uuid);
			});
		})(targetUuid);
	}

	/**
	 * Pre-loads all images and sounds related to a given token document on the client-side.
	 *
	 * @param {TokenDocument} tokenDocument
	 * @return {Promise<boolean>}
	 */
	static async _preloadItemPileFiles(tokenDocument) {

		if (!PileUtilities.isItemPileContainer(tokenDocument)) return false;

		const pileData = PileUtilities.getActorFlagData(tokenDocument);

		await Promise.allSettled(Object.entries(pileData).map(entry => {
			return new Promise(async (resolve) => {
				const [property, filePath] = entry;
				if (Array.isArray(filePath)) {
					return resolve();
				}
				const isImage = property.toLowerCase().includes("image");
				const isSound = property.toLowerCase().includes("sound");
				if ((!isImage && !isSound) || (!filePath || preloadedFiles.has(filePath))) return resolve();
				preloadedFiles.add(filePath);
				if (isImage) {
					await loadTexture(filePath);
					Helpers.debug(`Preloaded image: ${filePath}`);
				} else if (isSound) {
					Helpers.debug(`Preloaded sound: ${filePath}`);
					await foundry.audio.AudioHelper.preloadSound(filePath);
				}
				resolve();
			});
		}));

		Helpers.debug(`Initialized item pile with uuid ${tokenDocument.uuid}`);
	}

	/**
	 * This method will resolve any uuids and replace them with their corresponding documents.
	 * If the macroData has already been marked as reformatted, nothing will be done.
	 *
	 * @param {Object} macroData
	 * @return {Promise}
	 */
	static async _reformatMacroData(macroData) {
		if (macroData.reformatted) {
			return;
		}
		// Reformat macro data to contain useful information
		if (macroData.source) {
			macroData.source = foundry.utils.fromUuidSync(macroData.source);
		}

		if (Array.isArray(macroData.target)) {

			macroData.target = macroData.target.map(target => foundry.utils.fromUuidSync(target));

		} else {

			if (macroData.target) {
				macroData.target = foundry.utils.fromUuidSync(macroData.target);
			}

			const sourceActor = macroData.source instanceof TokenDocument ? macroData.source.actor : macroData.source;
			const targetActor = macroData.target instanceof TokenDocument ? macroData.target.actor : macroData.target;

			if (macroData.items) {
				macroData.items = macroData.items.map(item => targetActor.items.get(item?.item?._id ?? item._id));
			}

			if (macroData.sourceItems) {
				macroData.sourceItems = macroData.sourceItems.map(item => sourceActor.items.get(item?.item?._id ?? item._id));
			}

			if (macroData.targetItems) {
				macroData.targetItems = macroData.targetItems.map(item => targetActor.items.get(item?.item?._id ?? item._id));
			}

		}
		macroData.reformatted = true;
	}

	/**
	 * This executes any macro that is configured on the item pile, providing the macro with extra data relating to the
	 * action that prompted the execution (if the advanced-macros module is installed)
	 *
	 * @param {String} targetUuid
	 * @param {Object} macroData
	 * @return {Promise/Boolean}
	 */
	static async _executeItemPileMacro(targetUuid, macroData) {

		const target = Utilities.getToken(targetUuid);

		if (!PileUtilities.isValidItemPile(target)) return;

		const pileData = PileUtilities.getActorFlagData(target);

		if (!pileData.macro) return;

		// Reformat macro data to contain useful information
		await this._reformatMacroData(macroData);

		return Utilities.runMacro(pileData.macro, macroData)
	}

	static async _splitItemPileContents(itemPileUuid, actorUuids, userId, instigator, instigatorUuid = false) {

		const itemPileActor = Utilities.getActor(itemPileUuid);
		const pileData = PileUtilities.getActorFlagData(itemPileActor);
		const shareData = SharingUtilities.getItemPileSharingData(itemPileActor);
		const decimals = PileUtilities.getCurrencyDecimals();
		const round = (value) => Helpers.roundToDecimals(value, decimals);

		const targets = actorUuids.map(uuid => Utilities.getActor(uuid));
		const splitter = targets.find(actor => Utilities.getUuid(actor) === instigatorUuid) ?? null;
		const plan = SharingUtilities.getSplitPlan(itemPileActor, targets, { splitter, shareData });
		const numPlayers = targets.length;

		const tempPileTransaction = new Transaction(itemPileActor);
		const transactionMap = actorUuids.map((uuid, index) => [uuid, new Transaction(targets[index])]);

		if (pileData.shareItemsEnabled) {
			const itemsToRemove = plan.items.map(item => {
				const itemData = item.toObject();
				const quantity = Math.floor(Utilities.getItemQuantity(itemData) / numPlayers) * numPlayers;
				return { item: itemData, quantity };
			}).filter(entry => entry.quantity);
			await tempPileTransaction.appendItemChanges(itemsToRemove, { remove: true });
		}

		const currencyItems = plan.itemCurrencies.map(entry => {
			const itemData = entry.item.toObject();
			const quantity = Math.floor(Utilities.getItemQuantity(itemData) / numPlayers) * numPlayers;
			return { item: itemData, quantity };
		}).filter(entry => entry.quantity);
		await tempPileTransaction.appendItemChanges(currencyItems, { remove: true, type: "currency" });

		// Split holders the keeper takes leave the pile as items; the money taken off them is taken from copies.
		const keptData = new Map(Array.from(plan.keptIds).map(id => [id, itemPileActor.items.get(id).toObject()]));
		const looseByTarget = new Map(targets.map(target => [target, []]));

		for (const currency of plan.currencies) {
			const { path, holderOnly, own, held, total, shares, remainder } = currency;
			const heldTotal = round(total - own);
			const keeperShare = plan.keeper ? shares.get(plan.keeper) : 0;
			const leftInHolders = holderOnly
				? round((plan.keeper ? keeperShare : 0) + remainder)
				: (plan.keeper ? Math.min(heldTotal, keeperShare) : 0);
			const takenFromHolders = round(heldTotal - leftInHolders);

			const sources = held.map(({ item, holderType }) => {
				if (!plan.keeper) {
					return tempPileTransaction.getCurrencySourceAccess({ kind: "holder", item, holderType, path });
				}
				const data = keptData.get(item.id);
				const fieldPath = PileUtilities.getHolderCurrencyEntry(holderType, path, itemPileActor).path;
				return {
					read: () => Utilities.sanitizeNumber(foundry.utils.getProperty(data, fieldPath)),
					write: (amount) => foundry.utils.setProperty(data, fieldPath, amount)
				};
			});
			PileUtilities.takeFromSources(sources, takenFromHolders);

			if (!holderOnly) {
				tempPileTransaction.getCurrencySourceAccess({ kind: "attribute", path }).write(remainder);
			}
			const leavingLoose = round(total - (holderOnly ? 0 : remainder) - leftInHolders);
			tempPileTransaction.addCurrencyDelta(path, -leavingLoose);

			for (const target of targets) {
				const quantity = target === plan.keeper
					? (holderOnly ? 0 : round(keeperShare - leftInHolders))
					: shares.get(target);
				if (quantity > 0) looseByTarget.get(target).push({ type: "attribute", data: { path }, quantity });
			}
		}

		if (keptData.size) {
			await tempPileTransaction.appendItemChanges(Array.from(plan.keptIds).map(id => {
				const item = itemPileActor.items.get(id);
				return { item: item.toObject(), quantity: Utilities.getItemQuantity(item) };
			}), { remove: true });
		}

		const preparedData = tempPileTransaction.prepare();

		for (const [uuid, transaction] of transactionMap) {

			const clonedData = foundry.utils.deepClone(preparedData);
			const sharedDeltas = clonedData.itemDeltas.filter(delta => !plan.keptIds.has(delta.item._id));

			if (pileData.shareItemsEnabled) {
				await transaction.appendItemChanges(sharedDeltas.filter(delta => delta.type === "item").map(delta => {
					delta.quantity = SharingUtilities.getItemSharesLeftForActor(itemPileActor, delta.item, transaction.document, {
						players: numPlayers, shareData: shareData, floor: true
					});
					return delta;
				}), { moved: true });
			}

			await transaction.appendItemChanges(sharedDeltas.filter(delta => delta.type === "currency").map(delta => {
				delta.quantity = SharingUtilities.getItemSharesLeftForActor(itemPileActor, delta.item, transaction.document, {
					players: numPlayers, shareData: shareData, floor: true
				});
				return delta;
			}), { type: "currency", moved: true });

			await transaction.appendCurrencyChanges(looseByTarget.get(transaction.document));

			if (transaction.document === plan.keeper && keptData.size) {
				await transaction.appendItemChanges(Array.from(keptData.values()), { moved: true, create: true });
			}
		}

		const actorPreparedData = Object.fromEntries(transactionMap.map(entry => [entry[0], entry[1].prepare()]));

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_SPLIT_INVENTORY, itemPileActor, preparedData, actorPreparedData, userId, instigator);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([tempPileTransaction, ...transactionMap.map(entry => entry[1])], userId);
		if (!saved) return false;
		const [pileDeltas, ...savedActorDeltas] = saved;
		const actorDeltas = Object.fromEntries(transactionMap.map((entry, index) => [entry[0], savedActorDeltas[index]]));

		await SharingUtilities.clearItemPileSharingData(itemPileActor);

		if (plan.refused.length) {
			await ChatMessage.create({
				user: game.user.id,
				style: CONST.CHAT_MESSAGE_STYLES.OTHER,
				flavor: "Item Piles",
				speaker: ChatMessage.getSpeaker({ alias: game.user.name }),
				content: plan.refused.map(entry => game.i18n.format("ITEM-PILES.Chat.SplitNotSplit", {
					currency: entry.name, names: SharingUtilities.formatNames(entry.names)
				})).join("<br>")
			});
		}

		await ItemPileSocket.callHook(CONSTANTS.HOOKS.PILE.SPLIT_INVENTORY, itemPileUuid, pileDeltas, actorDeltas, userId, instigator);

		await this._executeItemPileMacro(itemPileUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.SPLIT_INVENTORY,
			source: itemPileUuid,
			target: actorUuids,
			transfers: {
				pileDeltas, actorDeltas
			},
			userId: userId,
			instigator: instigator
		});

		const shouldBeDeleted = PileUtilities.shouldItemPileBeDeleted(itemPileUuid);
		if (shouldBeDeleted) {
			await this._deleteItemPile(itemPileUuid);
		}

		return {
			pileDeltas, actorDeltas
		};

	}

	static async _updateTokenHud() {
		if (!canvas.tokens.hud.rendered) return;
		return canvas.tokens.hud.render(true);
	}

	static async _tradeItems(sellerUuid, buyerUuid, items, userId, { interactionId = false } = {}) {

		const sellingActor = Utilities.getActor(sellerUuid);
		const buyingActor = Utilities.getActor(buyerUuid);

		const requestingUser = game.users.get(userId);
		const itemPrices = PileUtilities.getPaymentData({
			purchaseData: items.map(data => {
				return {
					...data, item: sellingActor.items.get(data.id)
				}
			}), seller: sellingActor, buyer: buyingActor, user: requestingUser
		});

		if (!itemPrices.canBuy) return false;

		const preCalcHookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_CALC_TRADE, sellingActor, buyingActor, itemPrices, userId, interactionId);
		if (preCalcHookResult === false) return false;

		const sellerTransaction = new Transaction(sellingActor, {
			allowCreate: PileUtilities.canCreateHolderInDeal(sellingActor, requestingUser), user: requestingUser
		});
		const sellerFlagData = PileUtilities.getActorFlagData(sellingActor);
		const sellerIsMerchant = PileUtilities.isItemPileMerchant(sellingActor, sellerFlagData);
		const sellerInfiniteQuantity = sellerIsMerchant && sellerFlagData.infiniteQuantity;
		const sellerInfiniteCurrencies = sellerIsMerchant && sellerFlagData.infiniteCurrencies;
		const sellerKeepZeroQuantity = sellerIsMerchant && sellerFlagData.keepZeroQuantity;
		const tradedItemIds = items.map(data => data.id).filter(Boolean);
		const keptItemIds = Array.from(PileUtilities.getMerchantMoneyInSoldItems(sellingActor, tradedItemIds).kept);

		for (const payment of itemPrices.sellerReceive) {
			if (!payment.quantity) continue;
			if (payment.type === "attribute") {
				await sellerTransaction.appendCurrencyChanges([payment], {
					excludeHolders: tradedItemIds, keepHolders: keptItemIds
				});
			} else {
				await sellerTransaction.appendItemChanges([{
					item: payment.data.item, quantity: payment.quantity
				}], { type: payment.isCurrency ? "currency" : payment.type });
			}
		}

		if (!sellerInfiniteCurrencies) {
			for (const change of itemPrices.sellerChangeGiven) {
				if (!change.quantity) continue;
				if (change.type === "attribute") {
					await sellerTransaction.appendCurrencyChanges([change], {
						remove: true, excludeHolders: tradedItemIds, keepHolders: keptItemIds
					});
				} else {
					await sellerTransaction.appendItemChanges([{
						item: change.data.item, quantity: change.quantity
					}], { remove: true, type: "currency", keepIfZero: sellerKeepZeroQuantity });
				}
			}
		}

		for (const entry of itemPrices.buyerReceive) {
			if (!entry.quantity) {
				continue;
			}
			const onlyDelta = (sellerInfiniteCurrencies && entry.isCurrency) || (sellerInfiniteQuantity && !entry.isCurrency);
			if (entry.type === "attribute") {
				await sellerTransaction.appendDocumentChanges([{
					path: entry.data.path, quantity: entry.quantity
				}], {
					remove: true, type: entry.isCurrency ? "currency" : entry.type, onlyDelta
				});
			} else {
				const itemFlagData = PileUtilities.getItemFlagData(entry.item);
				const itemInfiniteQuantity = {
					"default": sellerFlagData?.infiniteQuantity ?? false, "yes": true, "no": false
				}[itemFlagData.infiniteQuantity ?? "default"];
				if (sellerIsMerchant && itemInfiniteQuantity) continue;
				const keepsSoldOut = sellerKeepZeroQuantity || itemFlagData.keepZeroQuantity;
				// Items with infinite quantity were skipped above, so only infinite currencies leave the stock untouched.
				await sellerTransaction.appendItemChanges([{
					item: entry.item, quantity: entry.quantity
				}], {
					remove: true,
					type: entry.isCurrency ? "currency" : entry.type,
					keepIfZero: itemFlagData.isService || keepsSoldOut,
					onlyDelta: sellerInfiniteCurrencies && entry.isCurrency
				});
				// The buyer receives the holder's money with it, so the copy kept at zero holds none.
				if (keepsSoldOut && !itemFlagData.isService && PileUtilities.isCurrencyHolder(entry.item)) {
					sellerTransaction.emptyHolder(entry.item);
				}
				// The merchant's money stored in a sold container stays with the merchant, at the top level.
				if (sellerIsMerchant && !entry.contained) {
					for (const id of PileUtilities.getMerchantMoneyInSoldItems(sellingActor, [entry.item.id]).moved) {
						sellerTransaction.moveToTopLevel(sellingActor.items.get(id));
					}
				}
			}
		}

		const buyerTransaction = new Transaction(buyingActor, {
			allowCreate: PileUtilities.canCreateHolderInDeal(buyingActor, requestingUser), user: requestingUser
		});
		const buyerFlagData = PileUtilities.getActorFlagData(buyingActor);
		const buyerIsMerchant = PileUtilities.isItemPileMerchant(buyingActor, buyerFlagData);
		const buyerInfiniteCurrencies = buyerIsMerchant && buyerFlagData.infiniteCurrencies;
		const buyerInfiniteQuantity = buyerIsMerchant && buyerFlagData.infiniteQuantity;
		const buyerHidesNewItems = buyerIsMerchant && buyerFlagData.hideNewItems;
		const currencyLists = [
			PileUtilities.getActorCurrencies(buyingActor, { getAll: true }),
			PileUtilities.getActorCurrencies(sellingActor, { getAll: true })
		];

		for (const price of itemPrices.finalPrices) {
			if (!price.quantity) {
				continue;
			}
			const onlyDelta = (buyerInfiniteCurrencies && price.isCurrency) || (buyerInfiniteQuantity && !price.isCurrency);
			const priceItem = price.data?.item ?? price.item;
			const isItemCurrency = price.type === "item" && (price.isCurrency || (!!priceItem
				&& currencyLists.some(actorCurrencies => PileUtilities.isItemCurrency(priceItem, { actorCurrencies }))));
			if (price.type === "attribute" || isItemCurrency) {
				await buyerTransaction.appendCurrencyChanges([price], { remove: true, onlyDelta });
			} else {
				await buyerTransaction.appendItemChanges([{
					item: price.data.item, quantity: price.quantity
				}], { remove: true, type: price.isCurrency ? "currency" : price.type, onlyDelta });
			}
		}

		for (const entry of itemPrices.buyerReceive) {
			if (!entry.quantity) continue;
			if (entry.type === "attribute") {
				await buyerTransaction.appendDocumentChanges([{
					path: entry.data.path, quantity: entry.quantity
				}], { type: entry.type });
			} else {
				const itemFlagData = PileUtilities.getItemFlagData(entry.item);
				if (itemFlagData.isService) continue;
				const item = entry.item.toObject();
				// Wrapper flags apply to a new item after holders' sale flags are cleared, so holders follow the setting.
				const flags = {};
				if (buyerHidesNewItems) {
					foundry.utils.setProperty(flags, CONSTANTS.FLAGS.ITEM.replace(/^flags\./, "") + ".hidden", true);
				}
				await buyerTransaction.appendItemChanges([{
					item: item, quantity: entry.quantity, flags
				}], { type: entry.type, moved: true });
			}
		}

		for (const change of itemPrices.buyerChange) {
			if (!change.quantity) continue;
			if (change.type === "attribute") {
				await buyerTransaction.appendCurrencyChanges([change]);
			} else {
				await buyerTransaction.appendItemChanges([{
					item: change.data.item, quantity: change.quantity
				}], { type: "currency" });
			}
		}

		const sellerUpdates = sellerTransaction.prepare();
		const buyerUpdates = buyerTransaction.prepare();

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_TRADE, sellingActor, sellerUpdates, buyingActor, buyerUpdates, userId, interactionId);
		if (hookResult === false) return false;

		const saved = await this._commitTransactions([sellerTransaction, buyerTransaction], userId);
		if (!saved) return false;
		const [sellerTransactionData, buyerTransactionData] = saved;

		const itemPileActorUuid = sellerIsMerchant ? sellerUuid : buyerUuid;

		await this._executeItemPileMacro(itemPileActorUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.TRADE_ITEMS,
			source: sellerUuid,
			target: buyerUuid,
			sourceIsMerchant: sellerIsMerchant,
			sourceItems: sellerTransactionData.itemDeltas,
			sourceAttributes: sellerTransactionData.attributeDeltas,
			targetItems: buyerTransactionData.itemDeltas,
			targetAttributes: buyerTransactionData.attributeDeltas,
			prices: itemPrices,
			userId: userId,
			interactionId: interactionId
		});

		const merchantFlagData = sellerIsMerchant ? sellerFlagData : buyerFlagData;
		if (merchantFlagData.logMerchantActivity) {
			const merchantActor = sellerIsMerchant ? sellingActor : buyingActor;
			const regularActor = sellerIsMerchant ? buyingActor : sellingActor;
			await PileUtilities.updateMerchantLog(merchantActor, {
				type: "transaction",
				actor: regularActor.name,
				user: userId,
				item: itemPrices["buyerReceive"][0].name,
				qty: itemPrices["buyerReceive"][0].quantity,
				price: itemPrices.basePriceString,
				sold: !sellerIsMerchant
			})
		}

		if (sellerIsMerchant) {
			for (let entry of itemPrices.buyerReceive) {
				const itemFlagData = PileUtilities.getItemFlagData(entry.item);
				if (!itemFlagData.macro) continue;
				await Utilities.runMacro(itemFlagData.macro, {
					seller: sellingActor, buyer: buyingActor, item: entry.item, quantity: entry.quantity, userId
				});
			}
		}

		// Posted here on the GM as part of the trade, so the card exists even if the trading client stopped waiting on
		// a slow GM. The chat card code edits its input, so it gets its own copy.
		if (sellerIsMerchant || buyerIsMerchant) {
			try {
				await ChatAPI._outputMerchantTrade(sellerUuid, buyerUuid, JSON.parse(JSON.stringify(itemPrices)), userId, interactionId, {
					sellerIsMerchant
				});
			} catch (err) {
				console.error(err);
			}
		}

		await ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.CALL_HOOK, CONSTANTS.HOOKS.ITEM.TRADE, sellerUuid, buyerUuid, itemPrices, userId, interactionId);

		return {
			itemDeltas: buyerTransactionData.itemDeltas,
			attributeDeltas: buyerTransactionData.attributeDeltas,
			currencyDeltas: buyerTransactionData.currencyDeltas,
			itemPrices
		};

	}

	static async _rollItemTable({
		table = "",
		timesToRoll = "1",
		resetTable = true,
		normalizeTable = false,
		displayChat = false,
		rollData = {},
		customCategory = false,
		targetActor = false,
		removeExistingActorItems = false,
		userId = false,
	} = {}) {

		let { items, currencies } = await PileUtilities.rollTable({
			tableUuid: table,
			formula: timesToRoll,
			normalize: normalizeTable,
			resetTable,
			displayChat,
			rollData,
			customCategory
		});

		if (targetActor) {
			const itemsToAdd = items.map((item) => {
				const actualItem = item.item.toObject();
				return Utilities.setItemQuantity(actualItem, item.quantity);
			});
			items = await this._addItems(targetActor, itemsToAdd, userId, { removeExistingActorItems });

			if (currencies.length > 0) {
				await this._addCurrencies(targetActor, PileUtilities.getStringFromCurrencies(currencies), userId)
			}
		}

		return items;

	}

	static async _refreshMerchantInventory(merchantUuid, {
		removeExistingActorItems = false,
		userId = false
	} = {}) {

		const merchant = Utilities.getActor(merchantUuid);

		const items = await PileUtilities.rollMerchantTables({ actor: merchant });

		const itemsToAdd = items.map((item) => ({
			item: item.item.toObject(),
			quantity: item.quantity,
			flags: item.flags
		}));

		return this._addItems(merchantUuid, itemsToAdd, userId, { removeExistingActorItems });

	}

}
