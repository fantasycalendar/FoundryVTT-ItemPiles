import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import vm from "node:vm";

const actors = new Map();
let completedTransfers;
let veto;
class Item {
	constructor(data) {
		Object.assign(this, structuredClone(data));
	}
	get id() { return this._id; }
	toObject() { return structuredClone({ ...this }); }
}

function makeActor(uuid, quantities, coins = 0) {
	const items = new Map(Object.entries(quantities).map(([_id, quantity]) => [_id, new Item({ _id, system: { quantity } })]));
	const actor = {
		uuid,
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
			const updated = data.filter(this.allowUpdate).map(entry => new Item(entry));
			for (const item of updated) items.set(item.id, item);
			return updated;
		},
		async deleteEmbeddedDocuments(type, ids) {
			const deleted = ids.filter(this.allowDelete).map(id => items.get(id));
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
	foundry: { utils: {
		getProperty,
		setProperty,
		deepClone: structuredClone,
		isEmpty: object => Object.keys(object).length === 0,
		hasProperty: (object, path) => getProperty(object, path) !== undefined,
		mergeObject: (target, source) => Object.assign(target, source),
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
	["helpers.js", mock({ custom_error: message => new Error(message), hooks: { call: () => veto ? false : undefined } })],
	["utilities.js", mock({
		getActor: uuid => actors.get(uuid),
		getDocument: uuid => actors.get(uuid),
		getUuid: actor => actor.uuid,
		getToken: () => null,
		getItemQuantity: itemQuantity,
		hasItemQuantity: item => item?.system?.quantity !== undefined,
		setItemQuantity: (item, quantity) => { item.system.quantity = quantity; return item; },
		findSimilarItem: () => undefined,
		ensureValidIds: (actor, items) => items,
		deleteProperty: (item, path) => setProperty(item, "flags.-=" + path.split(".").at(-1), null),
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
	})],
	["constants.js", mock({ default: {
		FLAGS: { ITEM: "flags.item" },
		PILE_TYPES: { VAULT: "vault" },
		MACRO_EXECUTION_TYPES: {},
		HOOKS: { ITEM: {} },
	}})],
	["systems.js", mock({ SYSTEMS: { DATA: {} } })],
	["hotkeys.js", mock({ hotkeyActionState: {} })],
	["socket.js", mock({ default: {
		HANDLERS: { CALL_HOOK: "callHook" },
		callHook: async () => { completedTransfers++; },
		executeForEveryone: async () => { completedTransfers++; },
	}})],
	["application", mock({ TJSDialog: {} })],
]);
await apiModule.link(specifier => imports.get(specifier.split("/").at(-1)) ?? defaultImport);
await apiModule.evaluate();
const API = apiModule.namespace.default;
API._executeItemPileMacro = async () => {};

beforeEach(() => {
	actors.clear();
	completedTransfers = 0;
	veto = false;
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
