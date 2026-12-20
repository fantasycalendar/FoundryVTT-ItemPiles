import CONSTANTS from "./constants/constants.js";
import InterfaceAPI from "./API/interface-api.js";
import * as PileUtilities from "./helpers/pile-utilities.js";
import * as Helpers from "./helpers/helpers.js";
import { hotkeyActionState } from "./hotkeys.js";
import { SYSTEMS } from "./systems.js";

export function registerLibwrappers() {

	libWrapper.register(CONSTANTS.MODULE_NAME, "CONFIG.Token.objectClass.prototype._onClickLeft2", function (wrapped, ...args) {
		if (PileUtilities.isValidItemPile(this.document) && hotkeyActionState.openPileInventory) {
			return InterfaceAPI._itemPileClicked(this.document);
		}
		return wrapped(...args);
	}, "MIXED");

	const overrideMethod = `foundry.applications.sidebar.DocumentDirectory.prototype._onClickEntry`;

	libWrapper.register(CONSTANTS.MODULE_NAME, overrideMethod, function (wrapped, ...args) {
		const event = args[0];
		event.preventDefault();
		if (!(this instanceof foundry.applications.sidebar.apps.Compendium)) {
			const documentId = event.currentTarget?.parentElement?.dataset?.documentId
				?? event.target?.parentElement?.dataset?.documentId
				?? event.target?.parentElement?.dataset?.entryId;
			const collection = this?.constructor?.collection ?? this.collection;
			const document = collection.get(documentId);
			if (PileUtilities.isValidItemPile(document)) {
				const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_DIRECTORY_CLICK, document);
				if (hookResult === false) return false;
			}
		}
		return wrapped(...args);
	}, "MIXED");

	Hooks.on(CONSTANTS.HOOKS.PRE_RENDER_SHEET, (doc, forced, options) => {
		const renderItemPileInterface = forced && !options?.bypassItemPiles && PileUtilities.isValidItemPile(doc) && hotkeyActionState.openPileInventory;
		if (!renderItemPileInterface) return;
		game.itempiles.API.renderItemPileInterface(doc, { useDefaultCharacter: true });
		return false;
	});

	const sheetOverrides = Object.keys(CONFIG.Actor.sheetClasses).reduce((acc, str) => {
		const sheets = Object.keys(CONFIG.Actor.sheetClasses[str]);
		return acc.concat(
			sheets.filter(sheet => {
				return !acc.some(override => override.includes(`["${sheet}"]`));
			}).map(sheet => {
				return `CONFIG.Actor.sheetClasses["${str}"]["${sheet}"].cls.prototype.render`;
			})
		)
	}, []).flat();

	const ApplicationV1 = foundry.appv1?.api?.Application ?? globalThis.Application;
	const RENDER_STATE_NONE = ApplicationV1?.RENDER_STATES?.NONE ?? 0;

	// ApplicationV1 sheets render with (force, options). ApplicationV2 sheets render with ({ force, ...options }), and
	// also accept the (force, options) form.
	const sheetOverrideMethod = function (wrapped, ...args) {
		const optionsFirst = args[0] !== null && typeof args[0] === "object";
		const options = optionsFirst ? args[0] : args[1];
		const forced = optionsFirst ? !!options.force : !!args[0];
		const renderItemPileInterface = Hooks.call(CONSTANTS.HOOKS.PRE_RENDER_SHEET, this.document, forced, options) === false;
		if (this.state > RENDER_STATE_NONE) {
			if (renderItemPileInterface) {
				wrapped(...args)
			} else {
				return wrapped(...args)
			}
		}
		if (renderItemPileInterface) return;
		return wrapped(...args);
	};

	for (const override of sheetOverrides) {
		try {
			libWrapper.register(CONSTANTS.MODULE_NAME, override, sheetOverrideMethod, "MIXED");
		} catch (err) {
			Helpers.custom_warning(`Could not override "${override}" due to error:\n${err}`)
		}
	}

	const dragDrop = "foundry.applications.ux.DragDrop.implementation.prototype.callback";

	libWrapper.register(CONSTANTS.MODULE_NAME, dragDrop, function (wrapped, event, type) {
		const result = wrapped(event, type)
		const hookType = {
			"dragstart": CONSTANTS.HOOKS.DRAG_DOCUMENT,
			"drop": CONSTANTS.HOOKS.DROP_DOCUMENT,
		}[type] ?? false;
		if (hookType) {
			try {
				const value = JSON.parse(event.dataTransfer.getData("text/plain"));
				Hooks.callAll(hookType, value);
			} catch (err) {
			}
		}
		return result;
	}, "WRAPPER");

}

export function registerSystemLibwrappers() {
	if (SYSTEMS.DATA.SHEET_OVERRIDES) {
		SYSTEMS.DATA.SHEET_OVERRIDES();
	}
}
