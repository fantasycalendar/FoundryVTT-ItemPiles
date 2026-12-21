import CONSTANTS from "../constants/constants.js";
import { SYSTEMS } from "../systems.js";
import SETTINGS from "../constants/settings.js";
import {
	cachedActorCurrencies,
	cachedCurrenciesInItem,
	cachedCurrencyList,
	cachedFilterList,
	cachedRequiredPropertiesList
} from "./caches.js";
import { hotkeyActionState } from "../hotkeys.js";
import * as Utilities from "./utilities.js"
import * as Helpers from "./helpers.js";
import * as CompendiumUtilities from "./compendium-utilities.js";

export function getPileDefaults() {
	return foundry.utils.mergeObject(
		foundry.utils.mergeObject(
			foundry.utils.deepClone(CONSTANTS.PILE_DEFAULTS),
			foundry.utils.deepClone(SYSTEMS.DATA.PILE_DEFAULTS)
		),
		foundry.utils.deepClone(Helpers.getSetting(SETTINGS.PILE_DEFAULTS) ?? {})
	);
}

export function getPileActorDefaults(itemPileFlags = {}) {
	const defaultItemPileId = Helpers.getSetting(SETTINGS.DEFAULT_ITEM_PILE_ACTOR_ID);
	const defaultItemPileActor = game.actors.get(defaultItemPileId);

	let pileDataDefaults = getPileDefaults();
	if (foundry.utils.isEmpty(itemPileFlags) && defaultItemPileActor) {
		const defaultItemPileSettings = getActorFlagData(defaultItemPileActor);
		itemPileFlags = foundry.utils.mergeObject(pileDataDefaults, defaultItemPileSettings);
	}

	return foundry.utils.mergeObject(pileDataDefaults, itemPileFlags);
}

function getFlagData(inDocument, flag, defaults, existing = false) {
	const defaultFlags = foundry.utils.deepClone(defaults);
	let flags = foundry.utils.deepClone(existing || (foundry.utils.getProperty(inDocument, flag) ?? {}));
	flags = stripDeletionKeys(flags);
	if (flag === CONSTANTS.FLAGS.PILE) {
		flags = migrateFlagData(inDocument, flags);
	}
	return foundry.utils.mergeObject(defaultFlags, flags);
}

/**
 * Removes forced deletions (see Utilities.setForcedDeletion) from flag data that is being read.
 *
 * Cleaning routines mark stale flags for deletion during document updates. When such a marker survives into flag data
 * that is read back, foundry.utils.mergeObject treats a "-=" key as legacy deletion syntax and logs a compatibility
 * warning on every read. Dropping the markers here keeps reads free of that warning while the deletion still applies
 * on the next write.
 *
 * @param {Object} data
 * @returns {Object}
 */
function stripDeletionKeys(data) {
	if (!data || typeof data !== "object") return data;
	for (const [key, value] of Object.entries(data)) {
		if (Utilities.isForcedDeletion(key, value)) {
			delete data[key];
		}
	}
	return data;
}

export function migrateFlagData(document, data = false) {

	let flags = data || foundry.utils.getProperty(document, CONSTANTS.FLAGS.PILE);

	if (flags.type) {
		return flags;
	}

	if (flags.isMerchant) {
		flags.type = CONSTANTS.PILE_TYPES.MERCHANT;
	} else if (flags.isContainer) {
		flags.type = CONSTANTS.PILE_TYPES.CONTAINER;
	} else {
		flags.type = CONSTANTS.PILE_TYPES.PILE;
	}

	return flags;

}

export function areItemsColliding(itemA, itemB) {
	const itemAFlags = getItemFlagData(itemA);
	const itemBFlags = getItemFlagData(itemB);
	return (
		itemAFlags.x + (itemAFlags.width - 1) >= itemBFlags.x &&
		itemAFlags.y + (itemAFlags.height - 1) >= itemBFlags.y &&
		itemAFlags.x <= itemBFlags.x + (itemBFlags.width - 1) &&
		itemAFlags.y <= itemBFlags.y + (itemBFlags.height - 1)
	);
}

export function canItemStack(item, targetActor) {
	const itemData = item instanceof Item
		? item.toObject()
		: item;
	const itemFlagData = getItemFlagData(itemData);
	const actorFlagData = getActorFlagData(targetActor);
	if (actorFlagData.enabled && actorFlagData.type === CONSTANTS.PILE_TYPES.VAULT && itemFlagData.vaultExpander) {
		return false;
	}
	if (isCurrencyHolder(itemData)) return false;
	if (isItemCurrency(itemData)) return true;
	if (typeof actorFlagData.canStackItems === "boolean") {
		actorFlagData.canStackItems = actorFlagData.canStackItems ? "yes" : "no";
	}
	if (!Utilities.isItemStackable(itemData)) return false;
	if (actorFlagData.canStackItems.includes("always")) {
		return actorFlagData.canStackItems.endsWith("yes");
	}
	return {
		"default": actorFlagData.canStackItems === "yes", "yes": true, "no": false
	}[itemFlagData?.canStack ?? "default"];
}

function findHolderType(item) {
	return getHolderTypes().find(holderType => holderType.matches({ item })) ?? null;
}

function isMerchant(actor) {
	return getActorKind(actor) === CONSTANTS.ACTOR_KINDS.MERCHANT;
}

/**
 * Whether merchants never sell the item: it is a holder whose type has `notSoldByMerchants`. On a merchant such a
 * holder is always the merchant's money.
 */
export function isNotSoldByMerchants(item) {
	return !!findHolderType(item)?.notSoldByMerchants;
}

/**
 * Whether merchants never buy the item: it is a holder whose type has `notBoughtByMerchants`.
 */
export function isNotBoughtByMerchants(item) {
	return !!findHolderType(item)?.notBoughtByMerchants;
}

/**
 * The merchant's money stored inside items it sells: holders whose type has `notSoldByMerchants`, at any depth, with
 * everything stored inside them. They stay with the merchant; `moved` are the ones whose container is sold, which move
 * to the merchant's top level.
 *
 * @param target
 * @param {Array<string>} itemIds   Ids of the items being sold
 * @returns {{ kept: Set<string>, moved: Array<string> }}
 */
export function getMerchantMoneyInSoldItems(target, itemIds) {
	const actor = Utilities.getActor(target);
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	if (!actor?.items || !containedPath || !isMerchant(actor)) return { kept: new Set(), moved: [] };
	const sold = new Set(itemIds.filter(Boolean));
	const holders = Array.from(getItemContents(actor, Array.from(sold)))
		.filter(id => !sold.has(id) && isNotSoldByMerchants(actor.items.get(id)));
	const kept = getItemContents(actor, holders);
	const moved = holders.filter(id => !kept.has(foundry.utils.getProperty(actor.items.get(id), containedPath)));
	return { kept, moved };
}

/**
 * Whether the item is a holder on a merchant. Writes that set Not for sale from quantity skip such items.
 */
export function isMerchantHolder(item, actor = item?.parent) {
	return !!actor && isCurrencyHolder(item) && isMerchant(actor);
}

/**
 * Removes the stored Hidden and Not for sale flags from holder item data entering a merchant, so the holder arrives as
 * goods. Other item data is returned as it is.
 */
export function clearHolderSaleFlags(itemData) {
	if (!isCurrencyHolder(itemData)) return itemData;
	Utilities.deleteProperty(itemData, CONSTANTS.FLAGS.ITEM + ".hidden");
	Utilities.deleteProperty(itemData, CONSTANTS.FLAGS.ITEM + ".notForSale");
	return itemData;
}

/**
 * Ids of the items that replacing or clearing the actor's items keeps: holders with money on them and, on merchants,
 * holders that are the merchant's money (isPersonalHolder), plus the item-currency stacks stored directly inside them
 * unless their type has `ignoresCurrencyItems`. Other items stored inside them, and the containers they are stored in,
 * are removed like other items.
 */
export function getHolderIdsKeptOnReplace(target) {
	const actor = Utilities.getActor(target);
	const kept = new Set();
	if (!actor?.items) return kept;
	const merchant = isMerchant(actor);
	const currencies = getCurrencyList(actor);
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const matchers = getCurrencyStackMatchers(currencies, containedPath);
	const contents = matchers.length ? getItemsByContainer(actor, containedPath) : new Map();
	for (const item of actor.items) {
		const holderType = findHolderType(item);
		if (!holderType) continue;
		const stacks = holderType.ignoresCurrencyItems ? [] : (contents.get(item.id) ?? []).filter(child => {
			return matchers.some(({ matches }) => matches(child, item.id));
		});
		// Money on holders stored inside this one is kept with those holders.
		const hasMoney = stacks.some(stack => Utilities.getItemQuantity(stack) > 0) || currencies.some(currency => {
			return currency.type === "attribute" && getHolderAmount(item, holderType, getCurrencyKey(currency), actor) > 0;
		});
		if (!hasMoney && !(merchant && isPersonalHolder(item))) continue;
		kept.add(item.id);
		for (const stack of stacks) kept.add(stack.id);
	}
	return kept;
}

/**
 * Item updates that move kept holders out of containers about to be removed, so their money isn't deleted with the
 * container. Callers write them before removing anything.
 *
 * @param target
 * @param {Set<string>} keptIds        From getHolderIdsKeptOnReplace
 * @param {Array<string>} removedIds   Ids of the items being removed
 * @returns {Array<object>}
 */
export function getKeptHolderMoves(target, keptIds, removedIds) {
	const actor = Utilities.getActor(target);
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	if (!actor?.items || !containedPath) return [];
	const removed = new Set(removedIds);
	return Array.from(keptIds)
		.filter(id => removed.has(foundry.utils.getProperty(actor.items.get(id), containedPath)))
		.map(id => ({ _id: id, [containedPath]: null }));
}

/**
 * The merchant's items that Clear All Items, or Clear All Services with `services`, removes.
 */
export function getMerchantItemsToClear(target, { services = false } = {}) {
	const actor = Utilities.getActor(target);
	const kept = getHolderIdsKeptOnReplace(actor);
	return getActorItems(actor).filter(item => {
		const itemFlags = getItemFlagData(item);
		return services === itemFlags.isService && !itemFlags.keepOnMerchant && !itemFlags.keepIfZero && !kept.has(item.id);
	});
}

/**
 * Whether a merchant deal may create a holder on `target` to receive money for a holder store: the requesting user is
 * a GM, or `target` is a merchant no player owns.
 */
export function canCreateHolderInDeal(target, user) {
	if (user?.isGM) return true;
	const actor = Utilities.getActor(target);
	return !!actor && isMerchant(actor) && !actor.hasPlayerOwner;
}

/**
 * Whether item piles of this type are merchants: the merchant type, or a custom type registered as merchant-like.
 */
export function isMerchantPileType(type) {
	return type === CONSTANTS.PILE_TYPES.MERCHANT
		|| CONSTANTS.CUSTOM_PILE_KINDS[type] === CONSTANTS.ACTOR_KINDS.MERCHANT;
}

/**
 *
 * @param item
 * @param options
 * @param useDefaults.data
 * @param useDefaults.useDefaults
 * @returns {Object<CONSTANTS.ITEM_DEFAULTS>}
 */
export function getItemFlagData(item, { data = false, useDefaults = true } = {}) {
	const flagData = getFlagData(
		Utilities.getDocument(item),
		CONSTANTS.FLAGS.ITEM,
		{ ...(useDefaults ? CONSTANTS.ITEM_DEFAULTS : {}) },
		data
	);
	if (useDefaults) {
		// Corrupt or legacy worlds can store these price fields as something other than an array,
		// which breaks the .filter/.length calls in getPriceData and prevents merchants from opening.
		for (const key of ["prices", "sellPrices", "overheadCost"]) {
			if (!Array.isArray(flagData[key])) {
				flagData[key] = [];
			}
		}
	}
	return flagData;
}

/**
 *
 * @param target
 * @param data
 * @param useDefaults
 * @returns {Object<CONSTANTS.PILE_DEFAULTS>}
 */
export function getActorFlagData(target, { data = false, useDefaults = true } = {}) {
	const defaults = useDefaults ? getPileDefaults() : {};
	target = Utilities.getActor(target);
	if (target?.token) {
		target = target.token;
	}
	return getFlagData(target, CONSTANTS.FLAGS.PILE, defaults, data);
}

export function isValidItemPile(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return targetActor && pileData?.enabled;
}

export function isRegularItemPile(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return targetActor && pileData?.enabled && pileData?.type === CONSTANTS.PILE_TYPES.PILE;
}

export function isItemPileContainer(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return pileData?.enabled && pileData?.type === CONSTANTS.PILE_TYPES.CONTAINER;
}

export function isItemPileLootable(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return targetActor && pileData?.enabled && (pileData?.type === CONSTANTS.PILE_TYPES.PILE || pileData?.type === CONSTANTS.PILE_TYPES.CONTAINER);
}

export function isItemPileVault(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return pileData?.enabled && pileData?.type === CONSTANTS.PILE_TYPES.VAULT;
}

export function isItemPileMerchant(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return pileData?.enabled && pileData?.type === CONSTANTS.PILE_TYPES.MERCHANT;
}

export function isItemPileAuctioneer(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return pileData?.enabled && pileData?.type === CONSTANTS.PILE_TYPES.AUCTIONEER;
}

export function isItemPileBanker(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	return pileData?.enabled && pileData?.type === CONSTANTS.PILE_TYPES.BANKER;
}

/**
 * The kind of actor that decides how money moves (CONSTANTS.ACTOR_KINDS): "character" for any actor that is not an
 * item pile, "merchant" for merchants and custom pile types registered as merchant-like, and "physical" for every
 * other item pile. A character made into an item pile follows its pile type.
 */
export function getActorKind(target) {
	const actor = Utilities.getActor(target);
	if (!actor) return CONSTANTS.ACTOR_KINDS.CHARACTER;
	const pileData = getActorFlagData(actor);
	if (!pileData?.enabled) return CONSTANTS.ACTOR_KINDS.CHARACTER;
	if (isMerchantPileType(pileData.type)) return CONSTANTS.ACTOR_KINDS.MERCHANT;
	return CONSTANTS.ACTOR_KINDS.PHYSICAL;
}

export function isItemPileClosed(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	if (!pileData?.enabled || pileData?.type !== CONSTANTS.PILE_TYPES.CONTAINER) return false;
	return pileData.closed;
}

export function isItemPileLocked(target, data = false) {
	const targetActor = Utilities.getActor(target);
	const pileData = getActorFlagData(targetActor, { data });
	if (!pileData?.enabled || pileData?.type !== CONSTANTS.PILE_TYPES.CONTAINER) return false;
	return pileData.locked;
}

export function isItemPileEmpty(target) {

	const targetActor = Utilities.getActor(target);
	if (!targetActor) return false;

	const validItemPile = isValidItemPile(targetActor);
	if (!validItemPile) return false;

	const hasNoItems = getActorItems(targetActor).length === 0;
	const hasNoAttributes = getActorCurrencies(targetActor, { includeHolders: true }).length === 0;

	return validItemPile && hasNoItems && hasNoAttributes;

}

export function shouldItemPileBeDeleted(targetUuid) {

	const target = Utilities.getToken(targetUuid);

	if (!(target instanceof (foundry?.canvas?.placeables?.Token ?? Token))) return false;

	const targetDocument = Utilities.getDocument(target);

	const pileData = getActorFlagData(targetDocument);

	if (!isItemPileLootable(targetDocument, pileData) || !isItemPileEmpty(targetDocument)) {
		return false;
	}

	if (typeof pileData?.deleteWhenEmpty === "boolean") {
		return pileData?.deleteWhenEmpty;
	}

	return {
		"default": Helpers.getSetting("deleteEmptyPiles"), "true": true, "false": false
	}[pileData?.deleteWhenEmpty ?? "default"];

}

export function getItemPileActors(filter = false) {
	return Array.from(game.actors).filter((a) => {
		return foundry.utils.getProperty(a, CONSTANTS.FLAGS.PILE)?.enabled && (filter
			? filter(a)
			: true);
	});
}

export function getItemPileTokens(filter = false) {

	const allTokensOnScenes = Array.from(game.scenes)
		.map(scene => ([scene.id, Array.from(scene.tokens).filter(t => {
			return foundry.utils.getProperty(t, CONSTANTS.FLAGS.PILE)?.enabled && !t.actorLink;
		})]))
		.filter(([_, tokens]) => tokens.length)

	const validTokensOnScenes = allTokensOnScenes.map(([scene, tokens]) => [scene, tokens.filter((token) => {
		return filter
			? filter(token)
			: true;
	})]).filter(([_, tokens]) => tokens.length);

	const mappedValidTokens = Object.fromEntries(validTokensOnScenes);

	const invalidTokensOnScenes = allTokensOnScenes.map(([scene, tokens]) => [scene, tokens.filter(token => {
		if (mappedValidTokens[scene] && mappedValidTokens[scene].includes(token)) return false;
		try {
			if (filter) filter(token);
		} catch (err) {
			return true;
		}
		return false;
	})]).filter(([_, tokens]) => tokens.length);

	return { invalidTokensOnScenes, validTokensOnScenes };
}

export function getActorItems(target, { itemFilters = false, getItemCurrencies = false } = {}) {
	const actor = Utilities.getActor(target);
	const actorItemFilters = itemFilters
		? cleanItemFilters(itemFilters)
		: getActorItemFilters(actor);
	const currencies = (actor
		? getActorCurrencies(actor, { getAll: true })
		: game.itempiles.API.CURRENCIES.concat(game.itempiles.API.SECONDARY_CURRENCIES))
		.map(entry => entry.id);
	return actor.items.filter(item => {
		if (!getItemCurrencies && currencies.indexOf(item.id) > -1) return false;
		return !isItemInvalid(actor, item, actorItemFilters);
	});
}

/**
 * The actor's items that are not stored inside another of its items. Only these can be the actor's own stack of an
 * item currency; stacks inside holders are counted through the holder. An item whose container is not on the actor
 * counts as top-level.
 */
export function getTopLevelItems(actor) {
	const items = actor ? Array.from(actor.items) : [];
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	if (!containedPath) return items;
	return items.filter(item => {
		const containerId = foundry.utils.getProperty(item, containedPath);
		return !containerId || !actor.items.has(containerId);
	});
}

// Currency lists depend on whose currencies are used, so reads for another actor get their own cache entry. An
// explicit currency list is never cached.
function getCurrencyCacheKey(uuid, { forActor = false, currencyList = false } = {}) {
	if (currencyList) return false;
	return forActor ? `${uuid}|${Utilities.getUuid(forActor)}` : uuid;
}

// Lots happening here, but in essence, it gets the actor's currencies, and creates an array of them
export function getActorCurrencies(target, {
	forActor = false, currencyList = false, getAll = false, secondary = true, includeHolders = false, excludeHolders = [],
	keepHolders = []
} = {}) {
	const actor = Utilities.getActor(target);
	const actorUuid = Utilities.getUuid(actor);
	const actorItems = getTopLevelItems(actor);
	const cacheKey = getCurrencyCacheKey(actorUuid, { forActor, currencyList });
	const cached = cacheKey && cachedActorCurrencies.get(cacheKey);
	currencyList = cached
		? false
		: currencyList || getCurrencyList(forActor || actor);
	// Loop through each currency and match it against the actor's data
	let currencies = cached || (currencyList.map((currency, index) => {
		if (currency.type === "attribute" || !currency.type) {
			const path = getCurrencyKey(currency);
			return {
				...currency, quantity: 0, path: path, id: path, index
			}
		}
		const itemData = CompendiumUtilities.getItemFromCache(currency.data.uuid) || currency.data.item || false;
		if (!itemData) return false;
		const item = Utilities.findSimilarItem(actorItems, itemData);
		const clonedItemData = foundry.utils.deepClone(itemData);
		clonedItemData._id = item?.id ?? itemData._id;
		const clonedData = { ...currency.data, item: clonedItemData };
		return {
			...currency, data: clonedData, quantity: 0, id: item?.id ?? item?._id ?? itemData._id ?? null, item, index
		}
	})).filter(Boolean);

	if (cacheKey) cachedActorCurrencies.set(cacheKey, currencies);

	currencies = currencies.map(currency => {
		if (currency.type === "attribute") {
			currency.quantity = Utilities.sanitizeNumber(foundry.utils.getProperty(actor, currency.path))
		} else if (currency.item) {
			currency.quantity = Utilities.getItemQuantity(currency.item);
		}
		return currency;
	});

	currencies = addHeldCurrencies(actor, currencies, { includeHolders, excludeHolders, keepHolders });

	if (!getAll) {
		currencies = currencies.filter(currency => currency.quantity > 0);
	}

	if (!secondary) {
		currencies = currencies.filter(currency => !currency.secondary);
	}

	return currencies;
}

