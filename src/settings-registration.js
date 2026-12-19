import CONSTANTS from "./constants/constants.js";
import SETTINGS from "./constants/settings.js";
import * as Helpers from "./helpers/helpers.js";
import { SYSTEMS } from "./systems.js";
import { SettingsShim, SettingsApp } from "./applications/settings-app/settings-app.js";
import { TJSDialog } from "#runtime/svelte/application";
import CustomDialog from "./applications/components/CustomDialog.svelte";
import { applyDefaultSettings, applySoftMigration } from "./settings.js";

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
