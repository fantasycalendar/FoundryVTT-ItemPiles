import CONSTANTS from "./constants/constants.js";
import SETTINGS from "./constants/settings.js";
import * as Helpers from "./helpers/helpers.js";
import * as PileUtilities from "./helpers/pile-utilities.js";
import { SYSTEMS } from "./systems.js";
import { SettingsShim, SettingsApp } from "./applications/settings-app/settings-app.js";
import { TJSDialog } from "#runtime/svelte/application";
import CustomDialog from "./applications/components/CustomDialog.svelte";

export function registerSettings() {

	game.settings.registerMenu(CONSTANTS.MODULE_NAME, "configure-settings", {
		name: "ITEM-PILES.Settings.Configure.Title",
		label: "ITEM-PILES.Settings.Configure.Label",
		hint: "ITEM-PILES.Settings.Configure.Hint",
		icon: "fas fa-cog",
		type: SettingsShim,
		restricted: false
	});

	for (let [name, data] of Object.entries(SETTINGS.GET_DEFAULT())) {
		game.settings.register(CONSTANTS.MODULE_NAME, name, data);
	}

}

export async function applyDefaultSettings() {
	const settings = SETTINGS.GET_SYSTEM_DEFAULTS();
	for (const [name, data] of Object.entries(settings)) {
		await Helpers.setSetting(name, data.default);
	}
	await Helpers.setSetting(SETTINGS.SYSTEM_VERSION, SYSTEMS.DATA.VERSION ?? "");
	const containerSetup = getSystemContainerSetup(SYSTEMS.DATA, getWorldCurrencyLists());
	if (!containerSetup) {
		await Helpers.setSetting(SETTINGS.CONTAINER_HOLDERS_SETUP, { seeded: true });
	} else if (await writeHolderSetup(containerSetup)) {
		await Helpers.setSetting(SETTINGS.CONTAINER_HOLDERS_SETUP, { seeded: true, holderType: containerSetup.holderTypes[0] });
	}

	await patchCurrencySettings();
}

export async function applySoftMigration(migrationKey) {
	const migrationSettings = SYSTEMS.DATA.SOFT_MIGRATIONS[migrationKey];
	for (const [key, values] of Object.entries(migrationSettings)) {
		const settingsKey = SETTINGS[key];
		const currentSettingValue = Helpers.getSetting(settingsKey);
		const newValue = settingsKey === SETTINGS.CURRENCY_HOLDERS
			? mergeHolderTypes(currentSettingValue, values)
			: [SETTINGS.CURRENCIES, SETTINGS.SECONDARY_CURRENCIES].includes(settingsKey)
				? mergeCurrencyLists(currentSettingValue, values)
				: foundry.utils.mergeObject(currentSettingValue, values);
		await Helpers.setSetting(settingsKey, newValue);
	}
	const incomingHolderTypes = migrationSettings.CURRENCY_HOLDERS;
	if (Array.isArray(incomingHolderTypes) && incomingHolderTypes.length
		&& !incomingHolderTypes.some(holderType => holderType?.id === CONTAINER_HOLDER_ID)) {
		await handOverContainerHolders();
	}

	await Helpers.setSetting(SETTINGS.SYSTEM_VERSION, SYSTEMS.DATA.VERSION ?? "");
}

/**
 * Holder types from a migration replace the stored types with the same id, and new ids are appended. Stored types the
 * migration does not name, such as ones a GM added, are kept. Entries without an id are skipped.
 */
function mergeHolderTypes(current, incoming) {
	const merged = Array.isArray(current) ? foundry.utils.deepClone(current) : [];
	for (const holderType of Array.isArray(incoming) ? incoming : []) {
		if (!holderType?.id) continue;
		const index = merged.findIndex(existing => existing?.id === holderType.id);
		if (index > -1) {
			merged[index] = foundry.utils.deepClone(holderType);
		} else {
			merged.push(foundry.utils.deepClone(holderType));
		}
	}
	return merged;
}

/**
 * Currencies from a migration are matched to the currencies in the settings by key (`data.key`, or `data.path`). Each
 * applies only the fields it gives to its match, and its `stores` replace the saved list whole. Migration entries
 * without a match are skipped, and currencies in the settings that the migration does not name are kept, so a GM's own
 * currencies, names and deletions stay.
 */
function mergeCurrencyLists(current, incoming) {
	const merged = Array.isArray(current) ? foundry.utils.deepClone(current) : [];
	const keyOf = (currency) => currency?.data?.key ?? currency?.data?.path;
	for (const entry of Array.isArray(incoming) ? incoming : []) {
		const key = keyOf(entry);
		const index = key ? merged.findIndex(currency => keyOf(currency) === key) : -1;
		if (index === -1) continue;
		const { stores, ...fields } = foundry.utils.deepClone(entry);
		merged[index] = foundry.utils.mergeObject(merged[index], fields, { inplace: false });
		if (stores !== undefined) merged[index].stores = stores;
	}
	return merged;
}