export function getCurrenciesInItem(targetItem, {
	forActor = false, currencyList = false, getAll = false, secondary = true
} = {}) {

	const itemDocument = Utilities.getDocument(targetItem);
	const itemUuid = Utilities.getUuid(itemDocument);
	const handler = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.CONTENTS, itemDocument.type);
	const subItems = handler
		? handler({ item: itemDocument })
		: [];
	const cacheKey = getCurrencyCacheKey(itemUuid, { forActor, currencyList });
	const cached = cacheKey && cachedCurrenciesInItem.get(cacheKey);
	currencyList = cached
		? false
		: currencyList || getCurrencyList(forActor || itemDocument.parent);

	let currencies = cached || (currencyList.map((currency, index) => {
		if (currency.type === "attribute" || !currency.type) {
			const path = getCurrencyKey(currency);
			return {
				...currency, quantity: 0, path: path, id: path, index
			}
		}
		const itemData = CompendiumUtilities.getItemFromCache(currency.data.uuid) || currency.data.item || false;
		if (!itemData) return false;
		const item = Utilities.findSimilarItem(subItems, itemData);
		const clonedItemData = foundry.utils.deepClone(itemData);
		clonedItemData._id = item?.id ?? itemData._id;
		const clonedData = { ...currency.data, item: clonedItemData };
		return {
			...currency, data: clonedData, quantity: 0, id: item?.id ?? item?._id ?? itemData._id ?? null, item, index
		}
	})).filter(Boolean);

	if (cacheKey) cachedCurrenciesInItem.set(cacheKey, currencies);

	currencies = currencies.map(currency => {
		currency.quantity = currency.type === "attribute"
			? Utilities.sanitizeNumber(foundry.utils.getProperty(itemDocument, currency.path))
			: Utilities.getItemQuantity(currency.item);
		return currency;
	});

	if (!getAll) {
		currencies = currencies.filter(currency => currency.quantity > 0);
	}

	if (!secondary) {
		currencies = currencies.filter(currency => !currency.secondary);
	}

	return currencies;

}

export function getActorPrimaryCurrency(target) {
	const actor = Utilities.getActor(target);
	return getActorCurrencies(actor, { getAll: true }).find(currency => currency.primary);
}

export function getCurrencyDecimals() {
	const step = Helpers.getSetting(SETTINGS.CURRENCY_DECIMAL_DIGITS, 0.00001);
	return step.toString().split(".")?.[1]?.length ?? 0;
}

const HOLDER_OPTIONS = ["deleteWhenEmpty", "ignoresCurrencyItems", "playersCreate", "notSoldByMerchants", "notBoughtByMerchants"];

function containsFunction(value) {
	if (Helpers.isFunction(value)) return true;
	if (typeof value !== "object" || value === null) return false;
	return Object.values(value).some(containsFunction);
}

function isFilterValue(value) {
	return ["string", "number", "boolean"].includes(typeof value);
}

/**
 * Problems with a list of currency holder types, as messages naming the entry. Holder types are plain data so that
 * they can be stored in the Currency Holders setting and edited by GMs.
 */
export function validateCurrencyHolders(holderTypes) {
	if (!Array.isArray(holderTypes)) return ["CURRENCY_HOLDERS must be an array"];
	const errors = [];
	const ids = new Set();
	holderTypes.forEach((holderType, index) => {
		const prefix = `CURRENCY_HOLDERS.${index}`;
		if (typeof holderType !== "object" || holderType === null || Array.isArray(holderType)) {
			errors.push(`${prefix} must be an object`);
			return;
		}
		if (typeof holderType.id !== "string" || !holderType.id) {
			errors.push(`${prefix}.id must be a non-empty string`);
		} else if (ids.has(holderType.id)) {
			errors.push(`${prefix}.id "${holderType.id}" is used by another holder type`);
		}
		ids.add(holderType.id);
		if (holderType.name !== undefined && typeof holderType.name !== "string") {
			errors.push(`${prefix}.name must be a string`);
		}
		const filter = holderType.filter;
		if (!Array.isArray(filter) || !filter.length) {
			errors.push(`${prefix}.filter must be data: a non-empty array of { path, filters }, all of which an item must match`);
		} else if (filter.some(entry => {
			return typeof entry?.path !== "string" || !entry.path.trim()
				|| (typeof entry?.filters !== "string" && !Array.isArray(entry?.filters))
				|| (Array.isArray(entry.filters) && !entry.filters.every(isFilterValue));
		})) {
			errors.push(`${prefix}.filter entries must have a "path" string and a "filters" string or array of strings, numbers or booleans`);
		}
		const createItem = holderType.createItem;
		if (createItem !== undefined && (typeof createItem !== "object" || createItem === null || Array.isArray(createItem))) {
			errors.push(`${prefix}.createItem must be item data`);
		}
		for (const option of HOLDER_OPTIONS) {
			if (holderType[option] !== undefined && typeof holderType[option] !== "boolean") {
				errors.push(`${prefix}.${option} must be a boolean`);
			}
		}
		if (containsFunction({ ...holderType, filter: undefined })) {
			errors.push(`${prefix} contains a function; holder types are data (item filters, paths and a new holder item) so that GMs can edit them in the Currency Holders setting`);
		}
	});
	return errors;
}

/**
 * The key APIs, hooks, sharing data and vault logs use for an attribute currency: `data.key`, or `data.path` when it
 * has none. Entries built from a key (`{ path }`) return that key. Item currencies have none.
 */
export function getCurrencyKey(currency) {
	if (!currency || currency.type === "item") return undefined;
	return currency.data?.key ?? currency.data?.path ?? currency.path;
}

/**
 * Where an attribute currency's amounts are kept, in spending order: its `stores`, or the actor alone when it has none.
 */
export function getCurrencyStoreList(currency) {
	return Array.isArray(currency?.stores) && currency.stores.length ? currency.stores : [{ on: "actor" }];
}

/**
 * What is wrong with a currency's `stores` and key, as `{ code, error, holder? }`, or null. A currency with neither
 * `stores` nor `data.key` is kept on the actor at `data.path`, and the setters' shape checks cover it.
 * Codes: "notAttribute", "stores", "entry", "repeatedActor", "holder", "path", "repeatedHolder", "actorPath",
 * "keyWithActor", "key".
 */
export function getCurrencyStoresProblem(currency) {
	if ((currency?.type ?? "attribute") !== "attribute") {
		return currency?.stores === undefined ? null : { code: "notAttribute", error: "only attribute currencies can have stores" };
	}
	const data = currency.data ?? {};
	if (currency.stores === undefined && data.key === undefined) return null;
	const stores = currency.stores ?? [{ on: "actor" }];
	if (!Array.isArray(stores) || !stores.length) {
		return { code: "stores", error: "stores must be a non-empty array of { on: \"actor\" } and { on: \"holder\", holder, path } entries" };
	}
	const holders = new Set();
	let onActor = false;
	for (const store of stores) {
		if (typeof store !== "object" || store === null || !["actor", "holder"].includes(store.on)) {
			return { code: "entry", error: "each store must be { on: \"actor\" } or { on: \"holder\", holder, path }" };
		}
		if (store.on === "actor") {
			if (onActor) return { code: "repeatedActor", error: "stores has more than one actor store" };
			onActor = true;
			continue;
		}
		if (typeof store.holder !== "string" || !store.holder) {
			return { code: "holder", error: "a holder store's holder must be the id of a CURRENCY_HOLDERS entry" };
		}
		if (typeof store.path !== "string" || !store.path.trim()) {
			return { code: "path", holder: store.holder, error: `the "${store.holder}" store's path must be the path on the holder item that keeps the amount` };
		}
		if (holders.has(store.holder)) {
			return { code: "repeatedHolder", holder: store.holder, error: `stores names holder type "${store.holder}" more than once` };
		}
		holders.add(store.holder);
	}
	if (onActor && (typeof data.path !== "string" || !data.path.trim())) {
		return { code: "actorPath", error: "a currency kept on the actor (an actor store, or no stores) needs data.path, its attribute on the actor" };
	}
	if (onActor && data.key !== undefined && data.key !== data.path) {
		return { code: "keyWithActor", error: "a currency with an actor store is keyed by data.path; leave out data.key" };
	}
	if (!onActor && (typeof data.key !== "string" || !data.key.trim())) {
		return { code: "key", error: "a currency without an actor store needs data.key, the key APIs and hooks use for it" };
	}
	return null;
}

/**
 * Problems between the currency lists and the holder types. The module settings window's Submit, a pile's custom
 * currency editors, addSystemIntegration, setCurrencyHolders, setCurrencies and setSecondaryCurrencies refuse to save
 * while there are any. Reading stored data never checks them: a store naming a missing holder type reads as 0.
 * - `{ type: "invalidStores", currency, code, error, holder? }`: a currency's stores or key are invalid
 *   (getCurrencyStoresProblem)
 * - `{ type: "unknownStoreHolder", currency, holder }`: a holder store names a holder type that isn't in the list
 * - `{ type: "repeatedKey", currency, other, key }`: two attribute currencies have the same key (getCurrencyKey)
 *
 * @param {object} data
 * @param {Array<object>} [data.currencies]
 * @param {Array<object>} [data.secondaryCurrencies]
 * @param {Array<object>} [data.holderTypes]
 */
export function getCurrencySetupProblems({
	currencies = [], secondaryCurrencies = [], holderTypes = []
} = {}) {
	const allCurrencies = [currencies, secondaryCurrencies].filter(Array.isArray).flat().filter(Boolean);
	const types = Array.isArray(holderTypes) ? holderTypes.filter(Boolean) : [];
	const holderIds = new Set(types.map(holderType => holderType.id));
	const problems = [];
	const keys = new Map();
	for (const currency of allCurrencies) {
		const storesProblem = getCurrencyStoresProblem(currency);
		if (storesProblem) {
			problems.push({ type: "invalidStores", currency, ...storesProblem });
			continue;
		}
		if ((currency.type ?? "attribute") !== "attribute") continue;
		const key = getCurrencyKey(currency);
		if (key && keys.has(key)) {
			problems.push({ type: "repeatedKey", currency, other: keys.get(key), key });
		} else if (key) {
			keys.set(key, currency);
		}
		for (const store of getCurrencyStoreList(currency)) {
			if (store.on === "holder" && !holderIds.has(store.holder)) {
				problems.push({ type: "unknownStoreHolder", currency, holder: store.holder });
			}
		}
	}
	return problems;
}

function describeProblemCurrency(currency) {
	return `"${game.i18n.localize(currency?.name ?? "")}" (${getCurrencyKey(currency) ?? currency?.data?.uuid ?? "item"})`;
}

export function describeCurrencySetupProblem(problem) {
	switch (problem.type) {
		case "invalidStores":
			return `the currency ${describeProblemCurrency(problem.currency)} has invalid stores: ${problem.error}`;
		case "unknownStoreHolder":
			return `the currency ${describeProblemCurrency(problem.currency)} is kept on "${problem.holder}", but CURRENCY_HOLDERS has no entry with that id`;
		default:
			return `the currencies ${describeProblemCurrency(problem.other)} and ${describeProblemCurrency(problem.currency)} both have the key "${problem.key}"; each attribute currency needs its own key (data.key, or data.path with an actor store)`;
	}
}

/**
 * The message shown to GMs for a problem from getCurrencySetupProblems.
 *
 * @param {object} problem
 * @param {Array<object>} [holderTypes]   Holder types to take a holder type's name from; the id is shown otherwise
 * @returns {string}
 */
export function localizeCurrencySetupProblem(problem, holderTypes = []) {
	const prefix = "ITEM-PILES.Applications.CurrenciesEditor";
	const currencyName = (currency) => game.i18n.localize(currency?.name ?? "");
	const holderName = (id) => holderTypes.find(type => type?.id === id)?.name || id;
	if (problem.type === "unknownStoreHolder") {
		return game.i18n.format(`${prefix}.ErrorStoreHolderMissing`, {
			currency: currencyName(problem.currency), holder: problem.holder
		});
	}
	if (problem.type === "repeatedKey") {
		return game.i18n.format(`${prefix}.ErrorKeyRepeated`, {
			currency: currencyName(problem.currency), other: currencyName(problem.other), key: problem.key
		});
	}
	const key = { path: "ErrorStorePath", actorPath: "ErrorDataPath", key: "ErrorCurrencyKey" }[problem.code] ?? "ErrorStoresInvalid";
	return game.i18n.format(`${prefix}.${key}`, {
		currency: currencyName(problem.currency), holder: holderName(problem.holder)
	});
}

// Number filter values are compared as text, which doesPropertyMatch converts back to numbers.
function getHolderFilter(holderType) {
	const filters = cleanItemFilters(holderType.filter.map(entry => ({
		...entry,
		filters: Array.isArray(entry.filters)
			? entry.filters.map(value => typeof value === "number" ? String(value) : value)
			: entry.filters
	})));
	return ({ item }) => filters.every(filter => {
		const value = foundry.utils.getProperty(item, filter.path);
		return filter.filters.some(filterValue => doesPropertyMatch(value, filterValue));
	});
}

let cachedHolderTypes = null;

export function clearHolderTypeCache() {
	cachedHolderTypes = null;
}

/**
 * The kinds of items that hold currencies, from the Currency Holders setting. A system integration's CURRENCY_HOLDERS
 * are that setting's default. Entries that fail validation, and entries whose id an earlier entry has, are skipped.
 */
export function getHolderTypes() {
	if (cachedHolderTypes) return cachedHolderTypes;
	const stored = Helpers.getSetting(SETTINGS.CURRENCY_HOLDERS);
	const holderTypes = Array.isArray(stored) ? stored : [];
	const ids = new Set();
	cachedHolderTypes = holderTypes
		.filter(holderType => {
			const errors = validateCurrencyHolders([holderType]);
			if (!errors.length && ids.has(holderType.id)) {
				errors.push("its id is used by an earlier holder type");
			}
			if (errors.length) {
				Helpers.debug(`Skipping currency holder type "${holderType?.id}": ${errors.join("; ")}`);
				return false;
			}
			ids.add(holderType.id);
			return true;
		})
		.map(holderType => ({ ...holderType, matches: getHolderFilter(holderType) }));
	return cachedHolderTypes;
}

/**
 * Whether the item matches a holder type, on any actor. Each holder keeps its own amounts, so holders never stack.
 */
export function isCurrencyHolder(item) {
	if (!item) return false;
	return getHolderTypes().some(holderType => holderType.matches({ item }));
}

/**
 * Whether a merchant's holder is the merchant's money: its type has `notSoldByMerchants`, or its Hidden and Not for
 * sale flags are both on. The merchant's other holders are goods, whose money is not the merchant's.
 */
export function isPersonalHolder(item) {
	if (isNotSoldByMerchants(item)) return true;
	const flagData = getItemFlagData(item);
	return !!(flagData.hidden && flagData.notForSale);
}

/**
 * Prepares item data being added to an actor so that each holder keeps its own money. Entries are item data or
 * `{ item, quantity }`; entries that are not holders are returned as they are.
 * - `moved: true` (the same operation removes the item from a source): a holder stays one item at its full quantity,
 *   its money unchanged.
 * - `moved: false` (template data: addItems, createItemPile, roll tables, restocks, sidebar and compendium drops):
 *   each unit becomes its own item with the template's money. A single unit keeps the template's id, which items
 *   inside it refer to.
 * - On a merchant, a holder's stored Hidden and Not for sale flags are cleared (clearHolderSaleFlags).
 *
 * @param actor                     The actor receiving the items
 * @param {Array<object>} itemsData
 * @param {object} options
 * @param {boolean} options.moved
 * @returns {Array<object>}
 */
export function normalizeHolderItems(actor, itemsData, { moved = false } = {}) {
	const toMerchant = getActorKind(actor) === CONSTANTS.ACTOR_KINDS.MERCHANT;
	return itemsData.flatMap(entry => {
		const source = entry?.item ?? entry;
		if (!isCurrencyHolder(source)) return [entry];
		const itemData = source instanceof Item ? source.toObject() : foundry.utils.deepClone(source);
		// A holder entering a merchant arrives as goods.
		if (toMerchant) clearHolderSaleFlags(itemData);
		const quantity = Math.abs(Utilities.getRequestedQuantity(entry, itemData)) || 1;
		const wrap = (data, count) => entry?.item ? { ...entry, item: data, quantity: count } : data;
		if (moved || quantity === 1) {
			return [wrap(Utilities.setItemQuantity(itemData, quantity, true), quantity)];
		}
		return Array.from({ length: quantity }, () => {
			const unit = Utilities.setItemQuantity(foundry.utils.deepClone(itemData), 1, true);
			unit._id = foundry.utils.randomID();
			return wrap(unit, 1);
		});
	});
}

/**
 * How much of the attribute currency with key `path` the target has: the total of what can pay for it
 * (getCurrencySources).
 */
export function getAttributeCurrencyQuantity(target, path) {
	const actor = Utilities.getActor(target);
	const total = getCurrencySources(actor, { type: "attribute", data: { path } })
		.reduce((sum, source) => sum + readCurrencySource(actor, source), 0);
	return Helpers.roundToDecimals(total, getCurrencyDecimals());
}

/**
 * Attribute amounts as `{ path, quantity }` entries. `attributes` is amounts keyed by path, or an array of paths
 * meaning all of each: an attribute currency's total (getAttributeCurrencyQuantity) on an actor, or the value at the
 * path otherwise.
 */
export function resolveAttributeAmounts(target, attributes) {
	if (!Array.isArray(attributes)) {
		return Object.entries(attributes).map(([path, quantity]) => ({ path, quantity }));
	}
	const document = Utilities.getDocument(target);
	const currencyKeys = document instanceof Item ? new Set() : getCurrencyKeys(Utilities.getActor(target));
	return attributes.map(path => ({
		path,
		quantity: currencyKeys.has(path)
			? getAttributeCurrencyQuantity(target, path)
			: Utilities.sanitizeNumber(foundry.utils.getProperty(document, path))
	}));
}

// A currency kept on the actor alone: one without stores, or a key the currency list doesn't have.
const ACTOR_STORE = Object.freeze({ on: "actor" });
const ACTOR_ONLY = Object.freeze({ stores: Object.freeze([ACTOR_STORE]), actor: true });

/**
 * The keys of the attribute currencies in the target's currency list.
 */
export function getCurrencyKeys(target = false) {
	return new Set(getCurrencyStores(target).keys());
}

// An actor's currency list is cached per actor (getCurrencyList), so its stores are cached per list. The world list is
// built anew on each call, so its stores are cached until the currency settings change.
const currencyStoresByList = new WeakMap();
let worldCurrencyStores = null;

export function clearCurrencyStoreCache() {
	worldCurrencyStores = null;
}

const checkedStoreHolders = new Set();

function reportMissingStoreHolders(currencyStores) {
	const holderTypeIds = new Set(getHolderTypes().map(holderType => holderType.id));
	for (const [key, entry] of currencyStores) {
		for (const store of entry.stores) {
			if (store.on !== "holder" || checkedStoreHolders.has(`${store.holder}.${key}`)) continue;
			checkedStoreHolders.add(`${store.holder}.${key}`);
			if (holderTypeIds.has(store.holder)) continue;
			Helpers.debug(`Currency "${key}" is kept on holder type "${store.holder}", which is not in Currency Holders; that store reads as 0`);
		}
	}
}

function readCurrencyStores(currencyList) {
	const currencyStores = new Map();
	for (const currency of currencyList) {
		if ((currency.type ?? "attribute") !== "attribute") continue;
		const key = getCurrencyKey(currency);
		if (!key || currencyStores.has(key)) continue;
		const problem = getCurrencyStoresProblem(currency);
		if (problem) Helpers.debug(`Currency "${key}" has invalid stores (${problem.error}); it is kept on the actor`);
		const stores = problem ? ACTOR_ONLY.stores : getCurrencyStoreList(currency);
		currencyStores.set(key, { stores, actor: stores.some(store => store.on === "actor") });
	}
	reportMissingStoreHolders(currencyStores);
	return currencyStores;
}

/**
 * Where the attribute currencies in the target's currency list (its custom currencies, or the Currencies and Secondary
 * Currencies settings) are kept, by currency key: `{ stores, actor }`. `stores` is the currency's store list
 * (getCurrencyStoreList), and `actor` whether one of them is the actor. The map is cached and shared between callers;
 * don't change it.
 *
 * @param target   The actor, token or document whose currency list applies; without one, the world's
 * @returns {Map<string, { stores: Array<object>, actor: boolean }>}
 */
