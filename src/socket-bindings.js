import * as Helpers from "./helpers/helpers.js";
import { stringIsUuid } from "./helpers/utilities.js";
import ItemPileSocket, { InterfaceTracker, Requests } from "./socket.js";
import PrivateAPI from "./API/private-api.js";
import TradeAPI from "./API/trade-api.js";
import ChatAPI from "./API/chat-api.js";
import InterfaceAPI from "./API/interface-api.js";
import ItemInteractions from "./applications/item-interactions.js";

const HANDLERS = ItemPileSocket.HANDLERS;

export const BINDINGS = {
	[HANDLERS.CALL_HOOK]: (hook, response, ...args) => callHook(hook, response, ...args),
	[HANDLERS.WARN_USER]: (key, data) => Helpers.custom_warning(game.i18n.format(key, data), true),

	// Runs a player's request on the GM, telling the player it has started so they can wait for the result.
	[HANDLERS.GM_REQUEST]: function (requestId, handler, ...args) {
		if (!this.user.isSelf) {
			ItemPileSocket.executeForUsers(HANDLERS.ACKNOWLEDGE_REQUEST, [this.user.id], requestId);
		}
		return BINDINGS[handler](...args);
	},
	[HANDLERS.ACKNOWLEDGE_REQUEST]: function (requestId) {
		Requests.acknowledge(requestId, this.user.id);
	},

	[HANDLERS.TOGGLE_HOOKS]: (toggle) => {
		Helpers.hooks.run = toggle;
	},

	[HANDLERS.USER_OPENED_INTERFACE]: (...args) => InterfaceTracker.userOpened(...args),
	[HANDLERS.USER_CLOSED_INTERFACE]: (...args) => InterfaceTracker.userClosed(...args),

	[HANDLERS.DROP_ITEMS]: (...args) => PrivateAPI._dropItems(...args),
	[HANDLERS.GIVE_ITEMS]: (...args) => ItemInteractions._giveItems(...args),
	[HANDLERS.GIVE_ITEMS_RESPONSE]: (...args) => ItemInteractions._giveItemsResponse(...args),
	[HANDLERS.ADD_ITEMS]: (...args) => PrivateAPI._addItems(...args),
	[HANDLERS.REMOVE_ITEMS]: (...args) => PrivateAPI._removeItems(...args),
	[HANDLERS.TRANSFER_ITEMS]: (...args) => PrivateAPI._transferItems(...args),
	[HANDLERS.TRANSFER_ALL_ITEMS]: (...args) => PrivateAPI._transferAllItems(...args),
	[HANDLERS.UPDATE_CURRENCIES]: (...args) => PrivateAPI._updateCurrencies(...args),
	[HANDLERS.ADD_CURRENCIES]: (...args) => PrivateAPI._addCurrencies(...args),
	[HANDLERS.REMOVE_CURRENCIES]: (...args) => PrivateAPI._removeCurrencies(...args),
	[HANDLERS.TRANSFER_CURRENCIES]: (...args) => PrivateAPI._transferCurrencies(...args),
	[HANDLERS.TRANSFER_ALL_CURRENCIES]: (...args) => PrivateAPI._transferAllCurrencies(...args),
	[HANDLERS.SET_ATTRIBUTES]: (...args) => PrivateAPI._setAttributes(...args),
	[HANDLERS.ADD_ATTRIBUTES]: (...args) => PrivateAPI._addAttributes(...args),
	[HANDLERS.REMOVE_ATTRIBUTES]: (...args) => PrivateAPI._removeAttributes(...args),
	[HANDLERS.TRANSFER_ATTRIBUTES]: (...args) => PrivateAPI._transferAttributes(...args),
	[HANDLERS.TRANSFER_ALL_ATTRIBUTES]: (...args) => PrivateAPI._transferAllAttributes(...args),
	[HANDLERS.TRANSFER_EVERYTHING]: (...args) => PrivateAPI._transferEverything(...args),
	[HANDLERS.COMBINE_ITEM_PILES]: (...args) => PrivateAPI._combineItemPiles(...args),
	[HANDLERS.COMMIT_DOCUMENT_CHANGES]: (...args) => PrivateAPI._commitDocumentChanges(...args),
	[HANDLERS.ROLL_ITEM_TABLE]: (...args) => PrivateAPI._rollItemTable(...args),
	[HANDLERS.REFRESH_MERCHANT_INVENTORY]: (...args) => PrivateAPI._refreshMerchantInventory(...args),

	[HANDLERS.CREATE_PILE]: (...args) => PrivateAPI._createItemPile(...args),
	[HANDLERS.UPDATE_PILE]: (...args) => PrivateAPI._updateItemPile(...args),
	[HANDLERS.UPDATED_PILE]: (...args) => PrivateAPI._updatedItemPile(...args),
	[HANDLERS.DELETE_PILE]: (...args) => PrivateAPI._deleteItemPile(...args),
	[HANDLERS.TURN_INTO_PILE]: (...args) => PrivateAPI._turnTokensIntoItemPiles(...args),
	[HANDLERS.REVERT_FROM_PILE]: (...args) => PrivateAPI._revertTokensFromItemPiles(...args),
	[HANDLERS.SPLIT_PILE]: (...args) => PrivateAPI._splitItemPileContents(...args),

	[HANDLERS.TRADE_REQUEST_PROMPT]: (...args) => TradeAPI._respondPrompt(...args),
	[HANDLERS.TRADE_REQUEST_CANCELLED]: (...args) => TradeAPI._tradeCancelled(...args),
	[HANDLERS.EXECUTE_TRADE]: (...args) => TradeAPI._executeTrade(...args),
	[HANDLERS.REFRESH_TRADE_OFFER]: (...args) => TradeAPI._refreshTradeOffer(...args),
	[HANDLERS.TRADE_COMPLETED]: (...args) => TradeAPI._tradeCompleted(...args),
	[HANDLERS.REQUEST_TRADE_DATA]: (...args) => TradeAPI._respondActiveTradeData(...args),
	[HANDLERS.TRADE_CLOSED]: (...args) => TradeAPI._tradeClosed(...args),

	[HANDLERS.PUBLIC_TRADE_UPDATE_ITEMS]: (...args) => TradeAPI._updateItems(...args),
	[HANDLERS.PUBLIC_TRADE_UPDATE_ITEM_CURRENCIES]: (...args) => TradeAPI._updateItemCurrencies(...args),
	[HANDLERS.PUBLIC_TRADE_UPDATE_CURRENCIES]: (...args) => TradeAPI._updateCurrencies(...args),
	[HANDLERS.PUBLIC_TRADE_STATE]: (...args) => TradeAPI._updateAcceptedState(...args),

	[HANDLERS.PRIVATE_TRADE_UPDATE_ITEMS]: (...args) => TradeAPI._updateItems(...args),
	[HANDLERS.PRIVATE_TRADE_UPDATE_ITEM_CURRENCIES]: (...args) => TradeAPI._updateItemCurrencies(...args),
	[HANDLERS.PRIVATE_TRADE_UPDATE_CURRENCIES]: (...args) => TradeAPI._updateCurrencies(...args),
	[HANDLERS.PRIVATE_TRADE_STATE]: (...args) => TradeAPI._updateAcceptedState(...args),

	[HANDLERS.PICKUP_CHAT_MESSAGE]: (...args) => ChatAPI._outputPickupToChat(...args),
	[HANDLERS.SPLIT_CHAT_MESSAGE]: (...args) => ChatAPI._outputSplitToChat(...args),
	[HANDLERS.MERCHANT_TRADE_CHAT_MESSAGE]: (...args) => ChatAPI._outputMerchantTradeToChat(...args),
	[HANDLERS.DISABLE_CHAT_TRADE_BUTTON]: (...args) => ChatAPI._disableTradingButton(...args),

	[HANDLERS.RENDER_INTERFACE]: (...args) => InterfaceAPI._renderItemPileInterface(...args),
	[HANDLERS.UNRENDER_INTERFACE]: (...args) => InterfaceAPI._unrenderItemPileInterface(...args),
	[HANDLERS.RERENDER_TOKEN_HUD]: (...args) => PrivateAPI._updateTokenHud(...args),

	[HANDLERS.TRADE_ITEMS]: (...args) => PrivateAPI._tradeItems(...args),
};

async function callHook(hook, ...args) {
	const newArgs = [];
	for (let arg of args) {
		if (stringIsUuid(arg)) {
			const testArg = foundry.utils.fromUuidSync(arg);
			if (testArg) {
				arg = testArg;
			}
		}
		newArgs.push(arg);
	}
	return Hooks.callAll(hook, ...newArgs);
}

export default function registerSocketHandlers() {
	for (const [handler, callback] of Object.entries(BINDINGS)) {
		CONFIG.queries[ItemPileSocket.queryName(handler)] = async (data, { user }) => {
			if (!ItemPileSocket.connected) throw new Error("Item Piles is still loading on this client");
			const result = await callback.call({ user }, ...data.args);
			// A command's sender doesn't read the result, and some handlers return windows or the token HUD.
			return data.command ? undefined : result;
		};
		Helpers.debug(`Registered Item Piles query: ${handler}`);
	}
}
