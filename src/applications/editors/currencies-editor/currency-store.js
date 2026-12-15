import { get, writable } from 'svelte/store';
import * as Utilities from "../../../helpers/utilities.js";
import CONSTANTS from "../../../constants/constants.js";
import * as Helpers from "../../../helpers/helpers.js";
import { localize } from "#runtime/util/i18n";
import * as CompendiumUtilities from "../../../helpers/compendium-utilities.js";
import { getCurrencyKey, getCurrencyStoreList } from "../../../helpers/pile-utilities.js";

export default class CurrencyStore {

	constructor(data, secondary = false) {
		this.secondary = secondary;
		const ids = new Set();
		this.currencies = writable(data.map((entry, index) => {
			const currency = foundry.utils.deepClone(entry);
			if ((currency.type ?? "attribute") === "attribute") {
				currency.stores = foundry.utils.deepClone(getCurrencyStoreList(currency));
				currency.data = { ...(currency.data ?? {}) };
			}
			const id = getCurrencyKey(entry) ?? entry.data?._id;
			// A repeated key (which saving refuses) gets a row id of its own, so the list still opens.
			const rowId = id && !ids.has(id) ? id : foundry.utils.randomID();
			ids.add(rowId);
			return { ...currency, index, id: rowId };
		}));
	}

	setPrimary(index) {
		if (this.secondary) return;
		this.currencies.update(currencies => {
			currencies.forEach((entry, entryIndex) => {
				entry.primary = entryIndex === index;
			});
			return currencies;
		});
	}

	sortCurrencies() {
		if (this.secondary) return;
		this.currencies.update(currencies => {
			currencies.sort((a, b) => {
				return (b.exchangeRate - a.exchangeRate) - (a.primary - b.primary);
			});
			return currencies;
		});
	}

	addAttribute() {
		this.currencies.update(currencies => {
			currencies.push(foundry.utils.mergeObject({
				type: "attribute",
				name: "New Attribute",
				img: "",
				abbreviation: "{#}N",
				data: {
					path: ""
				},
				stores: [{ on: "actor" }],
			}, this.secondary ? {} : {
				primary: !currencies.length,
				exchangeRate: 1
			}));
			return currencies;
		});
	}

	async addItem(data) {

		let uuid = false;
		if (data.pack) {
			uuid = "Compendium" + data.pack + "." + data.id;
		}

		let item = await Item.implementation.fromDropData(data);
		let itemData = item.toObject();

		if (!itemData) {
			console.error(data);
			throw Helpers.custom_error("Something went wrong when dropping this item!")
		}

		if (!uuid) {
			uuid = (await CompendiumUtilities.findOrCreateItemInCompendium(itemData)).uuid;
		}

		this.currencies.update(currencies => {
			const itemCurrencies = currencies.map(entry => entry.data?.item ?? {});
			const foundItem = Utilities.findSimilarItem(itemCurrencies, itemData);
			if (foundItem) {
				const index = itemCurrencies.indexOf(foundItem);
				currencies[index].data = {
					uuid,
				}
				Helpers.custom_notify(`Updated item data for ${localize(currencies[index].name)} (item name ${itemData.name})`)
			} else {
				currencies.push(foundry.utils.mergeObject({
					id: foundry.utils.randomID(),
					type: "item",
					name: itemData.name,
					img: itemData.img,
					abbreviation: "{#} " + itemData.name,
					data: {
						uuid
					},
				}, this.secondary ? {} : {
					primary: !currencies.length,
					exchangeRate: 1
				}));
			}
			return currencies;
		});
	}

	async editItem(index) {
		const currencies = get(this.currencies);
		const data = currencies[index].data;
		let item;
		if (data.uuid) {
			item = await foundry.utils.fromUuid(data.uuid);
		} else {
			let itemData = data.item;
			if (itemData._id) delete itemData._id;
			if (itemData.ownership) delete itemData.ownership;
			const items = Array.from(game.items);
			item = Utilities.findSimilarItem(items, itemData);
			if (!item) {
				foundry.utils.setProperty(itemData, CONSTANTS.FLAGS.TEMPORARY_ITEM, true);
				item = new Item.implementation(itemData);
				Helpers.custom_notify(`An item has been created for ${item.name} - drag and drop it into the list to update the stored item data`)
			}
		}
		item.sheet.render(true);
	}

	removeEntry(index) {
		this.currencies.update(currencies => {
			currencies.splice(index, 1);
			return currencies;
		})
	}

	export() {
		return get(this.currencies).map(currency => {
			if ((currency.type ?? "attribute") !== "attribute") return currency;
			const { stores = [{ on: "actor" }], data = {}, ...rest } = currency;
			const cleanStores = stores.map(store => store.on === "actor"
				? { on: "actor" }
				: { on: "holder", holder: store.holder, path: (store.path ?? "").trim() });
			const onActor = cleanStores.some(store => store.on === "actor");
			const { path, key, ...otherData } = data;
			const exported = {
				...rest,
				data: onActor ? { ...otherData, path: (path ?? "").trim() } : { ...otherData, key: (key ?? "").trim() }
			};
			// A currency kept only on the actor is saved in the shape every Item Piles version reads.
			if (cleanStores.length > 1 || !onActor) exported.stores = cleanStores;
			return exported;
		});
	}

}
