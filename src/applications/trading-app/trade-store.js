import { get, writable } from 'svelte/store';
import * as Utilities from "../../helpers/utilities.js";
import * as PileUtilities from "../../helpers/pile-utilities.js";
import * as Helpers from "../../helpers/helpers.js";

/**
 * How many of an item currency `actor` can offer: their own stack and stacks stored in holders outside the items in
 * `offeredItemIds`.
 */
export function countOfferableItemCurrency(actor, offeredItemIds, itemData) {
	if (!actor || !itemData) return 0;
	const currency = PileUtilities.getActorCurrencies(actor, {
		getAll: true, includeHolders: true, excludeHolders: offeredItemIds
	}).find(currency => currency.type === "item" && Utilities.findSimilarItem([currency.data.item], itemData));
	return currency?.quantity ?? 0;
}

// The money an offered item has, as [position in the owner's currency list, amount] pairs, so both traders' clients
// compare it the same way in any language.
function readHeldMoney(item, actor) {
	const currencies = PileUtilities.getCurrencyList(actor);
	return PileUtilities.getMoneyHeldByItem(item, actor)
		.map(entry => [currencies.findIndex(currency => currency.name === entry.name), entry.quantity]);
}

// What is stored in a holder, at any depth, as sorted [id, quantity] pairs.
function readContentsSignature(contents) {
	return JSON.stringify(contents
		.map(data => [data._id, Utilities.getItemQuantity(data)])
		.sort(([a], [b]) => a.localeCompare(b)));
}

// What an offer entry records about the trader's item: the money on it and, for a holder, the receiver's copy of what
// it takes with it, for when the holder has already left the trader.
function recordOfferedItem(item, actor, holder) {
	return {
		heldMoneyRecord: readHeldMoney(item, actor),
		...(holder ? { contents: PileUtilities.getStoredItemsData(actor, item.id) } : {})
	};
}

export default class TradeStore {

	constructor(instigator, leftTrader, rightTrader, publicTradeId, privateTradeId = false, isPrivate = false) {

		this.instigator = instigator;
		this.publicTradeId = publicTradeId;
		this.privateTradeId = privateTradeId;
		this.isPrivate = isPrivate;

		this.leftTraderUser = leftTrader.user;
		this.leftTraderActor = leftTrader.actor;
		this.leftTraderItems = writable(leftTrader.items ?? []);
		this.leftTraderCurrencies = writable(leftTrader.currencies ?? []);
		this.leftTraderItemCurrencies = writable(leftTrader.itemCurrencies ?? []);
		this.leftTraderAccepted = writable(leftTrader.accepted ?? false);

		this.rightTraderUser = rightTrader.user;
		this.rightTraderActor = rightTrader.actor;
		this.rightTraderItems = writable(rightTrader.items ?? []);
		this.rightTraderCurrencies = writable(rightTrader.currencies ?? []);
		this.rightTraderItemCurrencies = writable(rightTrader.itemCurrencies ?? []);
		this.rightTraderAccepted = writable(rightTrader?.accepted ?? false);

	}

	get isUserParticipant() {
		return game.user === this.leftTraderUser || game.user === this.rightTraderUser;
	}

	get tradeIsAccepted() {
		return get(this.leftTraderAccepted) && get(this.rightTraderAccepted);
	}

	// A trade with a GM may create holders on either side for the money it moves.
	get allowsHolderCreation() {
		return !!(this.leftTraderUser?.isGM || this.rightTraderUser?.isGM);
	}

	// GMs are unbound: their offers are never capped by what their character has.
	get leftTraderIsGM() {
		return !!this.leftTraderUser?.isGM;
	}

	static import(tradeData) {

		const leftTrader = {
			user: game.users.get(tradeData.leftTraderData.user),
			actor: foundry.utils.fromUuidSync(tradeData.leftTraderData.actor),
			items: tradeData.leftTraderData.items,
			currencies: tradeData.leftTraderData.currencies,
			itemCurrencies: tradeData.leftTraderData.itemCurrencies,
			accepted: tradeData.leftTraderData.accepted
		};

		const rightTrader = {
			user: game.users.get(tradeData.rightTraderData.user),
			actor: foundry.utils.fromUuidSync(tradeData.rightTraderData.actor),
			items: tradeData.rightTraderData.items,
			currencies: tradeData.rightTraderData.currencies,
			itemCurrencies: tradeData.rightTraderData.itemCurrencies,
			accepted: tradeData.rightTraderData.accepted
		};

		return new this(tradeData.instigator, leftTrader, rightTrader, tradeData.publicTradeId);
	}

