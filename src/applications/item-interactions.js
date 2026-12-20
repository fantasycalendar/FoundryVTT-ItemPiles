import CONSTANTS from "../constants/constants.js";
import SETTINGS from "../constants/settings.js";
import * as Helpers from "../helpers/helpers.js";
import * as Utilities from "../helpers/utilities.js";
import * as PileUtilities from "../helpers/pile-utilities.js";
import ItemPileSocket from "../socket.js";
import { hotkeyActionState } from "../hotkeys.js";
import PrivateAPI from "../API/private-api.js";
import { TJSDialog } from "#runtime/svelte/application";
import CustomDialog from "./components/CustomDialog.svelte";
import DropItemDialog from "./dialogs/drop-item-dialog/drop-item-dialog.js";
import ReceiveItemsShell from "./dialogs/receive-items-dialog/receive-items-shell.svelte";

export default class ItemInteractions {	/**
	 * This handles any dropped data onto the canvas or a set item pile
	 *
	 * @param {canvas} canvas
	 * @param {Object} userDropData
	 * @return {Promise}
	 */
	static async _dropData(canvas, userDropData) {

		const data = foundry.utils.deepClone(userDropData);

		if (data.type !== "Item") return;

		let item = await Item.implementation.fromDropData(data);
		let itemData = item ? item.toObject() : false;

		if (!itemData) {
			console.error(data);
			throw Helpers.custom_error("Something went wrong when dropping this item!")
		}

		// Only the dropping client knows which scene level (v14+) it is viewing.
		const level = canvas.level ?? null;
		const levelBottom = level?.elevation?.bottom;
		const dropData = {
			source: false,
			target: data?.target ?? false,
			elevation: data?.elevation ?? (Number.isFinite(levelBottom) ? levelBottom : undefined),
			level: level?.id,
			itemData: {
				item: itemData, quantity: 1, uuid: data?.uuid
			},
			position: false
		};

		dropData.source = Utilities.getSourceActorFromDropData(data);

		if (!dropData.source && !game.user.isGM) {
			return Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Errors.NoSourceDrop"), true)
		}

		const pre_drop_determined_hook = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_DROP_DETERMINED, dropData.source, dropData.target, dropData.itemData, dropData.position);
		if (pre_drop_determined_hook === false) return;

		let droppableDocuments = [];
		let x, y;

		if (dropData.target) {

			droppableDocuments.push(dropData.target);

		} else {

			const { x, y } = canvas.grid.getTopLeftPoint(data);

			droppableDocuments = Utilities.getTokensAtLocation({ x, y })
				.map(token => Utilities.getDocument(token));

			if (!droppableDocuments.length) {
				dropData.position = { x, y };
			}
		}

		if (droppableDocuments.length && game.modules.get("midi-qol")?.active && game.settings.get("midi-qol", "DragDropTarget")) {
			Helpers.custom_warning("You have Drag & Drop Targetting enabled in MidiQOL, which disables drag & drop items with item piles");
			return;
		}

		const droppableItemPiles = droppableDocuments.filter(token => PileUtilities.isValidItemPile(token));
		const droppableNormalTokens = droppableDocuments.filter(token => !PileUtilities.isValidItemPile(token));

		dropData.target = droppableItemPiles?.[0] ?? droppableNormalTokens[0];

		const sourceIsVault = dropData.source ? PileUtilities.isItemPileVault(dropData.source) : false;
		const targetIsVault = PileUtilities.isItemPileVault(dropData.target);
		const targetIsItemPile = PileUtilities.isValidItemPile(droppableItemPiles[0]);

		const canGiveItems = Helpers.getSetting(SETTINGS.ENABLE_GIVING_ITEMS);
		const canDropItems = Helpers.getSetting(SETTINGS.ENABLE_DROPPING_ITEMS);

		const givingItem = canGiveItems && dropData.target && !targetIsItemPile;
		const droppingItem = canDropItems && (dropData.target || dropData.position);