export function getCurrencyStores(target = false) {
	const actor = target ? Utilities.getActor(target) : false;
	if (!actor) {
		worldCurrencyStores ??= readCurrencyStores(getCurrencyList(false));
		return worldCurrencyStores;
	}
	const currencyList = getCurrencyList(actor);
	if (!currencyStoresByList.has(currencyList)) {
		currencyStoresByList.set(currencyList, readCurrencyStores(currencyList));
	}
	return currencyStoresByList.get(currencyList);
}

/**
 * Whether the currency with this key has no actor store: it never lies loose, and the target's own data is never read
 * or written for it.
 */
export function isHolderOnlyCurrency(target, key) {
	return getCurrencyStores(target).get(key)?.actor === false;
}

/**
 * Where a holder of `holderType` keeps the currency with key `key` in the target's currency list, as `{ path }` on the
 * item, or null when none of the currency's stores names that holder type.
 */
export function getHolderCurrencyEntry(holderType, key, target = false) {
	const store = getCurrencyStores(target).get(key)?.stores
		.find(entry => entry.on === "holder" && entry.holder === holderType.id);
	return store ? { path: store.path } : null;
}

/**
 * The keys of the currencies a holder of `holderType` keeps in the target's currency list.
 *
 * @param {object} holderType
 * @param target   The actor, token or document whose currency list applies; without one, the world's
 */
export function getHolderCurrencyKeys(holderType, target = false) {
	return Array.from(getCurrencyStores(target))
		.filter(([_, entry]) => entry.stores.some(store => store.on === "holder" && store.holder === holderType.id))
		.map(([key]) => key);
}

/**
 * The amount of the currency with key `path` a holder holds, read from the item's stored data, which is where it is
 * written. Systems may prepare that value under another name: SF2e stores credits at system.price.value.sp and
 * prepares them as system.price.value.credits. `target` is the actor whose currency list applies.
 */
export function getHolderAmount(item, holderType, path, target = item?.parent ?? false) {
	const entry = getHolderCurrencyEntry(holderType, path, target);
	if (!entry) return 0;
	const value = foundry.utils.getProperty(item?._source ?? item, entry.path);
	return Helpers.roundToDecimals(Utilities.sanitizeNumber(value), getCurrencyDecimals());
}

/**
 * The amounts a holder item holds, keyed by currency key.
 */
export function getHolderAmounts(item, holderType, target = item?.parent ?? false) {
	return Object.fromEntries(getHolderCurrencyKeys(holderType, target)
		.map(path => [path, getHolderAmount(item, holderType, path, target)]));
}

/**
 * The data of a new holder: a copy of the holder type's createItem without its Hidden and Not for sale flags, holding
 * `amounts`, keyed by currency key of the target's currency list.
 */
export function createHolderItem(holderType, amounts = {}, target = false) {
	const itemData = foundry.utils.deepClone(holderType.createItem ?? {});
	delete itemData._id;
	// Transaction decides a created holder's Hidden and Not for sale flags.
	Utilities.deleteProperty(itemData, CONSTANTS.FLAGS.ITEM + ".hidden");
	Utilities.deleteProperty(itemData, CONSTANTS.FLAGS.ITEM + ".notForSale");
	Utilities.setItemQuantity(itemData, 1, true);
	for (const [path, amount] of Object.entries(amounts)) {
		const entry = getHolderCurrencyEntry(holderType, path, target);
		if (entry) foundry.utils.setProperty(itemData, entry.path, amount);
	}
	return itemData;
}

/**
 * The actor's items in sheet order, with the items inside a container directly after it (depth-first).
 * Items in `exclude`, and everything inside them, are left out, apart from items in `keep`.
 */
function getItemsInSheetOrder(actor, exclude = new Set(), keep = new Set()) {
	const items = Array.from(actor.items);
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const bySort = (a, b) => ((a.sort ?? 0) - (b.sort ?? 0)) || (items.indexOf(a) - items.indexOf(b));
	const children = new Map();
	const roots = [];
	for (const item of items) {
		const containerId = containedPath ? foundry.utils.getProperty(item, containedPath) : false;
		if (containerId && actor.items.has(containerId)) {
			if (!children.has(containerId)) children.set(containerId, []);
			children.get(containerId).push(item);
		} else {
			roots.push(item);
		}
	}
	const ordered = [];
	const visit = (list, excluded = false) => {
		for (const item of list.sort(bySort)) {
			const leftOut = !keep.has(item.id) && (excluded || exclude.has(item.id));
			if (!leftOut) ordered.push(item);
			visit(children.get(item.id) ?? [], leftOut);
		}
	};
	visit(roots);
	return ordered;
}

/**
 * The target's currency holders whose money is the target's, in sheet order, a container before its contents. On
 * merchants only holders that are the merchant's money count (isPersonalHolder).
 *
 * @param target
 * @param {object} options
 * @param {Array<string>} [options.exclude]   Item ids that are never holders, along with everything inside them
 * @returns {Array<{ item: Item, holderType: object }>}
 */
export function getCurrencyHolders(target, { exclude = [] } = {}) {
	const actor = Utilities.getActor(target);
	if (!actor?.items) return [];
	return listCurrencyHolders(actor, getActorKind(actor), exclude);
}

// `items` is the actor's items in sheet order without `exclude` (getItemsInSheetOrder), when the caller has them.
function listCurrencyHolders(actor, kind, exclude = [], keep = [], items = null) {
	if (!actor?.items) return [];
	const holderTypes = getHolderTypes();
	if (!holderTypes.length) return [];
	const merchant = kind === CONSTANTS.ACTOR_KINDS.MERCHANT;
	const holders = [];
	for (const item of items ?? getItemsInSheetOrder(actor, new Set(exclude), new Set(keep))) {
		const holderType = holderTypes.find(holderType => holderType.matches({ item }));
		if (!holderType) continue;
		if (merchant && !isPersonalHolder(item)) continue;
		holders.push({ item, holderType });
	}
	return holders;
}

/**
 * Stacks of an item currency stored inside the actor's items, at any depth, in sheet order (a container before its
 * contents). A stack counts unless one of the items around it has a holder type with `ignoresCurrencyItems`. On
 * merchants a stack counts only inside a holder that is the merchant's money (isPersonalHolder); physical spaces count
 * only their top-level stacks, so they have none here. Items in `exclude`, and everything inside them, are left out,
 * apart from items in `keep`.
 */
export function getContainedCurrencyStacks(target, currency, { kind = null, exclude = [], keep = [] } = {}) {
	const actor = Utilities.getActor(target);
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const itemData = currency?.data?.item ?? currency?.item;
	if (!actor?.items || !containedPath || !itemData) return [];
	const actorKind = kind ?? getActorKind(actor);
	if (actorKind === CONSTANTS.ACTOR_KINDS.PHYSICAL) return [];
	return findContainedStacks(getStackContext(actor, { kind: actorKind, exclude, keep }), itemData);
}

// What reading item-currency stacks stored inside the actor's items needs, worked out once per read: the actor's items
// in sheet order without `exclude` (apart from `keep`), and whether currency items count inside each container.
function getStackContext(actor, { kind, exclude = [], keep = [] }) {
	return {
		actor,
		kind,
		containedPath: Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH),
		items: getItemsInSheetOrder(actor, new Set(exclude), new Set(keep)),
		counted: new Map()
	};
}

// The stacks of the item currency with data `itemData` in a stack context (getStackContext), in sheet order.
function findContainedStacks(context, itemData) {
	const { actor, kind, containedPath, items, counted } = context;
	if (!containedPath || !itemData || kind === CONSTANTS.ACTOR_KINDS.PHYSICAL) return [];
	const matches = getCurrencyStackMatcher(itemData, containedPath);
	return items.filter(item => {
		const containerId = foundry.utils.getProperty(item, containedPath);
		if (!containerId || !actor.items.has(containerId) || !matches(item, containerId)) return false;
		if (!counted.has(containerId)) {
			counted.set(containerId, countsCurrencyItemsIn(actor, containerId, kind, containedPath));
		}
		return counted.get(containerId);
	});
}

// A test of whether an item stored in the container with id `containerId` is a stack of the item currency with data
// `itemData`, by findSimilarItem's rules. The currency's data has no container, so it is compared as if it were stored
// in the same container. The currency's data is copied once, when the test is made.
function getCurrencyStackMatcher(itemData, containedPath) {
	const similarities = game.itempiles.API.ITEM_SIMILARITIES;
	const uniqueKeys = CONSTANTS.ITEM_FORCED_UNIQUE_KEYS;
	const probe = foundry.utils.deepClone(itemData);
	delete probe._id;
	foundry.utils.setProperty(probe, containedPath, "container");
	if (!similarities.length
		|| !similarities.some(path => foundry.utils.hasProperty(probe, path))
		|| uniqueKeys.some(key => foundry.utils.getProperty(probe, key))) {
		return () => false;
	}
	return (item, containerId) => {
		if (uniqueKeys.some(key => foundry.utils.getProperty(item, key))) return false;
		foundry.utils.setProperty(probe, containedPath, containerId);
		return !Utilities.areItemsDifferent(item instanceof Item ? item._source : item, probe);
	};
}

// Stack tests (getCurrencyStackMatcher) for the item currencies in a currency list, as `{ currency, matches }`.
function getCurrencyStackMatchers(currencies, containedPath) {
	if (!containedPath) return [];
	return currencies
		.filter(currency => currency.type === "item" && currency.data?.item)
		.map(currency => ({ currency, matches: getCurrencyStackMatcher(currency.data.item, containedPath) }));
}

// The actor's items by the id of the item they are stored in, each list in the actor's item order.
function getItemsByContainer(actor, containedPath) {
	const contents = new Map();
	if (!actor?.items || !containedPath) return contents;
	for (const item of actor.items) {
		const containerId = foundry.utils.getProperty(item, containedPath);
		if (!containerId) continue;
		if (!contents.has(containerId)) contents.set(containerId, []);
		contents.get(containerId).push(item);
	}
	return contents;
}

// Whether currency items stored in the container with id `containerId` are the actor's money: no item around them has
// a holder type with `ignoresCurrencyItems`, and on merchants one of them is a holder that is the merchant's money.
function countsCurrencyItemsIn(actor, containerId, kind, containedPath) {
	let counted = kind !== CONSTANTS.ACTOR_KINDS.MERCHANT;
	const seen = new Set();
	for (let id = containerId; id && actor.items.has(id) && !seen.has(id); id = foundry.utils.getProperty(actor.items.get(id), containedPath)) {
		seen.add(id);
		const container = actor.items.get(id);
		const holderType = findHolderType(container);
		if (holderType?.ignoresCurrencyItems) return false;
		if (holderType && isPersonalHolder(container)) counted = true;
	}
	return counted;
}

/**
 * The money an item holds: the amounts on it and on any holders stored inside it, and the currency items stored inside
 * it at any depth, apart from those inside a holder whose type has `ignoresCurrencyItems`. `item` may be item data
 * being moved, with `actor` holding what is stored inside it.
 *
 * @param {Set<string>} [options.exclude]   Ids of items stored inside it whose money is left out, with everything inside them
 * @returns {Array<{ name: string, img: string, abbreviation: string, quantity: number }>}   In currency list order
 */
export function getMoneyHeldByItem(item, actor = item?.parent, { exclude = new Set() } = {}) {
	if (!item) return [];
	const holderTypes = getHolderTypes();
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const currencies = getCurrencyList(actor || false);
	const matchers = getCurrencyStackMatchers(currencies, containedPath);
	if (!holderTypes.length && !matchers.length) return [];
	const contents = getItemsByContainer(actor, containedPath);
	const totals = new Map();
	const add = (currency, quantity) => {
		if (quantity > 0) totals.set(currency, (totals.get(currency) ?? 0) + quantity);
	};
	const visited = new Set();
	const visit = (holderItem, countsStacks) => {
		const id = holderItem.id ?? holderItem._id;
		if (id && holderItem !== item && exclude.has(id)) return;
		if (id) {
			if (visited.has(id)) return;
			visited.add(id);
		}
		const holderType = holderTypes.find(type => type.matches({ item: holderItem }));
		if (holderType) {
			for (const currency of currencies) {
				if (currency.type !== "attribute") continue;
				add(currency, getHolderAmount(holderItem, holderType, getCurrencyKey(currency), actor || false));
			}
		}
		if (holderItem !== item && countsStacks && matchers.length) {
			const containerId = foundry.utils.getProperty(holderItem, containedPath);
			const match = matchers.find(({ matches }) => matches(holderItem, containerId));
			if (match) add(match.currency, Utilities.getItemQuantity(holderItem));
		}
		if (!actor?.items || !containedPath || !id) return;
		const inner = countsStacks && !holderType?.ignoresCurrencyItems;
		for (const child of contents.get(id) ?? []) visit(child, inner);
	};
	visit(item, true);
	return currencies.filter(currency => totals.has(currency)).map(currency => ({
		name: currency.name,
		img: currency.img,
		abbreviation: currency.abbreviation,
		quantity: Helpers.roundToDecimals(totals.get(currency), getCurrencyDecimals())
	}));
}

/**
 * The ids of the items on `actor` that store the given items, at any depth, together with the given ids.
 */
export function getItemContainers(actor, itemIds) {
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const ids = new Set(itemIds);
	if (!containedPath) return ids;
	for (const id of itemIds) {
		let containerId = foundry.utils.getProperty(actor.items.get(id), containedPath);
		while (containerId && actor.items.has(containerId) && !ids.has(containerId)) {
			ids.add(containerId);
			containerId = foundry.utils.getProperty(actor.items.get(containerId), containedPath);
		}
	}
	return ids;
}

/**
 * The ids of the items stored inside the given items on `actor`, at any depth, together with the given ids.
 */
export function getItemContents(actor, itemIds) {
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const ids = new Set(itemIds);
	if (!containedPath) return ids;
	let added = true;
	while (added) {
		added = false;
		for (const item of actor.items) {
			if (ids.has(item.id) || !ids.has(foundry.utils.getProperty(item, containedPath))) continue;
			ids.add(item.id);
			added = true;
		}
	}
	return ids;
}

/**
 * The data of every item stored inside the item with `itemId` on `actor`, at any depth.
 */
export function getStoredItemsData(actor, itemId) {
	const ids = getItemContents(actor, [itemId]);
	ids.delete(itemId);
	return Array.from(ids, id => actor.items.get(id).toObject());
}

/**
 * The money an item holds as one line of text, such as "10GP and 5SP"; empty when it holds none.
 */
export function describeMoneyHeldByItem(item, actor = item?.parent, options = {}) {
	const amounts = getMoneyHeldByItem(item, actor, options).map(entry => entry.abbreviation.replace("{#}", entry.quantity));
	return amounts.length ? new Intl.ListFormat(game.i18n.lang, { type: "conjunction" }).format(amounts) : "";
}

/**
 * Takes up to `quantity` from each source in order and returns what could not be covered.
 * Sources are `{ read(), write(amount) }`; empty or negative sources are skipped without being written.
 */
export function takeFromSources(sources, quantity) {
	let remaining = Helpers.roundToDecimals(quantity, getCurrencyDecimals());
	for (const source of sources) {
		if (remaining <= 0) break;
		const available = source.read();
		if (available <= 0) continue;
		const taken = Math.min(available, remaining);
		source.write(Helpers.roundToDecimals(available - taken, getCurrencyDecimals()));
		remaining = Helpers.roundToDecimals(remaining - taken, getCurrencyDecimals());
	}
	return Math.max(0, remaining);
}

/**
 * What can pay for a currency on the target, in spending order:
 * - attribute currencies: each store in list order, the actor's own value or the holders of a holder store in sheet
 *   order. On merchants only holders that are the merchant's money count (isPersonalHolder). Physical spaces pay a
 *   currency with an actor store from their own value only.
 * - item currencies: the target's own top-level stack, then the stacks stored inside its items
 *   (getContainedCurrencyStacks).
 *
 * Sources are:
 * - `{ kind: "attribute", path }`: the target's own attribute
 * - `{ kind: "holder", item, holderType, path }`: an amount held by a currency holder
 * - `{ kind: "stack", item, own }`: a stack of an item currency, the target's own top-level stack or one stored inside
 *   another item
 *
 * @param target
 * @param currency                            A currency entry ({ type, data })
 * @param {object} options
 * @param {Array<string>} [options.excludeHolders]   Items in the current sale or trade, which never pay
 * @param {Array<string>} [options.keepHolders]      Items inside those that stay with the target, and still pay
 */
export function getCurrencySources(target, currency, { excludeHolders = [], keepHolders = [] } = {}) {
	const actor = Utilities.getActor(target);
	if (!actor) return [];
	const kind = getActorKind(actor);
	return listCurrencySources(actor, currency, {
		holders: listCurrencyHolders(actor, kind, excludeHolders, keepHolders),
		kind,
		currencyStores: getCurrencyStores(actor),
		excludeHolders,
		keepHolders
	});
}

// `stackContext` (getStackContext) is the caller's, when it reads several currencies.
function listCurrencySources(actor, currency, {
	holders, kind, currencyStores, excludeHolders = [], keepHolders = [], stackContext = null
}) {
	if (currency.type === "item") {
		const itemData = currency.data?.item ?? currency.item;
		if (!itemData) return [];
		const topLevelItems = getTopLevelItems(actor);
		const ownStack = topLevelItems.find(item => item.id === itemData._id)
			?? Utilities.findSimilarItem(topLevelItems, itemData);
		const sources = ownStack ? [{ kind: "stack", item: ownStack, own: true }] : [];
		const stacks = stackContext
			? findContainedStacks(stackContext, itemData)
			: getContainedCurrencyStacks(actor, { data: { item: itemData } }, { kind, exclude: excludeHolders, keep: keepHolders });
		return sources.concat(stacks.map(item => ({ kind: "stack", item, own: false })));
	}

	const path = getCurrencyKey(currency);
	const entry = currencyStores.get(path) ?? ACTOR_ONLY;
	if (kind === CONSTANTS.ACTOR_KINDS.PHYSICAL && entry.actor) return [{ kind: "attribute", path }];
	const sources = [];
	for (const store of entry.stores) {
		if (store.on === "actor") {
			sources.push({ kind: "attribute", path });
			continue;
		}
		for (const { item, holderType } of holders) {
			if (holderType.id === store.holder) sources.push({ kind: "holder", item, holderType, path });
		}
	}
	return sources;
}

function readCurrencySource(actor, source) {
	if (source.kind === "attribute") return Utilities.sanitizeNumber(foundry.utils.getProperty(actor, source.path) ?? 0);
	if (source.kind === "holder") return getHolderAmount(source.item, source.holderType, source.path, actor);
	return Utilities.getItemQuantity(source.item);
}

/**
 * Where received attribute currency goes on the target. The currency's stores are tried in list order.
 * - An actor store always takes it: `{ kind: "attribute", path }`.
 * - A holder store takes it on its first holder in sheet order (on merchants, a holder that is the merchant's money):
 *   `{ kind: "holder", item, holderType, path }`. With none, a new one from the holder type's `createItem` when
 *   `allowCreate` is set, or the type has `playersCreate` and `user` owns the target, and the actor has room for it
 *   (canCreateHolderOn): `{ kind: "create", holderType, path }`.
 * Physical spaces keep a currency with an actor store on their own value. A merchant with infinite currencies takes a
 * currency without an actor store without keeping it (`{ kind: "none", path }`). Returns `null` when no store can take
 * it.
 *
 * @param target
 * @param {string} path                              The currency key
 * @param {object} options
 * @param {Array<string>} [options.excludeHolders]   Items in the current sale or trade, which never receive
 * @param {Array<string>} [options.keepHolders]      Items inside those that stay with the target, and still receive
 * @param {boolean} [options.allowCreate]            Whether a new holder may be made
 * @param {User} [options.user]                      The user whose action sends the money
 */
