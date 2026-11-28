import CONSTANTS from "../constants/constants.js";
import * as Utilities from "./utilities.js"
import * as PileUtilities from "./pile-utilities.js"
import * as Helpers from "./helpers.js";

export function getActivePlayers(onlyActive = false) {
	return Array.from(game.users).filter(u => (u.active || !onlyActive) && u.character);
}

/**
 * Gets the players that can interact with this item pile
 *
 * @param {Actor|TokenDocument|String} target
 * @returns {Array<User>}
 */
export function getPlayersForItemPile(target) {
	const targetActor = Utilities.getActor(target);
	if (!PileUtilities.isValidItemPile(targetActor)) return [];
	const pileData = PileUtilities.getActorFlagData(targetActor);
	return getActivePlayers(pileData.activePlayers);
}

/**
 * Gets the characters for each player
 *
 * @param {Actor|TokenDocument|String} target
 * @returns {Array<User>}
 */
export function getCharactersForItemPile(target) {
	return getPlayersForItemPile(target).map(player => Utilities.getUserCharacter(player));
}

/**
 * Whether a pile can be split between its players' characters, `instigator` being the actor splitting it.
 */
export function canItemPileBeSplit(target, { instigator = null } = {}) {
	return getSplitState(target, { instigator }).canSplit;
}

/**
 * Whether a pile can be split, and the currencies that are left out because a character has nothing to hold them.
 */
export function getSplitState(target, { instigator = null } = {}) {
	const actor = Utilities.getActor(target);
	const shareData = getItemPileSharingData(actor);
	const targets = getCharactersForItemPile(actor).filter(Boolean);
	if (!targets.length) return { canSplit: false, refused: [] };
	const instigatorUuid = instigator ? Utilities.getUuid(Utilities.getActor(instigator)) : null;
	const splitter = targets.find(character => Utilities.getUuid(character) === instigatorUuid) ?? null;
	const plan = getSplitPlan(actor, targets, { splitter, shareData });
	const options = { shareData, floor: true, players: targets.length };
	const everyoneGets = (share) => targets.every(share);
	const canSplit = plan.items.some(item => everyoneGets(character => getItemSharesLeftForActor(actor, item, character, options)))
		|| plan.itemCurrencies.some(currency => !currency.secondary
			&& everyoneGets(character => getItemSharesLeftForActor(actor, currency.item, character, options)))
		|| plan.currencies.some(currency => !currency.secondary && everyoneGets(character => currency.shares.get(character) > 0))
		|| (!!plan.keeper && plan.splitHolders.length > 0);
	return { canSplit, refused: plan.refused };
}

export function formatNames(names) {
	return new Intl.ListFormat(game.i18n.lang, { type: "conjunction" }).format(names);
}

/**
 * The Split button's tooltip, naming the characters with nothing to hold a currency when the pile can't be split.
 */
export function getSplitTooltip(state) {
	if (state.canSplit) return "";
	return state.refused.map(entry => game.i18n.format("ITEM-PILES.Inspect.SplitNothingToHold", {
		currency: entry.name, names: formatNames(entry.names)
	})).join("<br>");
}

/**
 * How a pile's contents are split between `targets` (actors). `splitter` is the instigator when it is one of the
 * targets; it keeps the split holders when item sharing is on.
 *
 * @returns {{
 *   keeper: Actor|null,
 *   refused: Array<{ path: string, name: string, names: Array<string> }>,
 *   splitHolders: Array<{ item: Item, holderType: object }>,
 *   keptIds: Set<string>,
 *   items: Array<Item>,
 *   itemCurrencies: Array<object>,
 *   currencies: Array<{ path: string, name: string, secondary: boolean, holderOnly: boolean, own: number, held: Array<{ item: Item, holderType: object }>, total: number, shares: Map<Actor, number>, remainder: number }>
 * }}
 */
