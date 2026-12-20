import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import vm from "node:vm";

const actors = new Map();
let completedTransfers;
let veto;
let nextId = 1;

class Item {
	constructor(data) {
		Object.assign(this, structuredClone(data));
	}
	get id() { return this._id; }
	toObject() { return structuredClone({ ...this }); }
}

class ItemCollection extends Map {
	filter(callback) { return Array.from(this.values()).filter(callback); }
	map(callback) { return Array.from(this.values()).map(callback); }
	find(callback) { return Array.from(this.values()).find(callback); }
}

function makeActor(uuid, quantities, coins = 0) {
	const items = new ItemCollection(Object.entries(quantities).map(([_id, quantity]) => [_id, new Item({ _id, name: _id, type: "item", system: { quantity } })]));
	const actor = {
		uuid,
		name: uuid,
		items,
		isOwner: true,
		system: { coins },
		allowCreate: () => true,
		allowDelete: () => true,
		allowUpdate: () => true,
		async update(changes) {
			for (const [path, value] of Object.entries(changes)) setProperty(this, path, value);
		},
		async createEmbeddedDocuments(type, data) {
			const created = data.filter(this.allowCreate).map(entry => new Item(entry));
			for (const item of created) items.set(item.id, item);
			return created;
		},
		async updateEmbeddedDocuments(type, data) {
			const updated = data.filter(this.allowUpdate).map(entry => {
				const before = items.get(entry._id).toObject();
				return new Item({ ...before, ...entry, system: { ...before.system, ...entry.system } });
			});
			for (const item of updated) items.set(item.id, item);
			return updated;
		},
		async deleteEmbeddedDocuments(type, ids) {
			const deleted = ids.filter(this.allowDelete).map(id => items.get(id)).filter(Boolean);
			for (const item of deleted) items.delete(item.id);
			return deleted;
		},
	};
	actors.set(uuid, actor);
	return actor;
}

function getProperty(object, path) {
	return path.split(".").reduce((value, key) => value?.[key], object);
}
function setProperty(object, path, value) {
	const parts = path.split(".");
	const key = parts.pop();
	const parent = parts.reduce((target, part) => target[part] ??= {}, object);
	if (key.startsWith("-=")) delete parent[key.slice(2)];
	else parent[key] = value;
}

const itemQuantity = item => item?.system?.quantity ?? 0;
const context = vm.createContext({
	Item,
	game: {
		user: { id: "user" },
		users: { get: () => null },
		i18n: { format: key => key, localize: key => key },
		itempiles: { API: { ITEM_QUANTITY_ATTRIBUTE: "system.quantity" } },
	},
	foundry: { utils: {
		getProperty,
		setProperty,
		deepClone: structuredClone,
		isEmpty: object => Object.keys(object ?? {}).length === 0,
		hasProperty: (object, path) => getProperty(object, path) !== undefined,
		mergeObject: (target, source) => Object.assign(target ?? {}, source),
		randomID: () => `id${nextId++}`,
	}},
});
const mock = exports => new vm.SyntheticModule(Object.keys(exports), function () {
	for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
}, { context });
async function load(path) {
	return new vm.SourceTextModule(await readFile(new URL(`../${path}`, import.meta.url), "utf8"), { context, identifier: path });
}

