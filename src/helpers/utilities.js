import * as Helpers from "./helpers.js";
import CONSTANTS from "../constants/constants.js";
import SETTINGS from "../constants/settings.js";
import { deletedActorCache } from "./caches.js";
import { SYSTEMS } from "../systems.js";

export function getActor(target) {
	if (target instanceof Actor) return target;
	let targetDoc = target;
	if (stringIsUuid(target)) {
		targetDoc = foundry.utils.fromUuidSync(target);
		if (!targetDoc && deletedActorCache.has(target)) {
			return deletedActorCache.get(target);
		}
	}
	targetDoc = getDocument(targetDoc);
	if (targetDoc instanceof Item && targetDoc.parent instanceof Actor) return targetDoc.parent;
	return targetDoc?.character ?? targetDoc?.actor ?? targetDoc;
}

/**
 * @param documentUuid
 * @returns {PlaceableObject|foundry.abstract.Document}
 */
export function getToken(documentUuid) {
	let doc = foundry.utils.fromUuidSync(documentUuid);
	doc = doc?.token ?? doc;
	return doc instanceof TokenDocument ? doc?.object ?? doc : doc;
}

export function getDocument(target) {
	if (stringIsUuid(target)) {
		target = foundry.utils.fromUuidSync(target);
	}
	return target?.document ?? target;
}

export function stringIsUuid(inId) {
	return typeof inId === "string" && (inId.match(/\./g) || []).length && !inId.endsWith(".");
}

export function getUuid(target) {
	if (stringIsUuid(target)) return target;
	const document = getDocument(target);
	return document?.uuid ?? false;
}

export function sanitizeNumber(quantity) {
	if (typeof quantity === "string") {
		quantity = quantity.replaceAll(/[^\d.]+/g, "");
	}
	const n = Number(quantity);
	return Number.isFinite(n) ? n : 0;
}

/**
 * Find and retrieves an item in a list of items
 *
 * @param {Array<Item|Object>} items
 * @param {Item|Object} findItem
 * @param {boolean/object} actorFlagData
 * @param {boolean} returnOne
 * @returns {*}
 */
export function findSimilarItem(items, findItem, {
	returnOne = true
} = {}) {

	const itemSimilarities = game.itempiles.API.ITEM_SIMILARITIES;

	let findItemData = findItem instanceof Item ? findItem.toObject() : findItem;
	findItemData = findItemData?.item ?? findItemData;
	const findItemId = findItemData?._id;

	let hasUniqueKey = false;
	for (let prop of CONSTANTS.ITEM_FORCED_UNIQUE_KEYS) {
		if (foundry.utils.getProperty(findItemData, prop)) {
			hasUniqueKey = true;
			break;
		}
	}

	const filteredItems = items
		.filter(item => {
			for (let prop of CONSTANTS.ITEM_FORCED_UNIQUE_KEYS) {
				if (foundry.utils.getProperty(item?.item ?? item, prop)) {
					return false;
				}
			}
			return true;
		})
		.filter(item => {
			const itemId = item instanceof Item ? item.id : item?.item?._id ?? item?._id ?? item?.id;
			if (itemId && findItemId && itemId === findItemId) {
				return true;
			}

			if (!itemSimilarities.some(path => foundry.utils.hasProperty(findItem, path))) {
				return false;
			}

			if (hasUniqueKey) {
				return false;
			}

			let itemData = item instanceof Item ? item.toObject() : item;
			itemData = itemData?.item ?? itemData;
			if (areItemsDifferent(itemData, findItemData)) {
				return false;
			}

			return itemSimilarities.length > 0;
		})

	return returnOne ? filteredItems?.[0] ?? false : filteredItems;

}

export function areItemsDifferent(itemA, itemB) {
	const itemSimilarities = game.itempiles.API.ITEM_SIMILARITIES;
	for (const path of itemSimilarities) {
		// A missing value and null are equivalent: stored documents fill schema defaults (e.g. system.container: null)
		// that partial item data, such as data passed to the API from macros, omits.
		if ((foundry.utils.getProperty(itemA, path) ?? null) !== (foundry.utils.getProperty(itemB, path) ?? null)) {
			return true;
		}
	}
	return false;
}

export function setSimilarityProperties(obj, item) {
	const itemData = item instanceof Item ? item.toObject() : item;
	foundry.utils.setProperty(obj, "_id", itemData._id);
	game.itempiles.API.ITEM_SIMILARITIES.forEach(prop => {
		foundry.utils.setProperty(obj, prop, foundry.utils.getProperty(itemData, prop));
	})
	return obj;
}