	export() {
		return {
			instigator: this.instigator,
			publicTradeId: this.publicTradeId,
			leftTraderData: {
				user: this.leftTraderUser.id,
				actor: Utilities.getUuid(this.leftTraderActor),
				items: get(this.leftTraderItems),
				currencies: get(this.leftTraderCurrencies),
				itemCurrencies: get(this.leftTraderItemCurrencies),
				accepted: get(this.leftTraderAccepted)
			},
			rightTraderData: {
				user: this.rightTraderUser.id,
				actor: Utilities.getUuid(this.rightTraderActor),
				items: get(this.rightTraderItems),
				currencies: get(this.rightTraderCurrencies),
				itemCurrencies: get(this.rightTraderItemCurrencies),
				accepted: get(this.rightTraderAccepted)
			}
		}
	}

	getTradeData() {
		return {
			sourceActor: this.leftTraderActor,
			targetActor: this.rightTraderActor,
			giverIsGM: this.leftTraderIsGM,
			allowCreate: this.allowsHolderCreation,
			user: this.leftTraderUser,
			remove: {
				items: get(this.leftTraderItems).concat(get(this.leftTraderItemCurrencies)),
				attributes: get(this.leftTraderCurrencies)
			}, add: {
				items: get(this.rightTraderItems).concat(get(this.rightTraderItemCurrencies)),
				attributes: get(this.rightTraderCurrencies)
			}
		};
	}

	getExistingCurrencies() {
		return [...get(this.leftTraderCurrencies), ...get(this.leftTraderItemCurrencies)]
	}

	getOfferedItemIds() {
		return get(this.leftTraderItems).map(entry => entry.id).filter(Boolean);
	}

	// The trader's attribute currencies that can be offered: money on items in their offer is left out.
	getOfferableCurrencies({ getAll = true } = {}) {
		return PileUtilities.getActorCurrencies(this.leftTraderActor, {
			getAll, includeHolders: true, excludeHolders: this.getOfferedItemIds()
		}).filter(currency => currency.type === "attribute");
	}

	getOfferableItemCurrencyQuantity(itemData) {
		return countOfferableItemCurrency(this.leftTraderActor, this.getOfferedItemIds(), itemData);
	}

	// Caps each offered currency and coin item at what the trader can still offer. Returns whether an amount was
	// lowered.
	limitOfferedCurrencies() {
		const offerable = this.getOfferableCurrencies();
		let lowered = false;
		const limit = (store, getMaxQuantity) => {
			let changed = false;
			const entries = get(store).map(entry => {
				const maxQuantity = getMaxQuantity(entry);
				if (entry.maxQuantity !== maxQuantity) changed = true;
				if (entry.quantity <= maxQuantity) return { ...entry, maxQuantity };
				lowered = true;
				return { ...entry, quantity: maxQuantity, newQuantity: maxQuantity, maxQuantity };
			}).filter(entry => entry.quantity > 0);
			if (changed) store.set(entries);
		};
		limit(this.leftTraderCurrencies, entry => offerable.find(currency => currency.path === entry.path)?.quantity ?? 0);
		limit(this.leftTraderItemCurrencies, entry => this.getOfferableItemCurrencyQuantity(entry.data));
		return lowered;
	}

	// Offered currencies a trader has nothing to hold, as messages keyed by currency path, for each side's offer.
	// Items in the receiving trader's own offer never receive.
	getRefusals() {
		const allowCreate = this.allowsHolderCreation;
		const refusals = (currencies, receiver, receiverItems, user) => {
			if (!receiver) return {};
			const excludeHolders = receiverItems.map(entry => entry.id).filter(Boolean);
			return Object.fromEntries(currencies
				.filter(entry => !PileUtilities.canReceiveCurrency(receiver, entry.path, { allowCreate, excludeHolders, user }))
				.map(entry => [entry.path, game.i18n.format("ITEM-PILES.Errors.NothingToHold", {
					...PileUtilities.getNothingToHoldData(receiver, entry.path), currency: game.i18n.localize(entry.name)
				})]));
		};
		return {
			left: refusals(get(this.leftTraderCurrencies), this.rightTraderActor, get(this.rightTraderItems), this.rightTraderUser),
			right: refusals(get(this.rightTraderCurrencies), this.leftTraderActor, get(this.leftTraderItems), this.leftTraderUser)
		};
	}