export function getCurrencyReceiver(target, path, {
	excludeHolders = [], keepHolders = [], allowCreate = false, user = null
} = {}) {
	const actor = Utilities.getActor(target);
	const kind = getActorKind(actor);
	const entry = getCurrencyStores(actor).get(path) ?? ACTOR_ONLY;
	if (entry.actor && kind === CONSTANTS.ACTOR_KINDS.PHYSICAL) return { kind: "attribute", path };
	if (!entry.actor && hasInfiniteCurrencies(actor, kind)) return { kind: "none", path };
	const holders = listCurrencyHolders(actor, kind, excludeHolders, keepHolders);
	const mayCreate = allowCreate || (!!user && actor.testUserPermission(user, "OWNER"));
	for (const store of entry.stores) {
		if (store.on === "actor") return { kind: "attribute", path };
		const holder = holders.find(({ holderType }) => holderType.id === store.holder);
		if (holder) return { kind: "holder", ...holder, path };
		const holderType = getHolderTypes().find(type => type.id === store.holder);
		if (!holderType?.createItem || !mayCreate || (!allowCreate && !holderType.playersCreate)) continue;
		if (canCreateHolderOn(actor, holderType)) return { kind: "create", holderType, path };
	}
	return null;
}

/**
 * Whether the target has somewhere to receive the currency, for checks in windows and dialogs before anything moves.
 */
export function canReceiveCurrency(target, path, {
	allowCreate = false, excludeHolders = [], keepHolders = [], user = null
} = {}) {
	return getCurrencyReceiver(target, path, { allowCreate, excludeHolders, keepHolders, user }) !== null;
}

// Whether a merchant, or a custom pile type registered as merchant-like, has its infiniteCurrencies flag on.
function hasInfiniteCurrencies(actor, kind = getActorKind(actor)) {
	if (kind !== CONSTANTS.ACTOR_KINDS.MERCHANT) return false;
	return !!getActorFlagData(actor)?.infiniteCurrencies;
}

/**
 * The target's currencies at their totals (getActorCurrencies with `includeHolders`), each with `sources`: what pays
 * for it, in spending order (getCurrencySources), as `{ name, quantity }`.
 */
export function getHeldCurrencyBreakdown(target, { forActor = false } = {}) {
	const actor = Utilities.getActor(target);
	const kind = getActorKind(actor);
	const ownCurrencies = getActorCurrencies(actor, { forActor, getAll: true });
	const stackContext = getStackContext(actor, { kind });
	const holders = listCurrencyHolders(actor, kind, [], [], stackContext.items);
	const currencyStores = getCurrencyStores(actor);
	const containedPath = stackContext.containedPath;
	return getActorCurrencies(actor, { forActor, getAll: true, includeHolders: true }).map(currency => {
		const sources = [];
		if (currency.type === "attribute") {
			for (const source of listCurrencySources(actor, currency, { holders, kind, currencyStores, stackContext })) {
				const quantity = readCurrencySource(actor, source);
				if (quantity) sources.push({ name: source.kind === "attribute" ? actor.name : source.item.name, quantity });
			}
		} else {
			const ownQuantity = ownCurrencies.find(ownCurrency => ownCurrency.index === currency.index)?.quantity ?? 0;
			if (ownQuantity) sources.push({ name: actor.name, quantity: ownQuantity });
			for (const stack of findContainedStacks(stackContext, currency.data?.item ?? currency.item)) {
				const container = actor.items.get(foundry.utils.getProperty(stack, containedPath));
				sources.push({ name: container?.name ?? stack.name, quantity: Utilities.getItemQuantity(stack) });
			}
		}
		return { ...currency, sources };
	});
}

export function getStringFromCurrencyAmounts(target, { attributes = {}, items = [] } = {}) {
	const actor = Utilities.getActor(target);
	const currencies = getActorCurrencies(actor, { getAll: true });
	const amounts = [];
	for (const [path, quantity] of Object.entries(attributes)) {
		const currency = currencies.find(currency => currency.type === "attribute" && currency.path === path);
		if (currency && quantity > 0) amounts.push({ abbreviation: currency.abbreviation, quantity });
	}
	for (const entry of items) {
		const itemData = entry.item ?? actor.items.get(entry._id);
		const currency = currencies.find(currency => {
			if (currency.type !== "item") return false;
			if (currency.id === entry._id) return true;
			return currency.data?.item && itemData && !Utilities.areItemsDifferent(currency.data.item, itemData);
		});
		if (currency && entry.quantity > 0) amounts.push({ abbreviation: currency.abbreviation, quantity: entry.quantity });
	}
	return getStringFromCurrencies(amounts);
}

export function canAffordExactCurrencies(target, currencies) {
	const heldCurrencies = getActorCurrencies(target, { getAll: true, includeHolders: true });
	return getPriceFromString(currencies, getCurrencyList(target)).currencies
		.filter(currency => currency.quantity > 0)
		.every(currency => {
			const held = heldCurrencies.find(heldCurrency => {
				if (heldCurrency.type !== currency.type) return false;
				if (currency.type === "attribute") return heldCurrency.path === getCurrencyKey(currency);
				return heldCurrency.data?.item && !Utilities.areItemsDifferent(heldCurrency.data.item, currency.data.item);
			});
			return (held?.quantity ?? 0) >= currency.quantity;
		});
}

/**
 * The currencies a currency dialog lists, with the amounts it starts from.
 * - `edit`: a GM setting `source`'s currencies; every currency, at its total.
 * - otherwise money moving from `source` to `target`, or onto the canvas when `target` is false: what `source` can
 *   pay. Money moving onto the canvas leaves out currencies without an actor store, unless `user` is a GM. Money moving
 *   into a physical space leaves out currencies that would need a new holder there that `user` may not create.
 */
export function getCurrencyDialogEntries(source, target = false, { edit = false, user = game.user } = {}) {
	const currencies = getActorCurrencies(source, { getAll: edit, includeHolders: true });
	if (edit) return currencies;
	return currencies.filter(currency => {
		if (currency.type !== "attribute") return true;
		if (!target) return user.isGM || !isHolderOnlyCurrency(source, currency.path);
		if (getActorKind(target) !== CONSTANTS.ACTOR_KINDS.PHYSICAL) return true;
		return canReceiveCurrency(target, currency.path, { allowCreate: user.isGM, user });
	});
}

/**
 * The data for the message refusing the currency with key `path` because `target` has nothing to hold it. The holder
 * is the first holder type the currency is kept on.
 */
export function getNothingToHoldData(target, path) {
	const actor = Utilities.getActor(target);
	const currency = getCurrencyList(actor).find(entry => getCurrencyKey(entry) === path);
	const holderId = getCurrencyStores(actor).get(path)?.stores.find(store => store.on === "holder")?.holder;
	const holderType = getHolderTypes().find(type => type.id === holderId);
	return {
		actor: actor.name,
		currency: currency ? game.i18n.localize(currency.name) : path,
		holder: holderType?.name || holderId || ""
	};
}

export function getNothingToHoldMessage(target, path) {
	return game.i18n.format("ITEM-PILES.Errors.NothingToHold", getNothingToHoldData(target, path));
}

/**
 * Sets each currency's quantity to what the actor has of it: with `includeHolders`, the total of what can pay for it
 * (getCurrencySources); without, the actor's own value or top-level stack, which is 0 for a currency without an actor
 * store.
 *
 * `currencies` are the cached entries, holding the actor's own quantities. Each entry whose quantity changes is
 * returned as a new object, and with `includeHolders` every entry is, so the cached entries keep the actor's own
 * quantities. An actor with no holder types to match, and no item currency stored inside another item, has only its own
 * values, which are read without walking its items.
 */
function addHeldCurrencies(actor, currencies, { includeHolders = false, excludeHolders = [], keepHolders = [] } = {}) {
	if (!actor) return currencies;
	const currencyStores = getCurrencyStores(actor);
	const ownValues = () => currencies.map(currency => {
		const holderOnly = (currency.type ?? "attribute") === "attribute" && currencyStores.get(currency.path)?.actor === false;
		return holderOnly && currency.quantity ? { ...currency, quantity: 0 } : currency;
	});
	if (!includeHolders) return ownValues();
	const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
	const storesItems = !!containedPath && currencies.some(currency => currency.type === "item") && actor.items.some(item => {
		const containerId = foundry.utils.getProperty(item, containedPath);
		return !!containerId && actor.items.has(containerId);
	});
	if (!getHolderTypes().length && !storesItems) return ownValues();
	const kind = getActorKind(actor);
	const stackContext = getStackContext(actor, { kind, exclude: excludeHolders, keep: keepHolders });
	const holders = listCurrencyHolders(actor, kind, excludeHolders, keepHolders, stackContext.items);
	return currencies.map(currency => {
		let total;
		if (currency.type === "item") {
			// currency.quantity is the actor's own top-level stack, so only stacks inside its items are added.
			const stacks = findContainedStacks(stackContext, currency.data?.item ?? currency.item);
			total = stacks.reduce((sum, stack) => sum + Utilities.getItemQuantity(stack), currency.quantity);
		} else {
			total = listCurrencySources(actor, currency, { holders, kind, currencyStores, stackContext })
				.reduce((sum, source) => sum + readCurrencySource(actor, source), 0);
		}
		return { ...currency, quantity: Helpers.roundToDecimals(total, getCurrencyDecimals()) };
	});
}

export function getCurrencyList(target = false, pileData = false) {
	let targetUuid = false;
	if (target) {
		targetUuid = Utilities.getUuid(target);
		if (cachedCurrencyList.has(targetUuid)) {
			return cachedCurrencyList.get(targetUuid)
		}
		const targetActor = Utilities.getActor(target);
		pileData = getActorFlagData(targetActor, { data: pileData });
	}

	const primaryCurrencies = (pileData?.overrideCurrencies || game.itempiles.API.CURRENCIES).map(c => foundry.utils.deepClone(c));
	const secondaryCurrencies = (pileData?.overrideSecondaryCurrencies || game.itempiles.API.SECONDARY_CURRENCIES).map(currency => ({
		...foundry.utils.deepClone(currency), secondary: true
	}));

	const currencies = primaryCurrencies.concat(secondaryCurrencies);

	const currencyList = currencies.map(currency => {
		currency.name = game.i18n.localize(currency.name);
		return currency;
	});
	if (target) {
		cachedCurrencyList.set(targetUuid, currencyList);
	}
	return currencyList;
}

export function getActorItemFilters(target, pileData = false) {
	if (!target) return cleanItemFilters(game.itempiles.API.ITEM_FILTERS);
	const targetUuid = Utilities.getUuid(target);
	if (cachedFilterList.has(targetUuid)) {
		return cachedFilterList.get(targetUuid)
	}
	const targetActor = Utilities.getActor(target);
	pileData = getActorFlagData(targetActor, { data: pileData });
	const itemFilters = isValidItemPile(targetActor, pileData) && pileData?.overrideItemFilters
		? cleanItemFilters(pileData.overrideItemFilters)
		: cleanItemFilters(game.itempiles.API.ITEM_FILTERS);
	cachedFilterList.set(targetUuid, itemFilters);
	return itemFilters;
}

export function getActorRequiredItemProperties(target, pileData = false) {
	if (!target) return [];
	const targetUuid = Utilities.getUuid(target);
	if (cachedRequiredPropertiesList.has(targetUuid)) {
		return cachedRequiredPropertiesList.get(targetUuid)
	}
	const targetActor = Utilities.getActor(target);
	pileData = getActorFlagData(targetActor, { data: pileData });
	const itemFilters = isValidItemPile(targetActor, pileData)
		? cleanItemFilters(pileData.requiredItemProperties)
		: [];
	cachedRequiredPropertiesList.set(targetUuid, itemFilters);
	return itemFilters;
}

export function cleanItemFilters(itemFilters) {
	return itemFilters
		? foundry.utils.duplicate(itemFilters).map(filter => {
			filter.path = filter.path.trim();
			filter.filters = (Array.isArray(filter.filters)
				? filter.filters
				: filter.filters.split(','))
				.map(string => {
					if (typeof string === "boolean") return string;
					const str = string.trim();
					if (str.toLowerCase() === "true" || str.toLowerCase() === "false") {
						return str.toLowerCase() === "true";
					}
					return str;
				});
			return filter;
		})
		: [];
}

function doesPropertyMatch(propertyValue, filterValue) {
	if (Array.isArray(propertyValue)) {
		return propertyValue.some(value => doesPropertyMatch(value, filterValue));
	}
	if (Helpers.isRealNumber(propertyValue) && Helpers.isRealNumber(Number(filterValue))) {
		return Math.abs(propertyValue - Number(filterValue)) < Number.EPSILON;
	}
	return propertyValue === filterValue;
}

export function isItemInvalid(targetActor, item, itemFilters = false) {
	const pileItemFilters = itemFilters
		? itemFilters
		: getActorItemFilters(targetActor)
	const itemData = item instanceof Item
		? item.toObject()
		: item;
	for (const filter of pileItemFilters) {
		if (!foundry.utils.hasProperty(itemData, filter.path)) continue;
		const propertyValue = foundry.utils.getProperty(itemData, filter.path);
		const filterValues = Array.isArray(filter.filters) ? filter.filters : Array.from(filter.filters);
		const foundFilterValue = filterValues.find(filterValue => doesPropertyMatch(propertyValue, filterValue));
		if (foundFilterValue) return foundFilterValue;
	}
	return false;
}

export function isItemValidBasedOnProperties(targetActor, item) {
	const pileItemRequiredProperties = getActorRequiredItemProperties(targetActor);
	const itemData = item instanceof Item
		? item.toObject()
		: item;
	for (const filter of pileItemRequiredProperties) {
		if (!foundry.utils.hasProperty(itemData, filter.path)) return false;

		const propertyValue = foundry.utils.getProperty(itemData, filter.path);
		const filterValues = Array.isArray(filter.filters) ? filter.filters : Array.from(filter.filters);

		const matchFound = filterValues.some(filterValue => doesPropertyMatch(propertyValue, filterValue));
		if (!matchFound) return false;
	}
	return true;

}

export async function checkItemType(targetActor, item, {
	errorText = "ITEM-PILES.Errors.DisallowedItemDrop",
	warningTitle = "ITEM-PILES.Dialogs.TypeWarning.Title",
	warningContent = "ITEM-PILES.Dialogs.TypeWarning.DropContent",
	runTransformer = true
} = {}) {

	const disallowedType = isItemInvalid(targetActor, item);
	if (disallowedType) {
		if (!game.user.isGM) {
			return Helpers.custom_warning(game.i18n.format(errorText, { type: disallowedType }), true)
		}

		if (SYSTEMS.DATA.ITEM_TRANSFORMER && runTransformer) {
			item = await SYSTEMS.DATA.ITEM_TRANSFORMER(item);
		}

		const newDisallowedType = isItemInvalid(targetActor, item);

		if (newDisallowedType && !hotkeyActionState.forceDropItem) {
			const force = await Dialog.confirm({
				title: game.i18n.localize(warningTitle),
				content: `<p class="item-piles-dialog">${game.i18n.format(warningContent, { type: newDisallowedType })}</p>`,
				defaultYes: false
			});
			if (!force) {
				return false;
			}
		}
	} else {
		if (SYSTEMS.DATA.ITEM_TRANSFORMER && runTransformer) {
			item = await SYSTEMS.DATA.ITEM_TRANSFORMER(item);
		}
	}

	return item;

}

export function isItemCurrency(item, { target = false, actorCurrencies = false } = {}) {
	const currencies = (actorCurrencies || getActorCurrencies(item.parent || false, {
		forActor: target, getAll: true
	}))
		.filter(currency => currency.type === "item")
		.map(item => item.data.item);

	return !!Utilities.findSimilarItem(currencies, item);
}

export function getItemCurrencyData(item, { target = false, actorCurrencies = false } = {}) {
	return (actorCurrencies || getActorCurrencies(item?.parent || false, {
		forActor: target, getAll: true
	}))
		.filter(currency => currency.type === "item")
		.find(currency => {
			return item.name === currency.data.item.name && item.type === currency.data.item.type;
		})
}

export function getItemPileTokenImage(token, {
	data = false, items = false, currencies = false
} = {}, overrideImage = null) {

	const pileDocument = Utilities.getDocument(token);

	const itemPileData = getActorFlagData(pileDocument, { data });

	const originalImg = overrideImage ?? (pileDocument instanceof TokenDocument
		? pileDocument.texture.src
		: pileDocument.prototypeToken.texture.src);

	if (!isValidItemPile(pileDocument, itemPileData) || !isItemPileLootable(pileDocument, itemPileData)) return originalImg;

	items = (items || getActorItems(pileDocument)).filter(itemData => {
		const method = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED);
		if (!method) return true;
		return !method({ item: itemData });
	});
	currencies = currencies || getActorCurrencies(pileDocument);

	const numItems = items.length + currencies.length;

	let img = originalImg;

	if (itemPileData.type === CONSTANTS.PILE_TYPES.CONTAINER) {

		img = itemPileData.lockedImage || itemPileData.closedImage || itemPileData.openedImage || itemPileData.emptyImage;

		if (itemPileData.locked && itemPileData.lockedImage) {
			img = itemPileData.lockedImage;
		} else if (itemPileData.closed && itemPileData.closedImage) {
			img = itemPileData.closedImage;
		} else if (itemPileData.emptyImage && isItemPileEmpty(pileDocument)) {
			img = itemPileData.emptyImage;
		} else if (itemPileData.openedImage) {
			img = itemPileData.openedImage;
		}

	} else if (itemPileData.displayOne && numItems === 1) {

		img = items.length > 0
			? items[0].img
			: currencies[0].img;

	} else if (itemPileData.displayOne && numItems > 1) {

		img = originalImg;

	}

	return img || originalImg;

}

export function getItemPileTokenScale(target, {
	data = false, items = false, currencies = false
} = {}, overrideScale = null) {

	const pileDocument = Utilities.getDocument(target);

	let itemPileData = getActorFlagData(pileDocument, { data });

	const baseScale = overrideScale ?? (pileDocument instanceof TokenDocument
		? pileDocument.texture.scaleX
		: pileDocument.prototypeToken.texture.scaleX);

	if (!isValidItemPile(pileDocument, itemPileData) || !isItemPileLootable(pileDocument, itemPileData)) {
		return baseScale;
	}

	items = (items || getActorItems(pileDocument)).filter(itemData => {
		const method = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED);
		if (!method) return true;
		return !method({ item: itemData });
	});
	currencies = currencies || getActorCurrencies(pileDocument);

	const numItems = items.length + currencies.length;

	if (itemPileData?.type === CONSTANTS.PILE_TYPES.CONTAINER || !itemPileData.displayOne || !itemPileData.overrideSingleItemScale || numItems > 1 || numItems === 0) {
		return baseScale;
	}

	return itemPileData.singleItemScale;

}

/**
 * Builds the texture scale portion of a token/prototype-token update.
 *
 * The scale is only included when it differs from the document's current scale. Some systems (e.g.
 * dnd5e) re-apply a creature-size scale factor whenever texture.scaleX is written, so writing back an
 * unchanged value compounds the factor (0.8 -> 0.64 for Small creatures). Omitting the keys when the
 * scale is unchanged leaves the existing scale untouched.
 *
 * @param {Actor|TokenDocument} target
 * @param {Number} scale
 * @returns {Object}
 */
export function getItemPileTokenScaleUpdate(target, scale) {
	const pileDocument = Utilities.getDocument(target);
	const currentScale = pileDocument instanceof TokenDocument
		? pileDocument.texture.scaleX
		: pileDocument.prototypeToken.texture.scaleX;
	if (scale === currentScale) return {};
	return {
		"texture.scaleX": scale,
		"texture.scaleY": scale,
	};
}

export function getItemPileName(target, { data = false, items = false, currencies = false } = {}, overrideName = null) {

	const pileDocument = Utilities.getDocument(target);

	const itemPileData = getActorFlagData(pileDocument, { data });

	let name = overrideName ?? (pileDocument instanceof TokenDocument
		? pileDocument.name
		: pileDocument.prototypeToken.name);

	if (!isValidItemPile(pileDocument, itemPileData) || !isItemPileLootable(pileDocument, itemPileData)) {
		return name;
	}

	items = (items || getActorItems(pileDocument)).filter(itemData => {
		const method = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED);
		if (!method) return true;
		return !method({ item: itemData });
	});
	currencies = currencies || getActorCurrencies(pileDocument);

	const numItems = items.length + currencies.length;

	if (itemPileData?.type === CONSTANTS.PILE_TYPES.CONTAINER || !itemPileData.displayOne || !itemPileData.showItemName || numItems > 1 || numItems === 0) {
		return name;
	}

	const item = items.length > 0
		? items[0]
		: currencies[0];
	const quantity = (items.length > 0
		? Utilities.getItemQuantity(item)
		: currencies[0]?.quantity) ?? 1

	return item.name + (quantity > 1
		? " x " + quantity
		: "");

}