export async function patchCurrencySettings() {
	const currencies = Helpers.getSetting(SETTINGS.CURRENCIES);
	for (let currency of currencies) {
		if (currency.type !== "item" || !currency.data.uuid || currency.data.item) continue;
		const item = await foundry.utils.fromUuid(currency.data.uuid);
		if (!item) continue;
		currency.data.item = item.toObject();
	}
	return Helpers.setSetting(SETTINGS.CURRENCIES, currencies);
}

// Up to 3.3.4 the vault styles setting had no effect, so an empty list stored by those versions is no GM's choice.
// It gets the integration's styles once; after that an empty list means the GM removed every style.
export async function seedVaultStyles() {
	if (!SYSTEMS.HAS_SYSTEM_SUPPORT || Helpers.getSetting(SETTINGS.VAULT_STYLES_SEEDED)) return;
	if (!Helpers.getSetting(SETTINGS.VAULT_STYLES)?.length) {
		await Helpers.setSetting(SETTINGS.VAULT_STYLES, foundry.utils.deepClone(SYSTEMS.DATA.VAULT_STYLES ?? []));
	}
	await Helpers.setSetting(SETTINGS.VAULT_STYLES_SEEDED, true);
}

export const CONTAINER_HOLDER_ID = "containers";

const itemTypeData = new Map();

/**
 * Whether a new item of this type has data at the path. An in-memory item gives the initial data of data model and
 * template.json systems alike. A type that can't be built has no paths.
 */
export function itemTypeHasPath(type, path) {
	if (!itemTypeData.has(type)) {
		let data = null;
		try {
			data = new CONFIG.Item.documentClass({ name: "Item Piles", type }).toObject();
		} catch (err) {
			Helpers.debug(`Could not build an item of type "${type}"`, err);
		}
		itemTypeData.set(type, data);
	}

	const data = itemTypeData.get(type);
	return !!data && foundry.utils.hasProperty(data, path);
}

function isContainerCandidate(currency) {
	const path = currency?.data?.path;
	return (currency?.type ?? "attribute") === "attribute" && currency?.stores === undefined
		&& currency?.data?.key === undefined && typeof path === "string" && !!path.trim();
}

/**
 * For an integration without CURRENCY_HOLDERS: a "containers" holder type for the item types it marks with
 * HAS_CURRENCY whose new items have a currency's data.path, and copies of the currency lists where each attribute
 * currency without stores or data.key, at a path one of those types has, is kept on the actor and then on those items
 * at the same path. Other currencies are copied as they are. Null when the integration has CURRENCY_HOLDERS or no
 * item type qualifies.
 *
 * @param {object} systemData   Resolved system integration data (SYSTEMS.DATA)
 * @param {object} [options]
 * @param {Array<object>} [options.currencies]            The integration's by default
 * @param {Array<object>} [options.secondaryCurrencies]   The integration's by default
 * @param {function(string, string): boolean} [options.hasPath]   Whether items of a type have data at a path
 * @returns {{ holderTypes: Array<object>, currencies: Array<object>, secondaryCurrencies: Array<object> }|null}
 */
export function getSystemContainerSetup(systemData, {
	currencies = systemData?.CURRENCIES,
	secondaryCurrencies = systemData?.SECONDARY_CURRENCIES,
	hasPath = itemTypeHasPath
} = {}) {
	if (systemData?.CURRENCY_HOLDERS?.length) return null;

	const lists = [currencies, secondaryCurrencies].map(list => Array.isArray(list) ? list : []);
	const paths = lists.flat().filter(isContainerCandidate).map(currency => currency.data.path);
	const types = Object.entries(systemData?.ITEM_TYPE_HANDLERS ?? {})
		.filter(([type, handlers]) => type !== "GLOBAL" && handlers?.[CONSTANTS.ITEM_TYPE_METHODS.HAS_CURRENCY])
		.map(([type]) => type)
		.filter(type => paths.some(path => hasPath(type, path)));
	if (!types.length) return null;

	const keepOnContainers = list => list.map(currency => {
		const copy = foundry.utils.deepClone(currency);
		if (!isContainerCandidate(copy) || !types.some(type => hasPath(type, copy.data.path))) return copy;
		copy.stores = [{ on: "actor" }, { on: "holder", holder: CONTAINER_HOLDER_ID, path: copy.data.path }];
		return copy;
	});
	return {
		holderTypes: [{
			id: CONTAINER_HOLDER_ID,
			name: game.i18n.localize("ITEM-PILES.Settings.CurrencyHolders.Containers"),
			filter: [{ path: "type", filters: types.join(",") }]
		}],
		currencies: keepOnContainers(lists[0]),
		secondaryCurrencies: keepOnContainers(lists[1])
	};
}

