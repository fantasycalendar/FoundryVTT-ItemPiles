import CONSTANTS from "./constants/constants.js";

export const HOTKEYS = {
	FORCE_DEFAULT_SHEET: "force-open-item-pile-inventory",
	DROP: "force-drop-item",
	DROP_ONE: "force-drop-one-item",
	ROTATE_VAULT_ITEM: "rotate-vault-item",
}

export const hotkeyActionState = {
	get openPileInventory() {
		const down = game.keybindings.get(CONSTANTS.MODULE_NAME, HOTKEYS.FORCE_DEFAULT_SHEET).some(keybind => {
			return game.keyboard.downKeys.has(keybind?.key);
		});
		return (
			(!down && !game.settings.get(CONSTANTS.MODULE_NAME, "invertSheetOpen"))
			||
			(down && game.settings.get(CONSTANTS.MODULE_NAME, "invertSheetOpen"))
		);
	},

	get forceDropItem() {
		return game.keybindings.get(CONSTANTS.MODULE_NAME, HOTKEYS.DROP).some(keybind => {
			return game.keyboard.downKeys.has(keybind?.key);
		});
	},

	get forceDropOneItem() {
		return game.keybindings.get(CONSTANTS.MODULE_NAME, HOTKEYS.DROP_ONE).some(keybind => {
			return game.keyboard.downKeys.has(keybind?.key);
		});
	},

	shouldRotateVaultItem(event) {
		return game.keybindings.get(CONSTANTS.MODULE_NAME, HOTKEYS.ROTATE_VAULT_ITEM).some(data => {
			return data.key === event.key && (!data.modifiers.length || data.modifiers.some(modifier => {
				return game.keyboard.downKeys.has(modifier);
			}));
		})
	}
}

export function registerHotkeysPre() {

	game.keybindings.register(CONSTANTS.MODULE_NAME, HOTKEYS.FORCE_DEFAULT_SHEET, {
		name: "Force open inventory modifier",
		editable: [
			{ key: "ControlLeft" },
		]
	});

	game.keybindings.register(CONSTANTS.MODULE_NAME, HOTKEYS.DROP, {
		name: "Force drop item (GM only) modifier",
		editable: [
			{ key: "ShiftLeft" },
		]
	});

	game.keybindings.register(CONSTANTS.MODULE_NAME, HOTKEYS.DROP_ONE, {
		name: "Force drop one item modifier",
		editable: [
			{ key: "AltLeft" },
		]
	});

	game.keybindings.register(CONSTANTS.MODULE_NAME, HOTKEYS.ROTATE_VAULT_ITEM, {
		name: "Rotate vault item",
		editable: [
			{ key: "r" },
		]
	});

}