let itemTypesWithQuantities;

export function refreshItemTypesThatCanStack() {
	itemTypesWithQuantities = undefined;
	getItemTypesThatCanStack();
}


export function getDocumentTemplates(templateType) {
	const legacyModel = game.model?.[templateType] ?? {};
	const dataModelEntries = Object.entries(CONFIG[templateType]?.dataModels ?? {})
		.map(([k, v]) => {
			// Pass an empty source object so DataField `initial` callbacks that read
			// from the parent source (e.g. PF2e ArmySystemData's `(d) => ... d.details?.level?.value`)
			// receive an object rather than undefined. The try/catch is a defensive backstop
			// for systems whose schemas still throw - that type drops out of the dropdown
			// rather than crashing the entire SettingsApp render.
			try {
				return [k, v.schema.getInitialValue({})];
			} catch (err) {
				Helpers.debug(`Item Piles | getDocumentTemplates: failed to compute initial value for ${templateType}.${k}`, err);
				return [k, {}];
			}
		});
	return foundry.utils.mergeObject(
		legacyModel,
		Object.fromEntries(dataModelEntries),
		{ inplace: false },
	);
}


/**
 * Retrieve all system item types that can be stacked
 * @returns {Set<string>}                       The items type that can be stacked on this system
 */
export function getItemTypesThatCanStack() {

	if (!itemTypesWithQuantities) {

		itemTypesWithQuantities = new Set();

		if (game.system.id === "custom-system-builder") {
			const quantityAttribute = game.itempiles.API.ITEM_QUANTITY_ATTRIBUTE.split(".").pop();
			const itemTemplates = game.items
				.filter(_i => (_i?.isTemplateItem() || _i?.templateSystem?.isTemplate) && _i?.templateSystem?.getKeys)
				.filter(_i => _i.templateSystem.getKeys().has(quantityAttribute));
			for (const item of itemTemplates) {
				itemTypesWithQuantities.add(item.name);
			}
		}

		const unstackableItemTypes = Helpers.getSetting(SETTINGS.UNSTACKABLE_ITEM_TYPES);
		const templates = getDocumentTemplates("Item");
		const types = new Set(Object.keys(templates));
		itemTypesWithQuantities = new Set([...itemTypesWithQuantities, ...types.filter(type => {
			let itemTemplate = {
				system: foundry.utils.deepClone(templates[type])
			};
			if (itemTemplate.system?.templates?.length) {
				const templates = foundry.utils.duplicate(itemTemplate.system.templates);
				for (let template of templates) {
					itemTemplate.system = foundry.utils.mergeObject(itemTemplate.system, foundry.utils.duplicate(game.system.documentTypes.Item.templates[template]));
				}
			}
			return hasItemQuantity(itemTemplate);
		})].filter(type => !unstackableItemTypes.includes(type)));
	}

	return itemTypesWithQuantities;
}

export function isItemStackable(itemData) {
	getItemTypesThatCanStack();
	if (game.system.id === "custom-system-builder" && itemData?.system?.template) {
		const templateItem = game.items.get(itemData?.system?.template);
		if (templateItem) {
			return itemTypesWithQuantities.has(templateItem.name)
		}
	}
	return itemTypesWithQuantities.has(itemData.type);
}

/**
 * Returns a given item's quantity
 *
 * @param {Item/Object} item
 * @returns {number}
 */
export function getItemQuantity(item) {
	const itemData = item instanceof Item ? item.toObject() : item;
	return sanitizeNumber(foundry.utils.getProperty(itemData, game.itempiles.API.ITEM_QUANTITY_ATTRIBUTE));
}


/**
 * Returns the quantity requested by an entry passed to item operations. A `quantity` key is honoured on plain request
 * objects such as `{ _id, quantity }`; documents use the configured quantity attribute, because some systems give
 * their Item class a `quantity` getter with a different shape (WFRP4e returns `{ value }`).
 *
 * @param {Object|Item} entry
 * @param {Object|Item} item  The item data to read the quantity from when the entry has no explicit quantity
 * @returns {Number}
 */
export function getRequestedQuantity(entry, item = entry) {
	const explicitQuantity = entry instanceof foundry.abstract.Document ? undefined : entry?.quantity;
	return sanitizeNumber(explicitQuantity ?? getItemQuantity(item));
}

