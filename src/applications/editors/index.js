import SETTINGS from "../../constants/settings.js";
import { getSetting } from "../../helpers/helpers.js";
import { CurrenciesEditor, SecondaryCurrenciesEditor } from "./currencies-editor/currencies-editor.js";
import ItemFiltersEditor from "./item-filters-editor/item-filters-editor.js";
import ItemPriceModifiersEditor from "./item-price-modifiers-editor/item-price-modifiers-editor.js";
import StringListEditor from "./string-list-editor/string-list-editor.js";
import PriceModifiersEditor from "./price-modifiers-editor/price-modifiers-editor.js";
import PricePresetEditor from "./price-preset-editor/price-preset-editor.js";
import UnstackableItemTypesEditor from "./unstackable-item-types-editor/unstackable-item-types-editor.js";
import VaultStylesEditor from "./vault-styles-editor/vault-styles-editor.js";
import StylesEditor from "./styles-editor/styles-editor.js";
import CurrencyHoldersEditor from "./currency-holders-editor/currency-holders-editor.js";

const editors = {
	"currencies": CurrenciesEditor,
	"secondary-currencies": SecondaryCurrenciesEditor,
	"item-filters": ItemFiltersEditor,
	"item-price-modifiers": ItemPriceModifiersEditor,
	"item-similarities": StringListEditor,
	"item-categories": StringListEditor,
	"styles": StylesEditor,
	"vault-styles": VaultStylesEditor,
	"price-modifiers": PriceModifiersEditor,
	"unstackable-item-types": UnstackableItemTypesEditor,
	"price-presets": PricePresetEditor,
	"currency-holders": CurrencyHoldersEditor
}

export default editors;

export async function openEditor(key, data = false, options = {}) {

	const setting = SETTINGS.DEFAULTS()[key];

	const editor = editors[setting.application];

	if (!data) {
		data = getSetting(key);
	}

	const result = await editor.show(data, {
		id: `item-piles-editor-${key}`,
		...setting.applicationOptions,
		customOnChange: setting.customOnChange,
		...options
	});

	if (setting.customOnChange && result) setting.customOnChange(result);

	return result;

}