export function getSplitPlan(pile, targets, { splitter = null, shareData = null } = {}) {
	const actor = Utilities.getActor(pile);
	const pileData = PileUtilities.getActorFlagData(actor);
	const decimals = PileUtilities.getCurrencyDecimals();
	const round = (value) => Helpers.roundToDecimals(value, decimals);
	const splitsCurrencies = !!(pileData.shareCurrenciesEnabled || pileData.splitAllEnabled);
	const keeper = splitter && pileData.shareItemsEnabled && targets.includes(splitter) ? splitter : null;
	const receivers = targets.filter(target => target !== keeper);
	const holders = PileUtilities.getCurrencyHolders(actor);
	const ownCurrencies = splitsCurrencies ? PileUtilities.getActorCurrencies(actor, { getAll: true }) : [];
	const attributeCurrencies = ownCurrencies.filter(currency => currency.type === "attribute");
	const amountOn = ({ item, holderType }, path) => PileUtilities.getHolderAmount(item, holderType, path, actor);

	const refused = [];
	const untouched = [];
	for (const currency of attributeCurrencies) {
		const own = PileUtilities.isHolderOnlyCurrency(actor, currency.path) ? 0 : currency.quantity;
		const carriers = holders.filter(holder => amountOn(holder, currency.path) > 0);
		if (!own && !carriers.length) continue;
		const names = receivers
			.filter(target => !PileUtilities.canReceiveCurrency(target, currency.path, { allowCreate: false }))
			.map(target => target.name);
		if (!names.length) continue;
		refused.push({ path: currency.path, name: game.i18n.localize(currency.name), names });
		untouched.push(...carriers.map(({ item }) => item.id));
	}
	const refusedPaths = new Set(refused.map(entry => entry.path));
	// The items storing an untouched holder stay with it, so the holder keeps its container.
	const untouchedIds = new Set([
		...PileUtilities.getItemContents(actor, untouched),
		...PileUtilities.getItemContainers(actor, untouched)
	]);
	const splitPaths = attributeCurrencies.map(currency => currency.path).filter(path => !refusedPaths.has(path));
	const splitHolders = holders.filter(holder => {
		return !untouchedIds.has(holder.item.id) && splitPaths.some(path => amountOn(holder, path) > 0);
	});
	const splitIds = new Set(Array.from(PileUtilities.getItemContents(actor, splitHolders.map(({ item }) => item.id)))
		.filter(id => !untouchedIds.has(id)));

	const currencies = [];
	for (const currency of attributeCurrencies) {
		if (refusedPaths.has(currency.path)) continue;
		const holderOnly = PileUtilities.isHolderOnlyCurrency(actor, currency.path);
		const own = holderOnly ? 0 : currency.quantity;
		const held = splitHolders.filter(holder => amountOn(holder, currency.path) > 0);
		const total = round(held.reduce((sum, holder) => sum + amountOn(holder, currency.path), own));
		if (total <= 0) continue;
		// Shares taken before by actors outside the split can add up to more than is left; later targets get less.
		let left = total;
		const shares = new Map(targets.map(target => {
			const share = Math.min(Math.floor(left), getAttributeSharesLeftForActor(actor, currency.path, target, {
				total, players: targets.length, shareData, floor: true
			}));
			left = round(left - share);
			return [target, share];
		}));
		const remainder = left;
		currencies.push({ path: currency.path, name: currency.name, secondary: !!currency.secondary, holderOnly, own, held, total, shares, remainder });
	}

	return {
		keeper,
		refused,
		splitHolders,
		keptIds: keeper ? splitIds : new Set(),
		// A holder can't be shared per unit without copying its money onto each share, so it goes whole to a sole target.
		items: pileData.shareItemsEnabled
			? PileUtilities.getActorItems(actor).filter(item => !untouchedIds.has(item.id) && !splitIds.has(item.id)
				&& (targets.length === 1 || !PileUtilities.isCurrencyHolder(item)))
			: [],
		itemCurrencies: ownCurrencies.filter(currency => currency.type === "item" && currency.item && currency.quantity > 0),
		currencies
	};
}

/**
 * Retrieves an item pile's sharing data
 *
 * @param {Actor|TokenDocument|String} target
 * @returns {Object}
 */
export function getItemPileSharingData(target) {
	const targetActor = Utilities.getActor(target);
	return foundry.utils.duplicate(foundry.utils.getProperty(targetActor, CONSTANTS.FLAGS.SHARING) ?? {});
}

/**
 * Updates an item pile's sharing data
 *
 * @param {Actor|TokenDocument|String} target
 * @param {Object} incomingSharingData
 * @returns {Promise}
 */
export function updateItemPileSharingData(target, incomingSharingData) {
	const targetActor = Utilities.getActor(target);
	const currentSharingData = getItemPileSharingData(targetActor);
	const newSharingData = foundry.utils.mergeObject(currentSharingData, incomingSharingData);
	return targetActor.update({
		[CONSTANTS.FLAGS.SHARING]: newSharingData
	});
}

/**
 * Clears an item pile's sharing data
 *
 * @param {Actor|TokenDocument|foundry.abstract.Document|String} target
 * @returns {Promise}
 */
export function clearItemPileSharingData(target) {
	const targetActor = Utilities.getActor(target);
	return targetActor.update({
		[CONSTANTS.FLAGS.SHARING]: null
	});
}

/**
 * Merges and resolves existing sharing data on a given item pile
 *
 * @param {String} sourceUuid
 * @param {String} targetUuid
 * @param {Array<Object>} [items]
 * @param {Array<Object>} [attributes]
 */
