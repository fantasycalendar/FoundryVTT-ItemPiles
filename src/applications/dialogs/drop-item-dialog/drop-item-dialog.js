import DropItemDialogShell from "./drop-item-dialog-shell.svelte";
import { SvelteApplication } from '#runtime/svelte/application';
import { getActiveApps } from "../../../helpers/helpers";

export default class DropItemDialog extends SvelteApplication {

	/**
	 *
	 * @param item
	 * @param target
	 * @param options
	 */
	constructor(item, target, options = {
		localizationTitle: "DropItem"
	}) {
		const id = item.id + (target ? "-" + target.id : "");
		super({
			title: game.i18n.localize(`ITEM-PILES.Applications.${options.localizationTitle}.Title`),
			id: `item-pile-drop-item-${id}-${foundry.utils.randomID()}`,
			svelte: {
				class: DropItemDialogShell,
				target: document.body,
				props: {
					item,
					target
				}
			},
			...options
		});
		this.item = item;
		this.target = target;
	}

	static get defaultOptions() {
		return foundry.utils.mergeObject(super.defaultOptions, {
			width: 430,
			height: "auto",
			classes: ["item-piles-app"]
		})
	}

	async close(options = {}) {
		this.options.resolve?.(null);
		return super.close(options);
	}

	static getActiveApps(item, target) {
		const id = item.id + (target ? "-" + target.id : "");
		return getActiveApps(`item-pile-drop-item-${id}`);
	}

	static async show(item, target, options = {}) {
		if (!options?.localizationTitle) {
			options.localizationTitle = "DropItem";
		}
		const apps = this.getActiveApps(item, target);
		if (apps.length) {
			for (let app of apps) {
				app.render(false, { focus: true });
			}
			return null;
		}
		return new Promise((resolve) => {
			options.resolve = resolve;
			new this(item, target, options).render(true, { focus: true });
		})
	}

}