function getWorldCurrencyLists() {
	return {
		currencies: Helpers.getSetting(SETTINGS.CURRENCIES),
		secondaryCurrencies: Helpers.getSetting(SETTINGS.SECONDARY_CURRENCIES)
	};
}

// Runs the checks the currency setters run, then writes the holder types first so that the stores name holder types
// that exist. Returns whether it wrote.
async function writeHolderSetup({ holderTypes, currencies, secondaryCurrencies }) {
	const problems = PileUtilities.validateCurrencyHolders(holderTypes).concat(
		PileUtilities.getCurrencySetupProblems({ currencies, secondaryCurrencies, holderTypes })
			.map(PileUtilities.describeCurrencySetupProblem)
	);
	if (problems.length) {
		Helpers.debug(`Skipping the currency holder setup: ${problems[0]}`);
		return false;
	}

	await Helpers.setSetting(SETTINGS.CURRENCY_HOLDERS, holderTypes);
	await Helpers.setSetting(SETTINGS.CURRENCIES, currencies);
	await Helpers.setSetting(SETTINGS.SECONDARY_CURRENCIES, secondaryCurrencies);
	return true;
}

/**
 * The integration's CURRENCY_HOLDERS, and the currency lists with the stores of the integration's currencies, matched
 * by key (mergeCurrencyLists). Currencies the integration doesn't name keep their stores. Null when the integration
 * has no CURRENCY_HOLDERS.
 */
function getIntegrationHolderSetup(systemData, { currencies, secondaryCurrencies }) {
	const holderTypes = systemData?.CURRENCY_HOLDERS;
	if (!Array.isArray(holderTypes) || !holderTypes.length) return null;

	const storesOf = list => (Array.isArray(list) ? list : [])
		.filter(currency => currency?.stores !== undefined)
		.map(currency => ({
			data: currency.data?.key !== undefined ? { key: currency.data.key } : { path: currency.data?.path },
			stores: currency.stores
		}));
	return {
		holderTypes: foundry.utils.deepClone(holderTypes),
		currencies: mergeCurrencyLists(currencies, storesOf(systemData.CURRENCIES)),
		secondaryCurrencies: mergeCurrencyLists(secondaryCurrencies, storesOf(systemData.SECONDARY_CURRENCIES))
	};
}

function announceHolderSetup(holderTypes) {
	const names = holderTypes.map(holderType => foundry.utils.escapeHTML(holderType.name || holderType.id)).join(", ");
	return ChatMessage.implementation.create({
		content: `<p>${game.i18n.format("ITEM-PILES.Chat.CurrencyHoldersSetUp", { holders: names })}</p>`,
		whisper: game.users.filter(user => user.isGM).map(user => user.id)
	});
}

/**
 * Sets up currency holders once in a world without holder types: the integration's CURRENCY_HOLDERS and the stores of
 * its currencies, or the containers holder type (getSystemContainerSetup), and tells the GMs. A setup with problems is
 * tried again on the next load.
 */
export async function seedContainerHolders() {
	if (!SYSTEMS.HAS_SYSTEM_SUPPORT || !Helpers.isResponsibleGM()) return;
	if (Helpers.getSetting(SETTINGS.CONTAINER_HOLDERS_SETUP)?.seeded) return;

	if (Helpers.getSetting(SETTINGS.CURRENCY_HOLDERS)?.length) {
		return Helpers.setSetting(SETTINGS.CONTAINER_HOLDERS_SETUP, { seeded: true });
	}

	const lists = getWorldCurrencyLists();
	const integrationSetup = getIntegrationHolderSetup(SYSTEMS.DATA, lists);
	const setup = integrationSetup ?? getSystemContainerSetup(SYSTEMS.DATA, lists);
	if (!setup) return Helpers.setSetting(SETTINGS.CONTAINER_HOLDERS_SETUP, { seeded: true });
	if (!await writeHolderSetup(setup)) return;

	await Helpers.setSetting(SETTINGS.CONTAINER_HOLDERS_SETUP, integrationSetup
		? { seeded: true }
		: { seeded: true, holderType: setup.holderTypes[0] });
	await announceHolderSetup(setup.holderTypes);
}

const namesContainers = store => store?.on === "holder" && store.holder === CONTAINER_HOLDER_ID;

/**
 * When a soft migration brings an integration's holder types, removes the containers holder type Item Piles wrote
 * (getSystemContainerSetup), with the stores that name it. A containers holder type the GM changed, or one a currency
 * is kept on alone, stays and moves after the integration's holder types, which then claim their items first. One the
 * integration ships itself is left alone.
 */