export async function setItemPileSharingData(sourceUuid, targetUuid, { items = [], attributes = [] } = {}) {

	const sourceActor = Utilities.getActor(sourceUuid);
	const targetActor = Utilities.getActor(targetUuid);

	const sourceIsItemPile = PileUtilities.isValidItemPile(sourceActor);
	const targetIsItemPile = PileUtilities.isValidItemPile(targetActor);

	// If both the source and target are item piles, we want to ignore this execution
	if (sourceIsItemPile && targetIsItemPile) return;

	if (items.length) {
		items = items.map(itemData => {
			Utilities.setItemQuantity(itemData.item, Math.abs(itemData.quantity));
			return itemData.item;
		})
	}

	if (!Array.isArray(attributes) && typeof attributes === "object") {
		attributes = Object.entries(attributes).map(entry => {
			return {
				path: entry[0],
				quantity: Math.abs(entry[1])
			}
		})
	}

	if (sourceIsItemPile) {

		if (PileUtilities.isItemPileEmpty(sourceActor)) {
			return clearItemPileSharingData(sourceActor);
		}

		const sharingData = addToItemPileSharingData(sourceActor, targetActor.uuid, { items, attributes });
		return updateItemPileSharingData(sourceActor, sharingData);

	}

	const sharingData = removeFromItemPileSharingData(targetActor, sourceActor.uuid, { items, attributes });
	return updateItemPileSharingData(targetActor, sharingData);

}

export function addToItemPileSharingData(itemPile, actorUuid, {
	sharingData = false,
	items = [],
	attributes = []
} = {}) {

	const pileData = PileUtilities.getActorFlagData(itemPile);

	const pileCurrencies = PileUtilities.getActorCurrencies(itemPile, { getAll: true });

	const filteredItems = items.filter(item => !pileCurrencies.some(currency => currency.id === item.id));
	const currencies = items.filter(item => pileCurrencies.some(currency => currency.id === item.id));

	let pileSharingData = {};
	if (!sharingData && ((pileData.shareItemsEnabled && filteredItems.length) || (pileData.shareCurrenciesEnabled && (attributes.length || currencies.length)))) {
		pileSharingData = getItemPileSharingData(itemPile);
	}

	if ((pileData.shareItemsEnabled && filteredItems.length) || (pileData.shareCurrenciesEnabled && currencies.length)) {

		if (!pileSharingData.items) {
			pileSharingData.items = [];
		}

		for (const item of filteredItems.concat(currencies)) {

			let existingItem = Utilities.findSimilarItem(pileSharingData.items, item);

			if (!existingItem) {
				let itemIndex = pileSharingData.items.push(Utilities.setSimilarityProperties({
					actors: [{ uuid: actorUuid, quantity: 0 }]
				}, item))
				existingItem = pileSharingData.items[itemIndex - 1];
			} else if (!existingItem.actors) {
				existingItem.actors = [];
				existingItem._id = item.id;
			}

			let actorData = existingItem.actors.find(data => data.uuid === actorUuid);

			const itemQuantity = Utilities.getItemQuantity(item);
			if (!actorData) {
				if (itemQuantity > 0) {
					existingItem.actors.push({ uuid: actorUuid, quantity: itemQuantity })
				}
			} else {
				actorData.quantity += itemQuantity;
				if (actorData.quantity <= 0) {
					existingItem.actors.splice(existingItem.actors.indexOf(actorData), 1);
				}
				if (existingItem.actors.length === 0) {
					pileSharingData.items.splice(pileSharingData.items.indexOf(existingItem), 1)
				}
			}

		}

	}

	if (pileData.shareCurrenciesEnabled && attributes.length) {

		if (!pileSharingData.attributes) {
			pileSharingData.attributes = [];
		}

		for (const attribute of attributes) {

			let existingCurrency = pileSharingData.attributes.find(sharingCurrency => sharingCurrency.path === attribute.path);

			if (!existingCurrency) {
				let itemIndex = pileSharingData.attributes.push({
					path: attribute.path,
					actors: [{ uuid: actorUuid, quantity: 0 }]
				})
				existingCurrency = pileSharingData.attributes[itemIndex - 1];
			} else {
				if (!existingCurrency.actors) {
					existingCurrency.actors = [];
				}
			}

			let actorData = existingCurrency.actors.find(data => data.uuid === actorUuid);

			if (!actorData) {
				if (attribute.quantity > 0) {
					existingCurrency.actors.push({ uuid: actorUuid, quantity: attribute.quantity })
				}
			} else {
				actorData.quantity += attribute.quantity;
				if (actorData.quantity <= 0) {
					existingCurrency.actors.splice(existingCurrency.actors.indexOf(actorData), 1);
				}
				if (existingCurrency.actors.length === 0) {
					pileSharingData.attributes.splice(pileSharingData.attributes.indexOf(existingCurrency), 1)
				}
			}
		}
	}


	return pileSharingData;

}

