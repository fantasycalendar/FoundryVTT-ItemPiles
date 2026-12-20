import BasePlugin from "./base-plugin.js";
import CONSTANTS from "../constants/constants.js";
import { isResponsibleGM } from "../helpers/helpers.js";
import { getMerchantCalendarTime, usesSimpleTimekeeping } from "../helpers/merchant-calendar.js";
import * as PileUtilities from "../helpers/pile-utilities.js";
import ItemPileStore from "../stores/item-pile-store.js";

export default class SimpleTimekeepingPlugin extends BasePlugin {

	registerHooks() {
		if (!usesSimpleTimekeeping()) return;

		let previousTime;
		let pendingVisibility = Promise.resolve();
		const queueVisibility = () => {
			if (!isResponsibleGM()) return;
			pendingVisibility = pendingVisibility.then(() => {
				if (isResponsibleGM()) return this.updateMerchantTokenVisibility();
			}).catch(error => console.error("Item Piles | Failed to update merchant token visibility", error));
		};

		const refreshMerchants = () => {
			const time = getMerchantCalendarTime();
			if (!time || (time.hour === previousTime?.hour && time.minute === previousTime.minute
				&& time.weekday === previousTime.weekday)) return;
			previousTime = time;
			ItemPileStore.notifyAllOfChanges("updateOpenCloseStatus");
			queueVisibility();
		};

		const { ACTOR_DELTA_PROPERTY, FLAGS } = CONSTANTS;
		const pilePaths = [FLAGS.PILE, `${ACTOR_DELTA_PROPERTY}.${FLAGS.PILE}`];
		const onMerchantFlagsUpdated = (target, changes) => {
			const paths = Object.keys(foundry.utils.flattenObject(changes));
			const pileChanged = paths.some(path => pilePaths.some(pilePath =>
				path === pilePath || path.startsWith(`${pilePath}.`)));
			if (pileChanged && PileUtilities.isItemPileMerchant(target)) queueVisibility();
		};

		Hooks.on("updateWorldTime", refreshMerchants);
		Hooks.on("updateActor", onMerchantFlagsUpdated);
		Hooks.on("updateToken", onMerchantFlagsUpdated);
		Hooks.on(CONSTANTS.HOOKS.PILE.UPDATE, target => {
			if (PileUtilities.isItemPileMerchant(target)) queueVisibility();
		});
		Hooks.on("createToken", token => {
			if (token.actor && PileUtilities.isItemPileMerchant(token)) queueVisibility();
		});
		refreshMerchants();
	}

	async updateMerchantTokenVisibility() {
		if (!getMerchantCalendarTime()) return;

		for (const scene of game.scenes) {
			const updates = [];
			for (const token of scene.tokens) {
				if (!token.actor || !PileUtilities.isItemPileMerchant(token)) continue;
				const pileData = PileUtilities.getActorFlagData(token);
				if (!pileData.hideTokenWhenClosed) continue;

				const { enabled, status } = pileData.openTimes;
				const hidden = status === "auto"
					? enabled && PileUtilities.isMerchantClosed(token, { pileData })
					: status === "closed";
				if (token.hidden !== hidden) updates.push({ _id: token.id, hidden });
			}

			if (updates.length) {
				await scene.updateEmbeddedDocuments("Token", updates, { animate: false });
			}
		}
	}

}