export function shouldEvaluateChange(target, changes) {
	const baseFlags = foundry.utils.getProperty(changes, CONSTANTS.FLAGS.PILE) ?? false;
	const flags = getActorFlagData(target, baseFlags
		? foundry.utils.deepClone(baseFlags)
		: baseFlags);
	if (!isValidItemPile(target, flags)) return false;
	return (flags.type === CONSTANTS.PILE_TYPES.CONTAINER
			&& (flags.closedImage || flags.emptyImage || flags.openedImage || flags.lockedImage))
		|| flags.displayOne || flags.showItemName || flags.overrideSingleItemScale;
}

function getOverrideCurrencyList(flagData) {
	const currencyList = (flagData.overrideCurrencies || []).concat(flagData.overrideSecondaryCurrencies || []);
	return currencyList.length ? currencyList : false;
}

export async function updateItemPileData(target, newFlags, tokenData) {

	if (!target) return;

	const flagData = getActorFlagData(target, { data: foundry.utils.deepClone(newFlags) });
	tokenData = foundry.utils.deepClone(tokenData || {});

	let documentActor = Utilities.getActor(target);
	const documentTokens = documentActor.getActiveTokens();

	const items = getActorItems(documentActor, { itemFilters: flagData.overrideItemFilters });
	const currencies = getActorCurrencies(documentActor, { currencyList: getOverrideCurrencyList(flagData) });

	const pileData = { data: flagData, items, currencies };

	const currentFlagData = getActorFlagData(target, { useDefaults: false });

	const cleanedFlagData = cleanFlagData(flagData, {
		addRemoveFlag: true,
		existingData: currentFlagData
	});

	const sceneUpdates = documentTokens.reduce((acc, token) => {
		const tokenDocument = token.document;
		// Unlinked tokens reached through their base actor have their own contents, so their appearance is computed
		// from those; they also keep their own pile settings unless new settings are being applied explicitly.
		const viaBaseActor = !tokenDocument.actorLink && !documentActor.isToken;
		const keepOwnFlags = viaBaseActor && !newFlags;
		const tokenFlagData = keepOwnFlags ? getActorFlagData(tokenDocument) : flagData;
		if (keepOwnFlags && !isValidItemPile(tokenDocument, tokenFlagData)) return acc;
		const tokenPileData = viaBaseActor
			? {
				data: tokenFlagData,
				items: getActorItems(tokenDocument.actor, { itemFilters: tokenFlagData.overrideItemFilters }),
				currencies: getActorCurrencies(tokenDocument.actor, {
					currencyList: getOverrideCurrencyList(tokenFlagData)
				})
			}
			: pileData;
		const overrideImage = foundry.utils.getProperty(tokenData, "texture.src")
			?? foundry.utils.getProperty(tokenData, "img");
		const overrideScale = foundry.utils.getProperty(tokenData, "texture.scaleX")
			?? foundry.utils.getProperty(tokenData, "texture.scaleY")
			?? foundry.utils.getProperty(tokenData, "scale");
		const scale = getItemPileTokenScale(tokenDocument, tokenPileData, overrideScale);
		const newTokenData = foundry.utils.mergeObject(foundry.utils.deepClone(tokenData), {
			"texture.src": getItemPileTokenImage(tokenDocument, tokenPileData, overrideImage),
			"name": getItemPileName(tokenDocument, tokenPileData, tokenData?.name),
		});
		foundry.utils.mergeObject(newTokenData, getItemPileTokenScaleUpdate(tokenDocument, scale));
		const data = {
			"_id": tokenDocument.id,
			[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(),
			...newTokenData
		};
		if (!keepOwnFlags) data[CONSTANTS.FLAGS.PILE] = cleanedFlagData;
		if (!tokenDocument.actorLink && !keepOwnFlags) {
			data[CONSTANTS.ACTOR_DELTA_PROPERTY] = {
				[CONSTANTS.FLAGS.PILE]: cleanedFlagData,
				[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(),
			}
		}
		acc[tokenDocument.parent.id] ??= [];
		acc[tokenDocument.parent.id].push(foundry.utils.mergeObject({}, data));
		return acc;
	}, {});

	if (!foundry.utils.isEmpty(sceneUpdates)) {
		for (const [sceneId, updates] of Object.entries(sceneUpdates)) {
			const scene = game.scenes.get(sceneId);
			if (!scene) continue
			await scene.updateEmbeddedDocuments("Token", updates, { animate: false });
		}
	}

	if (documentActor) {
		await documentActor.update({
			[CONSTANTS.FLAGS.PILE]: cleanedFlagData,
			[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(),
			prototypeToken: {
				[CONSTANTS.FLAGS.PILE]: cleanedFlagData,
				[CONSTANTS.FLAGS.VERSION]: Helpers.getModuleVersion(),
			}
		});
	}

	return true;
}

export function cleanFlagData(flagData, { addRemoveFlag = false, existingData = false } = {}) {
	const defaults = getPileDefaults();
	const defaultKeys = Object.keys(defaults);
	const newKeys = new Set(Object.keys(flagData));
	const difference = new Set(Object.keys(foundry.utils.diffObject(flagData, defaults)));
	const toRemove = new Set(defaultKeys.filter(key => !difference.has(key) && newKeys.has(key)));
	const existingDataKeys = existingData ? new Set(Object.keys(existingData)) : false;
	if (flagData.enabled) {
		toRemove.delete("type")
	}
	if (!CONSTANTS.CUSTOM_PILE_TYPES[flagData.type]) {
		const baseKeys = new Set(defaultKeys);
		for (const key of Object.keys(flagData)) {
			if (!baseKeys.has(key)) {
				delete flagData[key];
				if (addRemoveFlag && (!existingDataKeys || existingDataKeys.has(key))) {
					Utilities.setForcedDeletion(flagData, key);
				}
			}
		}
	}
	for (const key of toRemove) {
		delete flagData[key];
		if (addRemoveFlag && (!existingDataKeys || existingDataKeys.has(key))) {
			Utilities.setForcedDeletion(flagData, key);
		}
	}
	return flagData;
}

export function cleanItemFlagData(flagData, { addRemoveFlag = false, existingData = false } = {}) {
	const defaults = Object.keys(CONSTANTS.ITEM_DEFAULTS);
	const difference = new Set(Object.keys(foundry.utils.diffObject(flagData, CONSTANTS.ITEM_DEFAULTS)));
	const toRemove = new Set(defaults.filter(key => !difference.has(key)));
	const existingDataKeys = existingData ? new Set(Object.keys(existingData)) : false;
	for (const key of toRemove) {
		delete flagData[key];
		if (addRemoveFlag && (!existingDataKeys || existingDataKeys.has(key))) {
			Utilities.setForcedDeletion(flagData, key);
		}
	}
	return flagData;
}

export function updateItemData(item, update, { returnUpdate = false, version = false } = {}) {
	const existingData = getItemFlagData(item, { useDefaults: false });
	const flagData = cleanItemFlagData(update.flags ?? {}, { addRemoveFlag: true, existingData });
	const updates = foundry.utils.mergeObject(update?.data ?? {}, {});
	foundry.utils.setProperty(updates, CONSTANTS.FLAGS.ITEM, flagData)
	foundry.utils.setProperty(updates, CONSTANTS.FLAGS.VERSION, version || Helpers.getModuleVersion())
	if (returnUpdate) {
		updates["_id"] = item?.id ?? item?._id;
		return updates;
	}
	return item.update(updates);
}

/* -------------------------- Merchant Methods ------------------------- */

export function getMerchantModifiersForActor(merchant, {
	item = false, actor = false, pileFlagData = false, itemFlagData = false, absolute = false
} = {}) {

	let {
		buyPriceModifier, sellPriceModifier, itemTypePriceModifiers, itemPriceModifiers, actorPriceModifiers
	} = getActorFlagData(merchant, { data: pileFlagData });

	if (item) {
		if (!itemFlagData) {
			itemFlagData = getItemFlagData(item);
		}

		buyPriceModifier *= itemFlagData.buyPriceModifier ?? 1.0;
		sellPriceModifier *= itemFlagData.sellPriceModifier ?? 1.0;

		const itemCustomCategory = typeof itemFlagData?.customCategory === "string"
			? itemFlagData.customCategory.trim().toLowerCase()
			: "";
		const itemTypePriceModifier = itemTypePriceModifiers
			.sort((a, b) => a.type === "custom" && b.type !== "custom"
				? -1
				: 0)
			.find(priceData => {
				if (priceData.type === "custom") {
					if (!itemCustomCategory) return false;
					const priceCategory = typeof priceData.category === "string"
						? priceData.category.trim().toLowerCase()
						: "";
					return priceCategory && priceCategory === itemCustomCategory;
				}
				return priceData.type === item.type;
			});
		if (itemTypePriceModifier) {
			buyPriceModifier = itemTypePriceModifier.override
				? itemTypePriceModifier.buyPriceModifier ?? buyPriceModifier
				: buyPriceModifier * itemTypePriceModifier.buyPriceModifier;
			sellPriceModifier = itemTypePriceModifier.override
				? itemTypePriceModifier.sellPriceModifier ?? sellPriceModifier
				: sellPriceModifier * itemTypePriceModifier.sellPriceModifier;
		}

		const itemPriceModifier = itemPriceModifiers.find(priceData => {
			const storedItem = priceData.itemData
				?? priceData.item
				?? (priceData.uuid
					? CompendiumUtilities.getItemFromCache(priceData.uuid) ?? foundry.utils.fromUuidSync(priceData.uuid)?.toObject()
					: false);
			return storedItem && !Utilities.areItemsDifferent(storedItem, item);
		});
		if (itemPriceModifier) {
			buyPriceModifier = itemPriceModifier.override
				? itemPriceModifier.buyPriceModifier ?? buyPriceModifier
				: buyPriceModifier * itemPriceModifier.buyPriceModifier;
			sellPriceModifier = itemPriceModifier.override
				? itemPriceModifier.sellPriceModifier ?? sellPriceModifier
				: sellPriceModifier * itemPriceModifier.sellPriceModifier;
		}
	}

	if (actor && actorPriceModifiers) {
		const actorSpecificModifiers = actorPriceModifiers?.find(data => data.actorUuid === Utilities.getUuid(actor) || data.actor === actor.id);
		if (actorSpecificModifiers) {
			buyPriceModifier = actorSpecificModifiers.override || absolute
				? actorSpecificModifiers.buyPriceModifier ?? buyPriceModifier
				: buyPriceModifier * actorSpecificModifiers.buyPriceModifier;
			sellPriceModifier = actorSpecificModifiers.override || absolute
				? actorSpecificModifiers.sellPriceModifier ?? sellPriceModifier
				: sellPriceModifier * actorSpecificModifiers.sellPriceModifier;
		}
	}

	if (SYSTEMS.DATA.PRICE_MODIFIER_TRANSFORMER && !absolute) {
		const modifiers = SYSTEMS.DATA.PRICE_MODIFIER_TRANSFORMER({
			buyPriceModifier, sellPriceModifier, merchant, item, actor, itemPriceModifiers, actorPriceModifiers
		});
		buyPriceModifier = modifiers.buyPriceModifier;
		sellPriceModifier = modifiers.sellPriceModifier;
	}

	return {
		buyPriceModifier: Helpers.roundToDecimals(buyPriceModifier, 2),
		sellPriceModifier: Helpers.roundToDecimals(sellPriceModifier, 2)
	}
}

function getSmallestExchangeRate(currencies) {
	const primaryCurrencies = currencies.filter(currency => !currency.secondary);
	const smallestPrimaryCurrencyExchangeRate = Math.min(...primaryCurrencies.map(currency => currency.exchangeRate));
	const allCommonExchangeRate = new Set(primaryCurrencies.map(currency => currency.exchangeRate));
	return (primaryCurrencies.length === 1 && smallestPrimaryCurrencyExchangeRate > 1) || (allCommonExchangeRate.size === 1 && smallestPrimaryCurrencyExchangeRate === 1)
		? Helpers.getSetting(SETTINGS.CURRENCY_DECIMAL_DIGITS, 0.00001)
		: smallestPrimaryCurrencyExchangeRate;
}

function getDecimalDifferenceBetweenExchangeRates(currencies) {

	const primaryCurrencies = currencies.filter(currency => !currency.secondary);

	const defaultDecimals = getCurrencyDecimals();

	if (primaryCurrencies.length === 1) {
		return defaultDecimals;
	}

	const exchangeRates = primaryCurrencies.map(curr => curr.exchangeRate);

	const uniqueExchangeRates = new Set(exchangeRates);
	if (uniqueExchangeRates.size === primaryCurrencies.length) {
		return defaultDecimals;
	}

	const smallest = Math.min(...exchangeRates);
	if (smallest >= 1) {
		return 0;
	}

	const largest = Math.max(...exchangeRates);
	const difference = (smallest / largest);
	return difference.toString().split(".")[1].length;
}

export function getPriceArray(totalCost, currencies) {

	if (!currencies) currencies = getCurrencyList()

	const primaryCurrencies = currencies.filter(currency => !currency.secondary);
	const primaryCurrency = primaryCurrencies.find(currency => currency.primary);

	const allCommonExchangeRate = new Set(primaryCurrencies.map(currency => currency.exchangeRate));

	if (primaryCurrencies.length === 1 || allCommonExchangeRate.size === 1) {
		return [{
			...primaryCurrency,
			cost: totalCost,
			baseCost: totalCost,
			maxCurrencyCost: totalCost,
			string: primaryCurrency.abbreviation.replace('{#}', totalCost)
		}]
	}

	const smallestExchangeRate = getSmallestExchangeRate(currencies);

	const prices = [];

	if (primaryCurrency.exchangeRate === smallestExchangeRate) {

		let cost = totalCost;

		for (const currency of primaryCurrencies) {

			const numCurrency = Math.floor(cost / currency.exchangeRate);

			cost = cost - (numCurrency * currency.exchangeRate);

			prices.push({
				...currency,
				cost: Math.round(numCurrency),
				baseCost: Math.round(numCurrency),
				maxCurrencyCost: Math.ceil(totalCost / currency.exchangeRate),
				string: currency.abbreviation.replace("{#}", numCurrency)
			});

		}

		return prices;

	}

	const decimals = getDecimalDifferenceBetweenExchangeRates(currencies);

	let fraction = Helpers.roundToDecimals(totalCost % 1, decimals);
	let cost = Math.round(totalCost - fraction);

	let skipPrimary = false;
	if (cost) {
		skipPrimary = true;
		prices.push({
			...primaryCurrency,
			cost: cost,
			baseCost: cost,
			maxCurrencyCost: totalCost,
			string: primaryCurrency.abbreviation.replace('{#}', cost)
		});
	}

	for (const currency of primaryCurrencies) {

		if (currency === primaryCurrency && skipPrimary) continue;

		const numCurrency = Math.floor(Helpers.roundToDecimals(fraction / currency.exchangeRate, decimals));

		fraction = Helpers.roundToDecimals(fraction - (numCurrency * currency.exchangeRate), decimals);

		prices.push({
			...currency,
			cost: Math.round(numCurrency),
			baseCost: Math.round(numCurrency),
			maxCurrencyCost: Math.ceil(totalCost / currency.exchangeRate),
			string: currency.abbreviation.replace("{#}", numCurrency)
		});
	}

	prices.sort((a, b) => b.exchangeRate - a.exchangeRate);

	return prices.map(price => {
		if (price?.quantity === undefined) {
			price.quantity = price.cost;
		}
		return price;
	});
}

export function getCurrenciesAbbreviations() {
	// Retrieve all the primary abbreviations for the check
	let primaryAbbreviationsArray = game.itempiles.API.CURRENCIES
		.filter(currency => currency.abbreviation)
		.map(currency => {
			if (currency.abbreviation?.includes("{#}")) {
				return currency.abbreviation?.replace("{#}", "");
			} else {
				return currency.abbreviation || "";
			}
		});
	let secondaryAbbreviationsArray = game.itempiles.API.SECONDARY_CURRENCIES
		.filter(currency => currency.abbreviation)
		.map(currency => {
			if (currency.abbreviation?.includes("{#}")) {
				return currency.abbreviation?.replace("{#}", "");
			} else {
				return currency.abbreviation || "";
			}
		});
	return primaryAbbreviationsArray.concat(secondaryAbbreviationsArray);
}

export function getStringFromCurrencies(currencies) {
	let allAbbreviationsArray = getCurrenciesAbbreviations();

	let priceString = currencies
		.filter(price => price.cost || price.quantity)
		.map(price => {
			let cost = price.cost || price.quantity;
			let abbreviation = price.abbreviation;
			if (!Helpers.isRealNumber(cost) || !abbreviation) {
				Helpers.custom_error(`getStringFromCurrencies | The currency element is not valid with cost '${cost}' and abbreviation '${abbreviation}'`, true);
				return "";
			}
			// Check abbreviation by case unsensitive...
			const indexAbbreviation = allAbbreviationsArray.findIndex(a => {
				return a?.replace("{#}", "")?.toLowerCase() === abbreviation?.replace("{#}", "")?.toLowerCase();
			});
			if (indexAbbreviation === -1) {
				Helpers.custom_error(`getStringFromCurrencies | The currency abbreviation '${abbreviation?.replace("{#}", "")}' is not registered`, true);
				return "";
			}
			if (price.percent && abbreviation.includes("%")) {
				abbreviation = abbreviation.replaceAll("%", "")
			}
			if (abbreviation.includes("{#}")) {
				return abbreviation.replace("{#}", cost)
			} else {
				return cost + abbreviation;
			}
		}).join(" ");

	return priceString
		? priceString.trim()
		: "";
}

export function getPriceFromString(str, currencyList = false) {

	if (!currencyList) {
		currencyList = getCurrencyList()
	}

	const currencies = foundry.utils.deepClone(currencyList)
		.map(currency => {
			currency.quantity = 0
			currency.identifier = currency.abbreviation.toLowerCase().replace("{#}", "").trim()
			return currency;
		});

	const sortedCurrencies = currencies.map(currency => `(${currency.identifier})`);
	sortedCurrencies.sort((a, b) => b.length - a.length);
	const splitBy = new RegExp("(.*?) *(" + sortedCurrencies.join("|") + ")", "g");

	const parts = [...str.split(",").join("").split(" ").join("").trim().toLowerCase().matchAll(splitBy)];

	let overallCost = 0;
	let currenciesToReturn = [];
	for (const part of parts) {
		for (const currency of currencies) {

			if (part[2] !== currency.identifier || (!currency.secondary && !currency.exchangeRate)) continue;

			let lowerCasePart = part[1].toLowerCase();
			if (lowerCasePart.startsWith("d") || lowerCasePart.match(/\d*d\d+/g)) {
				let diceParts = lowerCasePart.split("d");
				let diceQuantity = parseInt(diceParts[0]) || 1;
				let diceSize = parseInt(diceParts[1]);
				for (let i = 0; i < diceQuantity; i++) {
					let num = Math.ceil(Math.random() * diceSize);
					currency.quantity += num;
					if (!currency.secondary) overallCost += num * currency.exchangeRate;
				}
			} else {
				const roll = new Roll(part[1]).evaluateSync()
				currency.quantity = roll.total;
				if (!currency.secondary) overallCost += roll.total * currency.exchangeRate;
			}
			currenciesToReturn.push(currency);
		}
	}

	return { currencies: currenciesToReturn, overallCost };
}

export function getCostOfItem(item, defaultCurrencies = false) {

	if (!defaultCurrencies) {
		defaultCurrencies = getCurrencyList().filter(currency => !currency.secondary);
	}

	let overallCost = 0;
	let itemCost = Utilities.getItemCost(item);
	if (SYSTEMS.DATA.ITEM_COST_TRANSFORMER) {
		overallCost = SYSTEMS.DATA.ITEM_COST_TRANSFORMER(item, defaultCurrencies, SYSTEMS.DATA.ITEM_PRICE_ATTRIBUTE);
		if (overallCost === false) {
			Helpers.debug("failed to find price for item:", item)
		}
	} else if (typeof itemCost === "string" && isNaN(Number(itemCost))) {
		overallCost = getPriceFromString(itemCost, defaultCurrencies).overallCost;
	} else {
		overallCost = Number(itemCost);
	}

	return Math.max(0, overallCost);
}

// Whether two prices or currencies have the same attribute key, or both have none (item currencies).
function hasSameDataKey(a, b) {
	return (a?.data?.key ?? a?.data?.path) === (b?.data?.key ?? b?.data?.path);
}

function getItemFlagPriceData(priceData, quantity, modifier, defaultCurrencies, currencyList) {

	return priceData.map(priceGroup => {
		if (!Array.isArray(priceGroup)) priceGroup = [priceGroup];
		const itemPrices = priceGroup.map(price => {
			const itemModifier = price.fixed
				? 1
				: modifier;
			const cost = Math.round(price.quantity * itemModifier * quantity);
			let baseCost = Math.round(price.quantity * itemModifier);
			price.name = game.i18n.localize(price.name);
			if (!price.data?.item) {
				price.data.item = CompendiumUtilities.getItemFromCache(price.data.uuid);
			}

			const isRegularCurrency = !price.secondary ? currencyList.find(currency => {
				return currency.name === price.name && currency.img === price.img && (currency.data.uuid === price.data.uuid || hasSameDataKey(currency, price))
			}) : false;

			const totalCost = isRegularCurrency ? price.quantity * isRegularCurrency.exchangeRate : 0;

			return {
				...price,
				cost,
				baseCost: baseCost * (isRegularCurrency ? isRegularCurrency.exchangeRate : 1.0),
				totalCost,
				modifier: itemModifier,
				string: cost
					? price.abbreviation.replace("{#}", baseCost)
					: "",
				priceString: cost
					? price.abbreviation.replace("{#}", cost)
					: "",
				basePriceString: baseCost
					? price.abbreviation.replace("{#}", baseCost)
					: "",
				secondary: !isRegularCurrency
			};
		});

		const primaryPrices = itemPrices.filter(price => !price.secondary);
		const secondaryPrices = itemPrices.filter(price => price.secondary);
		const totalCost = primaryPrices.reduce((acc, price) => price.totalCost + acc, 0) * quantity;
		const baseCost = primaryPrices.reduce((acc, price) => price.baseCost + acc, 0) * quantity;
		const primaryCurrencyPrices = getPriceArray(totalCost, defaultCurrencies);

		const prices = primaryCurrencyPrices.filter(price => price.cost).concat(secondaryPrices);

		return {
			prices,
			basePrices: prices,
			baseCost,
			totalCost,
			priceString: prices.filter(price => price.string || price.priceString).map(price => price.string || price.priceString).join(" "),
			basePriceString: prices.filter(price => price.string || price.basePriceString).map(price => price.string || price.basePriceString).join(" "),
			maxQuantity: 0,
			quantity: quantity,
		}
	});

}

export function getPriceData({
	cost = false,
	item = false,
	seller = false,
	buyer = false,
	sellerFlagData = false,
	buyerFlagData = false,
	itemFlagData = false,
	quantity = 1,
	secondaryPrices = false,
	buyerCurrencyCache = null
} = {}) {

	let priceData = [];

	buyerFlagData = getActorFlagData(buyer, { data: buyerFlagData });
	if (!isItemPileMerchant(buyer, buyerFlagData)) {
		buyerFlagData = false;
	}

	sellerFlagData = getActorFlagData(seller, { data: sellerFlagData });
	if (!isItemPileMerchant(seller, sellerFlagData)) {
		sellerFlagData = false;
	}

	if (cost && !item) {
		item = {};
		foundry.utils.setProperty(item, game.itempiles.API.ITEM_PRICE_ATTRIBUTE, cost);
		foundry.utils.setProperty(item, CONSTANTS.FLAGS.ITEM, CONSTANTS.ITEM_DEFAULTS);
	}

	itemFlagData = itemFlagData || getItemFlagData(item);

	let merchant = sellerFlagData
		? seller
		: buyer;

	if (merchant === buyer && itemFlagData.cantBeSoldToMerchants) {
		priceData.push({
			free: false,
			basePrices: [],
			basePriceString: "",
			prices: [],
			priceString: "",
			totalCost: 0,
			baseCost: 0,
			primary: true,
			maxQuantity: 0,
			quantity
		});
		return priceData;
	}

	// Retrieve the item price modifiers
	let modifier = 1;
	if (sellerFlagData) {

		modifier = getMerchantModifiersForActor(seller, {
			item, actor: buyer, pileFlagData: sellerFlagData, itemFlagData
		}).buyPriceModifier;

	} else if (buyerFlagData) {

		const soldItemFlagData = foundry.utils.deepClone(itemFlagData);
		const merchantItem = buyer?.items ? Utilities.findSimilarItem(buyer.items, item) : false;
		if (merchantItem) {
			const merchantItemFlagData = getItemFlagData(merchantItem);
			soldItemFlagData.sellPriceModifier = merchantItemFlagData.sellPriceModifier ?? 1.0;
		}

		modifier = getMerchantModifiersForActor(buyer, {
			item, actor: seller, pileFlagData: buyerFlagData, itemFlagData: soldItemFlagData
		}).sellPriceModifier;

	}

	const currencyList = getCurrencyList(merchant);
	const currencies = getActorCurrencies(merchant, { currencyList, getAll: true });
	const defaultCurrencies = currencies.filter(currency => !currency.secondary);

	const overheadSources = [sellerFlagData?.overheadCost, itemFlagData.overheadCost].filter(source => source?.length);
	const overheadCost = overheadSources.flatMap(source => getItemFlagPriceData(source, quantity, modifier, defaultCurrencies, currencyList));
	const unitOverheadCost = overheadSources.flatMap(source => getItemFlagPriceData(source, 1, modifier, defaultCurrencies, currencyList));

	const disableNormalCost = itemFlagData.disableNormalCost && (merchant === seller || (itemFlagData.purchaseOptionsAsSellOption && !buyerFlagData?.onlyAcceptBasePrice));
	const hasOtherPrices = secondaryPrices?.length > 0 || itemFlagData.prices.filter(priceGroup => priceGroup.length).length > 0 || itemFlagData.sellPrices.filter(priceGroup => priceGroup.length).length > 0 || overheadCost.length > 0;

	// In order to easily calculate an item's total worth, we can use the smallest exchange rate and convert all prices
	// to it, in order have a stable form of exchange calculation
	const smallestExchangeRate = getSmallestExchangeRate(defaultCurrencies);
	const decimals = getDecimalDifferenceBetweenExchangeRates(defaultCurrencies);

	let overallCost = getCostOfItem(item, defaultCurrencies);

	if (itemFlagData?.free || (!disableNormalCost && (overallCost === 0 || overallCost < smallestExchangeRate) && !hasOtherPrices) || modifier <= 0) {
		priceData.push({
			free: true,
			basePrices: [],
			basePriceString: "",
			prices: [],
			priceString: "",
			totalCost: 0,
			baseCost: 0,
			primary: true,
			maxQuantity: Infinity,
			quantity: quantity
		})
		return priceData;
	}

	// If the item does include its normal cost, we calculate that here
	if (overallCost >= smallestExchangeRate && !disableNormalCost) {

		let extraCost = unitOverheadCost.map(price => price.totalCost).reduce((acc, cost) => acc + cost, 0);

		// Base prices is the displayed price, without quantity taken into account
		const baseCost = Helpers.roundToDecimals((overallCost + extraCost) * modifier, decimals);
		const basePrices = getPriceArray(baseCost, defaultCurrencies);

		// Prices is the cost with the amount of quantity taken into account, which may change the number of the different
		// types of currencies it costs (eg, an item wouldn't cost 1 gold and 100 silver, it would cost 11 gold
		let totalCost = baseCost * quantity;

		let prices = getPriceArray(totalCost, defaultCurrencies);

		if (baseCost) {

			priceData.push({
				basePrices,
				basePriceString: basePrices.filter(price => price.cost).map(price => price.string).join(" "),
				prices,
				priceString: prices.filter(price => price.cost).map(price => price.string).join(" "),
				totalCost,
				baseCost,
				primary: true,
				maxQuantity: 0,
				quantity: quantity
			});

		}
	}

	// If the item has custom prices, we include them here
	if (secondaryPrices?.length) {

		if (!priceData.length) {
			priceData.push({
				basePrices: [],
				basePriceString: "",
				prices: [],
				priceString: "",
				totalCost: 0,
				baseCost: 0,
				primary: true,
				maxQuantity: 0,
				quantity: quantity
			});
		}

		for (const secondaryPrice of secondaryPrices) {

			const itemModifier = modifier;
			const cost = Math.round(secondaryPrice.quantity * itemModifier * quantity);
			const baseCost = Math.round(secondaryPrice.quantity * itemModifier);
			secondaryPrice.name = game.i18n.localize(secondaryPrice.name);
			if (!secondaryPrice.data?.item && secondaryPrice.data.uuid) {
				secondaryPrice.data.item = CompendiumUtilities.getItemFromCache(secondaryPrice.data.uuid);
			}
			priceData[0].basePrices.push({
				...secondaryPrice,
				cost,
				baseCost,
				modifier: itemModifier,
				string: secondaryPrice.abbreviation.replace("{#}", baseCost),
				priceString: cost
					? secondaryPrice.abbreviation.replace("{#}", cost)
					: "",
				basePriceString: baseCost
					? secondaryPrice.abbreviation.replace("{#}", baseCost)
					: ""
			});
			priceData[0].prices.push({
				...secondaryPrice,
				cost,
				baseCost,
				modifier: itemModifier,
				string: secondaryPrice.abbreviation.replace("{#}", cost),
				priceString: cost
					? secondaryPrice.abbreviation.replace("{#}", cost)
					: "",
				basePriceString: baseCost
					? secondaryPrice.abbreviation.replace("{#}", baseCost)
					: ""
			});

			priceData[0].basePriceString = priceData[0].basePrices.filter(price => price.cost).map(price => price.string).join(" ");
			priceData[0].priceString = priceData[0].prices.filter(price => price.cost).map(price => price.string).join(" ");

		}

	}

	if (itemFlagData.prices.length && (merchant === seller || (itemFlagData.purchaseOptionsAsSellOption && !buyerFlagData?.onlyAcceptBasePrice))) {
		priceData = priceData.concat(getItemFlagPriceData(itemFlagData.prices, quantity, modifier, defaultCurrencies, currencyList));
	}

	if (itemFlagData.sellPrices.length && merchant === buyer && !buyerFlagData?.onlyAcceptBasePrice) {
		priceData = priceData.concat(getItemFlagPriceData(itemFlagData.sellPrices, quantity, modifier, defaultCurrencies, currencyList));
	}

	const overheadCostPrices = overheadCost.filter(price => price?.prices?.length)
		.map(price => price.prices.filter(subPrice => subPrice.secondary)).flat()
		.reduce((acc, price) => {
			const index = acc.findIndex(p => p.name === price.name && p.img === price.img && (p?.data?.uuid === price?.data?.uuid || hasSameDataKey(p, price)));
			if (index === -1) {
				acc.push(price);
			} else {
				acc[index].baseCost += price.baseCost;
				acc[index].cost += price.cost;
			}
			return acc;
		}, [])
		.map(price => ({
			...price,
			string: price.abbreviation.replace("{#}", price.cost),
		}));

	for (const price of priceData) {
		price.basePrices = price.basePrices.concat(overheadCostPrices).reduce((acc, price) => {
			const index = acc.findIndex(p => p.name === price.name && p.img === price.img && (p?.data?.uuid === price?.data?.uuid || hasSameDataKey(p, price)));
			if (index === -1) {
				acc.push(price);
			} else {
				acc[index].baseCost += price.baseCost;
				acc[index].cost += price.cost;
			}
			return acc;
		}, []);
		price.prices = price.prices.concat(overheadCostPrices).reduce((acc, price) => {
			const index = acc.findIndex(p => p.name === price.name && p.img === price.img && (p?.data?.uuid === price?.data?.uuid || hasSameDataKey(p, price)));
			if (index === -1) {
				acc.push(price);
			} else {
				acc[index].baseCost += price.baseCost;
				acc[index].cost += price.cost;
			}
			return acc;
		}, []);
		price.basePriceString = price.basePrices.filter(price => price.cost).map(price => price.string).join(" ");
		price.priceString = price.prices.filter(price => price.cost).map(price => price.string).join(" ");
	}

	// If there's a buyer, we also calculate how many of the item the buyer can afford
	if (!buyer) return priceData;

	const buyerInfiniteCurrencies = buyerFlagData?.infiniteCurrencies;
	const buyerInfiniteQuantity = buyerFlagData?.infiniteQuantity;

	// A buyerCurrencyCache is a Map shared by the price reads of one refresh, keyed by currency list.
	const recipientCurrencies = buyerCurrencyCache?.get(currencyList)
		?? getActorCurrencies(buyer, { currencyList, getAll: true, includeHolders: true });
	if (buyerCurrencyCache) buyerCurrencyCache.set(currencyList, recipientCurrencies);
	const totalCurrencies = recipientCurrencies
		.filter(currency => !currency.secondary && currency.exchangeRate !== undefined)
		.map(currency => currency.quantity * currency.exchangeRate).reduce((acc, num) => acc + num, 0);

	// For each price group, check for properties and items and make sure that the actor can afford it
	for (const priceGroup of priceData) {

		const primaryPrices = priceGroup.prices.filter(price => !price.secondary);
		const secondaryPrices = priceGroup.prices.filter(price => price.secondary);
		priceGroup.maxQuantity = Infinity;

		if (primaryPrices.length) {
			priceGroup.prices.forEach(price => {
				price.maxQuantity = Infinity;
			});
			if (!buyerInfiniteCurrencies) {
				priceGroup.maxQuantity = Math.floor(totalCurrencies / priceGroup.baseCost);
				priceGroup.prices.forEach(price => {
					price.maxQuantity = priceGroup.maxQuantity;
				});
			}
		}

		for (const price of secondaryPrices) {

			if (buyerInfiniteQuantity) {
				price.maxQuantity = Infinity;
				continue;
			}

			if (price.type === "attribute") {
				const key = getCurrencyKey(price);
				const heldCurrency = recipientCurrencies.find(currency => {
					return currency.type === "attribute" && currency.path === key;
				});
				const attributeQuantity = heldCurrency
					? heldCurrency.quantity
					: (price.data.path ? Utilities.sanitizeNumber(foundry.utils.getProperty(buyer, price.data.path)) : 0);
				price.buyerQuantity = attributeQuantity;

				if (price.percent) {
					const percent = Math.min(1, price.baseCost / 100);
					const percentQuantity = Math.max(0, Math.floor(attributeQuantity * percent));
					price.maxQuantity = percentQuantity > 0 ? Math.floor(attributeQuantity / percentQuantity) : 0;
					price.baseCost = !buyer
						? price.baseCost
						: percentQuantity;
					price.cost = !buyer
						? price.cost
						: percentQuantity * quantity;
					price.quantity = !buyer
						? price.quantity
						: percentQuantity;
				} else {
					price.maxQuantity = price.baseCost > 0 ? Math.floor(attributeQuantity / price.baseCost) : Infinity;
				}

				priceGroup.maxQuantity = Math.min(priceGroup.maxQuantity, price.maxQuantity)

			} else {
				const priceItem = price.data.item ?? CompendiumUtilities.getItemFromCache(price.data.uuid);
				const heldCurrency = priceItem && recipientCurrencies.find(currency => {
					if (currency.type !== "item" || !currency.data?.item) return false;
					return !Utilities.areItemsDifferent(currency.data.item, priceItem);
				});
				let itemQuantity = 0;
				if (heldCurrency) {
					itemQuantity = heldCurrency.quantity;
				} else if (priceItem) {
					const foundItem = Utilities.findSimilarItem(buyer.items, priceItem);
					itemQuantity = foundItem ? Utilities.getItemQuantity(foundItem) : 0;
				}
				price.buyerQuantity = itemQuantity;
				if (!itemQuantity) {
					priceGroup.maxQuantity = 0;
					priceGroup.quantity = 0;
					continue;
				}

				if (price.percent) {
					const percent = Math.min(1, price.baseCost / 100);
					const percentQuantity = Math.max(0, Math.floor(itemQuantity * percent));
					price.maxQuantity = percentQuantity > 0 ? Math.floor(itemQuantity / percentQuantity) : 0;
					price.baseCost = !buyer
						? price.baseCost
						: percentQuantity;
					price.cost = !buyer
						? price.cost
						: percentQuantity * quantity;
					price.quantity = !buyer
						? price.quantity
						: percentQuantity;
				} else {
					price.maxQuantity = price.baseCost > 0 ? Math.floor(itemQuantity / price.baseCost) : Infinity;
				}

				priceGroup.maxQuantity = Math.min(priceGroup.maxQuantity, price.maxQuantity);
			}

		}
	}

	return priceData;
}

/**
 * The price quantity that covers the item's full quantity; at least 1, so a sold-out item still shows a price.
 */
export function getWholeItemPriceQuantity(item) {
	const quantityPerPrice = foundry.utils.getProperty(item, game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE) ?? 1;
	return Math.max(1, Math.ceil(Utilities.getItemQuantity(item) / quantityPerPrice));
}

// Whether the merchant sells the item in infinite quantity: the item's own setting, or the merchant's by default.
function isItemInfiniteOnMerchant(item, merchantFlagData) {
	const itemFlagData = getItemFlagData(item);
	return {
		"default": merchantFlagData.infiniteQuantity ?? false, "yes": true, "no": false
	}[itemFlagData.infiniteQuantity ?? "default"] ?? false;
}

/**
 * The reason a merchant deal can't include the item: merchants never sell holders whose type has
 * `notSoldByMerchants`, and never buy holders whose type has `notBoughtByMerchants`, on their own or stored in an
 * item being sold.
 */
function getMerchantItemRefusal(item, { seller, buyer, sellerFlagData, buyerFlagData }) {
	if (sellerFlagData && isNotSoldByMerchants(item)) {
		return ["ITEM-PILES.Errors.MerchantDoesntSell", { merchant: Utilities.getActor(seller).name, item: item.name }];
	}
	if (buyerFlagData) {
		const actor = Utilities.getActor(seller);
		const sold = actor?.items && item.id
			? Array.from(getItemContents(actor, [item.id]), id => actor.items.get(id))
			: [item];
		const refused = sold.find(soldItem => isNotBoughtByMerchants(soldItem));
		if (refused) {
			return ["ITEM-PILES.Errors.MerchantDoesntBuy", { merchant: Utilities.getActor(buyer).name, item: refused.name }];
		}
	}
	return null;
}

/**
 * The reason a deal is refused because one side has nothing to hold money it would receive: the seller's payment, or
 * the buyer's change. Only deals between a seller and a buyer are checked.
 */
function getUnreceivableMoney(paymentData, { seller, buyer, user, tradedItemIds, keptItemIds }) {
	if (!seller || !buyer) return null;
	const receivers = [
		{ actor: seller, entries: paymentData.sellerReceive, excludeHolders: tradedItemIds, keepHolders: keptItemIds },
		{ actor: buyer, entries: paymentData.buyerChange, excludeHolders: [], keepHolders: [] }
	];
	for (const { actor, entries, excludeHolders, keepHolders } of receivers) {
		const allowCreate = canCreateHolderInDeal(actor, user);
		for (const entry of entries) {
			const path = getCurrencyKey(entry);
			if (entry.type !== "attribute" || !entry.quantity || !path) continue;
			if (canReceiveCurrency(actor, path, { allowCreate, excludeHolders, keepHolders, user })) continue;
			return ["ITEM-PILES.Errors.NothingToHold", {
				...getNothingToHoldData(actor, path), currency: game.i18n.localize(entry.name)
			}];
		}
	}
	return null;
}

export function getPaymentData({
	purchaseData = [],
	seller = false,
	buyer = false,
	sellerFlagData = false,
	buyerFlagData = false,
	user = game.user
} = {}) {

	buyerFlagData = getActorFlagData(buyer, { data: buyerFlagData });
	if (!isItemPileMerchant(buyer, buyerFlagData)) {
		buyerFlagData = false;
	}

	sellerFlagData = getActorFlagData(seller, { data: sellerFlagData });
	if (!isItemPileMerchant(seller, sellerFlagData)) {
		sellerFlagData = false;
	}

	const merchant = sellerFlagData
		? seller
		: buyer;
	const currencyList = getCurrencyList(merchant);
	const tradedItemIds = purchaseData.map(data => data.item?.id).filter(Boolean);
	const keptItemIds = Array.from(getMerchantMoneyInSoldItems(seller, tradedItemIds).kept);
	const currencies = getActorCurrencies(merchant, {
		currencyList, getAll: true, includeHolders: true, excludeHolders: tradedItemIds, keepHolders: keptItemIds
	});
	const decimals = getDecimalDifferenceBetweenExchangeRates(currencies);

	const recipientCurrencies = getActorCurrencies(buyer, { currencyList, getAll: true, includeHolders: true });

	const buyerInfiniteCurrencies = buyerFlagData?.infiniteCurrencies;

	const paymentData = purchaseData.map(data => {
			// Holders are bought and sold whole, at their full quantity and price.
			const wholeItem = !!data.item && isCurrencyHolder(data.item);
			const prices = getPriceData({
				cost: data.cost,
				item: data.item,
				secondaryPrices: data.secondaryPrices,
				seller,
				buyer,
				sellerFlagData,
				buyerFlagData,
				itemFlagData: data.itemFlagData,
				quantity: wholeItem ? getWholeItemPriceQuantity(data.item) : (data.quantity || 1)
			})[data.paymentIndex || 0];
			return {
				...prices,
				item: data.item,
				wholeItem
			};
		})
		.reduce((priceData, priceGroup) => {

			if (!priceGroup.maxQuantity && (buyer || seller) && priceData.canBuy) {
				priceData.canBuy = false;
				const reason = (buyer === merchant ? "TheyCantAfford" : "YouCantAfford");
				priceData.reasons.push([`ITEM-PILES.Applications.TradeMerchantItem.${reason}`]);
			}

			const primaryPrices = priceGroup.prices.filter(price => !price.secondary && price.cost);
			const secondaryPrices = priceGroup.prices.filter(price => price.secondary && price.cost);

			if (primaryPrices.length) {

				priceData.totalCurrencyCost = Helpers.roundToDecimals(priceData.totalCurrencyCost + priceGroup.totalCost, decimals);
				priceData.primary = true;

			}

			if (secondaryPrices.length) {

				for (const price of secondaryPrices) {

					let existingPrice = priceData.otherPrices.find(otherPrice => {
						return otherPrice.id === price.id || (otherPrice.name === price.name && otherPrice.img === price.img && otherPrice.type === price.type);
					});

					if (existingPrice) {
						existingPrice.cost += price.cost;
					} else {
						const index = priceData.otherPrices.push(price);
						existingPrice = priceData.otherPrices[index - 1];
						existingPrice.quantity = 0;
					}

					existingPrice.quantity += price.cost;
					existingPrice.buyerQuantity -= price.cost;

					if (existingPrice.buyerQuantity < 0 && priceData.canBuy) {
						priceData.canBuy = false;
						const reason = (buyer === merchant ? "TheyCantAfford" : "YouCantAfford");
						priceData.reasons.push([`ITEM-PILES.Applications.TradeMerchantItem.${reason}`]);
					}
				}
			}

			if (priceGroup.item) {

				const refusal = priceData.canBuy && getMerchantItemRefusal(priceGroup.item, {
					seller, buyer, sellerFlagData, buyerFlagData
				});
				if (refusal) {
					priceData.canBuy = false;
					priceData.reasons.push(refusal);
				}
				// The merchant's money stored in a container it sells stays with the merchant.
				const leftBehind = sellerFlagData
					? getMerchantMoneyInSoldItems(seller, [priceGroup.item.id]).kept
					: new Set();

				let items = [{ item: priceGroup.item, contained: false }];
				const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
				const itemTypeHandler = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.TRANSFER, priceGroup.item.type);
				if (itemTypeHandler) {
					const containedItems = [];
					// getPaymentData is synchronous: an async handler's promise is skipped and the items it pushed are used.
					const handlerItems = itemTypeHandler({ item: priceGroup.item, items: containedItems, raw: true });
					items = items.concat((Array.isArray(handlerItems) ? handlerItems : containedItems).map(item => ({ item, contained: true })))
				}

				for (const itemData of items) {
					if (itemData.contained && leftBehind.has(itemData.item.id ?? itemData.item._id)) continue;

					const itemQuantity = Utilities.getItemQuantity(itemData.item);

					const quantityPerPrice = foundry.utils.getProperty(itemData.item, game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE) ?? 1;

					const requiredQuantity = priceGroup.wholeItem
						? Math.max(1, itemQuantity)
						: Math.floor(priceGroup.quantity * quantityPerPrice);

					const soldOut = priceGroup.wholeItem && !itemData.contained && itemQuantity <= 0
						&& !(sellerFlagData && isItemInfiniteOnMerchant(itemData.item, sellerFlagData));
					if (priceData.canBuy && soldOut) {
						priceData.canBuy = false;
						const reason = buyer === merchant ? "You" : "They";
						priceData.reasons.push([`ITEM-PILES.Applications.TradeMerchantItem.${reason}LackQuantity`, {
							quantity: itemQuantity,
							requiredQuantity
						}]);
					}

					if (priceData.canBuy && requiredQuantity > itemQuantity && requiredQuantity > (priceGroup.maxQuantity * quantityPerPrice)) {
						priceData.canBuy = false;
						const reason = buyer === merchant ? "You" : "They";
						priceData.reasons.push([`ITEM-PILES.Applications.TradeMerchantItem.${reason}LackQuantity`, {
							quantity: itemQuantity,
							requiredQuantity
						}]);
					}

					const containerId = (containedPath && foundry.utils.getProperty(itemData.item, containedPath)) || null;

					priceData.buyerReceive.push({
						type: "item",
						name: itemData.item.name,
						img: itemData.item.img,
						quantity: itemData.contained ? itemQuantity : requiredQuantity,
						item: itemData.item,
						contained: itemData.contained,
						id: itemData.item.id ?? itemData.item._id ?? null,
						containerId: containerId
					});
				}
			}

			return priceData;

		}, {
			totalCurrencyCost: 0, canBuy: true, primary: false, finalPrices: [], otherPrices: [], reasons: [],

			buyerReceive: [], buyerChange: [], sellerReceive: [], sellerChangeGiven: []
		});

	// Each item was checked on its own above; several affordable items can still cost more than the buyer has.
	if (paymentData.canBuy && buyer && !buyerInfiniteCurrencies && paymentData.totalCurrencyCost > 0) {
		const buyerWealth = Helpers.roundToDecimals(recipientCurrencies
			.filter(currency => !currency.secondary)
			.reduce((total, currency) => total + (Number(currency.quantity) || 0) * currency.exchangeRate, 0), decimals);
		if (buyerWealth < paymentData.totalCurrencyCost) {
			paymentData.canBuy = false;
			const reason = (buyer === merchant ? "TheyCantAfford" : "YouCantAfford");
			paymentData.reasons.push([`ITEM-PILES.Applications.TradeMerchantItem.${reason}`]);
		}
	}

	if (!paymentData.canBuy) {

		paymentData.finalPrices = getPriceArray(paymentData.totalCurrencyCost)
			.filter(currency => !currency.secondary)
			.concat(paymentData.otherPrices);

		return {
			...paymentData,
			sellerReceive: paymentData.finalPrices,
		};
	}

	if (paymentData.totalCurrencyCost && !seller && !buyer) {

		paymentData.finalPrices = getPriceArray(paymentData.totalCurrencyCost, recipientCurrencies)
			.filter(currency => !currency.secondary)
			.concat(paymentData.otherPrices);

	} else if (paymentData.totalCurrencyCost) {

		// The price array that we need to fill
		const prices = getPriceArray(paymentData.totalCurrencyCost, recipientCurrencies)
			.filter(currency => !currency.secondary);

		// Currencies worth the same are priced in the primary currency alone; the buyer can still pay with the others.
		for (const currency of recipientCurrencies) {
			if (currency.secondary) continue;
			const listed = prices.some(price => {
				return price.id === currency.id || (price.name === currency.name && price.img === currency.img && price.type === currency.type);
			});
			if (!listed) prices.push({ ...currency, cost: 0, baseCost: 0, maxCurrencyCost: 0 });
		}

		// This is the target price amount we need to hit
		let priceLeft = paymentData.totalCurrencyCost;

		const inverse = prices[prices.length - 1].primary && prices[prices.length - 1].exchangeRate === 1;

		// Starting from the smallest currency increment in the price
		for (let i = prices.length - 1, j = 0; i >= 0; i--, j++) {

			const price = prices[inverse ? j : i];

			const buyerPrice = {
				...price,
				buyerQuantity: buyerInfiniteCurrencies
					? Infinity
					: price.quantity,
				quantity: 0,
				isCurrency: true
			}

			if (price.type === "item") {
				buyerPrice.item = price.data.item ?? CompendiumUtilities.getItemFromCache(price.data.uuid);
			}

			// If we have met the price target (or exceeded it, eg, we need change), populate empty entry
			if (priceLeft <= 0 || !price.cost || currencies.length === 1) {
				if (currencies.length === 1) {
					buyerPrice.quantity = price.cost;
					priceLeft = 0;
				}
				paymentData.finalPrices.push(buyerPrice);
				continue;
			}

			// If the buyer does not have enough to cover the cost, put what we can into it, otherwise all of it
			buyerPrice.quantity = buyerPrice.buyerQuantity < price.cost
				? buyerPrice.buyerQuantity
				: price.cost;

			// If it's the primary currency
			if (price.primary) {
				// And the buyer has enough of the primary currency to cover the rest of the price, use that
				const totalCurrencyValue = Helpers.roundToDecimals(buyerPrice.buyerQuantity * price.exchangeRate, decimals);
				if (totalCurrencyValue > priceLeft) {
					buyerPrice.quantity = Math.ceil(priceLeft);
				}
			}

			paymentData.finalPrices.push(buyerPrice);

			// Then adjust the remaining price - if this goes below zero, we will need change back
			priceLeft = Helpers.roundToDecimals(priceLeft - (buyerPrice.quantity * price.exchangeRate), decimals);

		}

		// If there's STILL some remaining price (eg, we haven't been able to scrounge up enough currency to pay for it)
		// we can start using the larger currencies, such as platinum in D&D 5e
		if (currencies.length > 1) {

			// Each currency either covers the rest of the price or gives all the buyer has left of it, so one pass
			// pays the price or uses up everything the buyer can pay with.
			for (const buyerPrice of paymentData.finalPrices) {

				if (priceLeft <= 0) break;

				// Skip currencies the buyer has none left of
				const buyerCurrencyQuantity = buyerPrice.buyerQuantity - buyerPrice.quantity;
				if (!(buyerCurrencyQuantity > 0)) continue;

				// Otherwise, add enough to cover the remaining cost
				const newQuantity = Math.ceil(Math.min(buyerCurrencyQuantity, priceLeft / buyerPrice.exchangeRate));
				buyerPrice.quantity += newQuantity;
				priceLeft = Helpers.roundToDecimals(priceLeft - (newQuantity * buyerPrice.exchangeRate), decimals);

			}

			if (priceLeft > 0) {
				paymentData.canBuy = false;
				const reason = (buyer === merchant ? "TheyCantAfford" : "YouCantAfford");
				paymentData.reasons.push([`ITEM-PILES.Applications.TradeMerchantItem.${reason}`]);
			}

			paymentData.finalPrices = paymentData.finalPrices.sort((a, b) => b.exchangeRate - a.exchangeRate);

			// Since the change will be negative, we'll need to flip it, since this is what we'll get back
			let change = priceLeft < 0 ? Math.abs(priceLeft) : 0;

			for (const currency of currencies) {

				if (!change) break;

				// Get the remaining price, and normalize it to this currency
				let numCurrency = Math.floor(Helpers.roundToDecimals(change / currency.exchangeRate, decimals));
				change = Helpers.roundToDecimals(change - (numCurrency * currency.exchangeRate), decimals);

				// If there's some currencies to be gotten back
				if (numCurrency) {
					// We check if we've paid with this currency
					const payment = paymentData.finalPrices.find(payment => {
						return payment.id === currency.id || (payment.name === currency.name && payment.img === currency.img && payment.type === currency.type);
					});
					if (!payment) continue;

					// If we have paid with this currency, and we're getting some back, we can do one of two things:
					if ((payment.quantity - numCurrency) >= 0) {
						// Either just subtract it from the total paid if some of our payment will still remain
						// IE, the change we got back didn't cancel out the payment
						payment.quantity -= numCurrency;
					} else {
						// Or if it does cancel out our payment, we add that to the change we'll get back and remove the payment entirely
						paymentData.buyerChange.push({
							...currency, isCurrency: true, quantity: numCurrency - payment.quantity
						});
						payment.quantity = 0;
					}
				}
			}
		}

		// Copy the final currencies that the seller will get
		paymentData.sellerReceive = paymentData.finalPrices.map(price => {
			return { ...price };
		});

		// But, we'll need to make sure they have enough change to _give_ to the buyer
		// We collate the total amount of change needed
		let changeNeeded = paymentData.buyerChange.reduce((acc, change) => {
			const currency = currencies.find(currency => {
				return change.id === currency.id || (change.name === currency.name && change.img === currency.img && change.type === currency.type);
			});
			return acc + (currency.quantity >= change.quantity
				? 0
				: (change.quantity - currency.quantity) * change.exchangeRate);
		}, 0);

		// If the seller needs give the buyer some change, we'll modify the payment they'll get to cover for it
		if (changeNeeded) {

			// If the seller is being given enough of the primary currency to cover for the cost, we use that
			const primaryCurrency = paymentData.sellerReceive.find(price => price.primary && (price.quantity * price.exchangeRate) > changeNeeded);
			if (primaryCurrency) {
				primaryCurrency.quantity--;
				changeNeeded -= 1 * primaryCurrency.exchangeRate;
			} else {
				// Otherwise, we'll use the biggest currency we can find to cover for it
				const biggestCurrency = paymentData.sellerReceive.find(price => price.quantity && (price.quantity * price.exchangeRate) > changeNeeded);
				if (biggestCurrency) {
					biggestCurrency.quantity--;
					changeNeeded -= 1 * biggestCurrency.exchangeRate;
				} else {
					console.warn("ItemPiles | getPaymentData: unable to make change, no currency in sellerReceive covers the required amount");
				}
			}

			changeNeeded = Math.abs(changeNeeded);

			// Then loop through each currency and add enough currency so that the total adds up
			for (const currency of paymentData.sellerReceive) {
				if (!changeNeeded) break;
				let numCurrency = Math.floor(Helpers.roundToDecimals(changeNeeded / currency.exchangeRate, decimals));
				changeNeeded = Helpers.roundToDecimals(changeNeeded - (numCurrency * currency.exchangeRate), decimals);
				currency.quantity += numCurrency;
			}
		}

		paymentData.sellerChangeGiven = paymentData.buyerChange.map(change => {
			const currency = currencies.find(currency => {
				return change.id === currency.id || (change.name === currency.name && change.img === currency.img && change.type === currency.type);
			});
			return {
				...change,
				quantity: Math.min(change.quantity, currency?.quantity ?? 0)
			};
		});
	}

	paymentData.finalPrices = paymentData.finalPrices.concat(paymentData.otherPrices);
	paymentData.sellerReceive = paymentData.sellerReceive.concat(paymentData.otherPrices);

	const unreceivable = getUnreceivableMoney(paymentData, { seller, buyer, user, tradedItemIds, keptItemIds });
	if (unreceivable) {
		paymentData.canBuy = false;
		paymentData.reasons.push(unreceivable);
	}

	paymentData.basePriceString = paymentData.finalPrices
		.filter(price => price.cost)
		.map(price => {
			let abbreviation = price.abbreviation;
			if (price.percent && abbreviation.includes("%")) {
				abbreviation = abbreviation.replaceAll("%", "")
			}
			return abbreviation.replace("{#}", price.cost)
		}).join(" ");

	delete paymentData.otherPrices;

	return paymentData;

}

export function isMerchantClosed(merchant, { pileData = false } = {}) {

	if (!pileData) pileData = getActorFlagData(merchant);

	const timestamp = window.SimpleCalendar.api.timestampToDate(window.SimpleCalendar.api.timestamp());

	const openTimes = pileData.openTimes.open;
	const closeTimes = pileData.openTimes.close;

	const openingTime = openTimes.hour * 60 + openTimes.minute;
	const closingTime = closeTimes.hour * 60 + closeTimes.minute;
	const currentTime = timestamp.hour * 60 + timestamp.minute;

	let isClosed = openingTime > closingTime
		? !(currentTime >= openingTime || currentTime <= closingTime)
		: !(currentTime >= openingTime && currentTime <= closingTime);

	const currentWeekday = window.SimpleCalendar.api.getCurrentWeekday();

	isClosed = isClosed || (pileData.closedDays ?? []).includes(currentWeekday.name);

	const currentDate = window.SimpleCalendar.api.currentDateTime();
	const notes = window.SimpleCalendar.api.getNotesForDay(currentDate.year, currentDate.month, currentDate.day);
	const categories = new Set(notes.map(note => foundry.utils.getProperty(note, "flags.foundryvtt-simple-calendar.noteData.categories") ?? []).deepFlatten());

	return isClosed || categories.intersection(new Set(pileData.closedHolidays ?? [])).size > 0;

}

export async function updateMerchantLog(itemPile, activityData) {

	const vaultLog = getActorLog(itemPile);

	vaultLog.push({
		...activityData, date: Date.now()
	});

	return itemPile.update({
		[CONSTANTS.FLAGS.LOG]: vaultLog
	});
}

/* ---------------------- VAULT FUNCTIONS ---------------------- */

export function getVaultGridData(vaultActor, { flagData = false, items = false } = {}) {

	const vaultFlags = getActorFlagData(vaultActor, { data: flagData });

	const vaultItems = getActorItems(vaultActor);

	let enabledCols = vaultFlags.cols;
	let enabledRows = vaultFlags.rows;

	const regularItems = (items || vaultItems).map(item => ({
		item, itemFlagData: getItemFlagData(item), quantity: Utilities.getItemQuantity(item)
	})).filter(({ itemFlagData }) => {
		return !itemFlagData.vaultExpander || !vaultFlags.vaultExpansion;
	});

	const vaultExpanders = vaultItems.map(item => ({
		item, itemFlagData: getItemFlagData(item), quantity: Utilities.getItemQuantity(item)
	})).filter(({ itemFlagData }) => {
		return itemFlagData.vaultExpander && vaultFlags.vaultExpansion;
	});

	if (vaultFlags.vaultExpansion) {

		const expansions = vaultExpanders.reduce((acc, item) => {
			acc.cols += (item.itemFlagData.addsCols ?? 0) * item.quantity;
			acc.rows += (item.itemFlagData.addsRows ?? 0) * item.quantity;
			return acc;
		}, {
			cols: vaultFlags.baseExpansionCols ?? 0, rows: vaultFlags.baseExpansionRows ?? 0
		});

		enabledCols = expansions.cols;
		enabledRows = expansions.rows;

	}

	enabledCols = Math.min(enabledCols, vaultFlags.cols);
	enabledRows = Math.min(enabledRows, vaultFlags.rows);

	const grid = Array.from(Array(enabledCols).keys()).map(() => {
		return Array.from(Array(enabledRows).keys()).map(() => {
			return null;
		})
	});

	for (const item of regularItems) {
		const { width, height } = getVaultItemDimensions(item.item, item.itemFlagData);
		for (let w = 0; w < width; w++) {
			const x = Math.max(0, Math.min(item.itemFlagData.x + w, enabledCols - 1));
			for (let h = 0; h < height; h++) {
				const y = Math.max(0, Math.min(item.itemFlagData.y + h, enabledRows - 1));
				grid[x][y] = item.item.name;
			}
		}
	}

	let freeCells = [];
	for (let x = 0; x < enabledCols; x++) {
		for (let y = 0; y < enabledRows; y++) {
			if (grid[x][y]) continue;
			freeCells.push({ x, y });
		}
	}

	return {
		totalSpaces: Math.max(0, (vaultFlags.cols * vaultFlags.rows)),
		enabledSpaces: Math.max(0, (enabledCols * enabledRows)),
		freeSpaces: Math.max(0, (enabledCols * enabledRows) - regularItems.length),
		enabledCols: enabledCols,
		enabledRows: enabledRows,
		cols: vaultFlags.cols,
		rows: vaultFlags.rows,
		items: regularItems,
		grid,
		freeCells
	}

}

export function getVaultItemDimensions(item, itemFlagData = false) {
	let { width, height, flipped } = getItemFlagData(item, itemFlagData);
	return {
		width: flipped
			? height
			: width,
		height: flipped
			? width
			: height
	}
}

export function fitItemsIntoVault(items, vaultActor, {
	mergeItems = true,
	existingItems = false,
	itemFilters = false
} = {}) {
	if (!isItemPileVault(vaultActor)) return { updates: items, deletions: [] };
	const vaultItems = existingItems || getActorItems(vaultActor, { itemFilters });
	const gridData = getVaultGridData(vaultActor, { items: existingItems });
	const updates = [];
	const deletions = [];
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		const itemData = foundry.utils.deepClone(item instanceof Item
			? item.toObject()
			: item);
		const flagData = getItemFlagData(itemData);
		const newPosition = canItemFitInVault(itemData, vaultActor, { gridData, items: vaultItems, mergeItems });
		if (typeof newPosition === "string") {
			deletions.push(item._id);
			const update = updates.find(update => update._id === newPosition);
			if (update) Utilities.setItemQuantity(update, (Utilities.getItemQuantity(update) ?? 1) + Utilities.getItemQuantity(itemData));
			continue;
		} else if (!newPosition) {
			return false;
		}
		foundry.utils.setProperty(flagData, "x", newPosition.x);
		foundry.utils.setProperty(flagData, "y", newPosition.y);
		foundry.utils.setProperty(flagData, "flipped", newPosition.flipped);
		const { width, height } = getVaultItemDimensions(item, flagData);
		for (let w = 0; w < width; w++) {
			const x = Math.max(0, Math.min(newPosition.x + w, gridData.enabledCols - 1));
			for (let h = 0; h < height; h++) {
				const y = Math.max(0, Math.min(newPosition.y + h, gridData.enabledRows - 1));
				gridData.grid[x][y] = item.name;
				const indexToDelete = gridData.freeCells.findIndex(pos => pos.x === x && pos.y === y);
				if (indexToDelete > -1) {
					gridData.freeCells.splice(indexToDelete, 1);
				}
			}
		}
		foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM, flagData);
		updates.push(itemData);
		vaultItems.push(itemData);
	}
	return {
		updates,
		deletions
	}
}

