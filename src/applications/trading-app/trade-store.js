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
		const refusals = (currencies, receiver, receiverItems) => {
			if (!receiver) return {};
			const excludeHolders = receiverItems.map(entry => entry.id).filter(Boolean);
			return Object.fromEntries(currencies
				.filter(entry => !PileUtilities.canReceiveCurrency(receiver, entry.path, { allowCreate, excludeHolders }))
				.map(entry => [entry.path, game.i18n.format("ITEM-PILES.Errors.NothingToHold", {
					actor: receiver.name, currency: game.i18n.localize(entry.name)
				})]));
		};
		return {
			left: refusals(get(this.leftTraderCurrencies), this.rightTraderActor, get(this.rightTraderItems)),
			right: refusals(get(this.rightTraderCurrencies), this.leftTraderActor, get(this.leftTraderItems))
		};
	}

	hasRefusals() {
		const { left, right } = this.getRefusals();
		return !foundry.utils.isEmpty(left) || !foundry.utils.isEmpty(right);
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
				// The receiver's copy of what a holder takes with it, for when the holder has already left this actor.
				...(holder ? { contents: PileUtilities.getStoredItemsData(this.leftTraderActor, newItem._id ?? newItem.id) } : {})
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
