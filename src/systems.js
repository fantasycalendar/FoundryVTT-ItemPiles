export const SYSTEMS = {

	SUPPORTED_SYSTEMS: {},

	DEFAULT_SETTINGS: {
		VERSION: "",
		ACTOR_CLASS_TYPE: "",
		ITEM_CLASS_LOOT_TYPE: "",
		ITEM_CLASS_WEAPON_TYPE: "",
		ITEM_CLASS_EQUIPMENT_TYPE: "",
		ITEM_QUANTITY_ATTRIBUTE: "",
		ITEM_PRICE_ATTRIBUTE: "",
		ITEM_PREVIEW_PERMISSION_LEVEL: 1,
		QUANTITY_FOR_PRICE_ATTRIBUTE: "flags.item-piles.system.quantityForPrice",
		ITEM_FILTERS: [],
		ITEM_SIMILARITIES: ["name", "type"],
		UNSTACKABLE_ITEM_TYPES: [],
		PILE_DEFAULTS: {},
		TOKEN_FLAG_DEFAULTS: {},
		ITEM_TRANSFORMER: null,
		PREVIEW_ITEM_TRANSFORMER: null,
		PRICE_MODIFIER_TRANSFORMER: null,
		ITEM_COST_TRANSFORMER: null,
		SYSTEM_HOOKS: null,
		SHEET_OVERRIDES: null,
		CURRENCIES: [],
		SECONDARY_CURRENCIES: [],
		CURRENCY_DECIMAL_DIGITS: 0.00001,
		VAULT_STYLES: [],
		CSS_VARIABLES: [],
		SOFT_MIGRATIONS: {},
		ITEM_TYPE_HANDLERS: {},
		CURRENCY_HOLDERS: [],
	},

	get HAS_SYSTEM_SUPPORT() {
		return !!this.SUPPORTED_SYSTEMS?.[game.system.id.toLowerCase()];
	},

	_currentSystem: false,

	addSystem(data, version = "latest") {
		const id = game.system.id.toLowerCase();
		(this.SUPPORTED_SYSTEMS[id] ??= {})[version] = data;
		this._currentSystem = false;
	},

	get DATA() {
		if (this._currentSystem) return this._currentSystem;
		const system = this.SUPPORTED_SYSTEMS?.[game.system.id.toLowerCase()];
		if (!system) return this.DEFAULT_SETTINGS;

		// A numbered entry applies from its version up to the next numbered entry. "latest" applies above the newest
		// numbered entry, and the oldest numbered entry also applies below its own version.
		const running = game.system.version;
		const numbered = Object.keys(system)
			.filter(version => version !== "latest")
			.sort((a, b) => foundry.utils.isNewerVersion(a, b) ? -1 : 1);
		const aboveNewest = !numbered.length || foundry.utils.isNewerVersion(running, numbered[0]);
		let key;
		if (Object.hasOwn(system, running)) {
			key = running;
		} else if (aboveNewest && Object.hasOwn(system, "latest")) {
			key = "latest";
		} else {
			key = numbered.find(version => !foundry.utils.isNewerVersion(version, running)) ?? numbered.at(-1);
		}

		this._currentSystem = foundry.utils.mergeObject(foundry.utils.deepClone(this.DEFAULT_SETTINGS), system[key]);
		return this._currentSystem;
	},
};