export function canItemFitInVault(item, vaultActor, {
	mergeItems = true,
	gridData = null,
	position = null,
	items = null
} = {}) {
	if (!isItemPileVault(vaultActor)) return true;
	const vaultItems = items ?? getActorItems(vaultActor);
	if (mergeItems && canItemStack(item, vaultActor)) {
		const similarItem = Utilities.findSimilarItem(vaultItems, item);
		if (similarItem) {
			const itemFlagData = getItemFlagData(similarItem);
			if (!position || areItemsColliding(position, itemFlagData)) {
				return similarItem.id ?? similarItem._id;
			}
		}
	}
	const vaultGridData = gridData ?? getVaultGridData(vaultActor, { items });
	return getNewItemsVaultPosition(item, vaultGridData, { position });
}

export function getNewItemsVaultPosition(item, gridData, { position = null } = {}) {

	const itemFlagData = getItemFlagData(item);
	let flipped = position?.flipped ?? false;
	const { grid, freeCells, enabledCols, enabledRows } = gridData;

	if (position) {
		let fitsInPosition = true;
		const { width, height } = getVaultItemDimensions(item, { ...itemFlagData, flipped });
		for (let w = 0; w < width; w++) {
			for (let h = 0; h < height; h++) {
				fitsInPosition = (position.x + w) < enabledCols
					&& (position.y + h) < enabledRows
					&& !grid[position.x + w][position.y + h];
				if (!fitsInPosition) break;
			}
			if (!fitsInPosition) break;
		}
		if (fitsInPosition) return position;
	} else {
		position = { x: 0, y: 0 };
	}

	const loops = Number(itemFlagData.width > 1 || itemFlagData.height > 1);
	for (let i = 0; i <= loops; i++) {

		const { width, height } = getVaultItemDimensions(item, { ...itemFlagData, flipped });

		const validCells = freeCells.filter(cell => {
			return ((cell.x + width) <= enabledCols) && ((cell.y + height) <= enabledRows);
		});

		const cellsToCheck = validCells.sort((a, b) => {
			const distA = Utilities.distance_between(a, position);
			const distB = Utilities.distance_between(b, position);
			return distA - distB;
		});

		if (width === 1 && height === 1 && cellsToCheck.length) {
			return cellsToCheck[0];
		}

		cellLoop:
			for (const { x, y } of cellsToCheck) {
				for (let w = 0; w < width; w++) {
					for (let h = 0; h < height; h++) {
						if (grid[x + w][y + h]) {
							continue cellLoop;
						}
					}
				}
				return { x, y, flipped };
			}
		flipped = !flipped;
	}

	return false;

}