/**
 * Returns whether an item has the quantity property
 *
 * @param {Item/Object} item
 * @returns {Boolean}
 */
export function hasItemQuantity(item) {
	const itemData = item instanceof Item ? item.toObject() : item;
	return foundry.utils.hasProperty(itemData, game.itempiles.API.ITEM_QUANTITY_ATTRIBUTE);
}

/**
 * Returns a given item's quantity
 *
 * @param {Object} itemData
 * @param {Number} quantity
 * @param {Boolean} requiresExistingQuantity
 * @returns {Object}
 */
export function setItemQuantity(item, quantity, requiresExistingQuantity = false) {
	const itemData = item instanceof Item ? item.toObject() : item;
	if (!requiresExistingQuantity || getItemTypesThatCanStack().has(itemData.type) || hasItemQuantity(itemData)) {
		foundry.utils.setProperty(itemData, game.itempiles.API.ITEM_QUANTITY_ATTRIBUTE, quantity);
	}
	return itemData;
}

/**
 * Returns a given item's cost/price
 *
 * @param {Item/Object} item
 * @returns {number}
 */
export function getItemCost(item) {
	const itemData = item instanceof Item ? item.toObject() : item;
	return foundry.utils.getProperty(itemData, game.itempiles.API.ITEM_PRICE_ATTRIBUTE) ?? 0;
}

/**
 * Returns whether an item has the cost/price property
 *
 * @param {Item/Object} item
 * @returns {Boolean}
 */
export function hasItemCost(item) {
	const itemData = item instanceof Item ? item.toObject() : item;
	return foundry.utils.hasProperty(itemData, game.itempiles.API.ITEM_PRICE_ATTRIBUTE);
}

/**
 * Returns a given item's cost/price
 *
 * @param {Object} itemData
 * @param {Number} cost
 * @param {Boolean} requiresExistingCost
 * @returns {Object}
 */
export function setItemCost(item, cost, requiresExistingCost = false) {
	const itemData = item instanceof Item ? item.toObject() : item;
	if (!requiresExistingCost || hasItemCost(itemData)) {
		foundry.utils.setProperty(itemData, game.itempiles.API.ITEM_PRICE_ATTRIBUTE, cost);
	}
	return itemData
}

/**
 * Retrieves all visible tokens on a given location
 *
 * @param position
 * @returns {Array<Token>}
 */
export function getTokensAtLocation(position) {
	const tokens = [...canvas.tokens.placeables].filter(token => token?.mesh?.visible);
	return tokens.filter(token => {
		return position.x >= token.x && position.x < (token.x + (token.document.width * canvas.grid.size)) && position.y >= token.y && position.y < (token.y + (token.document.height * canvas.grid.size));
	});
}

export function distance_between_rect(p1, p2) {

	const x1 = p1.x;
	const y1 = p1.y;
	const x1b = p1.x + p1.w;
	const y1b = p1.y + p1.h;

	const x2 = p2.x;
	const y2 = p2.y;
	const x2b = p2.x + p2.w;
	const y2b = p2.y + p2.h;

	const left = x2b < x1;
	const right = x1b < x2;
	const bottom = y2b < y1;
	const top = y1b < y2;

	if (top && left) {
		return distance_between({ x: x1, y: y1b }, { x: x2b, y: y2 });
	} else if (left && bottom) {
		return distance_between({ x: x1, y: y1 }, { x: x2b, y: y2b });
	} else if (bottom && right) {
		return distance_between({ x: x1b, y: y1 }, { x: x2, y: y2b });
	} else if (right && top) {
		return distance_between({ x: x1b, y: y1b }, { x: x2, y: y2 });
	} else if (left) {
		return x1 - x2b;
	} else if (right) {
		return x2 - x1b;
	} else if (bottom) {
		return y1 - y2b;
	} else if (top) {
		return y2 - y1b;
	}

	return 0;

}

export function distance_between(a, b) {
	return new foundry.canvas.geometry.Ray(a, b).distance;
}

export function grids_between_tokens(a, b) {
	return Math.floor(distance_between_rect(a, b) / canvas.grid.size) + 1
}

export function tokens_close_enough(a, b, maxDistance) {
	const distance = grids_between_tokens(a, b);
	return maxDistance >= distance;
}

export function refreshAppsWithDocument(doc, callback) {
	const apps = Object.values(ui.windows).filter(app => app.id.endsWith(doc.id));
	for (const app of apps) {
		if (app[callback]) {
			app[callback]();
		}
	}
}

