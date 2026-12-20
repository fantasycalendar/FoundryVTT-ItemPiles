import CONSTANTS from "./constants/constants.js";
import * as Helpers from "./helpers/helpers.js";

export default class ItemPileSocket {

	static HANDLERS = {
		/**
		 * Generic sockets
		 */
		CALL_HOOK: "callHook",
		TOGGLE_HOOKS: "toggleHooks",
		GM_REQUEST: "gmRequest",
		ACKNOWLEDGE_REQUEST: "acknowledgeRequest",
		WARN_USER: "warnUser",

		/**
		 * Chat messages
		 */
		PICKUP_CHAT_MESSAGE: "pickupChatMessage",
		SPLIT_CHAT_MESSAGE: "splitChatMessage",
		MERCHANT_TRADE_CHAT_MESSAGE: "merchantTradeChatMessage",
		DISABLE_CHAT_TRADE_BUTTON: "disableChatTradeButton",

		/**
		 * Item pile sockets
		 */
		CREATE_PILE: "createItemPile",
		UPDATE_PILE: "updateItemPile",
		UPDATED_PILE: "updatedPile",
		DELETE_PILE: "deleteItemPile",
		TURN_INTO_PILE: "turnIntoPiles",
		REVERT_FROM_PILE: "revertFromPiles",
		REFRESH_PILE: "refreshItemPile",
		SPLIT_PILE: "splitItemPileContent",

		/**
		 * UI sockets
		 */
		RENDER_INTERFACE: "renderItemPileApplication",
		UNRENDER_INTERFACE: "unrenderItemPileApplication",
		RERENDER_TOKEN_HUD: "rerenderTokenHud",
		USER_OPENED_INTERFACE: "userOpenedInterface",
		USER_CLOSED_INTERFACE: "userClosedInterface",

		/**
		 * Item & attribute sockets
		 */
		GIVE_ITEMS: "giveItems",
		GIVE_ITEMS_RESPONSE: "giveItemsResponse",
		DROP_ITEMS: "dropItems",
		ADD_ITEMS: "addItems",
		REMOVE_ITEMS: "removeItems",
		TRANSFER_ITEMS: "transferItems",
		TRANSFER_ALL_ITEMS: "transferAllItems",
		UPDATE_CURRENCIES: "updateCurrencies",
		ADD_CURRENCIES: "addCurrencies",
		REMOVE_CURRENCIES: "removeCurrencies",
		TRANSFER_CURRENCIES: "transferCurrencies",
		TRANSFER_ALL_CURRENCIES: "transferAllCurrencies",
		SET_ATTRIBUTES: "setAttributes",
		ADD_ATTRIBUTES: "addAttributes",
		REMOVE_ATTRIBUTES: "removeAttributes",
		TRANSFER_ATTRIBUTES: "transferAttributes",
		TRANSFER_ALL_ATTRIBUTES: "transferAllAttributes",
		TRANSFER_EVERYTHING: "transferEverything",
		COMBINE_ITEM_PILES: "combineItemPiles",
		COMMIT_DOCUMENT_CHANGES: "commitActorChanges",
		ROLL_ITEM_TABLE: "rollItemTable",
		REFRESH_MERCHANT_INVENTORY: "refreshMerchantInventory",

		/**
		 * Trading sockets
		 */
		TRADE_REQUEST_PROMPT: "tradePrompt",
		TRADE_REQUEST_CANCELLED: "tradeCancelled",
		REQUEST_TRADE_DATA: "requestTradeData",
		TRADE_CLOSED: "publicTradeClosed",
		PUBLIC_TRADE_UPDATE_ITEMS: "publicTradeUpdateItems",
		PUBLIC_TRADE_UPDATE_ITEM_CURRENCIES: "publicTradeUpdateItemCurrencies",
		PUBLIC_TRADE_UPDATE_CURRENCIES: "publicTradeUpdateCurrencies",
		PUBLIC_TRADE_STATE: "publicTradeAcceptedState",
		PRIVATE_TRADE_UPDATE_ITEMS: "privateTradeUpdateItems",
		PRIVATE_TRADE_UPDATE_ITEM_CURRENCIES: "privateTradeUpdateItemCurrencies",
		PRIVATE_TRADE_UPDATE_CURRENCIES: "privateTradeUpdateCurrencies",
		PRIVATE_TRADE_STATE: "privateTradeAcceptedState",
		EXECUTE_TRADE: "executeTrade",
		REFRESH_TRADE_OFFER: "refreshTradeOffer",
		TRADE_COMPLETED: "tradeCompleted",

		/**
		 * Merchant sockets
		 */
		TRADE_ITEMS: "tradeItems"
	}

