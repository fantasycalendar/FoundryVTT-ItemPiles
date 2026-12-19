import BasePlugin from "./base-plugin.js";
import ItemInteractions from "../applications/item-interactions.js";

export default class Levels3dPreview extends BasePlugin {

	registerHooks() {

		Hooks.on("3DCanvasConfig", (config) => {
			config.INTERACTIONS.dropFunctions.Item = async function (event, data) {
				canvas.tokens.activate();
				return ItemInteractions._dropData(canvas, data);
			}
		});

	}

}