export async function runMacro(macroId, macroData) {

	// Credit to Otigon, Zhell, Gazkhan and MrVauxs for the code in this section
	let macro;
	if (macroId.startsWith("Compendium")) {
		let packArray = macroId.split(".");
		let compendium = game.packs.get(`${packArray[1]}.${packArray[2]}`);
		if (!compendium) {
			throw Helpers.custom_error(`Compendium ${packArray[1]}.${packArray[2]} was not found`);
		}
		let findMacro = (await compendium.getDocuments()).find(m => {
			return m.name === packArray[3] || m.id === packArray[3] || m.id === packArray[4];
		})
		if (!findMacro) {
			throw Helpers.custom_error(`The "${packArray[3]}" macro was not found in Compendium ${packArray[1]}.${packArray[2]}`);
		}
		macro = new Macro(findMacro?.toObject());
		macro.ownership.default = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
	} else {
		macro = game.macros.getName(macroId);
		if (!macro) {
			throw Helpers.custom_error(`Could not find macro with name "${macroId}"`);
		}
	}

	let result = false;
	try {
		result = await macro.execute(macroData);
	} catch (err) {
		Helpers.custom_warning(`Error when executing macro ${macroId}!\n${err}`, true);
	}

	return result;

}

export function getOwnedCharacters(user = game.user) {
	return game.actors.filter(actor => {
			return actor.ownership?.[user.id] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER && actor.prototypeToken.actorLink;
		})
		.sort((a, b) => {
			return b._stats.modifiedTime - a._stats.modifiedTime;
		});
}

export function getUserCharacter(user = game.user) {
	return user.character || (user.isGM ? false : (getOwnedCharacters(user)?.[0] ?? false));
}

export async function createFoldersFromNames(folders, type = "Actor") {
	let lastFolder = false;
	for (const folder of folders) {
		let actualFolder = game.folders.getName(folder);
		if (!actualFolder) {
			const folderData = { name: folder, type, sorting: 'a' };
			if (lastFolder) {
				folderData.folder = lastFolder.id;
				folderData.parent = lastFolder.id;
			}
			actualFolder = await Folder.create(folderData);
		}
		lastFolder = actualFolder;
	}

	if (lastFolder) {
		return lastFolder;
	}
}


export function getSourceActorFromDropData(dropData) {
	if (dropData.uuid) {
		const doc = foundry.utils.fromUuidSync(dropData.uuid);
		if (doc instanceof Actor) {
			return doc;
		} else if (doc instanceof TokenDocument) {
			return doc.actor;
		} else if (doc instanceof Item) {
			return doc.parent
		}
		return false;
	} else if (dropData.tokenId) {
		if (dropData.sceneId) {
			const uuid = `Scene.${dropData.sceneId}.Token.${dropData.tokenId}`;
			return foundry.utils.fromUuidSync(uuid)?.actor;
		}
		return canvas.tokens.get(dropData.tokenId)?.actor;
	} else if (dropData.actorId) {
		return game.actors.get(dropData.actorId);
	}
	return false;
}


export function deleteProperty(object, key) {
	if (!key || !object) return false;
	let target = object;
	const keys = key.split('.');
	for (let index = 0; index < keys.length; index++) {
		const p = keys[index];
		if (!target || (typeof target !== "object")) return false;
		if (index === keys.length - 1 && p in target) {
			delete target[p];
		} else if (p in target) {
			target = target[p];
		} else {
			return false;
		}
	}
	return true;
}

export function setForcedDeletion(object, key) {
	const ForcedDeletion = foundry.data.operators?.ForcedDeletion;
	if (ForcedDeletion) {
		object[key] = new ForcedDeletion();
	} else {
		object[`-=${key}`] = null;
	}
	return object;
}

export function isForcedDeletion(key, value) {
	const ForcedDeletion = foundry.data.operators?.ForcedDeletion;
	return key.startsWith("-=") || Boolean(ForcedDeletion && value instanceof ForcedDeletion);
}


export function hasItemTypeHandler(handler, itemType = "GLOBAL") {
	return !!SYSTEMS.DATA.ITEM_TYPE_HANDLERS?.[itemType]?.[handler];
}


export function getItemTypeHandler(handler, itemType = "GLOBAL") {
	return SYSTEMS.DATA.ITEM_TYPE_HANDLERS?.[itemType]?.[handler];
}