	hasRefusals() {
		const { left, right } = this.getRefusals();
		return !foundry.utils.isEmpty(left) || !foundry.utils.isEmpty(right);
	}

	// Whether both offers can still be completed: every offered item is still on its trader with the money and, for a
	// holder, the contents it had when it was offered, each player's trader still has what they offer outside their
	// offered items, and each trader can hold the money offered to them. GMs are unbound, so their amounts are left
	// unchecked.
	offersStillValid() {
		const sides = [
			[this.leftTraderActor, this.leftTraderIsGM, this.leftTraderItems, this.leftTraderCurrencies, this.leftTraderItemCurrencies],
			[this.rightTraderActor, !!this.rightTraderUser?.isGM, this.rightTraderItems, this.rightTraderCurrencies, this.rightTraderItemCurrencies]
		];
		const valid = sides.every(([actor, isGM, itemsStore, currenciesStore, itemCurrenciesStore]) => {
			if (!actor) return true;
			const items = get(itemsStore);
			const unchanged = items.every(entry => {
				if (!entry.heldMoneyRecord) return true;
				const item = actor.items.get(entry.id);
				if (!item) return false;
				if (JSON.stringify(readHeldMoney(item, actor)) !== JSON.stringify(entry.heldMoneyRecord)) return false;
				return !entry.holder || readContentsSignature(PileUtilities.getStoredItemsData(actor, item.id))
					=== readContentsSignature(entry.contents ?? []);
			});
			if (!unchanged) return false;
			if (isGM) return true;
			const offeredItemIds = items.map(entry => entry.id).filter(Boolean);
			const available = PileUtilities.getActorCurrencies(actor, { getAll: true, includeHolders: true, excludeHolders: offeredItemIds });
			return get(currenciesStore).every(entry => entry.quantity <= (available.find(currency => currency.path === entry.path)?.quantity ?? 0))
				&& get(itemCurrenciesStore).every(entry => entry.quantity <= countOfferableItemCurrency(actor, offeredItemIds, entry.data))
				&& items.every(entry => {
					const item = actor.items.get(entry.id);
					return !item || entry.quantity <= Utilities.getItemQuantity(item);
				});
		});
		return valid && !this.hasRefusals();
	}

	// Reads the trader's offer from their actor again: offered items they no longer have leave the offer, the others are
	// recorded again, and on a player's side item quantities and offered money are capped at what the actor has.
	// Withdraws the trader's acceptance.
	refreshOffer() {
		const actor = this.leftTraderActor;
		const capped = !this.leftTraderIsGM;
		const items = get(this.leftTraderItems)
			.filter(entry => !entry.heldMoneyRecord || actor.items.has(entry.id))
			.map(entry => {
				const item = actor.items.get(entry.id);
				if (!item) return { ...entry };
				const refreshed = { ...entry, data: item.toObject(), ...recordOfferedItem(item, actor, entry.holder) };
				if (capped || entry.holder) {
					const quantity = Utilities.getItemQuantity(item);
					refreshed.maxQuantity = quantity;
					if (entry.holder || refreshed.quantity > quantity) {
						refreshed.quantity = quantity;
						refreshed.newQuantity = quantity;
					}
				}
				return refreshed;
			})
			.filter(entry => entry.quantity > 0);
		this.leftTraderItems.set(items);
		if (capped) this.limitOfferedCurrencies();
		this.leftTraderAccepted.set(false);
	}

	async toggleAccepted() {
		const accepted = !get(this.leftTraderAccepted);
		if (accepted && this.hasRefusals()) return;
		this.leftTraderAccepted.set(accepted);
	}

	updateItems(userId, inItems) {
		if (userId === game.user.id) return;
		this.leftTraderAccepted.set(false);
		this.rightTraderAccepted.set(false);
		if (userId === this.leftTraderUser.id) {
			this.leftTraderItems.set(inItems)
		}
		if (userId === this.rightTraderUser.id) {
			this.rightTraderItems.set(inItems)
		}
	}

	updateItemCurrencies(userId, itemCurrencies) {
		if (userId === game.user.id) return;
		this.leftTraderAccepted.set(false);
		this.rightTraderAccepted.set(false);
		if (userId === this.leftTraderUser.id) {
			this.leftTraderItemCurrencies.set(itemCurrencies)
		}
		if (userId === this.rightTraderUser.id) {
			this.rightTraderItemCurrencies.set(itemCurrencies)
		}
	}

