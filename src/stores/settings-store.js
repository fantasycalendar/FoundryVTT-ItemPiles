import { readable, writable } from "svelte/store";
import CONSTANTS from "../constants/constants.js";
import { getSetting } from "../helpers/helpers.js";

export const SETTINGS_STORE_CONTEXT = "item-piles-settings-store";

const SETTING_HOOKS = ["createSetting", "updateSetting", "deleteSetting"];

/**
 * The values one module settings window will submit, by setting key, shared with the editors it opens. A key's
 * subscribers hear a change when its value is replaced with a new value; changes made inside a value aren't seen.
 */
export function createPendingSettingsStore(initialValues = {}) {
	const values = { ...initialValues };
	const stores = new Map();
	return {
		setting(key) {
			if (!stores.has(key)) {
				const store = writable(values[key]);
				stores.set(key, { store, subscriber: { subscribe: store.subscribe } });
			}
			return stores.get(key).subscriber;
		},
		get(key) {
			return values[key];
		},
		set(newValues) {
			for (const [key, value] of Object.entries(newValues)) {
				if (values[key] === value) continue;
				values[key] = value;
				stores.get(key)?.store.set(value);
			}
		}
	};
}

function createWorldSettingsStore() {
	const stores = new Map();
	const setters = new Map();
	let hookIds = null;

	function onChange(setting) {
		const prefix = `${CONSTANTS.MODULE_NAME}.`;
		if (!setting.key?.startsWith(prefix)) return;
		const key = setting.key.slice(prefix.length);
		setters.get(key)?.(getSetting(key));
	}

	function start(key, set) {
		setters.set(key, set);
		hookIds ??= SETTING_HOOKS.map(hook => [hook, Hooks.on(hook, onChange)]);
		set(getSetting(key));
		return () => {
			setters.delete(key);
			if (setters.size) return;
			for (const [hook, id] of hookIds) Hooks.off(hook, id);
			hookIds = null;
		};
	}

	return {
		setting(key) {
			if (!stores.has(key)) stores.set(key, readable(undefined, set => start(key, set)));
			return stores.get(key);
		},
		get(key) {
			return getSetting(key);
		}
	};
}

/**
 * The saved settings, kept current, for editors opened outside the module settings window.
 */
export const worldSettingsStore = createWorldSettingsStore();