async function handOverContainerHolders() {
	if (SYSTEMS.DATA.CURRENCY_HOLDERS?.some(holderType => holderType?.id === CONTAINER_HOLDER_ID)) return;

	const written = Helpers.getSetting(SETTINGS.CONTAINER_HOLDERS_SETUP)?.holderType;
	const holderTypes = Helpers.getSetting(SETTINGS.CURRENCY_HOLDERS) ?? [];
	const stored = holderTypes.find(holderType => holderType?.id === CONTAINER_HOLDER_ID);
	if (!written || !stored) return;

	const others = holderTypes.filter(holderType => holderType?.id !== CONTAINER_HOLDER_ID);

	const lists = [SETTINGS.CURRENCIES, SETTINGS.SECONDARY_CURRENCIES]
		.map(key => [key, foundry.utils.deepClone(Helpers.getSetting(key) ?? [])]);
	const keptOnContainersAlone = lists.some(([, list]) => list.some(currency => {
		return Array.isArray(currency?.stores) && currency.stores.some(namesContainers)
			&& !currency.stores.some(store => store?.on === "actor");
	}));
	if (keptOnContainersAlone || !foundry.utils.objectsEqual(stored, written)) {
		return Helpers.setSetting(SETTINGS.CURRENCY_HOLDERS, [...others, stored]);
	}

	for (const [key, list] of lists) {
		for (const currency of list) {
			if (!Array.isArray(currency?.stores) || !currency.stores.some(namesContainers)) continue;
			const stores = currency.stores.filter(store => !namesContainers(store));
			if (stores.length === 1 && stores[0].on === "actor") {
				delete currency.stores;
			} else {
				currency.stores = stores;
			}
		}
		await Helpers.setSetting(key, list);
	}
	await Helpers.setSetting(SETTINGS.CURRENCY_HOLDERS, others);
}

const cssVariableSheet = new CSSStyleSheet();

export function applySystemSpecificStyles(data = false) {
	const cssVariables = data || Helpers.getSetting(SETTINGS.CSS_VARIABLES);
	cssVariableSheet.replaceSync(":root, .theme-light, .theme-dark {}");
	const rule = cssVariableSheet.cssRules[0].style;
	for (const [style, val] of Object.entries(cssVariables ?? {})) {
		if (!val || val === SETTINGS.DEFAULT_CSS_VARIABLES[style]) continue;
		rule.setProperty(`--item-piles-${style}`, val);
	}
	if (!document.adoptedStyleSheets.includes(cssVariableSheet)) {
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, cssVariableSheet];
	}
}

export async function checkSystem() {

	if (!SYSTEMS.HAS_SYSTEM_SUPPORT) {

		if (Helpers.getSetting(SETTINGS.SYSTEM_NOT_FOUND_WARNING_SHOWN)) return;

		let settingsValid = true;
		for (const [name, data] of Object.entries(SETTINGS.GET_DEFAULT())) {
			if (data.type !== Array && data.type !== String) continue;
			settingsValid = settingsValid && Helpers.getSetting(name).length !== (new data.type).length;
		}

		if (settingsValid) return;

		TJSDialog.prompt({
			title: game.i18n.localize("ITEM-PILES.Dialogs.NoSystemFound.Title"),
			content: {
				class: CustomDialog,
				props: {
					content: game.i18n.localize("ITEM-PILES.Dialogs.NoSystemFound.Content")
				}
			},
			modal: true
		}).then(() => {
			SettingsApp.show({ tab: "system" });
		});

		return Helpers.setSetting(SETTINGS.SYSTEM_NOT_FOUND_WARNING_SHOWN, true);

	}

	if (Helpers.getSetting(SETTINGS.SYSTEM_FOUND) || SYSTEMS.DATA.INTEGRATION) {
		const currentVersion = Helpers.getSetting(SETTINGS.SYSTEM_VERSION);
		const newVersion = SYSTEMS.DATA.VERSION ?? "";
		Helpers.debug(`Comparing system version - Current: ${currentVersion} - New: ${newVersion}`)
		if (SYSTEMS.DATA.SOFT_MIGRATIONS[currentVersion + "-" + newVersion]) {
			Helpers.debug(`Applying soft migration for ${game.system.title}`);
			await applySoftMigration(currentVersion + "-" + newVersion);
		} else if (foundry.utils.isNewerVersion(newVersion, currentVersion)) {
			Helpers.debug(`Applying system settings for ${game.system.title}`)
			await applyDefaultSettings();
		}
		return;
	}

	await Helpers.setSetting(SETTINGS.SYSTEM_FOUND, true);

	if (Helpers.getSetting(SETTINGS.SYSTEM_NOT_FOUND_WARNING_SHOWN)) {
		Helpers.custom_notify(game.i18n.localize("ITEM-PILES.Notifications.SystemSupportFound"));
	}

	return applyDefaultSettings();
}
