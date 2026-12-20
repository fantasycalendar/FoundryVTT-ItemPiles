import * as Utilities from "./utilities.js";
import * as PileUtilities from "./pile-utilities.js";
import * as Helpers from "./helpers.js";
import ItemPileSocket from "../socket.js";
import PrivateAPI from "../API/private-api.js";
import { SYSTEMS } from "../systems.js";
import CONSTANTS from "../constants/constants.js";

const ITEM_FLAGS_KEY = CONSTANTS.FLAGS.ITEM.replace(/^flags\./, "");

// Entries whose item-piles flags set a category (restock rolls, raw item data) carry it; other entries, including
// wrapper flags that only set Hidden, use the category on the item they wrap. Anything but a string counts as none.
function getIncomingCategory(entryFlagData, itemData) {
	const category = entryFlagData && Object.hasOwn(entryFlagData, "customCategory")
		? entryFlagData.customCategory
		: foundry.utils.getProperty(itemData, CONSTANTS.FLAGS.CUSTOM_CATEGORY);
	return typeof category === "string" ? category : "";
}

// value === original + written. delta - written is the delta-only part, reported but never written.
// A money record rounds to the currency decimal digits; any other record keeps its values as calculated.
function createValueRecord(original, { money = false } = {}) {
	const value = Utilities.sanitizeNumber(original);
	return { original: value, value, delta: 0, written: 0, money };
}

function roundValue(record, value) {
	return record.money ? Helpers.roundToDecimals(value, PileUtilities.getCurrencyDecimals()) : value;
}

function applyValueChange(record, quantity, { set = false, remove = false, onlyDelta = false } = {}) {
	const current = record.value + (onlyDelta ? record.delta - record.written : 0);
	const next = set
		? Utilities.sanitizeNumber(quantity)
		: current + Math.abs(Utilities.sanitizeNumber(quantity)) * (remove ? -1 : 1);
	record.delta = roundValue(record, record.delta + next - current);
	if (!onlyDelta) {
		record.value = roundValue(record, next);
		record.written = record.delta;
	}
}

function createItemChange({ key, source, isNew, quantity, type = null, holderType = null }) {
	return {
		key,
		source,
		isNew,
		quantity: createValueRecord(quantity),
		fields: new Map(),
		itemFlagData: null,
		dataUpdates: null,
		type,
		keepIfZero: false,
		notForSaleIfZero: false,
		hasQuantityChange: false,
		holderType
	};
}

function getFieldValues(change) {
	return Object.fromEntries(Array.from(change.fields).map(([path, record]) => [path, record.value]));
}

function cleanAttributes(attributes) {
	return Array.isArray(attributes)
		? attributes
		: Object.entries(attributes).map(([path, quantity]) => ({ path, quantity }));
}

// Written item data stores only non-default item-piles flags; reported itemDeltas carry the full set.
function setCleanItemFlagData(itemData, extraFlagData = {}) {
	const existingFlagData = PileUtilities.getItemFlagData(itemData);
	const flagData = foundry.utils.mergeObject(existingFlagData, extraFlagData, { inplace: false });
	Utilities.deleteProperty(itemData, CONSTANTS.FLAGS.ITEM);
	const cleanFlagData = removeOverheadCost(PileUtilities.cleanItemFlagData(flagData));
	foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM, cleanFlagData);
	return itemData;
}

function setReportedItemFlagData(itemData, extraFlagData = {}) {
	const flagData = foundry.utils.mergeObject(PileUtilities.getItemFlagData(itemData), extraFlagData);
	Utilities.deleteProperty(itemData, CONSTANTS.FLAGS.ITEM);
	foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM, removeOverheadCost(flagData));
	return itemData;
}

// Overhead costs only apply while a merchant sells the item, so created and reported items never carry them.
function removeOverheadCost(flagData) {
	delete flagData.overheadCost;
	return flagData;
}

// Each pending number lives in exactly one record. commit() writes the very payload object prepare() returned, so
// edits made to it by pre-hook listeners are committed.
export default class Transaction {

	static #pendingInventoryMutations = Promise.resolve();

	static queueInventoryMutation(callback) {
		const mutation = this.#pendingInventoryMutations.then(callback);
		this.#pendingInventoryMutations = mutation.catch(() => {});
		return mutation;
	}