export function createUniqueId(actor) {
	let newId = foundry.utils.randomID();
	let i = 0;
	while (i < 10) {
		if (!actor.items.get(newId)) return newId;
		newId = foundry.utils.randomID();
		i++;
	}
	throw Helpers.custom_error(`Could not generate unique item ID for actor ${actor.uuid}!`)
}

export function ensureValidIds(actor, itemsToCreate) {

	const sortedItems = itemsToCreate.sort((a, b) => {
		return (hasItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.CONTENTS, b.type) - hasItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.CONTENTS, a.type));
	});

	// New ids are assigned up front so that items inside nested containers can point at their container's new id,
	// even when that container is itself contained and therefore has no entry of its own in the map below.
	const newIds = new Map();
	const newIdsByOldId = new Map();
	for (const item of sortedItems) {
		const newId = createUniqueId(actor);
		newIds.set(item, newId);
		if (item._id) newIdsByOldId.set(item._id, newId);
	}

	const idGeneratorHandler = getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.CONTAINER_ID_GENERATOR);
	const getNewContainerId = (containerId) => {
		const newContainerId = newIdsByOldId.get(containerId);
		return idGeneratorHandler ? idGeneratorHandler({ actor, containerId: newContainerId }) : newContainerId;
	};

	let itemsInContainers = sortedItems.reduce((acc, item) => {
		const handler = getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED);
		// Items without an id get their new id as their key, so each one keeps its own entry.
		const key = item._id ?? newIds.get(item);

		if (handler && handler({ item })) {

			const path = getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);

			const idRetrieverHandler = getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.CONTAINER_ID_RETRIEVER);
			const containerId = idRetrieverHandler ? idRetrieverHandler({ item }) : foundry.utils.getProperty(item, path);
			if (acc[containerId]) {
				acc[containerId].items.push(item);
				foundry.utils.setProperty(item, path, getNewContainerId(containerId));
			} else {
				foundry.utils.setProperty(item, path, newIdsByOldId.has(containerId) ? getNewContainerId(containerId) : "");
				acc[key] = {
					item,
					items: []
				}
			}

		} else {
			acc[key] = {
				item,
				items: []
			}
		}

		item._id = newIds.get(item);

		return acc;
	}, {});

	const handler = getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.CONTAINER_TRANSFORMER);
	if (handler) {
		handler({ actor, map: itemsInContainers });
	}

	return Object.values(itemsInContainers).reduce((acc, data) => {
		return acc.concat([data.item, ...data.items]);
	}, []);

}



/**
 * Render an item's sheet in read-only mode for users that don't own the item.
 *
 * Item Piles synthesizes a temporary Item document with elevated ownership for
 * the viewing user, then opens its sheet. The synthetic document is constructed
 * without a parent so that ApplicationV2's permission check reads from the item's
 * own ownership field rather than delegating to the parent actor (which the
 * viewing user does not own).
 *
 * The synthetic document is also detached from any compendium/world store, so
 * anything that triggers a write (sheet close handlers that submit forms, change
 * handlers, etc) must be suppressed - hence the AppV1 option toggles below.
 *
 * @param {Item} sourceItem               The real item being previewed.
 * @param {number} ownershipLevel         Ownership level granted to the current user (defaults to LIMITED).
 * @returns {Application|ApplicationV2|undefined}  The rendered sheet, or undefined if the original item was already owned.
 */
export function renderReadOnlyItemPreview(sourceItem, ownershipLevel = CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED) {
	if (!sourceItem) return;
	if (sourceItem.isOwner) {
		return sourceItem.sheet.render(true);
	}
	const itemData = sourceItem.toObject();
	itemData.ownership = { ...(itemData.ownership ?? {}), [game.user.id]: ownershipLevel };
	const previewItem = new Item.implementation(itemData);
	const sheet = previewItem.sheet;
	const ApplicationV2 = foundry.applications?.api?.ApplicationV2;
	const isV2 = !!ApplicationV2 && sheet instanceof ApplicationV2;
	// AppV2 derives editability from document ownership, so the ownership grant above
	// already makes the sheet read-only. AppV1 still needs the option toggles, and on AppV1
	// some systems freeze the options object, so guard against non-extensible options.
	if (!isV2 && sheet?.options && Object.isExtensible(sheet.options)) {
		sheet.options.editable = false;
		sheet.options.submitOnChange = false;
		sheet.options.submitOnClose = false;
	}
	return isV2 ? sheet.render({ force: true }) : sheet.render(true, { editable: false });
}
