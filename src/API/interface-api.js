import CONSTANTS from "../constants/constants.js";
import * as Helpers from "../helpers/helpers.js";
import * as Utilities from "../helpers/utilities.js";
import * as PileUtilities from "../helpers/pile-utilities.js";
import PrivateAPI from "./private-api.js";
import ItemPileInventoryApp from "../applications/item-pile-inventory-app/item-pile-inventory-app.js";
import MerchantApp from "../applications/merchant-app/merchant-app.js";
import BankVaultApp from "../applications/vault-app/vault-app.js";

export default class InterfaceAPI {

	static async _itemPileClicked(pileDocument) {

		if (!PileUtilities.isValidItemPile(pileDocument)) return;

		if (PileUtilities.isItemPileLootable(pileDocument) && !Helpers.isGMConnected()) {
			Helpers.custom_warning(`Item Piles requires a GM to be connected for players to be able to loot item piles.`, true)
			return;
		}

		const pileToken = pileDocument.object;

		Helpers.debug(`Clicked: ${pileDocument.uuid}`);

		const pileData = PileUtilities.getActorFlagData(pileDocument);

		const maxDistance = pileData.distance ? pileData.distance : Infinity;

		let validTokens = [];

		let playerToken = false;
		if (game.user.character) {
			playerToken = canvas.tokens.placeables.find(token => token.actor === game.user.character && Utilities.tokens_close_enough(pileToken, token, maxDistance));
		}

		if (!playerToken && canvas.tokens.controlled.length > 0) {
			validTokens = [...canvas.tokens.controlled];
			validTokens = validTokens.filter(token => token.document !== pileDocument);
		} else if (game.user.character) {
			if (playerToken) {
				validTokens.push(playerToken);
			}
		}

		if (!validTokens.length && !game.user.isGM) {
			validTokens.push(...canvas.tokens.placeables);
			if (_token && !_token.destroyed && _token.scene === canvas.scene) {
				validTokens.unshift(_token);
			}
		}

		validTokens = validTokens.filter(token => token.isOwner && token.document !== pileDocument).filter(token => {
			return Utilities.tokens_close_enough(pileToken, token, maxDistance) || game.user.isGM;
		});

		let interactingActor;

		if (!validTokens.length && !game.user.isGM) {
			if (maxDistance === Infinity) {
				interactingActor = Utilities.getUserCharacter();
			}
			if (!interactingActor) {
				Helpers.custom_warning(game.i18n.localize(maxDistance === Infinity ? "ITEM-PILES.Errors.NoTokenFound" : "ITEM-PILES.Errors.PileTooFar"), true);
				return;
			}
		}

		if (!interactingActor && validTokens.length) {
			if (validTokens.includes(_token)) {
				interactingActor = _token.actor;
			} else if (validTokens.includes(playerToken)) {
				interactingActor = playerToken.actor;
			} else {
				validTokens.sort((potentialTargetA, potentialTargetB) => {
					return Utilities.grids_between_tokens(pileToken, potentialTargetA) - Utilities.grids_between_tokens(pileToken, potentialTargetB);
				});
				interactingActor = validTokens[0].actor;
			}
		}

		if (PileUtilities.isItemPileContainer(pileDocument) && interactingActor) {

			if (pileData.locked && !game.user.isGM) {
				Helpers.debug(`Attempted to open locked item pile with UUID ${pileDocument.uuid}`);
				return game.itempiles.API.rattleItemPile(pileDocument, interactingActor);
			}

			if (pileData.closed) {
				Helpers.debug(`Opened item pile with UUID ${pileDocument.uuid}`);
				await game.itempiles.API.openItemPile(pileDocument, interactingActor);
			}

		}

		const hookResult = Helpers.hooks.call(CONSTANTS.HOOKS.PILE.PRE_CLICK, pileDocument, interactingActor);
		if (hookResult === false) return;

		return this._renderItemPileInterface(pileDocument.uuid, { inspectingTargetUuid: interactingActor?.uuid });

	}

	static async _renderItemPileInterface(targetUuid, {
		inspectingTargetUuid = false, useDefaultCharacter = false, remote = false
	} = {}) {

		const target = Utilities.getActor(targetUuid);

		let inspectingTarget;
		if (useDefaultCharacter) {
			inspectingTarget = Utilities.getUserCharacter();
		} else {
			inspectingTarget = inspectingTargetUuid ? foundry.utils.fromUuidSync(inspectingTargetUuid) : false;
		}

		const hookResult = Hooks.call(CONSTANTS.HOOKS.PRE_RENDER_INTERFACE, target, inspectingTarget)
		if (hookResult === false) return;

		const result = await PrivateAPI._executeItemPileMacro(targetUuid, {
			action: CONSTANTS.MACRO_EXECUTION_TYPES.RENDER_INTERFACE,
			source: inspectingTarget?.uuid ?? false,
			target: targetUuid,
			userId: game.user.id
		});
		if (result === false) return;

		const targetDocument = Utilities.getDocument(targetUuid);
		const tokenUuid = targetDocument instanceof TokenDocument
			? targetDocument.uuid
			: (target?.token?.uuid ?? null);

		if (PileUtilities.isItemPileVault(target)) {
			return BankVaultApp.show(target, inspectingTarget, { tokenUuid })
		}

		if (PileUtilities.isItemPileMerchant(target)) {
			return MerchantApp.show(target, inspectingTarget, { tokenUuid })
		}

		return ItemPileInventoryApp.show(target, inspectingTarget, { remote, tokenUuid });

	}

	static async _unrenderItemPileInterface(targetUuid, { remote = false } = {}) {

		const target = Utilities.getActor(targetUuid);

		return Promise.allSettled(Object.values(ui.windows).filter(app => {
			return app.id.includes(`-${target.id}-`) || app?.actor === target || app?.merchant === target;
		}).map(app => app.close()));

	}

}