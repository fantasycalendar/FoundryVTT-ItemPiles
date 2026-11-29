import CONSTANTS from "./constants/constants.js";
import SETTINGS from "./constants/settings.js";
import * as Helpers from "./helpers/helpers.js";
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
