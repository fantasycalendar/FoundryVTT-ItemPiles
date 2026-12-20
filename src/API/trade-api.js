import { TJSDialog } from "#runtime/svelte/application";
import CustomDialog from "../applications/components/CustomDialog.svelte";
import { TradePromptDialog, TradeRequestDialog } from "../applications/trade-dialogs/trade-dialogs.js";

import CONSTANTS from "../constants/constants.js";
import ItemPileSocket from "../socket.js";
import * as Helpers from "../helpers/helpers.js";
import * as Utilities from "../helpers/utilities.js";
import * as PileUtilities from "../helpers/pile-utilities.js";
import TradeStore, { countOfferableItemCurrency } from "../applications/trading-app/trade-store.js";
import TradingApp from "../applications/trading-app/trading-app.js";
import Transaction from "../helpers/transaction.js";
import ChatAPI from "./chat-api.js";

const mutedUsers = new Set();
const ongoingTrades = new Map();

export default class TradeAPI {

	static initialize() {
		Hooks.on("renderPlayerList", this._userDisconnected.bind(this));
	}

	static async disablePastTradingButtons() {
		if (!game.user.isGM) return;

		const messages = Array.from(game.messages).filter(message => {
			return foundry.utils.getProperty(message, CONSTANTS.FLAGS.PUBLIC_TRADE_ID);
		});

		if (!messages.length) return;
		const updates = [];
		for (let message of messages) {
			const update = ChatAPI._replaceChatContent(message);
			const tradeId = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PUBLIC_TRADE_ID);
			const tradeUsers = foundry.utils.getProperty(message, CONSTANTS.FLAGS.TRADE_USERS);
			const bothUsersActive = tradeUsers.filter(userId => game.users.get(userId)?.active).length === tradeUsers.length;
			if (!bothUsersActive) {
				updates.push(update);
			} else {
				const otherUsers = tradeUsers.filter(userId => userId !== game.user.id);
				const tradeData = await this._requestTradeData({ tradeId, tradeUser: otherUsers[0] });
				if (!tradeData) {
					updates.push(update);
				}
			}
		}

		if (!updates.length) return;