	static async commitTransfer(source, target) {
		if (Utilities.getUuid(source.document) === Utilities.getUuid(target.document)) {
			throw new Error("Item Piles | An actor cannot transfer items to itself.");
		}
		const restoreSource = source.#snapshotTransferState();
		const restoreTarget = target.#snapshotTransferState();
		let sourceStarted = false;

		try {
			const result = await target.commit();
			if (result === false) {
				throw new Error("Item Piles | An actor did not accept the item changes.");
			}
			target.#assertTransferApplied();
			sourceStarted = true;
			const sourceResult = await source.commit();
			if (sourceResult === false) {
				throw new Error("Item Piles | An actor did not accept the item removal.");
			}
			source.#assertTransferApplied();
			return result;
		} catch (error) {
			try {
				// Keep the destination copy if we can't confirm the source was restored.
				if (sourceStarted) await restoreSource();
				await restoreTarget();
			} catch (rollbackError) {
				throw new AggregateError([error, rollbackError], "Item Piles | Transfer could not be fully restored. Check both actors before retrying.");
			}
			throw error;
		}
	}

	#snapshotTransferState() {
		const { document } = this;
		const payload = this.prepare();
		const itemsAfter = new Map(
			[...payload.itemsToCreate, ...payload.itemsToUpdate].map(item => [item._id, item])
		);
		for (const id of payload.itemsToDelete) itemsAfter.set(id, undefined);
		const itemsBefore = new Map(
			Array.from(itemsAfter.keys(), id => [id, document.items.get(id)?.toObject()])
		);
		const sameQuantity = (first, second) => Boolean(first) === Boolean(second)
			&& (!first || Utilities.getItemQuantity(first) === Utilities.getItemQuantity(second));
		const attributesBefore = Object.entries(payload.documentChanges).map(([path, expected]) => {
			const current = foundry.utils.getProperty(document, path);
			// A missing or null attribute is treated as zero by appendDocumentChanges.
			return { path, expected, current };
		});