/**
 * Gives each item about to be created in a vault a free grid cell, honouring a requested position when it is free.
 * Storing the cell lets later capacity checks see which cells are taken, whichever path added the item.
 *
 * @param {Actor} vaultActor
 * @param {Array<Object>} itemsToCreate  Item data, updated in place
 * @returns {Array<Object>}
 */
export function assignVaultPositions(vaultActor, itemsToCreate) {
	if (!isItemPileVault(vaultActor) || !itemsToCreate.length) return itemsToCreate;
	const vaultFlags = getActorFlagData(vaultActor);
	const gridData = getVaultGridData(vaultActor);
	for (const itemData of itemsToCreate) {
		const flagData = getItemFlagData(itemData);
		if (flagData.vaultExpander && vaultFlags.vaultExpansion) continue;
		const requested = Helpers.isRealNumber(flagData.x) && Helpers.isRealNumber(flagData.y)
			? { x: flagData.x, y: flagData.y, flipped: flagData.flipped }
			: null;
		const position = getNewItemsVaultPosition(itemData, gridData, { position: requested });
		if (!position) continue;
		const flipped = position.flipped ?? flagData.flipped ?? false;
		foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM + ".x", position.x);
		foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM + ".y", position.y);
		foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM + ".flipped", flipped);
		const { width, height } = getVaultItemDimensions(itemData, { ...flagData, flipped });
		for (let w = 0; w < width; w++) {
			const x = Math.min(position.x + w, gridData.enabledCols - 1);
			for (let h = 0; h < height; h++) {
				const y = Math.min(position.y + h, gridData.enabledRows - 1);
				gridData.grid[x][y] = itemData.name;
				const index = gridData.freeCells.findIndex(cell => cell.x === x && cell.y === y);
				if (index > -1) gridData.freeCells.splice(index, 1);
			}
		}
	}
	return itemsToCreate;
}