	updateCurrencies(userId, inCurrencies) {
		if (userId === game.user.id) return;
		this.leftTraderAccepted.set(false);
		this.rightTraderAccepted.set(false);
		if (userId === this.leftTraderUser.id) {
			this.leftTraderCurrencies.set(inCurrencies)
		}
		if (userId === this.rightTraderUser.id) {
			this.rightTraderCurrencies.set(inCurrencies)
		}
	}

	updateAcceptedState(userId, state) {
		if (userId === game.user.id) return;
		if (userId === this.leftTraderUser.id) {
			this.leftTraderAccepted.set(state);
		}
		if (userId === this.rightTraderUser.id) {
			this.rightTraderAccepted.set(state);
		}
	}

	addItem(newItem, { uuid = false, quantity = false, currency = false } = {}) {

		const items = !currency
			? get(this.leftTraderItems)
			: get(this.leftTraderItemCurrencies);

		const item = Utilities.findSimilarItem(items, newItem)

		// A holder's money belongs to the whole item, so it is only ever offered at its full quantity.
		const holder = !currency && PileUtilities.isCurrencyHolder(newItem);
		let maxQuantity = Utilities.getItemQuantity(newItem);
		if (this.leftTraderIsGM && !holder) maxQuantity = Infinity;
		else if (currency) maxQuantity = this.getOfferableItemCurrencyQuantity(newItem);
		if (holder && quantity) quantity = maxQuantity;
		if (currency && quantity > maxQuantity && this.getOfferedItemIds().length) {
			Helpers.custom_warning(game.i18n.format("ITEM-PILES.Trade.OfferLowered", {
				actor_name: this.leftTraderActor.name,
				item_name: new Intl.ListFormat(game.i18n.lang, { type: "conjunction" })
					.format(get(this.leftTraderItems).map(entry => entry.name))
			}), true);
		}
		if (quantity) quantity = Math.min(quantity, maxQuantity);

		if (item && PileUtilities.canItemStack(item)) {
			if (item.quantity >= maxQuantity) return;
			if (quantity) {
				item.quantity = Math.min(quantity ? quantity : item.quantity + 1, maxQuantity);
				item.newQuantity = item.quantity;
				item.maxQuantity = maxQuantity;
			} else {
				items.splice(items.indexOf(item), 1);
			}
		} else if (!item && quantity) {
			const ownItem = !currency ? this.leftTraderActor.items.get(newItem._id ?? newItem.id) : null;
			items.push({
				id: newItem._id ?? newItem.id,
				uuid: uuid,
				name: newItem.name,
				img: newItem?.img ?? "",
				type: newItem?.type,
				currency: currency,
				holder,
				quantity: quantity ? quantity : 1,
				newQuantity: quantity ? quantity : 1,
				maxQuantity: maxQuantity,
				data: newItem instanceof Item ? newItem.toObject() : newItem,
				heldMoneyRecord: null,
				...(holder ? { contents: [] } : {}),
				...(ownItem ? recordOfferedItem(ownItem, this.leftTraderActor, holder) : {})
			})
		}

		if (!currency) {
			this.leftTraderItems.set(items);
			if (!this.leftTraderIsGM && this.limitOfferedCurrencies()) {
				Helpers.custom_warning(game.i18n.format("ITEM-PILES.Trade.OfferLowered", {
					actor_name: this.leftTraderActor.name, item_name: newItem.name
				}), true);
			}
		} else {
			this.leftTraderItemCurrencies.set(items);
		}

	}

	addAttribute(newCurrency) {

		const currencies = get(this.leftTraderCurrencies);

		const existingCurrency = currencies.find(currency => currency.path === newCurrency.path);

		if (existingCurrency) {
			existingCurrency.quantity = newCurrency.quantity;
			existingCurrency.newQuantity = newCurrency.quantity;
		} else {
			currencies.push(newCurrency);
		}

		currencies.sort((a, b) => a.index - b.index);

		this.leftTraderCurrencies.set(currencies);

	}

	removeEntry(entry) {

		if (entry.id) {

			if (!entry.currency) {

				const items = get(this.leftTraderItems)
					.filter(item => item.id !== entry.id);

				this.leftTraderItems.set(items);
				if (!this.leftTraderIsGM) this.limitOfferedCurrencies();

			} else {

				const items = get(this.leftTraderItemCurrencies)
					.filter(item => item.id !== entry.id);

				this.leftTraderItemCurrencies.set(items);

			}

		} else {

			const items = get(this.leftTraderCurrencies)
				.filter(currency => currency.path !== entry.path);

			this.leftTraderCurrencies.set(items);

		}

	}

}