		return async () => {
			const itemsToCreate = [];
			const itemsToUpdate = [];
			const itemsToDelete = [];
			const documentChanges = {};
			for (const [id, before] of itemsBefore) {
				const current = document.items.get(id);
				if (sameQuantity(current, before)) continue;
				if (!sameQuantity(current, itemsAfter.get(id))) {
					throw new Error(`Item Piles | Item ${id} changed during the transfer and its quantity cannot be safely restored.`);
				}
				if (!before) itemsToDelete.push(id);
				else if (!current) itemsToCreate.push(before);
				else itemsToUpdate.push(Utilities.setItemQuantity({ _id: id }, Utilities.getItemQuantity(before)));
			}
			for (const { path, expected, current } of attributesBefore) {
				const value = foundry.utils.getProperty(document, path);
				if (value === current) continue;
				if (Number(value) !== expected) {
					throw new Error(`Item Piles | Currency attribute ${path} changed during the transfer and cannot be safely restored.`);
				}
				if (current === undefined) {
					const parts = path.split(".");
					const key = parts.pop();
					documentChanges[[...parts, "-=" + key].join(".")] = null;
				} else {
					documentChanges[path] = current;
				}
			}
			await PrivateAPI._commitDocumentChanges(Utilities.getUuid(document), {
				documentChanges, itemsToCreate, itemsToUpdate, itemsToDelete
			});
			for (const [id, before] of itemsBefore) {
				const current = document.items.get(id);
				if (!sameQuantity(current, before)) {
					throw new Error("Item Piles | Could not restore an item after a failed transfer.");
				}
			}
			for (const { path, current } of attributesBefore) {
				if (foundry.utils.getProperty(document, path) !== current) {
					throw new Error("Item Piles | Could not restore a currency attribute after a failed transfer.");
				}
			}
		};
	}

	#assertTransferApplied() {
		const { document } = this;
		const payload = this.prepare();
		for (const expected of [...payload.itemsToCreate, ...payload.itemsToUpdate]) {
			const item = document.items.get(expected._id);
			if (!item || Utilities.getItemQuantity(item) !== Utilities.getItemQuantity(expected)) {
				throw new Error("Item Piles | An actor did not accept the item changes.");
			}
		}
		if (payload.itemsToDelete.some(id => document.items.get(id))) {
			throw new Error("Item Piles | An actor did not accept the item removal.");
		}
		for (const [path, expected] of Object.entries(payload.documentChanges)) {
			if (Number(foundry.utils.getProperty(document, path)) !== expected) {
				throw new Error("Item Piles | An actor did not accept the currency changes.");
			}
		}
	}

	/**
	 * @param document
	 * @param {object} [options]
	 * @param {boolean} [options.allowCreate]   Whether money for a holder store with no holder to receive it may
	 *                                          create one
	 * @param {User} [options.user]             The user whose action this is, who may create holders of types players
	 *                                          can create on actors they own
	 */
	constructor(document, { allowCreate = false, user = null } = {}) {
		this.document = document;
		this.allowCreate = allowCreate;
		this.user = user;
		this.pileData = PileUtilities.getActorFlagData(this.document);
		this.attributes = new Map();
		this.embeddedDeltas = new Map();
		this.items = new Map();
		this.currencyDeltas = new Map();
		this.ownCurrencyDeltas = new Map();
		this.payload = null;
		this.created = [];
		this.refused = [];
	}

	getAttributeValueRecord(path) {
		if (!this.attributes.has(path)) {
			const money = !(this.document instanceof Item) && PileUtilities.getCurrencyKeys(this.document).has(path);
			this.attributes.set(path, createValueRecord(foundry.utils.getProperty(this.document, path), { money }));
		}
		return this.attributes.get(path);
	}

	getItemChange(item) {
		if (!this.items.has(item.id)) {
			const quantity = Utilities.getItemQuantity(item);
			this.items.set(item.id, createItemChange({ key: item.id, source: item, isNew: false, quantity }));
		}
		return this.items.get(item.id);
	}

	addItemCreation(itemData, { type = "item", holderType = null } = {}) {
		const key = foundry.utils.randomID();
		const change = createItemChange({ key, source: itemData, isNew: true, quantity: 0, type, holderType });
		this.items.set(key, change);
		return change;
	}

	getFieldValueRecord(change, path) {
		if (!change.fields.has(path)) {
			let original = 0;
			if (!change.isNew) {
				original = change.holderType
					? PileUtilities.getHolderAmount(change.source, change.holderType, path, this.document)
					: foundry.utils.getProperty(change.source, path);
			}
			change.fields.set(path, createValueRecord(original, { money: !!change.holderType }));
		}
		return change.fields.get(path);
	}

	findTargetForItem(itemData, { remove = false, type = "item" } = {}) {
		const isVault = PileUtilities.isItemPileVault(this.document, this.pileData);
		let existingItem = false;
		// A positioned vault item only stacks onto an item it collides with; it never falls back to id or similarity
		// matching.
		if (isVault && type !== "currency" && !remove) {
			const unpositioned = !Helpers.isRealNumber(foundry.utils.getProperty(itemData, CONSTANTS.FLAGS.ITEM + ".x"))
				&& !Helpers.isRealNumber(foundry.utils.getProperty(itemData, CONSTANTS.FLAGS.ITEM + ".y"));
			const similarItems = Utilities.findSimilarItem(this.document.items, itemData, { returnOne: false });
			existingItem = similarItems.find(item => {
				const fits = unpositioned || PileUtilities.areItemsColliding(item, itemData);
				return fits && PileUtilities.canItemStack(item, this.document);
			});
		} else if (remove) {
			existingItem = this.document.items.get(itemData._id ?? itemData.id)
				|| Utilities.findSimilarItem(this.document.items, itemData);
		} else {
			// Received items stack onto a top-level item first. A received currency only stacks at the top level,
			// where it counts as the document's own money.
			const topLevelItems = PileUtilities.getTopLevelItems(this.document);
			const byId = this.document.items.get(itemData._id ?? itemData.id);
			existingItem = (byId && topLevelItems.includes(byId) ? byId : false)
				|| Utilities.findSimilarItem(topLevelItems, itemData);
			if (!existingItem && type !== "currency") {
				existingItem = byId || Utilities.findSimilarItem(this.document.items, itemData);
			}
		}
		if (existingItem) return { existingItem };
		const creations = Array.from(this.items.values()).filter(change => change.isNew && !change.holderType);
		const pending = Utilities.findSimilarItem(creations.map(change => change.source), itemData);
		if (pending && PileUtilities.canItemStack(itemData, this.document)) {
			return { pendingCreation: creations.find(change => change.source === pending) };
		}
		return {};
	}

	/**
	 * @param items
	 * @param {object} options
	 * @param {boolean} [options.moved]   Whether added items are removed from a source in the same operation, which
	 *                                    keeps a holder one item at its full quantity (normalizeHolderItems)
	 * @param {boolean} [options.create]  Whether added items are always new items, never stacked onto existing ones
	 */
	async appendItemChanges(items, {
		set = false, remove = false, type = null, keepIfZero = false, onlyDelta = false, moved = false, create = false
	} = {}) {
		this.payload = null;

		const entries = remove || set ? items : PileUtilities.normalizeHolderItems(this.document, items, { moved });
		for (const data of entries) {

			const item = data.item ?? data;
			const entryType = type ?? (PileUtilities.isItemCurrency(item) ? "currency" : "item");

			let itemData = item instanceof Item ? item.toObject() : foundry.utils.deepClone(item);
			if (SYSTEMS.DATA.ITEM_TRANSFORMER && !remove) {
				itemData = await SYSTEMS.DATA.ITEM_TRANSFORMER(itemData);
			}
			let quantity = Math.abs(Utilities.getRequestedQuantity(data, itemData));
			const entryFlagData = foundry.utils.getProperty(data.flags ?? {}, ITEM_FLAGS_KEY);

			// Nothing stacks onto a holder, and a holder leaves its source whole.
			const addsHolder = !remove && PileUtilities.isCurrencyHolder(itemData);
			const { existingItem, pendingCreation } = (addsHolder || (create && !remove)) ? {} : this.findTargetForItem(itemData, { remove, type: entryType });
			if (remove && existingItem && PileUtilities.isCurrencyHolder(existingItem)) {
				quantity = Utilities.getItemQuantity(existingItem);
			}

			let change;
			if (existingItem) {
				const stacks = Utilities.getItemQuantity(existingItem) > 1
					|| PileUtilities.canItemStack(existingItem, this.document);
				change = (stacks || remove) ? this.getItemChange(existingItem) : null;
			} else if (pendingCreation) {
				change = pendingCreation;
			}

			if (!change) {
				// Removals never create items.
				if (remove) continue;
				if (!itemData._id) itemData._id = foundry.utils.randomID();
				change = this.addItemCreation(itemData, { type: entryType });
			}

			change.type ??= entryType;
			if (remove && (keepIfZero || entryType === "currency")) {
				change.keepIfZero = true;
				change.notForSaleIfZero ||= keepIfZero && entryType !== "currency";
			}
			change.hasQuantityChange = true;
			change.quantity.money ||= entryType === "currency";
			applyValueChange(change.quantity, quantity, { set, remove, onlyDelta });

			let flagData = null;
			if (entryFlagData && change.isNew) {
				flagData = entryFlagData;
			}
			if (!remove && !set && !onlyDelta && entryType !== "currency") {
				// The last item added decides the stack's category; an item without one clears it.
				flagData = { ...(flagData ?? {}), customCategory: getIncomingCategory(entryFlagData, itemData) };
			}
			if (flagData) {
				change.itemFlagData = foundry.utils.mergeObject(change.itemFlagData ?? {}, flagData, { inplace: false });
			}
		}
	}

	async appendDocumentChanges(attributes, { set = false, remove = false, onlyDelta = false } = {}) {
		this.payload = null;
		for (const { path, quantity } of cleanAttributes(attributes)) {
			applyValueChange(this.getAttributeValueRecord(path), quantity, { set, remove, onlyDelta });
		}
	}

	// The attribute currencies of the document's actor move as money, by key (getCurrencySources and
	// getCurrencyReceiver); every other path is a plain value on the document. With ownValue, a currency with a value on
	// the actor is also a plain value, so only currencies kept solely on holders move as money.
	async appendAttributeChanges(attributes, { set = false, remove = false, onlyDelta = false, ownValue = false } = {}) {
		this.payload = null;
		const currencyKeys = this.document instanceof Item
			? new Set()
			: PileUtilities.getCurrencyKeys(this.document);
		const currencies = [];
		const others = [];
		for (const { path, quantity } of cleanAttributes(attributes)) {
			const moveAsMoney = currencyKeys.has(path) && (!ownValue || PileUtilities.isHolderOnlyCurrency(this.document, path));
			if (moveAsMoney) {
				currencies.push({ type: "attribute", data: { path }, quantity });
			} else {
				others.push({ path, quantity });
			}
		}
		await this.appendCurrencyChanges(currencies, { set, remove, onlyDelta });
		await this.appendDocumentChanges(others, { set, remove, onlyDelta });
	}

	async appendEmbeddedChanges(item, attributes, { set = false, remove = false, onlyDelta = false } = {}) {
		this.payload = null;
		const change = this.getItemChange(item);
		for (const { path, quantity } of cleanAttributes(attributes)) {
			const record = this.getFieldValueRecord(change, path);
			const deltaBefore = record.delta;
			applyValueChange(record, quantity, { set, remove, onlyDelta });
			this.embeddedDeltas.set(path, roundValue(record, (this.embeddedDeltas.get(path) ?? 0) + record.delta - deltaBefore));
		}
	}

	/**
	 * Sets every attribute currency the holder holds to 0. The item itself is kept or removed by the other changes made
	 * to it.
	 */
	emptyHolder(item) {
		this.payload = null;
		const holderType = PileUtilities.getHolderTypes().find(type => type.matches({ item }));
		if (!holderType) return;
		const change = this.getItemChange(item);
		change.holderType ??= holderType;
		for (const path of PileUtilities.getHolderCurrencyKeys(holderType, this.document)) {
			applyValueChange(this.getFieldValueRecord(change, path), 0, { set: true });
		}
	}

	/**
	 * Moves the item out of the item it is stored in, onto the document's top level.
	 */
	moveToTopLevel(item) {
		const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
		if (!containedPath) return;
		this.payload = null;
		const change = this.getItemChange(item);
		change.dataUpdates = { ...(change.dataUpdates ?? {}), [containedPath]: null };
	}

	addCurrencyDelta(path, quantity, { own = false } = {}) {
		const delta = (this.currencyDeltas.get(path) ?? 0) + quantity;
		this.currencyDeltas.set(path, Helpers.roundToDecimals(delta, PileUtilities.getCurrencyDecimals()));
		if (own) this.addOwnCurrencyDelta(path, quantity);
	}

	// ownCurrencyDeltas[path] is the part of attributes[path].delta made by currency changes, all of which is also in
	// currencyDeltas. appendDeltas relies on this to move each amount exactly once.
	addOwnCurrencyDelta(path, quantity) {
		const delta = (this.ownCurrencyDeltas.get(path) ?? 0) + quantity;
		this.ownCurrencyDeltas.set(path, Helpers.roundToDecimals(delta, PileUtilities.getCurrencyDecimals()));
	}

	getCurrencyName(path) {
		const currency = PileUtilities.getCurrencyList(this.document).find(entry => PileUtilities.getCurrencyKey(entry) === path);
		return currency ? game.i18n.localize(currency.name) : path;
	}

	getCurrencySourceAccess(source) {
		if (source.kind === "attribute") {
			const record = this.getAttributeValueRecord(source.path);
			return {
				read: () => record.value,
				write: (amount) => {
					const deltaBefore = record.delta;
					applyValueChange(record, amount, { set: true });
					this.addOwnCurrencyDelta(source.path, record.delta - deltaBefore);
				}
			};
		}
		if (source.kind === "holder") {
			const change = this.getItemChange(source.item);
			change.holderType ??= source.holderType;
			change.type ??= "holder";
			const record = this.getFieldValueRecord(change, source.path);
			return {
				read: () => record.value,
				write: (amount) => applyValueChange(record, amount, { set: true })
			};
		}
		const change = this.getItemChange(source.item);
		change.type ??= source.own ? "currency" : "item";
		if (source.own) change.keepIfZero = true;
		change.quantity.money = true;
		return {
			read: () => change.quantity.value,
			write: (amount) => {
				change.hasQuantityChange = true;
				applyValueChange(change.quantity, amount, { set: true });
			}
		};
	}

	// Stores are spent in list order (getCurrencySources). A currency without an actor store is never read from or
	// written to the document itself, and a shortfall throws before anything is written.
	async appendCurrencyChanges(entries, {
		set = false, remove = false, onlyDelta = false, keepIfZero = false, excludeHolders = [], keepHolders = []
	} = {}) {
		this.payload = null;
		for (const entry of entries) {
			if (!entry.quantity && !set) continue;
			if (entry.type === "item") {
				await this.appendItemCurrencyChange(entry, { set, remove, onlyDelta, keepIfZero, excludeHolders, keepHolders });
			} else {
				this.appendAttributeCurrencyChange(entry, { set, remove, onlyDelta, excludeHolders, keepHolders });
			}
		}
	}

	async appendItemCurrencyChange(entry, { set, remove, onlyDelta, keepIfZero, excludeHolders, keepHolders }) {
		const itemData = entry.data?.item ?? entry.item;
		if (set && onlyDelta) {
			await this.appendItemChanges([{ item: itemData, quantity: entry.quantity }], {
				set, type: "currency", keepIfZero, onlyDelta
			});
			return;
		}
		let quantity = Math.abs(Utilities.sanitizeNumber(entry.quantity));
		let isRemoval = remove;
		if (set) {
			const difference = Helpers.roundToDecimals(
				Utilities.sanitizeNumber(entry.quantity) - this.getHeldAmount(entry, null, { excludeHolders, keepHolders }),
				PileUtilities.getCurrencyDecimals()
			);
			quantity = Math.abs(difference);
			isRemoval = difference < 0;
		}
		if (!quantity) return;
		if (!isRemoval || onlyDelta) {
			await this.appendItemChanges([{ item: itemData, quantity }], {
				remove: isRemoval, type: "currency", keepIfZero, onlyDelta
			});
			return;
		}
		const sources = PileUtilities.getCurrencySources(this.document, entry, { excludeHolders, keepHolders });
		const access = sources.map(source => this.getCurrencySourceAccess(source));
		const shortfall = PileUtilities.takeFromSources(access, quantity);
		if (shortfall > 0) {
			const name = game.i18n.localize(entry.name ?? itemData?.name ?? "");
			throw Helpers.custom_error(`Transaction | ${this.document.name} does not have enough ${name} to pay ${quantity}`);
		}
	}

	appendAttributeCurrencyChange(entry, { set, remove, onlyDelta, excludeHolders, keepHolders }) {
		const path = PileUtilities.getCurrencyKey(entry);
		if (!path) return;
		const holderOnly = PileUtilities.isHolderOnlyCurrency(this.document, path);

		let quantity = Math.abs(Utilities.sanitizeNumber(entry.quantity));
		let isRemoval = remove;

		if (set) {
			const target = Utilities.sanitizeNumber(entry.quantity);
			const held = this.getHeldAmount(entry, path, { excludeHolders, keepHolders });
			const difference = Helpers.roundToDecimals(target - held, PileUtilities.getCurrencyDecimals());
			quantity = Math.abs(difference);
			isRemoval = difference < 0;
		}

		if (!quantity) return;

		if (onlyDelta) {
			this.addCurrencyDelta(path, isRemoval ? -quantity : quantity, { own: !holderOnly });
			if (!holderOnly) {
				applyValueChange(this.getAttributeValueRecord(path), quantity, { remove: isRemoval, onlyDelta: true });
			}
		} else if (isRemoval) {
			this.removeAttributeCurrency(entry, path, quantity, { excludeHolders, keepHolders });
		} else {
			this.receiveAttributeCurrency(path, quantity, { excludeHolders, keepHolders });
		}
	}

	// The current total of a currency, including holders this transaction is about to create.
	getHeldAmount(entry, path, { excludeHolders = [], keepHolders = [] } = {}) {
		const heldAmounts = PileUtilities.getCurrencySources(this.document, entry, { excludeHolders, keepHolders })
			.map(source => this.getCurrencySourceAccess(source).read());
		const pendingAmounts = path
			? this.getPendingHolderCreations(path).map(change => this.getFieldValueRecord(change, path).value)
			: [];
		return heldAmounts.concat(pendingAmounts).reduce((total, amount) => total + amount, 0);
	}

	// A shortfall throws before anything is written, so the whole operation is refused.
	removeAttributeCurrency(entry, path, quantity, { excludeHolders, keepHolders }) {
		this.addCurrencyDelta(path, -quantity);
		const sources = PileUtilities.getCurrencySources(this.document, entry, { excludeHolders, keepHolders });
		const access = sources.map(source => this.getCurrencySourceAccess(source));
		const shortfall = PileUtilities.takeFromSources(access, quantity);
		if (shortfall <= 0) return;
		const message = `${this.document.name} does not have enough ${this.getCurrencyName(path)} to pay ${quantity}`;
		throw Helpers.custom_error(`Transaction | ${message}`);
	}

	receiveAttributeCurrency(path, quantity, { excludeHolders, keepHolders }) {
		this.addCurrencyDelta(path, quantity);
		const receiver = PileUtilities.getCurrencyReceiver(this.document, path, {
			excludeHolders, keepHolders, allowCreate: this.allowCreate, user: this.user
		});
		if (!receiver) {
			throw Helpers.custom_error(PileUtilities.getNothingToHoldMessage(this.document, path));
		}
		// An infinite-currency merchant stores no money: the amount is only recorded in currencyDeltas (above).
		if (receiver.kind === "none") return;
		if (receiver.kind === "attribute") {
			applyValueChange(this.getAttributeValueRecord(path), quantity);
			this.addOwnCurrencyDelta(path, quantity);
		} else if (receiver.kind === "holder") {
			const access = this.getCurrencySourceAccess(receiver);
			access.write(access.read() + quantity);
		} else {
			const pending = this.getPendingHolderCreations(path)
				.find(change => change.holderType.id === receiver.holderType.id);
			const pendingCreation = pending ?? this.addItemCreation(null, { type: "holder", holderType: receiver.holderType });
			applyValueChange(this.getFieldValueRecord(pendingCreation, path), quantity);
		}
	}

	getPendingHolderCreations(path) {
		return Array.from(this.items.values()).filter(change => {
			return change.isNew && change.holderType && PileUtilities.getHolderCurrencyEntry(change.holderType, path, this.document);
		});
	}

	async appendDeltas(source) {
		const { itemDeltas } = source.prepare();
		await this.appendItemChanges(itemDeltas, { moved: true });
		const currencyEntries = Array.from(source.currencyDeltas)
			.filter(([_, quantity]) => quantity)
			.map(([path, quantity]) => ({ type: "attribute", data: { path }, quantity: Math.abs(quantity) }));
		await this.appendCurrencyChanges(currencyEntries);
		await this.appendDocumentChanges(source.getAttributeDeltasOutsideCurrencies());
	}

	getAttributeDeltasOutsideCurrencies() {
		const deltas = {};
		for (const [path, record] of this.attributes) {
			const delta = roundValue(record, record.delta - (this.ownCurrencyDeltas.get(path) ?? 0));
			if (delta) deltas[path] = delta;
		}
		for (const [path, delta] of this.embeddedDeltas) {
			if (!delta) continue;
			deltas[path] = (deltas[path] ?? 0) + delta;
		}
		return deltas;
	}

	shouldItemBeDeleted(change) {
		if (change.holderType?.deleteWhenEmpty && change.fields.size && !change.keepIfZero) {
			const amounts = {
				...PileUtilities.getHolderAmounts(change.source, change.holderType, this.document),
				...getFieldValues(change)
			};
			if (Object.values(amounts).every(amount => amount <= 0) && !this.hasStoredItems(change.source)) return true;
		}
		if (change.holderType || change.keepIfZero) return false;
		return change.hasQuantityChange && change.quantity.value <= 0;
	}

	// Whether another item stays stored in `item` after this transaction.
	hasStoredItems(item) {
		const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
		if (!containedPath || !item?.id) return false;
		return this.document.items.some(other => {
			if (other.id === item.id || foundry.utils.getProperty(other, containedPath) !== item.id) return false;
			const change = this.items.get(other.id);
			if (!change) return true;
			if (change.dataUpdates && Object.hasOwn(change.dataUpdates, containedPath)) return false;
			return !this.shouldItemBeDeleted(change);
		});
	}

	getItemFieldUpdates(change) {
		const updates = {};
		for (const [path, record] of change.fields) {
			if (change.holderType && record.value === record.original) continue;
			const entry = change.holderType ? PileUtilities.getHolderCurrencyEntry(change.holderType, path, this.document) : { path };
			if (entry) updates[entry.path] = record.value;
		}
		return updates;
	}

	prepare() {
		if (this.payload) return this.payload;
		const { documentChanges, attributeDeltas } = this.prepareDocumentChanges();
		const { itemsToCreate, itemsToUpdate, itemsToDelete, itemDeltas } = this.prepareItemChanges();
		this.payload = {
			documentChanges,
			itemsToCreate,
			itemsToUpdate,
			itemsToDelete,
			attributeDeltas,
			itemDeltas,
			currencyDeltas: Object.fromEntries(Array.from(this.currencyDeltas).filter(([_, quantity]) => quantity))
		};
		return this.payload;
	}

	prepareDocumentChanges() {
		const documentChanges = {};
		const attributeDeltas = {};
		for (const [path, record] of this.attributes) {
			if (Number(foundry.utils.getProperty(this.document, path)) !== record.value) {
				documentChanges[path] = record.value;
			}
			attributeDeltas[path] = record.delta;
		}
		for (const [path, delta] of this.embeddedDeltas) {
			attributeDeltas[path] = (attributeDeltas[path] ?? 0) + delta;
		}
		for (const path of this.attributes.keys()) {
			if (attributeDeltas[path] === 0) delete attributeDeltas[path];
		}
		return { documentChanges, attributeDeltas };
	}

	prepareItemChanges() {
		const itemsToDelete = [];
		const itemsToUpdate = [];
		const fieldUpdates = [];
		const itemDeltas = [];
		let itemsToCreate = [];
		// Each new holder's data, with a currency it was created for, to refuse it when a vault has no slot for it.
		const createdHolderPaths = new Map();

		for (const change of this.items.values()) {

			if (change.isNew) {
				const itemData = this.getCreationData(change);
				if (!itemData) continue;
				if (change.holderType) createdHolderPaths.set(itemData, change.fields.keys().next().value);
				itemsToCreate.push(itemData);
				continue;
			}

			if (this.shouldItemBeDeleted(change)) {
				itemsToDelete.push(change.key);
			} else {
				const update = this.getItemUpdate(change);
				if (update) itemsToUpdate.push(update);
				const updates = this.getItemFieldUpdates(change);
				if (!foundry.utils.isEmpty(updates)) {
					fieldUpdates.push({ _id: change.key, ...updates });
				}
			}

			if (change.quantity.delta && change.type !== "holder") {
				const item = setReportedItemFlagData(change.source.toObject(), change.itemFlagData ?? {});
				Utilities.setItemQuantity(item, change.quantity.delta, true);
				itemDeltas.push({ item, quantity: change.quantity.delta, type: change.type });
			}
		}

		for (const update of fieldUpdates) {
			const index = itemsToUpdate.findIndex(existingUpdate => existingUpdate._id === update._id);
			if (index > -1) {
				itemsToUpdate[index] = foundry.utils.mergeObject(itemsToUpdate[index], update);
			} else {
				itemsToUpdate.push(update);
			}
		}

		itemsToCreate = Utilities.ensureValidIds(this.document, itemsToCreate);
		itemsToCreate = PileUtilities.assignVaultPositions(this.document, itemsToCreate);
		if (PileUtilities.isItemPileVault(this.document, this.pileData)) {
			for (const [itemData, path] of createdHolderPaths) {
				if (Helpers.isRealNumber(foundry.utils.getProperty(itemData, CONSTANTS.FLAGS.ITEM + ".x"))) continue;
				throw Helpers.custom_error(PileUtilities.getNothingToHoldMessage(this.document, path));
			}
		}

		return { itemsToCreate, itemsToUpdate, itemsToDelete, itemDeltas };
	}

	getCreationData(change) {
		if (change.holderType) {
			const itemData = PileUtilities.createHolderItem(change.holderType, getFieldValues(change), this.document);
			itemData._id ??= foundry.utils.randomID();
			// A holder made to receive a merchant's money is the merchant's money.
			const merchant = PileUtilities.getActorKind(this.document) === CONSTANTS.ACTOR_KINDS.MERCHANT;
			if (merchant && !change.holderType.notSoldByMerchants) {
				foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM + ".hidden", true);
				foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.ITEM + ".notForSale", true);
			}
			return itemData;
		}
		const itemData = Utilities.setItemQuantity(foundry.utils.deepClone(change.source), change.quantity.value);
		const keep = change.quantity.value > 0
			|| change.type === "currency"
			|| !PileUtilities.canItemStack(itemData, this.document);
		return keep ? setCleanItemFlagData(itemData, change.itemFlagData ?? {}) : null;
	}

	getItemUpdate(change) {
		const quantityChanged = change.quantity.value !== Utilities.getItemQuantity(change.source);
		if (!quantityChanged && !change.itemFlagData && !change.dataUpdates) return null;
		const update = Utilities.setItemQuantity(change.source.toObject(), change.quantity.value);
		if (change.notForSaleIfZero && !PileUtilities.isMerchantHolder(change.source, this.document)) {
			foundry.utils.setProperty(update, CONSTANTS.FLAGS.ITEM + ".notForSale", change.quantity.value === 0);
		}
		for (const [key, value] of Object.entries(change.itemFlagData ?? {})) {
			foundry.utils.setProperty(update, `${CONSTANTS.FLAGS.ITEM}.${key}`, value);
		}
		for (const [path, value] of Object.entries(change.dataUpdates ?? {})) {
			foundry.utils.setProperty(update, path, value);
		}
		return update;
	}

	/**
	 * Saves the changes. Resolves to false, with nothing saved, when the document refuses one of its new items.
	 */
	async commit() {
		const [committed] = await Transaction.commitAll([this]) || [false];
		return committed;
	}

	/**
	 * Saves several transactions as one: every new item is created first, and when a document refuses one, the items
	 * already created are deleted and nothing else is saved. Systems and modules refuse an item by preventing its
	 * creation, which leaves it out of what Foundry created. Resolves to each transaction's deltas, or false; the
	 * refusing transactions list their refused items in `refused`.
	 */
	static async commitAll(transactions) {
		for (const transaction of transactions) {
			await transaction.commitCreations();
		}
		if (transactions.some(transaction => transaction.refused.length)) {
			for (const transaction of transactions) {
				await transaction.undoCreations();
			}
			return false;
		}
		const results = [];
		for (const transaction of transactions) {
			results.push(await transaction.commitChanges());
		}
		return results;
	}

	async saveChanges(changes) {
		const documentUuid = Utilities.getUuid(this.document);
		return this.document.isOwner
			? PrivateAPI._commitDocumentChanges(documentUuid, changes)
			: ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.COMMIT_DOCUMENT_CHANGES, documentUuid, changes);
	}

	async commitCreations() {
		const { itemsToCreate } = this.prepare();
		this.created = itemsToCreate.length ? await this.saveChanges({ itemsToCreate }) : [];
		if (!Array.isArray(this.created)) {
			this.created = [];
			throw Helpers.custom_error(`Transaction | Could not create the new items on ${this.document.name}`, false);
		}
		const createdIds = new Set(this.created.map(item => item._id));
		this.refused = itemsToCreate.filter(item => item._id && !createdIds.has(item._id));
	}

	async undoCreations() {
		if (!this.created?.length) return;
		await this.saveChanges({ itemsToDelete: this.created.map(item => item._id) });
		this.created = [];
	}

	async commitChanges() {

		const payload = this.prepare();
		await this.saveChanges({
			documentChanges: payload.documentChanges,
			itemsToUpdate: payload.itemsToUpdate,
			itemsToDelete: payload.itemsToDelete
		});

		const changedItemDeltas = payload.itemDeltas.map(delta => ({ ...delta, item: foundry.utils.deepClone(delta.item) }));
		const createdItemDeltas = this.created
			.map(item => {
				const wholeItem = PileUtilities.canItemStack(item, this.document) || PileUtilities.isCurrencyHolder(item);
				const quantity = wholeItem ? Utilities.getItemQuantity(item) : 1;
				return { item, quantity };
			});

		return {
			attributeDeltas: { ...payload.attributeDeltas },
			currencyDeltas: { ...payload.currencyDeltas },
			itemDeltas: changedItemDeltas.concat(createdItemDeltas)
		};
	}
}