const apiModule = await load("src/API/private-api.js");
const transactionModule = await load("src/helpers/transaction.js");
const defaultImport = mock({ default: {} });
const imports = new Map([
	["transaction.js", transactionModule],
	["private-api.js", apiModule],
	["helpers.js", mock({
		custom_error: message => new Error(message),
		custom_warning: () => {},
		hooks: { call: () => veto ? false : undefined },
		roundToDecimals: (value) => value,
		isRealNumber: value => typeof value === "number" && Number.isFinite(value),
	})],
	["utilities.js", mock({
		getActor: uuid => actors.get(uuid),
		getDocument: uuid => actors.get(uuid),
		getUuid: actor => actor.uuid,
		getToken: () => null,
		getItemQuantity: itemQuantity,
		hasItemQuantity: item => item?.system?.quantity !== undefined,
		setItemQuantity: (item, quantity) => { setProperty(item, "system.quantity", quantity); return item; },
		getRequestedQuantity: (entry, item = entry) => entry?.quantity ?? itemQuantity(item?.item ?? item),
		sanitizeNumber: value => Number.isFinite(Number(value)) ? Number(value) : 0,
		findSimilarItem: () => undefined,
		ensureValidIds: (actor, items) => items.map(item => {
			if (!item._id) item._id = `id${nextId++}`;
			return item;
		}),
		deleteProperty: (item, path) => setProperty(item, "flags.-=item", null),
		getItemTypeHandler: () => undefined,
	})],
	["pile-utilities.js", mock({
		getActorFlagData: () => ({}),
		getItemFlagData: () => ({}),
		cleanItemFlagData: flags => flags,
		isItemCurrency: () => false,
		canItemStack: () => true,
		isValidItemPile: () => false,
		isItemPileVault: () => false,
		isItemPileLootable: () => false,
		shouldItemPileBeDeleted: () => false,
		getActorItems: actor => Array.from(actor.items.values()),
		getActorCurrencies: actor => [{ type: "attribute", data: { path: "system.coins" }, quantity: actor.system.coins }],
		isCurrencyHolder: () => false,
		getTopLevelItems: actor => Array.from(actor.items.values()),
		normalizeHolderItems: (actor, items) => items,
		getCurrencyKeys: () => new Set(["system.coins"]),
		getCurrencyDecimals: () => 2,
		getCurrencyKey: currency => currency?.data?.key ?? currency?.data?.path ?? currency?.path,
		isHolderOnlyCurrency: () => false,
		getCurrencySources: (target, currency) => [{ kind: "attribute", path: currency?.data?.path ?? currency?.path ?? "system.coins" }],
		takeFromSources: (sources, quantity) => {
			let remaining = quantity;
			for (const source of sources) {
				if (remaining <= 0) break;
				const available = source.read();
				if (available <= 0) continue;
				const taken = Math.min(available, remaining);
				source.write(available - taken);
				remaining -= taken;
			}
			return Math.max(0, remaining);
		},
		getCurrencyReceiver: (target, path) => ({ kind: "attribute", path }),
		getNothingToHoldMessage: () => "nothing to hold",
		getCurrencyList: () => [{ type: "attribute", data: { path: "system.coins" }, name: "coins" }],
		assignVaultPositions: (vault, items) => items,
		getActorKind: () => "character",
		areItemsColliding: () => true,
		getHolderIdsKeptOnReplace: () => new Set(),
		getKeptHolderMoves: () => [],
	})],
	["constants.js", mock({ default: {
		FLAGS: { ITEM: "flags.item-piles.item", CUSTOM_CATEGORY: "flags.item-piles.item.customCategory" },
		PILE_TYPES: { VAULT: "vault" },
		ACTOR_KINDS: { MERCHANT: "merchant" },
		MACRO_EXECUTION_TYPES: {},
		HOOKS: { ITEM: {}, CURRENCY: {}, PRE_TRANSFER_EVERYTHING: "preTransferEverything", TRANSFER_EVERYTHING: "transferEverything" },
		ITEM_TYPE_METHODS: { TRANSFER: "transfer", IS_CONTAINED_PATH: "isContainedPath" },
	}})],
	["systems.js", mock({ SYSTEMS: { DATA: {} } })],
	["hotkeys.js", mock({ hotkeyActionState: {} })],
	["socket.js", mock({ default: {
		HANDLERS: { CALL_HOOK: "callHook", WARN_USER: "warnUser", COMMIT_DOCUMENT_CHANGES: "commitDocumentChanges" },
		callHook: async () => { completedTransfers++; },
		executeForEveryone: async () => { completedTransfers++; },
		executeAsGM: async () => {},
		executeAsUser: async () => {},
	}})],
	["application", mock({ TJSDialog: {} })],
	["settings.js", mock({ default: {} })],
	["chat-api.js", mock({ default: {} })],
	["sharing-utilities.js", mock({})],
]);
await apiModule.link(specifier => imports.get(specifier.split("/").at(-1)) ?? defaultImport);
await apiModule.evaluate();
const API = apiModule.namespace.default;
API._executeItemPileMacro = async () => {};

beforeEach(() => {
	actors.clear();
	completedTransfers = 0;
	veto = false;
	nextId = 1;
});

test("a recipient that declines an item leaves it in the pile", async () => {
	const pile = makeActor("Actor.pile", { sword: 1 });
	const recipient = makeActor("Actor.recipient", {});
	recipient.allowCreate = () => false;

	await assert.rejects(API._transferItems(pile.uuid, recipient.uuid, [{ id: "sword", quantity: 1 }]), /did not accept/);
	assert.equal(itemQuantity(pile.items.get("sword")), 1);
	assert.equal(recipient.items.size, 0);
	assert.equal(completedTransfers, 0);
});

test("a partial bulk creation is reversed when the recipient rejects another item", async () => {
	const pile = makeActor("Actor.pile", { sword: 1, armor: 1 });
	const recipient = makeActor("Actor.recipient", { apple: 2 });
	recipient.allowCreate = item => item._id !== "armor";

	await assert.rejects(API._transferAllItems(pile.uuid, recipient.uuid), /did not accept/);
	assert.deepEqual([...pile.items.keys()], ["sword", "armor"]);
	assert.deepEqual([...recipient.items.keys()], ["apple"]);
	assert.equal(completedTransfers, 0);
});

test("a failed loot-all restores currency already credited to the recipient", async () => {
	const pile = makeActor("Actor.pile", { sword: 1 }, 10);
	const recipient = makeActor("Actor.recipient", {}, 20);
	recipient.allowCreate = () => { throw new Error("unsupported item type"); };

	await assert.rejects(API._transferEverything(pile.uuid, recipient.uuid), /unsupported item type/);
	assert.equal(itemQuantity(pile.items.get("sword")), 1);
	assert.equal(pile.system.coins, 10);
	assert.equal(recipient.system.coins, 20);
	assert.equal(completedTransfers, 0);
});

