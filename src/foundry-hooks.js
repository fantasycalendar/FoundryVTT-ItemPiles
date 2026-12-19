import CONSTANTS from "./constants/constants.js";
import * as Helpers from "./helpers/helpers.js";
import * as Utilities from "./helpers/utilities.js";
import * as PileUtilities from "./helpers/pile-utilities.js";
import ItemPileStore from "./stores/item-pile-store.js";
import PrivateAPI from "./API/private-api.js";
import InterfaceAPI from "./API/interface-api.js";
import ItemInteractions from "./applications/item-interactions.js";

export default class FoundryHooks {

	static initialize() {
		Helpers.hooks.on("canvasReady", this._onCanvasReady.bind(this));
		Helpers.hooks.on("createItem", this._onCreateItem.bind(this));
		Helpers.hooks.on("updateItem", this._onUpdateItem.bind(this));
		Helpers.hooks.on("deleteItem", this._onDeleteItem.bind(this));
		Helpers.hooks.on("updateActor", this._onUpdateActor.bind(this));
		Helpers.hooks.on("deleteToken", this._onDeleteToken.bind(this));
		Helpers.hooks.on("deleteActor", this._onDeleteActor.bind(this));
		Helpers.hooks.on("preCreateToken", this._onPreCreateToken.bind(this))
		Helpers.hooks.on("preUpdateToken", this._onPreUpdateToken.bind(this));
		Helpers.hooks.on("updateToken", this._onUpdateToken.bind(this));
		Helpers.hooks.on("createToken", this._onCreateToken.bind(this))
		Helpers.hooks.on("dropCanvasData", ItemInteractions._dropData.bind(ItemInteractions));
		this._registerPlayerPileDoubleClicks();
	}

	/**
	 * A player double-clicking a token they can see but not view opens that token's item pile interface.
	 * @private
	 */
	static _registerPlayerPileDoubleClicks() {

		if (!game.user.isGM) {
			let clicked = false;
			window.addEventListener("mousedown", (event) => {
				if (!canvas.ready) return;
				if (!(canvas.activeLayer instanceof TokenLayer)) return;
				if (game.activeTool !== "select") return;
				const hover = document.elementFromPoint(event.clientX, event.clientY);
				if (!hover || (hover.id !== "board")) return;
				if (event.button !== 0) return;

				const pos = Helpers.getCanvasMouse().getLocalPosition(canvas.app.stage);
				const tokens = Utilities.getTokensAtLocation(pos)
					.filter(token => {
						const canView = token._canView(game.user);
						const canSee = token.visible || game.user.isGM;
						return !canView && canSee;
					});
				if (!tokens.length) return;
				tokens.sort((a, b) => b.zIndex - a.zIndex);
				const token = Utilities.getDocument(tokens[0]);

				if (clicked === token) {
					clicked = false;
					return InterfaceAPI._itemPileClicked(token);
				}

				clicked = token;
				setTimeout(() => {
					clicked = false;
				}, 500);
			});
		}
	}

	/**
	 * @private
	 */
	static async _onCanvasReady(canvas) {
		if (!Helpers.getSetting("preloadFiles")) return;
		const tokens = [...canvas.tokens.placeables].map(token => token.document);
		for (const doc of tokens) {
			await PrivateAPI._preloadItemPileFiles(doc);
		}
	}

	/**
	 * @private
	 */
	static _onCreateItem(doc) {
		if (!doc.parent) return true;
		ItemPileStore.notifyChanges("createItem", doc.parent, doc);
		if (!PileUtilities.isValidItemPile(doc.parent)) return true;
		PrivateAPI._evaluateItemPileChange(doc.parent, {}, true);
	}

	/**
	 * @private
	 */
	static _onUpdateItem(doc) {
		if (!doc.parent) return true;
		ItemPileStore.notifyChanges("updateItem", doc.parent, doc);
		if (!PileUtilities.isValidItemPile(doc.parent)) return true;
		PrivateAPI._evaluateItemPileChange(doc.parent, {}, true);
	}

	/**
	 * @private
	 */
	static _onDeleteItem(doc) {
		if (!doc.parent) return true;
		ItemPileStore.notifyChanges("deleteItem", doc.parent, doc);
		if (!PileUtilities.isValidItemPile(doc.parent)) return true;
		PrivateAPI._evaluateItemPileChange(doc.parent, {}, true);
	}

	/**
	 * @private
	 */
	static _onUpdateActor(doc, changes) {
		if (!PileUtilities.isValidItemPile(doc)) return true;
		PrivateAPI._evaluateItemPileChange(doc, changes);
	}

