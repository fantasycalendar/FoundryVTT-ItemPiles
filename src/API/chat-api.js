import SETTINGS from "../constants/settings.js";
import * as Helpers from "../helpers/helpers.js";
import CONSTANTS from "../constants/constants.js";
import ItemPileSocket from "../socket.js";
import * as PileUtilities from "../helpers/pile-utilities.js";
import * as Utilities from "../helpers/utilities.js";
import TradeAPI from "./trade-api.js";

export default class ChatAPI {

	static initialize() {

		Helpers.hooks.on("preCreateChatMessage", this._preCreateChatMessage.bind(this));
		Helpers.hooks.on("renderChatMessage", this._renderChatMessage.bind(this));
		Helpers.hooks.on("renderChatMessageHTML", this._renderChatMessage.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.ITEM.TRANSFER, this._outputTransferItem.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.ATTRIBUTE.TRANSFER, this._outputTransferCurrency.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.TRANSFER_EVERYTHING, this._outputTransferEverything.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.PILE.SPLIT_INVENTORY, this._outputSplitItemPileInventory.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.TRADE.STARTED, this._outputTradeStarted.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.TRADE.COMPLETE, this._outputTradeComplete.bind(this));
		Helpers.hooks.on(CONSTANTS.HOOKS.ITEM.GIVE, this._outputGiveItem.bind(this));

		$(document).on("click", ".item-piles-chat-card .item-piles-collapsible", async function () {
			if ($(this).attr("open")) return;
			await Helpers.wait(25);
			$(this).parent()[0].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
		});

	}

	static _preCreateChatMessage(chatMessage) {

		const content = chatMessage.content.toLowerCase();

		if (!(content.startsWith("!itempiles") || content.startsWith("!ip"))) return;

		// Suppress the chat command itself even when trading is disabled, so the
		// user doesn't see their `!ip ...` echoed as a regular message.
		if (!Helpers.getSetting(SETTINGS.ENABLE_TRADING)) return false;

		const args = content.split(" ").slice(1);

		if (args[0] === "trade") {
			setTimeout(() => {
				game.itempiles.API.requestTrade();
			});
		}

		return false;

	}

	static _renderChatMessage(app, html) {
		$(html).find(".item-piles-specate-trade").click(function () {
			game.itempiles.API.spectateTrade($(this).data());
		});
	}

	static _disableTradingButton(publicTradeId) {
		const message = Array.from(game.messages).find(message => {
			return foundry.utils.getProperty(message, CONSTANTS.FLAGS.PUBLIC_TRADE_ID) === publicTradeId;
		});
		if (!message) return;
		const update = this._replaceChatContent(message);
		return message.update(update)
	}

	static async disablePastTradingButtons() {
		if (!game.user.isGM) return;

		const messages = Array.from(game.messages).filter(message => {
			return foundry.utils.getProperty(message, CONSTANTS.FLAGS.PUBLIC_TRADE_ID);
		});

		if (!messages.length) return;
		const updates = [];
		for (let message of messages) {
			const update = this._replaceChatContent(message);
			const tradeId = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PUBLIC_TRADE_ID);
			const tradeUsers = foundry.utils.getProperty(message, CONSTANTS.FLAGS.TRADE_USERS);
			const bothUsersActive = tradeUsers.filter(userId => game.users.get(userId)?.active).length === tradeUsers.length;
			if (!bothUsersActive) {
				updates.push(update);
			} else {
				const otherUsers = tradeUsers.filter(userId => userId !== game.user.id);
				const tradeData = await TradeAPI._requestTradeData({ tradeId, tradeUser: otherUsers[0] });
				if (!tradeData) {
					updates.push(update);
				}
			}
		}

		if (!updates.length) return;