		if ((sourceIsVault || targetIsVault) && dropData.target) {
			return this._depositWithdrawItem(dropData, sourceIsVault, targetIsVault);
		} else if (givingItem && canGiveItems) {
			return this._giveItem(dropData);
		} else if (droppingItem && canDropItems) {
			return this._dropItem(dropData);
		}

	}

	/**
	 * Asks the user to confirm moving an item that holds money away from a character. Resolves to whether to go ahead.
	 *
	 * @param {Actor} sourceActor
	 * @param {object} itemData
	 * @param {string} action           "Give", "Drop" or "Deposit"
	 * @param {Actor} [targetActor]
	 * @returns {Promise<boolean>}
	 */
	static async _confirmMoneyInItem(sourceActor, itemData, action, targetActor = null) {
		if (!sourceActor || PileUtilities.isValidItemPile(sourceActor)) return true;
		const item = sourceActor.items.get(itemData?._id) ?? itemData;
		const money = PileUtilities.describeMoneyHeldByItem(item, sourceActor);
		if (!money) return true;
		const key = "ITEM-PILES.Dialogs.ItemHoldsMoney";
		const confirmed = await TJSDialog.confirm({
			title: game.i18n.localize(`${key}.${action}Title`),
			content: {
				class: CustomDialog,
				props: {
					header: game.i18n.format(`${key}.${action}Question`, {
						item_name: item.name, target_name: targetActor?.name ?? ""
					}),
					content: `<span class="item-piles-holds-money-confirm">${foundry.utils.escapeHTML(game.i18n.format(`${key}.Holds`, { money }))}</span>`
				}
			},
			buttons: {
				yes: {
					icon: '<i class="fas fa-check"></i>',
					label: game.i18n.localize(`${key}.${action}`)
				},
				no: {
					icon: '<i class="fas fa-times"></i>',
					label: game.i18n.localize(`${key}.Keep`)
				}
			},
			modal: true,
			draggable: false,
			rejectClose: false,
			defaultYes: false,
			options: {
				height: "auto"
			}
		});
		return !!confirmed;
	}

	static async _depositWithdrawItem(dropData, sourceIsVault = false, targetIsVault = true) {

		const sourceActor = Utilities.getActor(dropData.source);
		const targetActor = Utilities.getActor(dropData.target);
		if (sourceActor && targetActor && sourceActor === targetActor) return;

		const vaultActor = (!sourceIsVault && targetIsVault) || !sourceActor ? targetActor : sourceActor;
		const localization = (!sourceIsVault && targetIsVault) || !sourceActor ? "DepositItem" : "WithdrawItem";

		const validItem = await PileUtilities.checkItemType(vaultActor, dropData.itemData.item);
		if (!validItem) return;
		dropData.itemData.item = validItem;

		const item = new Item.implementation(dropData.itemData.item);

		dropData.itemData.quantity = 1;
		if (PileUtilities.canItemStack(dropData.itemData.item, vaultActor)) {
			const itemQuantity = Utilities.getItemQuantity(dropData.itemData.item);
			if (itemQuantity > 1) {
				dropData.itemData.quantity = await DropItemDialog.show(item, vaultActor, {
					localizationTitle: localization
				});
				if (!dropData.itemData.quantity) return;
			} else if (!itemQuantity || itemQuantity <= 0) {
				Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Errors.ItemNoQuantity"), true);
				return;
			}
		}

		if (!sourceIsVault && !(await this._confirmMoneyInItem(sourceActor, dropData.itemData.item, "Deposit", targetActor))) return;

		Utilities.setItemQuantity(dropData.itemData.item, dropData.itemData.quantity);

		let flagData = PileUtilities.getItemFlagData(dropData.itemData.item);
		if (!sourceIsVault && targetIsVault) {
			foundry.utils.setProperty(flagData, "x", dropData.gridPosition?.x ?? 0);
			foundry.utils.setProperty(flagData, "y", dropData.gridPosition?.y ?? 0);
		}
		foundry.utils.setProperty(dropData.itemData, CONSTANTS.FLAGS.ITEM, flagData);

		if (sourceActor) {
			return game.itempiles.API.transferItems(sourceActor, targetActor, [dropData.itemData], { interactionId: dropData.interactionId });
		}

		if (!game.user.isGM) return;

		return game.itempiles.API.addItems(targetActor, [dropData.itemData], { interactionId: dropData.interactionId });

	}

	static async _dropItem(dropData) {

		const sourceActor = Utilities.getActor(dropData.source);
		const targetActor = Utilities.getActor(dropData.target);
		if (sourceActor && targetActor && sourceActor === targetActor) return;

		if (dropData.target && PileUtilities.isItemPileMerchant(dropData.target) && !dropData.target.isOwner) {
			Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Warnings.NoMerchantOwnership"), true);
			return;
		}

		const validItem = await PileUtilities.checkItemType(dropData.target, dropData.itemData.item);
		if (!validItem) return;
		dropData.itemData.item = validItem;

		if (dropData.target && !dropData.position && !game.user.isGM) {

			if (!(dropData.target instanceof Actor && dropData.source instanceof Actor)) {

				const sourceToken = canvas.tokens.placeables.find(token => token.actor === dropData.source);

				if (sourceToken) {

					const distance = Math.floor(Utilities.distance_between_rect(sourceToken, dropData.target.object) / canvas.grid.size) + 1

					const pileData = PileUtilities.getActorFlagData(dropData.target);

					const maxDistance = pileData?.distance ? pileData?.distance : Infinity;

					if (distance > maxDistance) {
						Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Errors.PileTooFar"), true);
						return;
					}
				}
			}

			if (game.itempiles.API.isItemPileLocked(dropData.target)) {
				Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Errors.PileLocked"), true);
				return;
			}
		}

		dropData.itemData.quantity = 1;

		if (PileUtilities.canItemStack(dropData.itemData.item, targetActor)) {

			let itemQuantity = Utilities.getItemQuantity(dropData.itemData.item);

			if (!itemQuantity || itemQuantity <= 0) {
				Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Errors.ItemNoQuantity"), true);
				return;
			}

			if (!hotkeyActionState.forceDropOneItem) {

				if (!dropData.skipCheck) {
					const item = new Item.implementation(dropData.itemData.item);
					itemQuantity = await DropItemDialog.show(item, dropData.target, { unlimitedQuantity: !dropData.source && game.user.isGM });
					if (!itemQuantity) return;
				}

				dropData.itemData.quantity = Utilities.sanitizeNumber(itemQuantity);

			}
		}

		if (!(await this._confirmMoneyInItem(sourceActor, dropData.itemData.item, "Drop", targetActor))) return;

		Utilities.setItemQuantity(dropData.itemData.item, dropData.itemData.quantity);

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.ITEM.PRE_DROP, dropData.source, dropData.target, dropData.position, dropData.itemData);
		if (hookResult === false) return;

		return ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.DROP_ITEMS, {
			userId: game.user.id,
			sceneId: canvas?.scene?.id ?? "",
			sourceUuid: Utilities.getUuid(dropData.source),
			targetUuid: Utilities.getUuid(dropData.target),
			position: dropData.position,
			elevation: dropData.elevation,
			level: dropData.level,
			itemData: dropData.itemData
		});

	}

	static async _giveItem(dropData, options = {}) {

		const sourceActor = Utilities.getActor(dropData.source);
		const targetActor = Utilities.getActor(dropData.target);
		if (sourceActor === targetActor) return;

		const sourceUuid = Utilities.getUuid(sourceActor);
		const targetUuid = Utilities.getUuid(targetActor);

		const validItem = await PileUtilities.checkItemType(dropData.target, dropData.itemData.item);
		if (!validItem) return;
		dropData.itemData.item = validItem;

		const actorOwners = Object.entries(targetActor.ownership)
			.filter(entry => {
				return entry[0] !== "default" && entry[1] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
			})
			.map(entry => game.users.get(entry[0]))
			.sort(user => user.isGM ? 1 : -1);

		let user = actorOwners?.[0];

		if (user && !user?.active) {
			user = Helpers.getActiveGMs()?.[0];
		}

		if (user && !user?.active && !game.user.isGM) {
			return TJSDialog.prompt({
				title: game.i18n.localize("ITEM-PILES.Dialogs.GiveItemUserNotActive.Title"), content: {
					class: CustomDialog, props: {
						content: game.i18n.format("ITEM-PILES.Dialogs.GiveItemUserNotActive.Content", {
							actor_name: targetActor.name, user_name: user.name
						})
					}
				}
			});
		}

		const item = new Item.implementation(dropData.itemData.item);

		if (!sourceActor && game.user.isGM) {
			Helpers.custom_notify(game.i18n.format("ITEM-PILES.Notifications.ItemAdded", {
				target_actor_name: targetActor.name, item_name: item.name
			}));
			return PrivateAPI._addItems(targetUuid, [dropData.itemData.item], game.user.id)
		}

		const gms = Helpers.getActiveGMs().map(user => user.id);

		if (user?.active || gms.length || game.user.isGM) {

			if (PileUtilities.canItemStack(dropData.itemData.item)) {
				let itemQuantity = Utilities.getItemQuantity(item);
				if ((!itemQuantity || itemQuantity <= 0)) {
					Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Errors.ItemNoQuantity"), true);
					return;
				}
				if (!options?.skipQuantityDialog) {
					dropData.itemData.quantity = await DropItemDialog.show(item, targetActor, {
						localizationTitle: "GiveItem"
					});
					if (!dropData.itemData.quantity) return;
				} else if (!dropData.itemData.quantity) {
					dropData.itemData.quantity = 1;
				}
			} else {
				dropData.itemData.quantity = 1;
			}

			Utilities.setItemQuantity(dropData.itemData.item, dropData.itemData.quantity);
			foundry.utils.setProperty(dropData.itemData, "quantity", dropData.itemData.quantity);

			if (!(await this._confirmMoneyInItem(sourceActor, dropData.itemData.item, "Give", targetActor))) return;

			if (Hooks.call(CONSTANTS.HOOKS.ITEM.PRE_GIVE, sourceActor, targetActor, dropData.itemData, user.id) === false) {
				return;
			}

			if ((!user || !user?.active || user === game.user) && sourceActor.isOwner && targetActor.isOwner) {
				if (sourceActor) {
					Helpers.custom_notify(game.i18n.format("ITEM-PILES.Notifications.ItemTransferred", {
						source_actor_name: sourceActor.name, target_actor_name: targetActor.name, item_name: item.name
					}));
					Hooks.callAll(CONSTANTS.HOOKS.ITEM.GIVE, sourceActor, targetActor, dropData.itemData, game.user.id, game.user.id, dropData?.secret);
					return PrivateAPI._transferItems(sourceUuid, targetUuid, [dropData.itemData], game.user.id)
				}
			}

			return ItemPileSocket.executeForUsers(ItemPileSocket.HANDLERS.GIVE_ITEMS, [user ? user.id : gms[0]], {
				userId: game.user.id, sourceUuid, targetUuid, itemData: dropData.itemData, secret: dropData?.secret
			});
		}
	}

	static async _giveItems({ userId, sourceUuid, targetUuid, itemData } = {}) {

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const item = new Item.implementation(itemData.item);

		const accepted = await TJSDialog.confirm({
			title: "Item Piles - " + game.i18n.localize("ITEM-PILES.Dialogs.ReceiveItem.Title"), content: {
				class: ReceiveItemsShell, props: {
					sourceActor, targetActor, quantity: itemData.quantity, item
				}
			}
		});

		if (accepted) {
			await PrivateAPI._addItems(targetUuid, [itemData], game.user.id);
		}

		return ItemPileSocket.executeForUsers(ItemPileSocket.HANDLERS.GIVE_ITEMS_RESPONSE, [userId], {
			userId: game.user.id, accepted, sourceUuid, targetUuid, itemData
		});

	}

	static async _giveItemsResponse({ userId, accepted, sourceUuid, targetUuid, itemData, secret } = {}) {
		const user = game.users.get(userId);
		if (accepted) {
			await ItemPileSocket.callHook(CONSTANTS.HOOKS.ITEM.GIVE, sourceUuid, targetUuid, itemData, game.user.id, userId, secret)
			await PrivateAPI._removeItems(sourceUuid, [itemData], game.user.id);
			return Helpers.custom_notify(game.i18n.format("ITEM-PILES.Notifications.GiveItemAccepted", { user_name: user.name }));
		}
		return Helpers.custom_warning(game.i18n.format("ITEM-PILES.Warnings.GiveItemDeclined", { user_name: user.name }), true);
	}
}