	/**
	 * @private
	 */
	static _onDeleteToken(doc) {
		ItemPileStore.notifyChanges("delete", doc.actor)
		if (!PileUtilities.isValidItemPile(doc)) return true;
		Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.DELETE, doc);
	}

	/**
	 * @private
	 */
	static _onDeleteActor(doc) {
		ItemPileStore.notifyChanges("delete", doc)
	}

	/**
	 * @private
	 */
	static _onPreCreateToken(doc, data) {
		const docData = foundry.utils.deepClone(data);
		const sourceActor = game.actors.get(doc.actorId);
		let itemPileConfig = foundry.utils.mergeObject(
			foundry.utils.deepClone(PileUtilities.getPileDefaults()),
			foundry.utils.getProperty(docData, CONSTANTS.FLAGS.PILE) ?? {}
		)
		if (doc.isLinked || !foundry.utils.hasProperty(docData, CONSTANTS.FLAGS.PILE)) {
			itemPileConfig = foundry.utils.mergeObject(
				itemPileConfig,
				foundry.utils.deepClone(foundry.utils.getProperty(sourceActor, CONSTANTS.FLAGS.PILE) ?? {})
			);
		}
		if (!itemPileConfig?.enabled) return true;
		if (!doc.isLinked) {
			Utilities.deleteProperty(docData, CONSTANTS.ACTOR_DELTA_PROPERTY + "." + CONSTANTS.FLAGS.SHARING);
		}
		if (itemPileConfig.closedImage?.includes("*")) {
			itemPileConfig.closedImage = Helpers.random_array_element(itemPileConfig.closedImages);
			itemPileConfig.closedImages = [];
		}
		if (itemPileConfig.emptyImage?.includes("*")) {
			itemPileConfig.emptyImage = Helpers.random_array_element(itemPileConfig.emptyImages);
			itemPileConfig.emptyImages = [];
		}
		if (itemPileConfig.openedImage?.includes("*")) {
			itemPileConfig.openedImage = Helpers.random_array_element(itemPileConfig.openedImages);
			itemPileConfig.openedImages = [];
		}
		if (itemPileConfig.lockedImage?.includes("*")) {
			itemPileConfig.lockedImage = Helpers.random_array_element(itemPileConfig.lockedImages);
			itemPileConfig.lockedImages = [];
		}
		const targetItems = PileUtilities.getActorItems(doc.actor, {
			itemFilters: itemPileConfig?.overrideItemFilters
		});
		const targetCurrencies = PileUtilities.getActorCurrencies(doc.actor, {
			currencyList: PileUtilities.getCurrencyList(doc.actor, itemPileConfig)
		});
		const pileData = { data: itemPileConfig, items: targetItems, currencies: targetCurrencies };
		const scale = PileUtilities.getItemPileTokenScale(doc, pileData);
		foundry.utils.setProperty(docData, "texture.src", PileUtilities.getItemPileTokenImage(doc, pileData));
		foundry.utils.mergeObject(docData, PileUtilities.getItemPileTokenScaleUpdate(doc, scale));
		foundry.utils.setProperty(docData, "name", PileUtilities.getItemPileName(doc, pileData));
		const cleanItemPileConfig = PileUtilities.cleanFlagData(itemPileConfig);
		Utilities.deleteProperty(docData, CONSTANTS.FLAGS.PILE);
		foundry.utils.setProperty(docData, CONSTANTS.FLAGS.PILE, cleanItemPileConfig);
		if (!doc.isLinked) {
			if (!docData[CONSTANTS.ACTOR_DELTA_PROPERTY]) {
				docData[CONSTANTS.ACTOR_DELTA_PROPERTY] = {};
			}
			Utilities.deleteProperty(docData, CONSTANTS.ACTOR_DELTA_PROPERTY + "." + CONSTANTS.FLAGS.PILE);
			foundry.utils.setProperty(docData, CONSTANTS.ACTOR_DELTA_PROPERTY + "." + CONSTANTS.FLAGS.PILE, cleanItemPileConfig);
		}

		doc.updateSource(docData);
	}

	static _onPreUpdateToken(doc, changes) {
		const diff = foundry.utils.diffObject(doc, changes);
		if (!foundry.utils.hasProperty(diff, "actorLink")) return true;
		if (!PileUtilities.isValidItemPile(doc)) return true;
		const actor = Utilities.getActor(doc);
		const changingFlags = foundry.utils.getProperty(changes, CONSTANTS.FLAGS.PILE) ?? {};
		const flagData = foundry.utils.mergeObject(
			PileUtilities.getActorFlagData(actor),
			changingFlags
		);
		changes[CONSTANTS.FLAGS.PILE] = PileUtilities.cleanFlagData(flagData);
	}

	static _onUpdateToken(doc) {
		if (doc.actorLink) return true;
		if (!PileUtilities.isValidItemPile(doc)) return true;
		ItemPileStore.notifyChanges("updateUnlinkedToken", doc.actor)
	}

	/**
	 * @private
	 */
	static _onCreateToken(doc) {
		if (!PileUtilities.isValidItemPile(doc)) return true;
		const itemPileConfig = PileUtilities.getActorFlagData(doc.actor)
		Helpers.hooks.callAll(CONSTANTS.HOOKS.PILE.CREATE, doc, itemPileConfig);
		if (!Helpers.getSetting("preloadFiles")) return true;
		return PrivateAPI._preloadItemPileFiles(doc);
	}
}