	static queryName(handler) {
		return `${CONSTANTS.MODULE_NAME}.${handler}`;
	}

	static connected = false;

	/**
	 * Starts tracking GM requests and open interfaces, and warns a user who can't send user queries. Handlers
	 * answer queries from this point on.
	 */
	static connect() {
		InterfaceTracker.initialize();
		Requests.initialize();
		this.connected = true;
		this.warnWithoutQueryPermission();
	}

	static warnWithoutQueryPermission() {
		if (game.user.can("QUERY_USER")) return;
		Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Warnings.NoQueryPermission"), true, true);
	}

	static executeAsGM(handler, ...args) {
		if (!Helpers.isGMConnected()) {
			Helpers.custom_warning(game.i18n.format("ITEM-PILES.Warnings.NoGMsConnectedAction", { action: handler }), true);
			return false;
		}
		return Requests.timedSocketRequest((requestId) => this._requestAsGM(this.HANDLERS.GM_REQUEST, requestId, handler, ...args));
	}

	static async executeAsUser(handler, userId, ...args) {
		if (userId === game.userId) return this._runLocal(handler, args);
		const user = game.users.get(userId);
		if (!user) throw new Error(`No user with id '${userId}' exists`);
		if (!user.active) throw new Error(`User '${user.name}' (${userId}) is not connected`);
		return this._queryUntilDisconnected(user, handler, args);
	}

	static async executeForEveryone(handler, ...args) {
		this._forEveryone(handler, args);
	}

	static async executeForOthers(handler, ...args) {
		this._sendCommand(handler, this._otherActiveUsers(), args);
	}

	static async executeForUsers(handler, userIds, ...args) {
		this._forUsers(handler, userIds, args);
	}

	static async callHook(hook, ...args) {
		if (!Helpers.hooks.run) return;
		this._forEveryone(this.HANDLERS.CALL_HOOK, [hook, ...args]);
	}

	static async callHookForUsers(hook, users, ...args) {
		if (!Helpers.hooks.run) return;
		this._forUsers(this.HANDLERS.CALL_HOOK, users, [hook, ...args]);
	}

	static _requestAsGM(handler, ...args) {
		if (game.user.isGM) return this._runLocal(handler, args);
		return this.executeAsUser(handler, game.users.activeGM.id, ...args);
	}

	// Foundry only rejects a query when its sender disconnects; this also rejects when the recipient does.
	static _queryUntilDisconnected(user, handler, args) {
		let hookId;
		const disconnected = new Promise((resolve, reject) => {
			hookId = Hooks.on("userConnected", (other, connected) => {
				if (other.id === user.id && !connected) reject(new Error(`User '${user.name}' (${user.id}) disconnected`));
			});
		});
		return Promise.race([user.query(this.queryName(handler), { args }), disconnected])
			.finally(() => Hooks.off("userConnected", hookId));
	}

	static _forEveryone(handler, args) {
		this._sendCommand(handler, this._otherActiveUsers(), args);
		this._runLocalCommand(handler, args);
	}

	static _forUsers(handler, userIds, args) {
		const recipients = userIds
			.filter(id => id !== game.userId)
			.map(id => game.users.get(id))
			.filter(user => user?.active);
		this._sendCommand(handler, recipients, args);
		if (userIds.includes(game.userId)) this._runLocalCommand(handler, args);
	}

	static _otherActiveUsers() {
		return game.users.filter(user => user.active && !user.isSelf);
	}

	static _sendCommand(handler, users, args) {
		for (const user of users) {
			user.query(this.queryName(handler), { args, command: true }).catch(error => console.error(error));
		}
	}

	static _runLocal(handler, args) {
		return CONFIG.queries[this.queryName(handler)]({ args }, { user: game.user });
	}