/**
 * Whether a new holder of this type fits on the actor: anywhere but a vault, or in a vault with a free grid slot
 * for it.
 */
export function canCreateHolderOn(actor, holderType) {
	if (!isItemPileVault(actor)) return true;
	return !!getNewItemsVaultPosition(createHolderItem(holderType, {}, actor), getVaultGridData(actor));
}

export function getVaultAccess(vaultActor, { flagData = false, hasRecipient = false } = {}) {

	const vaultFlags = getActorFlagData(vaultActor, { data: flagData });

	const vaultAccess = vaultFlags.vaultAccess.filter(access => {
		return foundry.utils.fromUuidSync(access.uuid)?.isOwner;
	});

	return vaultAccess.reduce((acc, access) => {
		acc.canView = acc.canView || (access.view ?? true);
		acc.canOrganize = acc.canOrganize || access.organize;
		acc.canWithdrawItems = (acc.canWithdrawItems || access.items.withdraw) && hasRecipient;
		acc.canDepositItems = (acc.canDepositItems || access.items.deposit) && hasRecipient;
		acc.canWithdrawCurrencies = (acc.canWithdrawCurrencies || access.currencies.withdraw) && hasRecipient;
		acc.canDepositCurrencies = (acc.canDepositCurrencies || access.currencies.deposit) && hasRecipient;
		return acc;
	}, {
		canView: vaultActor.isOwner || !vaultFlags.restrictVaultAccess,
		canOrganize: vaultActor.isOwner,
		canWithdrawItems: vaultActor.isOwner && hasRecipient,
		canDepositItems: vaultActor.isOwner && hasRecipient,
		canWithdrawCurrencies: vaultActor.isOwner && hasRecipient,
		canDepositCurrencies: vaultActor.isOwner && hasRecipient
	});

}

export async function updateVaultLog(itemPile, {
	actor = false, userId = false, items = [], attributes = {}, currencyDeltas = {}, withdrawal = true, vaultLogData = {},
} = {}) {

	attributes = { ...attributes, ...currencyDeltas };

	const formattedItems = [];
	const formattedCurrencies = [];

	const currencies = getActorCurrencies(itemPile, { getAll: true });

	const date = Date.now();

	for (const itemData of items) {
		if (currencies.some(currency => currency.name === itemData.item.name)) {
			formattedCurrencies.push({
				actor: actor?.name ?? false,
				user: userId,
				name: itemData.item.name,
				qty: itemData.quantity * (withdrawal
					? -1
					: 1),
				action: vaultLogData?.action ?? (withdrawal
					? "withdrew"
					: "deposited"),
				date
			});
		} else {
			const item = new Item.implementation(itemData.item);
			formattedItems.push({
				actor: actor?.name ?? false,
				user: userId,
				name: item.name,
				qty: itemData.quantity * (withdrawal
					? -1
					: 1),
				action: vaultLogData?.action ?? (withdrawal
					? "withdrew"
					: "deposited"),
				date
			});
		}
	}

	for (const [key, quantity] of Object.entries(attributes)) {
		const currency = currencies.find(currency => getCurrencyKey(currency) === key);
		if (currency) {
			formattedCurrencies.push({
				actor: actor?.name ?? false,
				user: userId,
				name: currency.name,
				qty: quantity * (withdrawal
					? -1
					: 1),
				action: vaultLogData?.action ?? (withdrawal
					? "withdrew"
					: "deposited"),
				date
			});
		}
	}

	const vaultLog = getActorLog(itemPile);

	return itemPile.update({
		[CONSTANTS.FLAGS.LOG]: formattedItems.concat(formattedCurrencies).concat(vaultLog)
	});
}

/**
 * Logs signed deltas to a vault: increases as deposits and decreases as withdrawals.
 *
 * @param {Actor} itemPile
 * @param {Object} options
 * @param {string} options.userId
 * @param {Array<{item: Object, quantity: number}>} [options.items]
 * @param {Object<string, number>} [options.attributes]  Attribute path to signed delta
 */
export async function updateVaultLogFromDeltas(itemPile, { userId, items = [], attributes = {}, currencyDeltas = {} } = {}) {
	attributes = { ...attributes, ...currencyDeltas };
	for (const withdrawal of [false, true]) {
		const matches = (quantity) => withdrawal ? quantity < 0 : quantity > 0;
		const loggedItems = items.filter(entry => matches(entry.quantity))
			.map(entry => ({ ...entry, quantity: Math.abs(entry.quantity) }));
		const loggedAttributes = Object.fromEntries(Object.entries(attributes)
			.filter(([, quantity]) => matches(quantity))
			.map(([path, quantity]) => [path, Math.abs(quantity)]));
		if (!loggedItems.length && foundry.utils.isEmpty(loggedAttributes)) continue;
		await updateVaultLog(itemPile, { userId, items: loggedItems, attributes: loggedAttributes, withdrawal });
	}
}

export function getActorLog(actor) {
	return foundry.utils.getProperty(Utilities.getActor(actor), CONSTANTS.FLAGS.LOG) || [];
}

export function getActorLogText(actor, data = false) {
	if (!data) data = getActorLog(actor);
	return data
		.sort((a, b) => {
			return b.date > a.date ? 1 : -1;
		})
		.map(log => {
			const date = new Date(log.date);
			return date.toLocaleString() + " - " + log.text.replace(/<[^>]*>/g, "");
		})
		.join("\n");
}

export function clearActorLog(actor) {
	return actor.update({
		[CONSTANTS.FLAGS.LOG]: []
	});
}

/**
 *
 * @param tableUuid
 * @param formula
 * @param resetTable
 * @param normalize
 * @param displayChat
 * @param rollData
 * @param customCategory
 * @returns {Promise<[object{ items: [], currencies: [] }]>}
 */
export async function rollTable({
	tableUuid,
	formula = false,
	resetTable = true,
	normalize = false,
	displayChat = false,
	rollData = {},
	customCategory = false
} = {}) {

	customCategory = typeof customCategory === "string" && customCategory.trim()
		? customCategory.trim()
		: false;

	const rolledItems = [];
	let currencies = [];

	const table = await foundry.utils.fromUuid(tableUuid);

	if (!tableUuid.startsWith("Compendium")) {
		if (resetTable) {
			await table.reset();
		}

		if (normalize) {
			await table.update({
				results: table.results.map(result => ({
					_id: result.id, weight: result.range[1] - (result.range[0] - 1)
				}))
			});
			await table.normalize();
		}
	}

	formula = formula || (table?.formula ?? "1");

	const roll = await new Roll(formula.toString(), rollData).evaluate({ allowInteractive: false });
	if (roll.total <= 0) {
		return { items: [], currencies: [] };
	}

	let results = [];
	if (game.modules.get("better-rolltables")?.active) {
		const brtOptions = {
			rollsAmount: roll.total,
			roll: undefined,
			displayChat: displayChat,
			recursive: true
		}
		results = (await game.modules.get("better-rolltables").api.roll(table, brtOptions)).itemsData.map(result => {
			const data = {
				documentId: result.documentId,
				text: result.description ?? (result.text || result.name),
				img: result.img,
				quantity: 1,
				toObject: function () {
					return foundry.utils.deepClone(this);
				}
			}

			if (result.documentUuid) {
				data["documentUuid"] = result.documentUuid
			} else {
				data["documentCollection"] = result.documentCollection
			}

			return data
		});
	} else {
		results = (await table.drawMany(roll.total, { displayChat, recursive: true })).results;
	}

	for (const data of results) {

		const rollData = data.toObject();

		let rolledQuantity = rollData?.quantity ?? 1;

		let item = await getItem(rollData);

		if (item instanceof RollTable) {
			const newResults = await rollTable({ tableUuid: item.uuid, resetTable, normalize, displayChat });
			rolledItems.push(...newResults.items)
		} else if (item instanceof Item) {
			const quantity = Math.max(Utilities.getItemQuantity(item) * rolledQuantity, 1);
			rolledItems.push({
				...rollData, item, quantity
			});
		} else {
			let nameCurrencies = getPriceFromString(rollData.name);
			if (nameCurrencies.currencies.some(currency => currency.quantity)) {
				currencies = nameCurrencies.currencies;
			}
		}

	}

	const items = [];

	rolledItems.forEach(newItem => {
		const existingItem = items.find((item) => {
			if (item.documentId && newItem.documentId) {
				return item.documentId === newItem.documentId;
			} else {
				return item._id === newItem._id;
			}
		});
		if (existingItem) {
			existingItem.quantity += Math.max(newItem.quantity, 1);
		} else {
			const flags = foundry.utils.getProperty(newItem.item, CONSTANTS.FLAGS.ITEM) ?? {};
			if (customCategory) {
				foundry.utils.setProperty(newItem, CONSTANTS.FLAGS.CUSTOM_CATEGORY, customCategory);
				foundry.utils.setProperty(flags, "customCategory", customCategory);
			}
			foundry.utils.setProperty(newItem, CONSTANTS.FLAGS.ITEM, flags);
			if (game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE && !foundry.utils.getProperty(newItem, game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE)) {
				foundry.utils.setProperty(newItem, game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE, Utilities.getItemQuantity(newItem.item));
			}
			items.push({
				...newItem
			});
		}
	})

	return { items, currencies };

}

export async function rollMerchantTables({ tableData = false, actor = false } = {}) {

	if (tableData && !Array.isArray(tableData)) {
		tableData = [tableData]
	} else if (!tableData && actor) {
		const flagData = getActorFlagData(actor);
		tableData = flagData.tablesForPopulate;
	} else if (!tableData && !actor) {
		return [];
	}

	let items = [];

	for (const table of tableData) {

		const rollableTable = await foundry.utils.fromUuid(table.uuid);

		if (!rollableTable) continue;

		if (!table.uuid.startsWith("Compendium")) {
			await rollableTable.reset();
		}

		let tableItems = [];
		const rawCustomCategory = table?.customCategory;
		const customCategory = typeof rawCustomCategory === "string" && rawCustomCategory.trim()
			? rawCustomCategory.trim()
			: false;

		if (table.addAll) {

			for (const [itemId, formula] of Object.entries(table.items)) {
				const roll = await new Roll(formula).evaluate({ allowInteractive: false });
				if (roll.total <= 0) continue;
				const rollResult = rollableTable.results.get(itemId).toObject();
				const potentialPack = rollResult.documentUuid
					? await foundry.utils.fromUuid(rollResult.documentUuid)
					: game.packs.get(rollResult.documentCollection);

				const typeIsRollTable = (rollResult.documentUuid ?? rollResult.documentCollection).includes("RollTable");
				if (potentialPack?.documentName === "RollTable" || typeIsRollTable) {
					const subTable = await getTable(rollResult);
					items.push(...(await rollMerchantTables({
						tableData: [{
							uuid: subTable.uuid, addAll: false, timesToRoll: roll.total, customCategory: customCategory
						}], actor
					})))
					continue;
				}
				const item = await getItem(rollResult);
				if (!item) continue;
				const quantity = roll.total * Math.max(Utilities.getItemQuantity(item), 1);
				const data = (typeof rollResult !== "string" ? rollResult : {});

				tableItems.push({
					...data,
					description: (data.description ?? data.text) || item.name,
					documentUuid: data.documentUuid ?? data.documentId,
					customCategory,
					item,
					quantity
				})
			}

		} else {

			const roll = await new Roll((table.timesToRoll ?? "1").toString()).evaluate({ allowInteractive: false });

			if (roll.total <= 0) {
				continue;
			}

			const result = await rollTable({
				tableUuid: table.uuid, formula: roll.total, customCategory: customCategory
			})

			tableItems = result.items;

			if (customCategory) {
				tableItems = tableItems.map(item => {
					foundry.utils.setProperty(item, "customCategory", customCategory)
					return item;
				});
			}

			tableItems.forEach(item => {
				item.description = (item.description ?? item.text) || item.item.name;
				item.documentUuid = item.documentUuid ?? item.documentId;
			});
		}

		tableItems.forEach(newItem => {
			const existingItem = items.find((item) => {
				if (item.documentUuid && newItem.documentUuid) {
					return item.documentUuid === newItem.documentUuid;
				} else {
					return item._id === newItem._id;
				}
			});
			if (existingItem) {
				existingItem.quantity += Math.max(newItem.quantity, 1);
			} else {
				const flags = cleanItemFlagData(foundry.utils.getProperty(newItem.item, CONSTANTS.FLAGS.ITEM) ?? {});
				if (newItem?.customCategory) {
					foundry.utils.setProperty(newItem, CONSTANTS.FLAGS.CUSTOM_CATEGORY, newItem?.customCategory);
					foundry.utils.setProperty(flags, "customCategory", newItem?.customCategory);
				}
				foundry.utils.setProperty(newItem, CONSTANTS.FLAGS.ITEM, flags);
				if (game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE && !foundry.utils.getProperty(newItem, game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE)) {
					foundry.utils.setProperty(newItem, game.itempiles.API.QUANTITY_FOR_PRICE_ATTRIBUTE, Utilities.getItemQuantity(newItem.item));
				}
				items.push({
					...newItem,
					quantity: newItem.quantity
				});
			}
		})
	}

	return items;
}

async function getTable(tableToGet) {
	let table;
	if (tableToGet.documentUuid) {
		table = await foundry.utils.fromUuid(tableToGet.documentUuid);
	} else if (tableToGet.documentCollection === "RollTable") {
		table = game.tables.get(tableToGet.documentId);
	} else {
		const compendium = game.packs.get(tableToGet.documentCollection);
		if (compendium) {
			table = await compendium.getDocument(tableToGet.documentId);
		}
	}
	return table;
}

async function getItem(rollData) {
	let item;
	const rollDataText = rollData.description ?? rollData.text;
	if (typeof rollDataText === "string" && rollDataText.match(CONSTANTS.TABLE_UUID_REGEX)) {
		const matches = [...rollDataText.matchAll(CONSTANTS.TABLE_UUID_REGEX)];
		const [firstIndex, lastIndex] = matches.reduce((acc, elem) => {
			acc[0] = Math.min(acc[0], elem.index)
			acc[1] = Math.max(acc[1], elem.index + elem[0].length)
			return acc;
		}, [Infinity, -Infinity]);
		const uuidNameMap = matches.map((elem) => {
			return [elem[1], elem[2]];
		});
		const [uuid, name] = Helpers.random_array_element(uuidNameMap);
		const itemName = rollDataText.replace(rollDataText.slice(firstIndex, lastIndex), name);
		item = await foundry.utils.fromUuid(uuid)
		const itemObj = item.toObject();
		itemObj.name = itemName;
		item = new Item.implementation(itemObj);
		rollData.description = itemName;
		rollData.img = itemObj.img;
		rollData.documentCollection = uuid.split(".").slice(1, 3).join(".");
		rollData.documentId = uuid.split(".")[4];
		rollData.documentUuid = uuid;
		return item;
	}

	if (rollData.documentUuid) {
		return await foundry.utils.fromUuid(rollData.documentUuid);
	}

	return false;
}
