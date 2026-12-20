import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const listeners = new Map();
const pileFlag = "flags.item-piles.data";
const modules = new Map();
let responsibleGM = true;
let notices = 0;
let sceneUpdates = [];
const game = { modules, scenes: [] };
function flattenObject(object, prefix = "") {
	const entries = Object.entries(object).flatMap(([key, value]) => {
		const path = prefix ? `${prefix}.${key}` : key;
		return value && typeof value === "object" && !Array.isArray(value)
			? Object.entries(flattenObject(value, path))
			: [[path, value]];
	});
	return Object.fromEntries(entries);
}
// Run the real Item Piles modules with just the Foundry globals and dependencies they need.
const context = vm.createContext({
	console,
	game,
	Hooks: { on: (event, callback) => listeners.set(event, callback) },
	foundry: { utils: {
		flattenObject,
		isNewerVersion: (first, second) => first.localeCompare(second, undefined, { numeric: true }) > 0,
		getProperty: (object, path) => path.split(".").reduce((value, key) => value?.[key], object),
	}},
});
vm.runInContext("Array.prototype.deepFlatten = function () { return this.flat(Infinity); }", context);

async function load(path) {
	return new vm.SourceTextModule(await readFile(new URL(path, root), "utf8"), { context, identifier: path });
}
const mock = exports => new vm.SyntheticModule(Object.keys(exports), function () {
	for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
}, { context });
const merchantCalendar = await load("src/helpers/merchant-calendar.js");
const piles = await load("src/helpers/pile-utilities.js");
const plugin = await load("src/plugins/simple-timekeeping.js");
const storeSource = await load("src/stores/merchant-store.js");
class ItemPileStore {
	static notifyAllOfChanges(event) {
		assert.equal(event, "updateOpenCloseStatus");
		notices++;
	}
}
const runtimePiles = mock({
	updateItemPileData: (target, data) => target.update(data),
	getActorFlagData: target => target.pileData,
	isItemPileMerchant: target => !!target?.merchant,
	isMerchantClosed: (...args) => piles.namespace.isMerchantClosed(...args),
});
const defaults = mock({ default: class {} });
const findDependency = (specifier, parent) => {
	if (specifier.endsWith("/merchant-calendar.js")) return merchantCalendar;
	if ([plugin, storeSource].includes(parent) && specifier.endsWith("/pile-utilities.js")) return runtimePiles;
	if (specifier.endsWith("/base-plugin.js")) return mock({ default: class { constructor() { this.registerHooks(); } } });
	if (specifier.endsWith("/item-pile-store.js")) return mock({ default: ItemPileStore });
	if (specifier.endsWith("/constants.js")) return mock({ default: {
		ACTOR_DELTA_PROPERTY: "delta",
		FLAGS: { PILE: pileFlag },
		HOOKS: { PILE: { UPDATE: "updateItemPile" } },
	} });
	if (specifier.endsWith("/helpers.js")) return mock({ isResponsibleGM: () => responsibleGM, getSetting: () => undefined });
	if (specifier === "svelte/store") return mock({ get: store => store.value, writable: value => ({ value }) });
	if (specifier === "#runtime/util/i18n") return mock({ localize: key => key });
	if (specifier === "./pile-item.js") return mock({ PileItem: class {} });
	if (specifier.endsWith("/systems.js")) return mock({ SYSTEMS: {} });
	if (specifier.endsWith("/hotkeys.js")) return mock({ hotkeyActionState: {} });
	if (specifier.endsWith("/caches.js")) return mock(Object.fromEntries([
		"cachedActorCurrencies", "cachedCurrenciesInItem", "cachedCurrencyList",
		"cachedFilterList", "cachedRequiredPropertiesList",
	].map(name => [name, new Map()])));
	return defaults;
};
for (const module of [merchantCalendar, piles, plugin, storeSource]) {
	await module.link(findDependency);
	await module.evaluate();
}
const adapter = merchantCalendar.namespace;
const { isMerchantClosed } = piles.namespace;
const SimpleTimekeepingPlugin = plugin.namespace.default;
const { setOpenStatus, updateOpenCloseStatus } = storeSource.namespace.default.prototype;
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
	.map(name => ({ name: `CALENDAR.GREGORIAN.${name}`, abbreviation: `CALENDAR.GREGORIAN.${name}Abbr` }));

function config(open = { hour: 9, minute: 0 }, close = { hour: 17, minute: 0 }) {
	return { openTimes: { enabled: true, status: "auto", open, close }, closedDays: [], closedHolidays: [] };
}