		return ChatMessage.updateDocuments(updates);

	}

	static async _requestTrade(user = false) {

		// Grab all the active users (not self)
		const users = game.users.filter(user => user.active && user !== game.user);

		// No users!
		if (!users.length) {
			return TJSDialog.prompt({
				title: game.i18n.localize("ITEM-PILES.Trade.Title"), content: {
					class: CustomDialog, props: {
						header: game.i18n.localize("ITEM-PILES.Trade.NoActiveUsers.Title"),
						content: game.i18n.localize("ITEM-PILES.Trade.NoActiveUsers.Content"),
						icon: "fas fa-heart-broken"
					}
				}, modal: true, draggable: false, options: {
					height: "auto"
				}
			});
		}

		let userId;
		let actor;
		let isPrivate;

		// Find actors you own
		const actors = game.actors.filter(actor => actor.isOwner);

		// If you only own one actor, and the user was already preselected (through the right click menu in the actors list)
		if (actors.length === 1 && user) {
			userId = user.id;
			actor = actors[0];
			isPrivate = false;
		} else {
			// If you have more than 1 owned actor, prompt to choose which one
			const result = await TradePromptDialog.show({ actors, users, user });
			if (!result) return;
			userId = result.user.id;
			actor = result.actor;
			isPrivate = result.private;
		}

		if (!actor) return false;

		actor = Utilities.getActor(actor);

		const actorOwner = game.users.find(user => user.character === actor && user !== game.user);
		if (actorOwner) {

			const doContinue = await TJSDialog.confirm({
				title: game.i18n.localize("ITEM-PILES.Trade.Title"), content: {
					class: CustomDialog, props: {
						header: game.i18n.localize("ITEM-PILES.Trade.Title"),
						content: actorOwner.active ? game.i18n.format("ITEM-PILES.Trade.UserActiveCharacterWarning", {
							actor_name: actor.name, player_name: actorOwner.name
						}) : game.i18n.format("ITEM-PILES.Trade.UserCharacterWarning", {
							actor_name: actor.name, player_name: actorOwner.name
						}),
						icon: "fas fa-exclamation-triangle",
					}
				}, modal: true, draggable: false, rejectClose: false, defaultYes: true, options: {
					height: "auto"
				}
			});
			if (!doContinue) {
				return;
			}
		}

		const privateTradeId = foundry.utils.randomID();
		const publicTradeId = foundry.utils.randomID();

		// Spawn a cancel dialog
		const cancelDialog = new Dialog({
			title: game.i18n.localize("ITEM-PILES.Trade.Title"),
			content: `<p style="text-align: center">${game.i18n.format("ITEM-PILES.Trade.OngoingRequest.Content", { user_name: game.users.get(userId).name })}</p>`,
			buttons: {
				confirm: {
					icon: '<i class="fas fa-times"></i>',
					label: game.i18n.localize("ITEM-PILES.Trade.OngoingRequest.Label"),
					callback: () => {
						ItemPileSocket.executeAsUser(ItemPileSocket.HANDLERS.TRADE_REQUEST_CANCELLED, userId, game.user.id, privateTradeId);
					}
				}
			}
		}, {
			top: 50, width: 300
		}).render(true);

		// Send out the request
		return ItemPileSocket.executeAsUser(ItemPileSocket.HANDLERS.TRADE_REQUEST_PROMPT, userId, game.user.id, actor.uuid, privateTradeId, publicTradeId, isPrivate)
			.then(async (data) => {

				if (data === "cancelled") return;
				cancelDialog.close();

				if (data === "same-actor") {
					return Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.SameActor"), true);
				}

				// If they declined, show warning. The responder echoes back the full
				// concatenated id (privateTradeId + their suffix), so a startsWith check
				// pins it to exactly our request rather than any string that happens
				// to contain the prefix.
				if (!data || typeof data.fullPrivateTradeId !== "string" || !data.fullPrivateTradeId.startsWith(privateTradeId)) {
					return Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.Declined"), true);
				}

				const traderActor = Utilities.getActor(data.actorUuid);

				if (traderActor === actor) {
					return Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.SameActor"), true);
				}

				const store = new TradeStore(game.user.id, {
					user: game.user, actor
				}, {
					user: game.users.get(userId), actor: traderActor
				}, data.fullPublicTradeId, data.fullPrivateTradeId, isPrivate);

				const [actorSheet, tradeApp] = Helpers.getApplicationPositions(actor.sheet);

				const app = new TradingApp(store, tradeApp).render(true);

				ongoingTrades.set(data.fullPublicTradeId, { app, store });

				actorSheet.bypassItemPiles = true;
				actor.sheet.render(true, actorSheet);

				if (isPrivate) {
					return ItemPileSocket.callHookForUsers(CONSTANTS.HOOKS.TRADE.STARTED, [game.user.id, userId], {
						user: game.user.id, actor: actor.uuid
					}, { user: userId, actor: data.actorUuid }, data.fullPublicTradeId, isPrivate);
				}

				return ItemPileSocket.callHook(CONSTANTS.HOOKS.TRADE.STARTED, {
					user: game.user.id, actor: actor.uuid
				}, { user: userId, actor: data.actorUuid }, data.fullPublicTradeId, isPrivate);

			}).catch((err) => {
				console.error(err);
				// If the counterparty disconnected, show that and close dialog
				Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.Disconnected"), true);
				cancelDialog.close()
			});

	}

	static async _respondPrompt(tradingUserId, tradingActorUuid, privateTradeId, publicTradeId, isPrivate) {

		// If the user was previously muted, wait for a random amount of time and respond with false
		if (mutedUsers.has(tradingUserId)) {
			await Helpers.wait(Math.random() * 15000);
			return false;
		}

		// Complete the private and public trade IDs
		const fullPrivateTradeId = privateTradeId + foundry.utils.randomID();
		const fullPublicTradeId = publicTradeId + foundry.utils.randomID();

		const tradingUser = game.users.get(tradingUserId);
		const tradingActor = Utilities.getActor(tradingActorUuid);

		// Make em pick an actor (if more than one) and accept/decline/mute
		const result = await TradeRequestDialog.show({ tradeId: privateTradeId, tradingUser, tradingActor, isPrivate });

		if (!result) return false;

		if (result === "cancelled") {
			return "cancelled";
		}

		// If muted, add user to blacklist locally
		if (result === "mute") {
			mutedUsers.add(tradingUserId);
			return false;
		}

		const actor = result.actor ?? result;

		if (actor === tradingActor) {
			Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.SameActor"), true);
			return "same-actor";
		}

		const store = new TradeStore(tradingUserId, {
			user: game.user, actor
		}, {
			user: tradingUser, actor: tradingActor
		}, fullPublicTradeId, fullPrivateTradeId, isPrivate);

		const [actorSheet, tradeApp] = Helpers.getApplicationPositions(actor.sheet);

		const app = new TradingApp(store, tradeApp).render(true);

		ongoingTrades.set(fullPublicTradeId, { app, store });

		actorSheet.bypassItemPiles = true;
		actor.sheet.render(true, actorSheet);

		return {
			fullPrivateTradeId, fullPublicTradeId, actorUuid: result.uuid
		};

	}

	static getAppOptions(actor) {
		const midPoint = (window.innerWidth / 2) - 200;
		return {
			actorSheet: { left: midPoint - actor.sheet.position.width - 25 }, tradeApp: { left: midPoint + 25 }
		}
	}

	static async _tradeCancelled(userId, privateTradeId) {

		TJSDialog.prompt({
			title: game.i18n.localize("ITEM-PILES.Trade.Title"), content: {
				class: CustomDialog, props: {
					header: game.i18n.localize("ITEM-PILES.Trade.Title"),
					content: game.i18n.format("ITEM-PILES.Trade.CancelledRequest.Content", { user_name: game.users.get(userId).name }),
					icon: "fas fa-exclamation-triangle"
				}
			}, modal: true, draggable: false, options: {
				height: "auto"
			}
		});

		return TradeRequestDialog.cancel(privateTradeId);

	}

	static async _requestTradeData({ tradeId, tradeUser } = {}) {

		const ongoingTrade = this._getOngoingTrade(tradeId);
		if (ongoingTrade) {
			return ongoingTrade.store.export();
		}

		const user = game.users.get(tradeUser);
		if (!user?.active) {
			return false;
		}

		const ongoingTradeData = await ItemPileSocket.executeAsUser(ItemPileSocket.HANDLERS.REQUEST_TRADE_DATA, tradeUser, tradeId, game.user.id);
		if (!ongoingTradeData) {
			return false;
		}

		return ongoingTradeData;

	}

	static async _spectateTrade({ tradeId, tradeUser } = {}) {

		const existingApp = TradingApp.getActiveApp(tradeId);
		if (existingApp) {
			return existingApp.render(false, { focus: true });
		}

		const ongoingTradeData = await this._requestTradeData({ tradeId, tradeUser });
		if (!ongoingTradeData) {
			if (Helpers.isGMConnected()) {
				ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.DISABLE_CHAT_TRADE_BUTTON, tradeId);
			}
			return Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.Over"), true);
		}

		const store = TradeStore.import(ongoingTradeData);

		const app = new TradingApp(store).render(true);

		ongoingTrades.set(store.publicTradeId, { app, store });

	}

	static async _respondActiveTradeData(tradeId, requesterId) {
		const trade = this._getOngoingTrade(tradeId, requesterId);
		if (!trade) return;
		return trade.store.export();
	}

	static _getOngoingTrade(tradeId, requesterId = game.user.id) {
		if (!ongoingTrades.has(tradeId)) return false;
		const trade = ongoingTrades.get(tradeId);
		if (!trade.store.isPrivate) {
			return trade;
		}
		if (trade.store.leftTraderUser.id !== requesterId && trade.store.rightTraderUser.id !== requesterId) return false;
		return trade;
	}

	static async _updateItems(tradeId, userId, items) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;
		trade.store.updateItems(userId, items);
	}

	static async _updateItemCurrencies(tradeId, userId, items) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;
		trade.store.updateItemCurrencies(userId, items);
	}

	static async _updateCurrencies(tradeId, userId, currencies) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;
		trade.store.updateCurrencies(userId, currencies);
	}

	static async _updateAcceptedState(tradeId, userId, status) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;
		trade.store.updateAcceptedState(userId, status);
		if (userId === game.user.id && (trade.store.leftTraderUser.id === game.user.id || trade.store.rightTraderUser.id === game.user.id)) {
			if (trade.store.tradeIsAccepted) {
				setTimeout(() => this._completeAcceptedTrade(trade, userId), 2000);
			}
		}
	}

	/**
	 * Completes a trade both traders accepted, after checking the offers once more. When an offered item's money or
	 * contents changed, a player's offer exceeds what their trader has, or a trader can't hold money offered to them,
	 * both traders refresh their offers and nothing is traded. The check runs once, on the accepting client, against its
	 * copy of both actors, just before the trade executes.
	 *
	 * @param {{ store: TradeStore }} trade   The ongoing trade
	 * @param {string} userId                 The user whose acceptance completed the trade
	 * @returns {Promise<boolean>}            Whether the trade was sent for completion
	 */
	static async _completeAcceptedTrade(trade, userId) {
		const store = trade.store;
		if (!store.tradeIsAccepted) return false;
		const users = [store.leftTraderUser.id, store.rightTraderUser.id];
		if (!store.offersStillValid()) {
			ItemPileSocket.executeForUsers(ItemPileSocket.HANDLERS.REFRESH_TRADE_OFFER, users, store.publicTradeId, store.privateTradeId);
			return false;
		}
		ItemPileSocket.executeForUsers(ItemPileSocket.HANDLERS.EXECUTE_TRADE, users, store.publicTradeId, store.privateTradeId, userId);
		return true;
	}

	/**
	 * Refreshes this client's side of an ongoing trade and withdraws its acceptance.
	 *
	 * @param {string} tradeId     The trade's public id
	 * @param {string} privateId   The trade's private id, known only to the two traders
	 */
	static async _refreshTradeOffer(tradeId, privateId) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade?.store.isUserParticipant) return;
		if (trade.store.privateTradeId !== privateId) return;
		trade.store.refreshOffer();
	}

	static async _userDisconnected() {
		const tradesToDelete = [];
		const activeUsers = game.users.filter(user => user.active);
		for (let [tradeId, trade] of ongoingTrades) {
			const foundLeft = activeUsers.find(u => u === trade.store.leftTraderUser);
			const foundRight = activeUsers.find(u => u === trade.store.rightTraderUser);
			if (foundLeft && foundRight) continue;
			tradesToDelete.push(tradeId);
			Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.Disconnected"), true);
			await trade.app.close({ callback: true });
			if (foundLeft === game.user || foundRight === game.user) {
				if (Helpers.isGMConnected()) {
					await ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.DISABLE_CHAT_TRADE_BUTTON, tradeId);
				}
			}
		}
		tradesToDelete.forEach(tradeId => ongoingTrades.delete(tradeId));
	}

	static async _tradeClosed(tradeId, closeUserId) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;

		if (trade.store.leftTraderUser.id === game.user.id || trade.store.rightTraderUser.id === game.user.id) {

			if (closeUserId === trade.store.rightTraderUser.id) {

				TJSDialog.prompt({
					title: game.i18n.localize("ITEM-PILES.Trade.Closed.Title"), content: {
						class: CustomDialog, props: {
							header: game.i18n.localize("ITEM-PILES.Trade.Closed.Title"),
							content: game.i18n.format("ITEM-PILES.Trade.Closed.Them", {
								user_name: trade.store.rightTraderUser.name
							}),
							icon: "fas fa-exclamation-triangle",
						}
					}, modal: false, draggable: true, options: {
						height: "auto"
					}
				});

			} else {

				if (trade.store.isPrivate) {
					const otherUserId = trade.store.leftTraderUser.id === game.user.id ? trade.store.rightTraderUser.id : trade.store.leftTraderUser.id;
					ItemPileSocket.executeAsUser(ItemPileSocket.HANDLERS.TRADE_CLOSED, otherUserId, tradeId, game.user.id);
				} else {
					ItemPileSocket.executeForOthers(ItemPileSocket.HANDLERS.TRADE_CLOSED, tradeId, game.user.id);
				}

				TJSDialog.prompt({
					title: game.i18n.localize("ITEM-PILES.Trade.Closed.Title"), content: {
						class: CustomDialog, props: {
							header: game.i18n.localize("ITEM-PILES.Trade.Closed.Title"),
							content: game.i18n.format("ITEM-PILES.Trade.Closed.You"),
							icon: "fas fa-exclamation-triangle",
						}
					}, modal: false, draggable: true, options: {
						height: "auto"
					}
				});

				if (Helpers.isGMConnected()) {
					await ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.DISABLE_CHAT_TRADE_BUTTON, tradeId);
				}
			}

		} else {

			Helpers.custom_warning(game.i18n.localize("ITEM-PILES.Trade.Closed.Someone"), true);

		}

		trade.app.close({ callback: true });
		ongoingTrades.delete(tradeId);
	}

	static async _executeTrade(tradeId, privateId, userId) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;
		if (trade.store.privateTradeId !== privateId) return;
		const updates = trade.store.getTradeData();

		await this._applyTradeData(updates);

		if (trade.store.isPrivate) {
			const data = trade.store.export();
			Hooks.callAll(CONSTANTS.HOOKS.TRADE.COMPLETE, trade.store.instigator, data.leftTraderData, data.rightTraderData, tradeId);
			trade.app.close({ callback: true });
			ongoingTrades.delete(tradeId);
		} else if (userId === game.user.id) {
			if (Helpers.isGMConnected()) {
				await ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.DISABLE_CHAT_TRADE_BUTTON, tradeId);
			}
			return ItemPileSocket.executeForEveryone(ItemPileSocket.HANDLERS.TRADE_COMPLETED, tradeId, updates);
		}
	}

	static async _applyTradeData(updates) {

		const itemsToAdd = [];
		const contentsToAdd = new Map();
		for (const entry of updates.add.items) {
			// The other trader's client may already have handed the item over, so the entry's copy stands in for it.
			const liveItem = updates.targetActor.items.get(entry.id);
			const item = liveItem ?? (entry.uuid ? await foundry.utils.fromUuid(entry.uuid) : null);
			const itemData = item?.toObject() ?? foundry.utils.deepClone(entry.data);
			if (!itemData) continue;
			const holder = !entry.currency && PileUtilities.isCurrencyHolder(itemData);
			if (holder) {
				const contents = liveItem
					? PileUtilities.getStoredItemsData(updates.targetActor, liveItem.id)
					: foundry.utils.deepClone(entry.contents ?? []);
				for (const content of contents) contentsToAdd.set(content._id, content);
			}
			// A holder moves whole, whatever quantity the offer names.
			const quantity = holder ? Utilities.getItemQuantity(itemData) : entry.quantity;
			itemsToAdd.push(Utilities.setItemQuantity(itemData, quantity, true));
		}

		const contentsToRemove = new Map();
		for (const entry of updates.remove.items) {
			const item = updates.sourceActor.items.get(entry.id);
			if (entry.currency || !item || !PileUtilities.isCurrencyHolder(item)) continue;
			for (const content of PileUtilities.getStoredItemsData(updates.sourceActor, item.id)) {
				contentsToRemove.set(content._id, content);
			}
		}

		const itemsToRemove = [];
		const itemCurrenciesToRemove = [];
		for (const entry of updates.remove.items) {
			const item = updates.sourceActor.items.get(entry.id);
			if (entry.currency) {
				// A GM's coin items dropped from the sidebar come from no actor.
				if (!item && updates.giverIsGM) continue;
				const itemData = item?.toObject() ?? entry.data;
				if (itemData) itemCurrenciesToRemove.push({ type: "item", data: { item: itemData }, quantity: entry.quantity });
				continue;
			}
			if (!item || contentsToRemove.has(item.id)) continue;
			itemsToRemove.push(Utilities.setItemQuantity(item.toObject(), entry.quantity, true));
		}

		const toCurrencyEntries = (attributes) => attributes.map(attribute => ({
			type: "attribute", data: { path: attribute.path }, quantity: attribute.quantity
		}));

		// Items in the trader's offer leave with the money they have: it doesn't pay for this trade, and money received
		// in it doesn't go onto them.
		const offeredItemIds = updates.remove.items
			.filter(entry => !entry.currency)
			.map(entry => entry.id)
			.filter(Boolean);

		// GMs are unbound: only what the GM's character has outside the offer is taken, and the GM supplies the rest.
		let attributesToRemove = updates.remove.attributes;
		if (updates.giverIsGM) {
			const available = PileUtilities.getActorCurrencies(updates.sourceActor, {
				getAll: true, includeHolders: true, excludeHolders: offeredItemIds
			});
			attributesToRemove = attributesToRemove.map(attribute => ({
				...attribute,
				quantity: Math.min(attribute.quantity, available.find(currency => currency.path === attribute.path)?.quantity ?? 0)
			}));
			for (const entry of itemCurrenciesToRemove) {
				entry.quantity = Math.min(entry.quantity, countOfferableItemCurrency(updates.sourceActor, offeredItemIds, entry.data.item));
			}
		}

		const transaction = new Transaction(updates.sourceActor, {
			allowCreate: !!updates.allowCreate, user: updates.user ?? null
		});
		await transaction.appendItemChanges(itemsToAdd.filter(itemData => !contentsToAdd.has(itemData._id)), { moved: true });
		await transaction.appendItemChanges(Array.from(contentsToAdd.values()), { moved: true, create: true });
		await transaction.appendItemChanges(itemsToRemove, { remove: true });
		await transaction.appendItemChanges(Array.from(contentsToRemove.values()), { remove: true, type: "item" });
		await transaction.appendCurrencyChanges(toCurrencyEntries(updates.add.attributes), { excludeHolders: offeredItemIds });
		await transaction.appendCurrencyChanges(toCurrencyEntries(attributesToRemove), {
			remove: true, excludeHolders: offeredItemIds
		});
		await transaction.appendCurrencyChanges(itemCurrenciesToRemove, { remove: true, excludeHolders: offeredItemIds });
		return transaction.commit();
	}

	static async _tradeCompleted(tradeId) {
		const trade = this._getOngoingTrade(tradeId);
		if (!trade) return;
		const data = trade.store.export();
		if (data.instigator === game.user.id) {
			if (trade.store.isPrivate) {
				Hooks.callAll(CONSTANTS.HOOKS.TRADE.COMPLETE, data.instigator, data.leftTraderData, data.rightTraderData, tradeId);
			} else {
				ItemPileSocket.executeForEveryone(
					ItemPileSocket.HANDLERS.CALL_HOOK,
					CONSTANTS.HOOKS.TRADE.COMPLETE,
					trade.store.instigator,
					data.leftTraderData,
					data.rightTraderData,
					tradeId,
					trade.store.isPrivate
				)
			}
		}
		trade.app.close({ callback: true });
		ongoingTrades.delete(tradeId);
	}

}