test("a rejected source removal restores both the partial debit and the destination credit", async () => {
	const pile = makeActor("Actor.pile", { sword: 1, armor: 1 });
	const recipient = makeActor("Actor.recipient", {});
	pile.allowDelete = id => id !== "armor";

	await assert.rejects(API._transferAllItems(pile.uuid, recipient.uuid), /did not accept/);
	assert.equal(itemQuantity(pile.items.get("sword")), 1);
	assert.equal(itemQuantity(pile.items.get("armor")), 1);
	assert.equal(recipient.items.size, 0);
	assert.equal(completedTransfers, 0);
});

test("a successful transfer updates both stacks and emits the transfer hook", async () => {
	const pile = makeActor("Actor.pile", { arrow: 5 });
	const recipient = makeActor("Actor.recipient", { arrow: 2 });

	await API._transferItems(pile.uuid, recipient.uuid, [{ id: "arrow", quantity: 3 }]);
	assert.equal(itemQuantity(pile.items.get("arrow")), 2);
	assert.equal(itemQuantity(recipient.items.get("arrow")), 5);
	assert.equal(completedTransfers, 1);
});

test("two requests for the same stock are serialized and the stale request is rejected", async () => {
	const pile = makeActor("Actor.pile", { arrow: 5 });
	const first = makeActor("Actor.first", {});
	const second = makeActor("Actor.second", {});
	const results = await Promise.allSettled([first, second].map(target =>
		API._transferItems(pile.uuid, target.uuid, [{ id: "arrow", quantity: 3 }])
	));
	assert.equal(results[0].status, "fulfilled");
	assert.equal(results[1].status, "rejected");
	assert.equal(itemQuantity(first.items.get("arrow")), 3);
	assert.equal(itemQuantity(pile.items.get("arrow")), 2);
	assert.equal(second.items.size, 0);
});

test("an upstream pre-transfer veto leaves both actors unchanged", async () => {
	const pile = makeActor("Actor.pile", { sword: 1 });
	const recipient = makeActor("Actor.recipient", {});
	veto = true;

	assert.equal(await API._transferItems(pile.uuid, recipient.uuid, [{ id: "sword", quantity: 1 }]), false);
	assert.equal(itemQuantity(pile.items.get("sword")), 1);
	assert.equal(recipient.items.size, 0);
	assert.equal(completedTransfers, 0);
});

for (const change of [4, -1]) {
	test(`a failed transfer preserves a concurrent ${change > 0 ? "addition to" : "removal from"} the recipient stack`, async () => {
		const pile = makeActor("Actor.pile", { arrow: 3 });
		const recipient = makeActor("Actor.recipient", { arrow: 2 });
		const sourceWrite = Promise.withResolvers();
		const rejectRemoval = Promise.withResolvers();
		pile.deleteEmbeddedDocuments = async () => {
			sourceWrite.resolve();
			await rejectRemoval.promise;
			return [];
		};

		const failed = assert.rejects(API._transferItems(pile.uuid, recipient.uuid, [{ id: "arrow", quantity: 3 }]), /did not accept/);
		await sourceWrite.promise;
		assert.equal(itemQuantity(recipient.items.get("arrow")), 5);
		const concurrentChange = change > 0
			? API._addItems(recipient.uuid, [{ item: recipient.items.get("arrow"), quantity: change }])
			: API._removeItems(recipient.uuid, [{ id: "arrow", quantity: -change }]);

		// Give an unqueued mutation a chance to commit before the source write fails.
		await new Promise(resolve => setImmediate(resolve));
		rejectRemoval.resolve();
		await failed;
		await concurrentChange;

		assert.equal(itemQuantity(pile.items.get("arrow")), 3);
		assert.equal(itemQuantity(recipient.items.get("arrow")), 2 + change);
		assert.equal(completedTransfers, 1);
	});
}

test("rollback reports a conflicting direct edit without overwriting it", async () => {
	const pile = makeActor("Actor.pile", { arrow: 3 });
	const recipient = makeActor("Actor.recipient", { arrow: 2 });
	pile.deleteEmbeddedDocuments = async () => {
		await recipient.updateEmbeddedDocuments("Item", [{ _id: "arrow", system: { quantity: 9 } }]);
		return [];
	};

	await assert.rejects(API._transferItems(pile.uuid, recipient.uuid, [{ id: "arrow", quantity: 3 }]), /could not be fully restored/);
	assert.equal(itemQuantity(pile.items.get("arrow")), 3);
	assert.equal(itemQuantity(recipient.items.get("arrow")), 9);
	assert.equal(completedTransfers, 0);
});

test("restoring a quantity preserves other fields edited on the existing item", async () => {
	const pile = makeActor("Actor.pile", { arrow: 3 });
	const recipient = makeActor("Actor.recipient", { arrow: 2 });
	pile.deleteEmbeddedDocuments = async () => {
		recipient.items.get("arrow").name = "Marked arrows";
		return [];
	};

	await assert.rejects(API._transferItems(pile.uuid, recipient.uuid, [{ id: "arrow", quantity: 3 }]), /did not accept/);
	assert.equal(itemQuantity(recipient.items.get("arrow")), 2);
	assert.equal(recipient.items.get("arrow").name, "Marked arrows");
});