function setClock(dayOfWeek, hour, minute, second = 0) {
	game.time.components = { dayOfWeek, hour, minute, second };
}

beforeEach(() => {
	notices = 0;
	listeners.clear();
	modules.clear();
	modules.set("simple-timekeeping", { active: true, version: "3.1.0" });
	delete context.SimpleCalendar;
	game.time = { calendar: { days: { values: weekdays } } };
	setClock(0, 0, 0);
	game.scenes = [];
	sceneUpdates = [];
	responsibleGM = true;
});

function addScene(tokens) {
	game.scenes.push({ tokens, async updateEmbeddedDocuments(type, updates) {
		assert.equal(type, "Token");
		for (const { _id, hidden } of updates) tokens.find(token => token.id === _id).hidden = hidden;
		sceneUpdates.push(...updates);
	} });
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test("uses the world clock and preserves weekday localization keys", () => {
	setClock(2, 16, 28);
	assert.equal(adapter.hasMerchantCalendar(), true);
	assert.equal(adapter.getMerchantCalendarTime().hour, 16);
	assert.equal(adapter.getMerchantCalendarTime().minute, 28);
	assert.equal(adapter.getMerchantCalendarTime().weekday, "CALENDAR.GREGORIAN.Wednesday");
	assert.equal(adapter.getMerchantCalendarWeekdays()[2].name, "CALENDAR.GREGORIAN.Wednesday");
});

test("follows scheduled opening and closing as world time advances and rewinds", () => {
	const pileData = config();
	for (const [hour, minute, closed] of [[8, 59, true], [9, 0, false], [17, 0, true], [17, 1, true], [12, 30, false]]) {
		setClock(2, hour, minute);
		assert.equal(isMerchantClosed(null, { pileData }), closed, `${hour}:${minute}`);
	}
});

test("supports overnight hours", () => {
	const pileData = config({ hour: 20, minute: 30 }, { hour: 3, minute: 15 });
	for (const [day, hour, minute, closed] of [[2, 20, 29, true], [2, 20, 30, false], [3, 0, 0, false], [3, 3, 15, true]]) {
		setClock(day, hour, minute);
		assert.equal(isMerchantClosed(null, { pileData }), closed);
	}
});

test("uses the active calendar's custom weekdays for all-day closures", () => {
	game.time.calendar.days.values = [{ name: "Marketday" }, { name: "Restday" }];
	const pileData = config();
	pileData.closedDays = ["Restday"];
	setClock(1, 10, 0);
	assert.equal(adapter.getMerchantCalendarTime().weekday, "Restday");
	assert.equal(isMerchantClosed(null, { pileData }), true);
	setClock(0, 10, 0);
	assert.equal(adapter.getMerchantCalendarTime().weekday, "Marketday");
	assert.equal(isMerchantClosed(null, { pileData }), false);
});

test("the merchant store updates automatic schedules and respects manual overrides", async () => {
	const data = config();
	const store = {
		pileData: { value: data },
		closed: { set(value) { this.value = value; } },
	};
	for (const [status, hour, closed] of [["auto", 8, true], ["auto", 9, false], ["open", 19, false], ["closed", 13, true]]) {
		data.openTimes.status = status;
		setClock(0, hour, 0);
		await updateOpenCloseStatus.call(store);
		assert.equal(store.closed.value, closed);
	}
});

test("the world-time hook refreshes views and syncs opt-in tokens across scenes", async () => {
	const scheduled = id => ({ id, actor: {}, merchant: true, hidden: false, pileData: { ...config(), hideTokenWhenClosed: true } });
	const linked = scheduled("linked");
	const unlinked = scheduled("unlinked");
	const independent = scheduled("independent");
	independent.pileData.hideTokenWhenClosed = false;
	addScene([linked, independent]);
	addScene([unlinked]);

	setClock(0, 8, 59);
	new SimpleTimekeepingPlugin();
	await flush();
	assert.equal(notices, 1);
	assert.equal(linked.hidden, true);
	assert.equal(unlinked.hidden, true);
	assert.equal(independent.hidden, false);

	setClock(0, 8, 59, 30);
	listeners.get("updateWorldTime")();
	await flush();
	assert.equal(notices, 1);
	assert.equal(sceneUpdates.length, 2);

	setClock(0, 9, 0);
	listeners.get("updateWorldTime")();
	await flush();
	assert.equal(notices, 2);
	assert.equal(linked.hidden, false);
	assert.equal(unlinked.hidden, false);

	unlinked.pileData.openTimes.status = "closed";
	listeners.get("updateItemPile")(unlinked);
	await flush();
	assert.equal(unlinked.hidden, true);

	setClock(0, 8, 59);
	listeners.get("updateWorldTime")();
	setClock(0, 9, 5);
	listeners.get("updateWorldTime")();
	await flush();
	assert.equal(linked.hidden, false);
	assert.equal(unlinked.hidden, true);
});

for (const actorLink of [true, false]) {
	test(`the merchant window synchronizes ${actorLink ? "linked" : "unlinked"} token visibility while the clock is stopped`, async () => {
		const actor = { merchant: true };
		const token = {
			id: "merchant", actor, actorLink, merchant: true, hidden: false,
			pileData: { ...config(), hideTokenWhenClosed: true },
		};
		const store = { actor, pileData: { value: token.pileData } };

		actor.update = async (data) => {
			if (actorLink) {
				listeners.get("updateActor")?.(actor, { flags: { "item-piles": { data } } });
			} else {
				listeners.get("updateToken")?.(token, { [`delta.${pileFlag}.openTimes.status`]: data.openTimes.status });
			}
		};
		addScene([token]);
		setClock(0, 20, 0);
		new SimpleTimekeepingPlugin();
		await flush();
		assert.equal(token.hidden, true);

		await setOpenStatus.call(store, "open");
		await flush();
		assert.equal(token.hidden, false);

		await setOpenStatus.call(store, "closed");
		await flush();
		assert.equal(token.hidden, true);
		assert.equal(notices, 1, "The world clock never advanced");
	});
}

test("visibility-only token updates do not queue another synchronization", async () => {
	const token = {
		id: "merchant", actor: {}, merchant: true, hidden: false,
		pileData: { ...config(), hideTokenWhenClosed: true },
	};
	addScene([token]);
	setClock(0, 20, 0);
	new SimpleTimekeepingPlugin();
	await flush();
	assert.equal(token.hidden, true);

	token.hidden = false;
	listeners.get("updateToken")?.(token, { hidden: false });
	await flush();
	assert.equal(token.hidden, false);
	assert.equal(sceneUpdates.length, 1);
});

test("a player refreshes the view without writing token visibility", async () => {
	responsibleGM = false;
	addScene([{ id: "player", actor: {}, merchant: true, hidden: false, pileData: { ...config(), hideTokenWhenClosed: true } }]);
	new SimpleTimekeepingPlugin();
	setClock(0, 7, 30);
	listeners.get("updateWorldTime")();
	await flush();
	assert.equal(notices, 2);
	assert.equal(sceneUpdates.length, 0);
});

test("keeps Simple Calendar precedence and holiday closures if both modules are active", () => {
	modules.set("foundryvtt-simple-calendar", { active: true });
	context.SimpleCalendar = { api: {
		timestamp: () => 500,
		timestampToDate: () => ({ hour: 11, minute: 0 }),
		getCurrentWeekday: () => ({ name: "Earthday" }),
		currentDateTime: () => ({ year: 1, month: 2, day: 3 }),
		getNotesForDay: () => vm.runInContext('[{ flags: { "foundryvtt-simple-calendar": { noteData: { categories: ["Festival"] } } } }]', context),
		getAllWeekdays: () => [{ name: "Earthday" }],
	} };
	assert.equal(adapter.getMerchantCalendarWeekdays()[0].name, "Earthday");
	assert.equal(adapter.getMerchantCalendarTime().hour, 11);
	const pileData = config();
	assert.equal(isMerchantClosed(null, { pileData }), false);
	pileData.openTimes.close.hour = 11;
	assert.equal(isMerchantClosed(null, { pileData }), false);
	pileData.closedHolidays = ["Festival"];
	assert.equal(isMerchantClosed(null, { pileData }), true);
	new SimpleTimekeepingPlugin();
	assert.equal(listeners.size, 0);
});

test("returns safely when there is no supported calendar or its time is unavailable", () => {
	modules.clear();
	assert.equal(adapter.hasMerchantCalendar(), false);
	assert.equal(adapter.getMerchantCalendarWeekdays().length, 0);
	assert.equal(isMerchantClosed(null, { pileData: config() }), false);

	modules.set("simple-timekeeping", { active: true, version: "3.1.0" });
	game.time = {};
	assert.equal(adapter.hasMerchantCalendar(), true);
	assert.equal(adapter.getMerchantCalendarTime(), null);
	assert.equal(adapter.getMerchantCalendarWeekdays().length, 0);
});