	static _runLocalCommand(handler, args) {
		try {
			Promise.resolve(this._runLocal(handler, args)).catch(error => console.error(error));
		} catch (error) {
			console.error(error);
		}
	}

}

export const Requests = {
	_unresponsiveGM: false,
	_lastGmUnresponsiveTimestamp: false,
	_defaultTimeout: 2000,
	_unresponsiveTimeout: 10000,
	_pending: new Map(),
	_gmDisconnected: Symbol("gmDisconnected"),
	initialize() {
		Hooks.on("userConnected", (user, connected) => {
			if (connected) return;
			for (const request of Requests._pending.values()) {
				if (request.gmId === user.id) request.end(Requests._gmDisconnected);
			}
		});
	},
	/**
	 * Sends a request to the GM. The GM acknowledges it when it starts; without an acknowledgement within
	 * _defaultTimeout the GM counts as unresponsive. Once acknowledged, the request may take as long as it needs.
	 */
	async timedSocketRequest(method) {
		const requestId = foundry.utils.randomID();
		const activeGM = Helpers.getResponsibleGM();
		if (activeGM === game.user) return method(requestId);
		if (Requests._unresponsiveGM && Number(Date.now()) < Requests._lastGmUnresponsiveTimestamp) {
			Helpers.custom_warning(game.i18n.format("ITEM-PILES.Warnings.NoResponseFromGMTimeout", {
				user_name: Requests._unresponsiveGM,
				time: Math.ceil((Requests._lastGmUnresponsiveTimestamp - Number(Date.now())) / 1000)
			}), true);
			return false;
		}
		const request = { gmId: game.users.activeGM?.id, timer: Requests._startTimeout() };
		const ended = new Promise(resolve => request.end = resolve);
		Requests._pending.set(requestId, request);
		let result;
		try {
			result = await Promise.race([method(requestId), ended]);
		} catch (err) {
			console.error(err);
			return false;
		} finally {
			clearTimeout(request.timer);
			Requests._pending.delete(requestId);
		}
		if (result === Requests._gmDisconnected) {
			Helpers.custom_warning(game.i18n.format("ITEM-PILES.Warnings.NoResponseFromGM", {
				user_name: game.users.get(request.gmId)?.name ?? ""
			}), true, true);
			return false;
		}
		Requests._unresponsiveGM = false;
		Requests._lastGmUnresponsiveTimestamp = false;
		return result;
	},
	acknowledge(requestId, gmId) {
		const request = Requests._pending.get(requestId);
		if (!request) return;
		clearTimeout(request.timer);
		if (gmId) request.gmId = gmId;
	},
	_startTimeout() {
		return setTimeout(() => {
			const activeGM = Helpers.getResponsibleGM();
			Helpers.custom_warning(game.i18n.format("ITEM-PILES.Warnings.NoResponseFromGM", {
				user_name: activeGM.name
			}), true, true);
			Requests._unresponsiveGM = activeGM.name;
			Requests._lastGmUnresponsiveTimestamp = Number(Date.now()) + Requests._unresponsiveTimeout;
		}, Requests._defaultTimeout);
	}
};

export const InterfaceTracker = {

	users: {},

	initialize() {
		this.users = {};
		Array.from(game.users).forEach(user => {
			this.users[user.id] = new Set();
		});
		Hooks.on(CONSTANTS.HOOKS.OPEN_INTERFACE, (app) => {
			ItemPileSocket.executeForOthers(ItemPileSocket.HANDLERS.USER_OPENED_INTERFACE, game.user.id, app.id);
		});
		Hooks.on(CONSTANTS.HOOKS.CLOSE_INTERFACE, (app) => {
			ItemPileSocket.executeForOthers(ItemPileSocket.HANDLERS.USER_CLOSED_INTERFACE, game.user.id, app.id);
		});
	},

	userOpened(userId, id) {
		if (!this.users[userId]) return;
		this.users[userId].add(id);
	},

	userClosed(userId, id) {
		if (!this.users[userId]) return;
		this.users[userId].delete(id);
	},

	isOpened(id) {
		return Object.values(this.users).some(interfaceList => interfaceList.has(id))
	}

}