export function removeFromItemPileSharingData(itemPile, actorUuid, { items = [], attributes = [] } = {}) {

	const negatedItems = items.map(item => {
		const clone = foundry.utils.deepClone(item);
		Utilities.setItemQuantity(clone, Utilities.getItemQuantity(item) * -1);
		return clone;
	});

	const negatedAttributes = attributes.map(attribute => ({
		...attribute,
		quantity: attribute.quantity * -1
	}));

	return addToItemPileSharingData(itemPile, actorUuid, { items: negatedItems, attributes: negatedAttributes });

}

export function getItemSharesLeftForActor(pile, item, recipient, {
	currentQuantity = null,
	floor = null,
	players = null,
	shareData = null
} = {}) {

	if (typeof item === "string") {
		item = pile.items.get(item);
	}
	let previouslyTaken = 0;
	let recipientUuid = Utilities.getUuid(recipient);
	currentQuantity = currentQuantity ?? Math.abs(Utilities.getItemQuantity(item));
	let totalShares = currentQuantity;

	shareData = shareData ?? getItemPileSharingData(pile);
	if (shareData?.items?.length) {
		const foundItem = Utilities.findSimilarItem(shareData.items, item);
		if (foundItem) {
			totalShares = foundItem.actors.reduce((acc, actor) => acc + actor.quantity, currentQuantity);
			const quantityTakenBefore = foundItem.actors.find(actor => actor.uuid === recipientUuid);
			previouslyTaken = quantityTakenBefore ? quantityTakenBefore.quantity : 0;
		}
	}

	players = players ?? getPlayersForItemPile(pile).length;
	let totalActorShare = totalShares / players;
	if (totalActorShare && !Number.isInteger(totalActorShare) && !floor) {
		totalActorShare += 1;
	}

	return Math.max(0, Math.min(currentQuantity, Math.floor(totalActorShare - previouslyTaken)));

}

const splitTotalsByActor = new Map();

/**
 * The total Split divides for each currency of the pile, keyed by path. Every currency row of a window refreshes in
 * the same turn of the event loop, so the totals are kept until queued microtasks run and the rows share one plan.
 */
function getSplitTotals(actor) {
	const uuid = Utilities.getUuid(actor);
	if (!splitTotalsByActor.has(uuid)) {
		if (!splitTotalsByActor.size) queueMicrotask(() => splitTotalsByActor.clear());
		const plan = getSplitPlan(actor, getCharactersForItemPile(actor));
		splitTotalsByActor.set(uuid, new Map(plan.currencies.map(currency => [currency.path, currency.total])));
	}
	return splitTotalsByActor.get(uuid);
}

export function getAttributeSharesLeftForActor(pile, path, recipient, {
	floor = null,
	players = null,
	shareData = null,
	total = null
} = {}) {

	const actor = Utilities.getActor(pile);
	let previouslyTaken = 0;
	let recipientUuid = Utilities.getUuid(recipient);
	// A share is taken from the same total Split divides; taking from a row is also limited to what the row holds:
	// the pile's loose money, or for a currency without an actor store the total on its holders.
	const available = PileUtilities.isHolderOnlyCurrency(actor, path)
		? PileUtilities.getAttributeCurrencyQuantity(actor, path)
		: Utilities.sanitizeNumber(foundry.utils.getProperty(actor, path) ?? 0);
	const splitTotal = total ?? getSplitTotals(actor).get(path) ?? available;
	let totalShares = splitTotal;

	shareData = shareData ?? getItemPileSharingData(pile);
	if (shareData?.attributes?.length) {
		const existingCurrency = shareData.attributes.find(storedCurrency => storedCurrency.path === path);
		if (existingCurrency) {
			totalShares = existingCurrency.actors.reduce((acc, actor) => acc + actor.quantity, splitTotal);

			const quantityTakenBefore = existingCurrency?.actors?.find(actor => actor.uuid === recipientUuid);
			previouslyTaken = quantityTakenBefore ? quantityTakenBefore.quantity : 0;
		}
	}

	players = players ?? getPlayersForItemPile(pile).length;
	let totalActorShare = totalShares / players;
	if (totalActorShare && !Number.isInteger(totalActorShare) && !floor) {
		totalActorShare += 1;
	}

	const limit = total === null ? available : splitTotal;
	return Math.max(0, Math.min(limit, Math.floor(totalActorShare - previouslyTaken)));

}