		return ChatMessage.updateDocuments(updates);

	}

	static _replaceChatContent(message) {
		const tradeId = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PUBLIC_TRADE_ID);
		const stringToFind = `data-trade-id="${tradeId}"`;
		let content = message.content;
		content = content.replace(stringToFind, "");
		content = content.replace(stringToFind, "disabled");
		content = content.replace(game.i18n.localize("ITEM-PILES.Chat.TradeSpectate"), game.i18n.localize("ITEM-PILES.Chat.SpectateDisabled"));
		return {
			_id: message.id,
			content,
			[`flags.-=${CONSTANTS.MODULE_NAME}`]: null
		};
	}


	/**
	 * Outputs to chat based on transferring an item from or to an item pile
	 *
	 * @param source
	 * @param target
	 * @param items
	 * @param userId
	 * @param interactionId
	 * @returns {Promise}
	 */
	static async _outputTransferItem(source, target, items, userId, interactionId) {
		if (!PileUtilities.isItemPileLootable(source)) return;
		if (!interactionId || game.user.id !== userId || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		const [itemData, itemCurrencies] = await this._formatItemData(source, items);
		return ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.PICKUP_CHAT_MESSAGE, source.uuid, target.uuid, itemData, itemCurrencies, userId, interactionId);
	}

	/**
	 * Outputs to chat based on transferring a currency from or to an item pile
	 *
	 * @param source
	 * @param target
	 * @param currencies
	 * @param userId
	 * @param interactionId
	 * @returns {Promise}
	 */
	static async _outputTransferCurrency(source, target, currencies, userId, interactionId) {
		if (!PileUtilities.isItemPileLootable(source)) return;
		if (!interactionId || game.user.id !== userId || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		const currencyData = this._formatCurrencyData(source, currencies);
		return ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.PICKUP_CHAT_MESSAGE, source.uuid, target.uuid, [], currencyData, userId, interactionId);
	}

	/**
	 * Outputs to chat based on giving an item from one actor to another
	 *
	 * @param source
	 * @param target
	 * @param item
	 * @param userId
	 * @param targetUserId
	 * @param secret
	 * @returns {Promise}
	 */
	static async _outputGiveItem(source, target, item, userId, targetUserId, secret) {
		if (game.user.id !== userId || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		const [itemData, itemCurrencies] = await this._formatItemData(source, [item]);
		return this._giveChatMessage(source, target, itemData.concat(itemCurrencies), userId, targetUserId, secret);
	}

	/**
	 * Outputs to chat based on transferring everything from or to an item pile
	 *
	 * @param source
	 * @param target
	 * @param items
	 * @param currencies
	 * @param userId
	 * @param interactionId
	 * @returns {Promise}
	 */
	static async _outputTransferEverything(source, target, items, currencies, userId, interactionId) {
		if (!PileUtilities.isItemPileLootable(source)) return;
		if (!interactionId || game.user.id !== userId || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		const [itemData, itemCurrencies] = await this._formatItemData(source, items);
		const currencyData = this._formatCurrencyData(source, currencies).concat(itemCurrencies);
		return ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.PICKUP_CHAT_MESSAGE, source.uuid, target.uuid, itemData, currencyData, userId, interactionId);
	}

	static _outputSplitItemPileInventory(source, pileDeltas, actorDeltas, userId) {
		if (!PileUtilities.isItemPileLootable(source)) return;
		if (game.user.id !== userId || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		return ItemPileSocket.executeAsGM(ItemPileSocket.HANDLERS.SPLIT_CHAT_MESSAGE, source.uuid, pileDeltas, actorDeltas, userId);
	}

	static async _outputTradeStarted(party_1, party_2, publicTradeId, isPrivate) {
		if (party_1.user !== game.user.id || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT) || isPrivate) return;
		return this._outputTradeStartedToChat(party_1, party_2, publicTradeId);
	}

	static async _outputTradeComplete(instigator, party_1, party_2, publicTradeId, isPrivate) {
		if (!Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		return this._outputTradeCompleteToChat(instigator, party_1, party_2, publicTradeId, isPrivate);
	}

	static _chatWriteQueues = new Map();

	/**
	 * Runs chat card writes that share a key one after another, so concurrent updates to the same card each see
	 * the previous one's result.
	 */
	static _queueChatWrite(key, write) {
		const previous = this._chatWriteQueues.get(key) ?? Promise.resolve();
		const next = previous.then(write, write);
		const settled = next.catch(() => {});
		this._chatWriteQueues.set(key, settled);
		settled.then(() => {
			if (this._chatWriteQueues.get(key) === settled) this._chatWriteQueues.delete(key);
		});
		return next;
	}

	/**
	 * Called on the GM by PrivateAPI._tradeItems once a trade with a merchant completes.
	 */
	static async _outputMerchantTrade(sellerUuid, buyerUuid, priceInformation, userId, interactionId, { sellerIsMerchant = true } = {}) {
		if (!interactionId || !Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) return;
		const merchantUuid = sellerIsMerchant ? sellerUuid : buyerUuid;
		const actorUuid = sellerIsMerchant ? buyerUuid : sellerUuid;
		return this._outputMerchantTradeToChat(merchantUuid, actorUuid, priceInformation, userId, interactionId, { sold: !sellerIsMerchant });
	}

	/**
	 * Formats item data to a chat friendly structure
	 *
	 * @param itemPile
	 * @param items
	 * @param divideBy
	 * @returns {Promise<Array>}
	 */
	static async _formatItemData(itemPile, items, divideBy = 1) {
		const formattedItems = [];
		const formattedCurrencies = [];
		const currencyList = PileUtilities.getActorCurrencies(itemPile, { getAll: true });
		for (const itemData of items) {
			const tempItem = new Item.implementation(itemData.item);
			const data = {
				name: game.i18n.localize(tempItem.name),
				img: tempItem.img ?? itemData?.item?.img ?? "",
				quantity: Math.abs(itemData.quantity) / divideBy
			};
			if (PileUtilities.isItemCurrency(tempItem, { actorCurrencies: currencyList })) {
				formattedCurrencies.push(data)
			} else {
				formattedItems.push(data);
			}
		}
		return [formattedItems, formattedCurrencies];
	}

	/**
	 * Formats currency data to a chat friendly structure
	 *
	 * @param itemPile
	 * @param currencies
	 * @param divideBy
	 * @returns {Array}
	 */
	static _formatCurrencyData(itemPile, currencies, divideBy = 1) {
		const currencyList = PileUtilities.getActorCurrencies(itemPile, { getAll: true });
		return Object.entries(currencies).map(entry => {
			const currency = currencyList.find(currency => currency.id === entry[0]);
			return {
				name: game.i18n.localize(currency.name),
				img: currency.img ?? "",
				quantity: Math.abs(entry[1]) / divideBy,
				index: currencyList.indexOf(currency)
			}
		});
	}

	/**
	 * Outputs the transferred data in chat
	 *
	 * @param sourceUuid
	 * @param targetUuid
	 * @param items
	 * @param currencies
	 * @param userId
	 * @param interactionId
	 * @returns {Promise}
	 */
	static async _outputPickupToChat(sourceUuid, targetUuid, items, currencies, userId, interactionId) {

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const now = (+new Date());

		// Get all messages younger than 3 hours, and grab the last 10, then reverse them (latest to oldest)
		const messages = Array.from(game.messages).filter(message => (now - message.timestamp) <= (10800000)).slice(-10);
		messages.reverse()

		for (const message of messages) {
			const flags = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PILE);
			if (flags && flags.version && !foundry.utils.isNewerVersion(Helpers.getModuleVersion(), flags.version) && flags.source === sourceUuid && flags.target === targetUuid && flags.interactionId === interactionId && this._messageMatchesOutputVisibility(message, userId)) {
				return this._updateExistingPickupMessage(message, sourceActor, targetActor, items, currencies, interactionId)
			}
		}

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/looted.html", {
			message: game.i18n.format("ITEM-PILES.Chat.Pickup", { name: targetActor.name }),
			itemPile: sourceActor,
			actor: targetActor,
			items: items,
			currencies: currencies
		});

		return this._createNewChatMessage(userId, {
			user: game.user.id,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER,
			content: chatCardHtml,
			flavor: "Item Piles",
			speaker: ChatMessage.getSpeaker({ alias: game.user.name }),
			[CONSTANTS.FLAGS.PILE]: {
				version: Helpers.getModuleVersion(),
				source: sourceUuid,
				target: targetUuid,
				items: items,
				currencies: currencies,
				interactionId: interactionId
			}
		})

	}

	static _matchEntries(existingEntries, incomingEntries) {

		const combinedEntries = existingEntries.map(existingEntry => {
			const foundEntry = incomingEntries.find(item => item.name === existingEntry.name && existingEntry.img === item.img);
			if (foundEntry) {
				existingEntry.quantity += foundEntry.quantity;
				incomingEntries.splice(incomingEntries.indexOf(foundEntry), 1)
			}
			return existingEntry;
		});

		incomingEntries.forEach(item => combinedEntries.push(item));

		return combinedEntries;

	}

	static async _updateExistingPickupMessage(message, sourceActor, targetActor, items, currencies, interactionId) {

		const flags = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PILE);

		const newItems = this._matchEntries(flags.items, items);
		const newCurrencies = this._matchEntries(flags.currencies, currencies);

		newCurrencies.sort((a, b) => {
			return a.index - b.index;
		})

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/looted.html", {
			message: game.i18n.format("ITEM-PILES.Chat.Pickup", { name: targetActor.name }),
			itemPile: sourceActor,
			actor: targetActor,
			items: newItems,
			currencies: newCurrencies
		});

		return message.update({
			content: chatCardHtml,
			[`${CONSTANTS.FLAGS.PILE}.interactionId`]: interactionId,
			[`${CONSTANTS.FLAGS.PILE}.items`]: newItems,
			[`${CONSTANTS.FLAGS.PILE}.currencies`]: newCurrencies,
		});

	}

	static async _outputSplitToChat(sourceUuid, pileDeltas, actorDeltas, userId) {

		const sourceActor = Utilities.getActor(sourceUuid);

		const shares = Object.entries(actorDeltas).map(([uuid, deltas]) => {
			const actor = Utilities.getActor(uuid);
			return { name: actor.name, img: actor.img, received: this._describeSplitShare(actor, deltas) };
		}).filter(share => share.received);

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/looted.html", {
			message: game.i18n.format("ITEM-PILES.Chat.Split", { num_players: Object.keys(actorDeltas).length }),
			itemPile: sourceActor,
			shares
		});

		return this._createNewChatMessage(userId, {
			user: game.user.id,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER,
			content: chatCardHtml,
			flavor: "Item Piles",
			speaker: ChatMessage.getSpeaker({ alias: game.user.name })
		});

	}

	/**
	 * What one character received in a split, as one line: money first, then items, then currency holders with the
	 * money on them, such as "4GP, 2 Rope, Wallet (4GP)". What is stored inside a received holder is part of the
	 * holder's entry.
	 */
	static _describeSplitShare(actor, { currencyDeltas = {}, itemDeltas = [] } = {}) {
		const currencies = PileUtilities.getActorCurrencies(actor, { getAll: true });
		const amount = (currency, quantity) => currency.abbreviation.replace("{#}", quantity);
		const containedPath = Utilities.getItemTypeHandler(CONSTANTS.ITEM_TYPE_METHODS.IS_CONTAINED_PATH);
		const holderIds = new Set(itemDeltas.filter(({ item }) => PileUtilities.isCurrencyHolder(item)).map(({ item }) => item._id));
		const money = [];
		const items = [];
		const holders = [];
		for (const currency of currencies) {
			const quantity = currencyDeltas[currency.path];
			if (currency.type === "attribute" && quantity > 0) money.push(amount(currency, quantity));
		}
		for (const { item, quantity } of itemDeltas) {
			if (!(quantity > 0)) continue;
			if (containedPath && holderIds.has(foundry.utils.getProperty(item, containedPath))) continue;
			if (PileUtilities.isCurrencyHolder(item)) {
				const held = PileUtilities.describeMoneyHeldByItem(item, actor);
				holders.push(held ? `${item.name} (${held})` : item.name);
				continue;
			}
			const currency = PileUtilities.getItemCurrencyData(item, { actorCurrencies: currencies });
			if (currency) {
				money.push(amount(currency, quantity));
			} else {
				items.push(quantity > 1 ? `${quantity} ${item.name}` : item.name);
			}
		}
		return money.concat(items, holders).join(", ");
	}

	static async _outputTradeStartedToChat(party_1, party_2, publicTradeId) {

		const party_1_actor = Utilities.getActor(party_1.actor);
		const party_2_actor = Utilities.getActor(party_2.actor);

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/trade-started.html", {
			party_1_actor,
			party_2_actor,
			publicTradeId,
			userId: game.user.id
		});

		return this._createNewChatMessage(game.user.id, {
			user: game.user.id,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER,
			content: chatCardHtml,
			flavor: "Item Piles",
			speaker: ChatMessage.getSpeaker({ alias: game.user.name }),
			[CONSTANTS.FLAGS.PUBLIC_TRADE_ID]: publicTradeId,
			[CONSTANTS.FLAGS.TRADE_USERS]: [party_1.user, party_2.user]
		});
	}

	static async _outputTradeCompleteToChat(instigator, party_1, party_2, publicTradeId, isPrivate) {

		if (instigator !== game.user.id) return;

		const party_1_actor = Utilities.getActor(party_1.actor);
		const party_1_data = {
			actor: party_1_actor,
			items: party_2.items,
			currencies: party_2.currencies.concat(party_2.itemCurrencies)
		}
		party_1_data.got_nothing = !party_1_data.items.length && !party_1_data.currencies.length;

		const party_2_actor = Utilities.getActor(party_2.actor);
		const party_2_data = {
			actor: party_2_actor,
			items: party_1.items,
			currencies: party_1.currencies.concat(party_1.itemCurrencies)
		}
		party_2_data.got_nothing = !party_2_data.items.length && !party_2_data.currencies.length;

		if (party_1_data.got_nothing && party_2_data.got_nothing) return;

		const enableCollapse = (party_1_data.items.length + party_1_data.currencies.length + party_2_data.items.length + party_2_data.currencies.length) > 6;

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/trade-complete.html", {
			party_1: party_1_data,
			party_2: party_2_data,
			publicTradeId,
			isPrivate,
			enableCollapse
		});

		return this._createNewChatMessage(game.user.id, {
			user: game.user.id,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER,
			content: chatCardHtml,
			flavor: "Item Piles" + (isPrivate ? ": " + game.i18n.localize("ITEM-PILES.Chat.PrivateTrade") : ""),
			speaker: ChatMessage.getSpeaker({ alias: game.user.name }),
			whisper: isPrivate
				? Array.from(new Set([
					party_1.user,
					party_2.user,
					...Array.from(game.users).filter(u => u.isGM).map(u => u.id)
				]))
				: []
		});

	}

	static _outputMerchantTradeToChat(sourceUuid, targetUuid, priceInformation, userId, interactionId, { sold = false } = {}) {
		return this._queueChatWrite(`merchant|${sourceUuid}|${targetUuid}`, () => {
			return this._writeMerchantTradeToChat(sourceUuid, targetUuid, priceInformation, userId, interactionId, { sold });
		});
	}

	static _merchantTradeMessage(sold, actorName, merchantName) {
		return game.i18n.format(sold ? "ITEM-PILES.Chat.MerchantSold" : "ITEM-PILES.Chat.MerchantTraded", {
			name: actorName,
			merchant: merchantName
		});
	}

	static async _writeMerchantTradeToChat(sourceUuid, targetUuid, priceInformation, userId, interactionId, { sold = false } = {}) {

		const sourceActor = Utilities.getActor(sourceUuid);
		const targetActor = Utilities.getActor(targetUuid);

		const now = (+new Date());

		priceInformation.id = foundry.utils.randomID();

		// Get all messages younger than 3 hours, and grab the last 10, then reverse them (latest to oldest)
		const messages = Array.from(game.messages).filter(message => (now - message.timestamp) <= (10800000)).slice(-10);
		messages.reverse();

		for (const message of messages) {
			const flags = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PILE);
			if (flags && flags.version && !foundry.utils.isNewerVersion(Helpers.getModuleVersion(), flags.version) && flags.source === sourceUuid && flags.target === targetUuid && flags.interactionId === interactionId && !!flags.sold === sold && this._messageMatchesOutputVisibility(message, userId)) {
				return this._updateExistingMerchantMessage(message, sourceActor, targetActor, priceInformation, interactionId)
			}
		}

		const pileData = PileUtilities.getActorFlagData(sourceActor);

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/merchant-traded.html", {
			message: this._merchantTradeMessage(sold, targetActor.name, sourceActor.name),
			merchant: {
				name: sourceActor.name,
				img: pileData.merchantImage || sourceActor.img
			},
			actor: targetActor,
			priceInformation: [priceInformation]
		});

		return this._createNewChatMessage(userId, {
			user: game.user.id,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER,
			content: chatCardHtml,
			flavor: "Item Piles",
			speaker: ChatMessage.getSpeaker({ alias: game.user.name }),
			[CONSTANTS.FLAGS.PILE]: {
				version: Helpers.getModuleVersion(),
				source: sourceUuid,
				target: targetUuid,
				priceInformation: [priceInformation],
				interactionId: interactionId,
				sold
			}
		});

	}

	static async _giveChatMessage(source, target, items, userId, targetUserId, secret) {

		const now = (+new Date());

		const sourceActor = Utilities.getActor(source);
		const targetActor = Utilities.getActor(target);

		// Get all messages younger than 1 minute, and grab the last 5, then reverse them (latest to oldest)
		const messages = Array.from(game.messages)
			.filter(message => (now - message.timestamp) <= (60000))
			.slice(-5)
			.reverse();

		for (const message of messages) {
			const flags = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PILE);
			if (flags && flags.version && !foundry.utils.isNewerVersion(Helpers.getModuleVersion(), flags.version) && flags.source === sourceActor.uuid && flags.target === targetActor.uuid && message.isAuthor && (flags.secret === undefined || flags.secret === secret)) {
				return this._updateExistingGiveMessage(message, sourceActor, targetActor, items)
			}
		}

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/gave-items.html", {
			message: game.i18n.format("ITEM-PILES.Chat.GaveItems", { source: sourceActor.name, target: targetActor.name }),
			source: sourceActor,
			target: targetActor,
			items: items
		});

		const user = game.users.get(userId);

		const chatData = {
			user: user.id,
			style: CONST.CHAT_MESSAGE_STYLES.OTHER,
			content: chatCardHtml,
			flavor: "Item Piles",
			speaker: ChatMessage.getSpeaker({ alias: user.name }),
			[CONSTANTS.FLAGS.PILE]: {
				version: Helpers.getModuleVersion(),
				source: sourceActor.uuid,
				target: targetActor.uuid,
				items: items,
				secret
			}
		}

		if (secret) {
			chatData.whisper = Array.from(game.users)
				.filter(user => user.isGM)
				.map(user => user.id);
			chatData.whisper.push(userId);
			chatData.whisper.push(targetUserId);
		}

		return this._createNewChatMessage(user.id, chatData)

	}

	static async _updateExistingGiveMessage(message, sourceActor, targetActor, items) {

		const flags = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PILE);

		const newItems = this._matchEntries(flags.items, items);

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/gave-items.html", {
			message: game.i18n.format("ITEM-PILES.Chat.GaveItems", { source: sourceActor.name, target: targetActor.name }),
			source: sourceActor,
			target: targetActor,
			items: newItems
		});

		return message.update({
			content: chatCardHtml,
			[`${CONSTANTS.FLAGS.PILE}.items`]: newItems
		});

	}

	static async _updateExistingMerchantMessage(message, sourceActor, targetActor, incomingPriceInformation, interactionId) {

		const flags = foundry.utils.getProperty(message, CONSTANTS.FLAGS.PILE);

		const newPriceInformation = flags.priceInformation
			.map(priceInformation => {
				const boughtItem = incomingPriceInformation.buyerReceive[0];
				const foundEntry = Utilities.findSimilarItem(priceInformation.buyerReceive, boughtItem);
				if (foundEntry) {
					if (incomingPriceInformation.primary && priceInformation.primary) {
						foundEntry.quantity += boughtItem.quantity;
						incomingPriceInformation.buyerReceive.splice(0, 1);
						priceInformation.totalCurrencyCost += incomingPriceInformation.totalCurrencyCost;
						priceInformation.basePriceString = PileUtilities.getPriceArray(priceInformation.totalCurrencyCost, priceInformation.finalPrices)
							.filter(price => price.cost).map(price => price.string).join(" ");
					} else {
						const sameTypePrice = incomingPriceInformation.finalPrices
							.map(price => {
								const foundItem = Utilities.findSimilarItem(priceInformation.buyerReceive, price);
								if (foundItem) {
									return { foundItem, price }
								}
								return false;
							})
							.filter(Boolean);
						if (sameTypePrice.length) {
							incomingPriceInformation.buyerReceive.splice(0, 1);
							sameTypePrice.forEach(match => {
								match.price.quantity += match.foundItem.quantity;
							});
						}
					}
				}
				return priceInformation;
			})
			.concat([incomingPriceInformation].filter(priceInformation => priceInformation.buyerReceive.length));

		const pileData = PileUtilities.getActorFlagData(sourceActor);

		const chatCardHtml = await foundry.applications.handlebars.renderTemplate(CONSTANTS.PATH + "templates/chat/merchant-traded.html", {
			message: this._merchantTradeMessage(!!flags.sold, targetActor.name, sourceActor.name),
			merchant: {
				name: sourceActor.name,
				img: pileData.merchantImage || sourceActor.img
			},
			actor: targetActor,
			priceInformation: newPriceInformation
		});

		return message.update({
			content: chatCardHtml,
			[`${CONSTANTS.FLAGS.PILE}.interactionId`]: interactionId,
			[`${CONSTANTS.FLAGS.PILE}.priceInformation`]: newPriceInformation
		});

	}

	/**
	 * Build the whisper recipient list for the current OUTPUT_TO_CHAT mode.
	 * @param {string} userId - the user whose action triggered the message
	 * @returns {string[]} - empty array means "public message"
	 */
	static _getOutputWhisperRecipients(userId) {
		const mode = Number(Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) || 0;
		if (mode < 2) return [];

		const recipients = Array.from(game.users)
			.filter(user => user.isGM)
			.map(user => user.id);

		// Mode 2 ("SelfGM") includes the triggering user; mode 3 ("Blind") is GM-only.
		if (mode === 2) recipients.push(userId);

		return Array.from(new Set(recipients));
	}

	/**
	 * Whether an existing chat card's whisper set matches what we'd compute for
	 * the current user under the current OUTPUT_TO_CHAT mode. Used to decide
	 * whether to merge a new pickup/purchase into the existing card or post a
	 * fresh one. Merging a private update into a public card would leak, and
	 * when chat output is "Off" we must not touch any card at all.
	 *
	 * @param {ChatMessage} message
	 * @param {string} userId
	 * @returns {boolean}
	 */
	static _messageMatchesOutputVisibility(message, userId) {
		const mode = Number(Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) || 0;
		if (!mode) return false;
		const expected = this._getOutputWhisperRecipients(userId);
		const actual = Array.from(new Set(message.whisper ?? []));
		if (expected.length !== actual.length) return false;
		return expected.every(recipient => actual.includes(recipient));
	}

	static _createNewChatMessage(userId, chatData) {

		const mode = Number(Helpers.getSetting(SETTINGS.OUTPUT_TO_CHAT)) || 0;

		// Mode 0 means "Off". Suppress unless the caller pre-built a whisper
		// list (e.g. trade-completion paths that target specific traders).
		if (!mode && !chatData.whisper?.length) return;

		if (!chatData.whisper?.length) {
			const whisper = this._getOutputWhisperRecipients(userId);
			if (whisper.length) chatData.whisper = whisper;
		}

		if (chatData?.whisper?.length) {
			chatData.whisper = Array.from(new Set(chatData.whisper));
		}

		return ChatMessage.create(chatData);

	}

}
