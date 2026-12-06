# API

* [System settings methods](#system-settings-methods)
  * [ACTOR_CLASS_TYPE](#ACTOR_CLASS_TYPE)
  * [CURRENCIES](#CURRENCIES)
  * [SECONDARY_CURRENCIES](#SECONDARY_CURRENCIES)
  * [CURRENCY_DECIMAL_DIGITS](#CURRENCY_DECIMAL_DIGITS)
  * [ITEM_PRICE_ATTRIBUTE](#ITEM_PRICE_ATTRIBUTE)
  * [ITEM_QUANTITY_ATTRIBUTE](#ITEM_QUANTITY_ATTRIBUTE)
  * [ITEM_FILTERS](#ITEM_FILTERS)
  * [CURRENCY_HOLDERS](#CURRENCY_HOLDERS)
  * [ITEM_SIMILARITIES](#ITEM_SIMILARITIES)
  * [UNSTACKABLE_ITEM_TYPES](#UNSTACKABLE_ITEM_TYPES)
  * [PILE_DEFAULTS](#PILE_DEFAULTS)
  * [TOKEN_FLAG_DEFAULTS](#TOKEN_FLAG_DEFAULTS)
  * [setActorClassType](#setActorClassType)
  * [setCurrencies](#setCurrencies)
  * [setSecondaryCurrencies](#setSecondaryCurrencies)
  * [setCurrencyDecimalDigits](#setCurrencyDecimalDigits)
  * [setItemQuantityAttribute](#setItemQuantityAttribute)
  * [setItemPriceAttribute](#setItemPriceAttribute)
  * [setItemFilters](#setItemFilters)
  * [setCurrencyHolders](#setCurrencyHolders)
  * [setItemSimilarities](#setItemSimilarities)
  * [setUnstackableItemTypes](#setUnstackableItemTypes)
  * [setPileDefaults](#setPileDefaults)
  * [setTokenFlagDefaults](#setTokenFlagDefaults)
  * [addSystemIntegration](#addSystemIntegration)


* [Item piles methods](#item-piles-methods)
  * [createItemPile](#createItemPile)
  * [turnTokensIntoItemPiles](#turnTokensIntoItemPiles)
  * [revertTokensFromItemPiles](#revertTokensFromItemPiles)
  * [openItemPile](#openItemPile)
  * [closeItemPile](#closeItemPile)
  * [toggleItemPileClosed](#toggleItemPileClosed)
  * [lockItemPile](#lockItemPile)
  * [unlockItemPile](#unlockItemPile)
  * [toggleItemPileLocked](#toggleItemPileLocked)
  * [rattleItemPile](#rattleItemPile)
  * [isItemPileLocked](#isItemPileLocked)
  * [isItemPileClosed](#isItemPileClosed)
  * [isValidItemPile](#isValidItemPile)
  * [isRegularItemPile](#isRegularItemPile)
  * [isItemPileContainer](#isItemPileContainer)
  * [isItemPileLootable](#isItemPileLootable)
  * [isItemPileVault](#isItemPileVault)
  * [isItemPileMerchant](#isItemPileMerchant)
  * [isItemPileAuctioneer](#isItemPileAuctioneer)
  * [isItemPileEmpty](#isItemPileEmpty)
  * [updateItemPile](#updateItemPile)
  * [deleteItemPile](#deleteItemPile)
  * [splitItemPileContents](#splitItemPileContents)
  * [renderItemPileInterface](#renderItemPileInterface)
  * [unrenderItemPileInterface](#unrenderItemPileInterface)
  * [getMerchantPriceModifiers](#getMerchantPriceModifiers)
  * [updateMerchantPriceModifiers](#updateMerchantPriceModifiers)
  * [refreshMerchantInventory](#refreshMerchantInventory)


* [Item and attribute methods](#item-and-attribute-methods)
  * [addItems](#addItems)
  * [removeItems](#removeItems)
  * [transferItems](#transferItems)
  * [transferAllItems](#transferAllItems)
  * [setAttributes](#setAttributes)
  * [addAttributes](#addAttributes)
  * [removeAttributes](#removeAttributes)
  * [transferAttributes](#transferAttributes)
  * [transferAllAttributes](#transferAllAttributes)
  * [transferEverything](#transferEverything)
  * [combineItemPiles](#combineItemPiles)
  * [updateCurrencies](#updateCurrencies)
  * [addCurrencies](#addCurrencies)
  * [removeCurrencies](#removeCurrencies)
  * [transferCurrencies](#transferCurrencies)
  * [transferAllCurrencies](#transferAllCurrencies)
  * [getCurrenciesAbbreviations](#getCurrenciesAbbreviations)
  * [getStringFromCurrencies](#getStringFromcurrencies)
  * [getCurrenciesFromString](#getCurrenciesFromString)
  * [calculateCurrencies](#calculateCurrencies)
  * [getPaymentData](#getPaymentData)
  * [getActorItems](#getActorItems)
  * [getActorCurrencies](#getActorCurrencies)
  * [getCostOfItem](#getCostOfItem)
  * [isItemInvalid](#isItemInvalid)
  * [canItemStack](#canItemStack)
  * [getItemQuantity](#getItemQuantity)


* [Misc methods](#misc-methods)
  * [rollItemTable](#rollItemTable)
  * [getPricesForItem](#getPricesForItem)
  * [tradeItems](#tradeItems)
  * [registerItemPileType](#registerItemPileType)

## System settings methods

### ACTOR_CLASS_TYPE

`game.itempiles.API.ACTOR_CLASS_TYPE` ⇒ `string`

The actor class type used for the original item pile actor in this system

---

### CURRENCIES

`game.itempiles.API.CURRENCIES` ⇒ `Array<{primary: boolean, name: string, data: Object, img: string, abbreviation: string, exchange: number}>`

The currencies used in this system

---

### SECONDARY_CURRENCIES

`game.itempiles.API.SECONDARY_CURRENCIES` ⇒ `Array<{name: string, data: Object, img: string, abbreviation: string}>`

The secondary currencies used in this system

---

### CURRENCY_DECIMAL_DIGITS

`game.itempiles.API.CURRENCY_DECIMAL_DIGITS` ⇒ `Number`

The smallest decimal digits shown for any fractional currency amounts. Only used when there is only one currency

---

### ITEM_PRICE_ATTRIBUTE

`game.itempiles.API.ITEM_PRICE_ATTRIBUTE` ⇒ `string`

The attribute used to track the price of items in this system

---

### ITEM_QUANTITY_ATTRIBUTE

`game.itempiles.API.ITEM_QUANTITY_ATTRIBUTE` ⇒ `string`

The attribute used to track the quantity of items in this system

---

### ITEM_FILTERS

`game.itempiles.API.ITEM_FILTERS` ⇒ `Array<{name: string, filters: string}>`

The filters for item types eligible for interaction within this system

---

### CURRENCY_HOLDERS

`game.itempiles.API.CURRENCY_HOLDERS` ⇒ `Array<Object>`

The kinds of items that hold currency, such as coin pouches or credsticks; see [Currency holders](#currency-holders)

---

### ITEM_SIMILARITIES

`game.itempiles.API.ITEM_SIMILARITIES` ⇒ `Array<string>`

The attributes for detecting item similarities


---

### UNSTACKABLE_ITEM_TYPES

`game.itempiles.API.UNSTACKABLE_ITEM_TYPES` ⇒ `Array<string>`

The types of items that will always be considered unique when transferring between actors

---

### PILE_DEFAULTS

`game.itempiles.API.PILE_DEFAULTS` ⇒ `Object`

The system specific default values for item pile actors created in this system

---

### TOKEN_FLAG_DEFAULTS

`game.itempiles.API.TOKEN_FLAG_DEFAULTS` ⇒ `Object`

The system specific default values for item pile tokens created in this system

---

### setActorClassType

`game.itempiles.API.setActorClassType(inClassType)` ⇒ `Promise`

Sets the actor class type used for the original item pile actor in this system

| Param       | Type     |
|-------------|----------|
| inClassType | `string` |

---

### setCurrencies

`game.itempiles.API.setCurrencies(inCurrencies)` ⇒ `Promise`

Sets the currencies used in this system. Attribute currencies can set `stores` and `data.key` (see [Currency stores](#currency-stores)). The list is refused if a currency's stores or key are invalid, if a store names a holder type that isn't in the Currency Holders setting, or if two attribute currencies have the same key.

| Param        | Type                                                                                                         |
|--------------|--------------------------------------------------------------------------------------------------------------|
| inCurrencies | `Array<{primary: boolean, name: string, data: Object, img: string, abbreviation: string, exchange: number}>` |

---

### setSecondaryCurrencies

`game.itempiles.API.setSecondaryCurrencies(inCurrencies)` ⇒ `Promise`

Sets the secondary currencies used in this system. Attribute currencies can set `stores` and `data.key` (see [Currency stores](#currency-stores)). The list is refused if a currency's stores or key are invalid, if a store names a holder type that isn't in the Currency Holders setting, or if two attribute currencies have the same key.

| Param                 | Type                                                                     |
|-----------------------|--------------------------------------------------------------------------|
| inSecondaryCurrencies | `Array<{name: string, data: Object, img: string, abbreviation: string}>` |

---

### setCurrencyDecimalDigits

`game.itempiles.API.setCurrencyDecimalDigits(inDecimalDigits)` ⇒ `Promise`

Set the smallest decimal digits shown for any fractional currency amounts. Only used when there is only one currency.

| Param           | Type     |
|-----------------|----------|
| inDecimalDigits | `Number` |

---

### setItemQuantityAttribute

`game.itempiles.API.setItemQuantityAttribute(inAttribute)` ⇒ `Promise`

Sets the attribute used to track the quantity of items in this system

| Param       | Type     |
|-------------|----------|
| inAttribute | `string` |

---

### setItemPriceAttribute

`game.itempiles.API.setItemPriceAttribute(inAttribute)` ⇒ `Promise`

Sets the attribute used to track the price of items in this system

| Param       | Type     |
|-------------|----------|
| inAttribute | `string` |

---

### setItemFilters

`game.itempiles.API.setItemFilters(inFilters)` ⇒ `Promise`

Sets the items filters for interaction within this system

| Param     | Type                                     |
|-----------|------------------------------------------|
| inFilters | `Array<{path: string, filters: string}>` |

---

### setCurrencyHolders

`game.itempiles.API.setCurrencyHolders(inHolderTypes)` ⇒ `Promise`

Sets the kinds of items that hold currency. The list is validated first; see [Currency holders](#currency-holders)

| Param         | Type            |
|---------------|-----------------|
| inHolderTypes | `Array<Object>` |

---

### setItemSimilarities

`game.itempiles.API.setItemSimilarities(inPaths)` ⇒ `Promise`

Sets the attributes for detecting item similarities

| Param   | Type            |
|---------|-----------------|
| inPaths | `Array<string>` |

---

### setUnstackableItemTypes

`game.itempiles.API.setUnstackableItemTypes(inTypes)` ⇒ `Promise`

Sets the types of items that will always be considered unique when transferring between actors

| Param   | Type            |
|---------|-----------------|
| inTypes | `Array<string>` |

---

### setPileDefaults

`game.itempiles.API.setPileDefaults(inDefaults)` ⇒ `Promise`

Sets the types of items that will always be considered unique when transferring between actors

| Param      | Type     |
|------------|----------|
| inDefaults | `Object` |

---

### setTokenFlagDefaults

`game.itempiles.API.setTokenFlagDefaults(inDefaults)` ⇒ `Promise`

Sets the types of items that will always be considered unique when transferring between actors

| Param      | Type     |
|------------|----------|
| inDefaults | `Object` |

---

### addSystemIntegration

`game.itempiles.API.addSystemIntegration(data, version)`

A combination of all the methods above, but this integrates a system's specific settings more readily into item piles, allowing users to also change the settings afterward.

| Param                              | Type                                                                                                                                                                                                                                               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| data                               | `object`                                                                                                                                                                                                                                           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| data.VERSION                       | `string`                                                                                                                                                                                                                                           | The integration version - it acts as your system configuration version, and when your system config is applied, it checks the `VERSION` against the user's stored `VERSION`, and override it if it is newer. I.E. if the user has version `1.0.1` of your config and you update it to be `1.0.2`, your config will override theirs. This means users can configure their item pile system data (eg, delete currencies or create new ones), and your config is only applied when you increment it. |
| data.ACTOR_CLASS_TYPE              | `string`                                                                                                                                                                                                                                           | The system's actor class type to represent item piles                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| data.ITEM_PRICE_ATTRIBUTE          | `string`                                                                                                                                                                                                                                           | The property path to the system's item price attribute                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| data.ITEM_QUANTITY_ATTRIBUTE       | `string`                                                                                                                                                                                                                                           | The property path to the system's item quantity attribute                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| data.QUANTITY_FOR_PRICE_ATTRIBUTE  | `string`                                                                                                                                                                                                                                           | The property path to the system's item quantity per price attribute                                                                                                                                                                                                                                                                                                                                                                                                                               |
| data.ITEM_FILTERS                  | `Array<{path: string, filters: string}>`                                                                                                                                                                                                           | The filters to determine which items to not include as droppable or tradeable, eg skills or spells                                                                                                                                                                                                                                                                                                                                                                                                |
| data.ITEM_SIMILARITIES             | `Array<string>`                                                                                                                                                                                                                                    | The array of property path strings used to determine item similarities, and similar items are always stacked (unless they are unstackable, see below)                                                                                                                                                                                                                                                                                                                                             |
| data.UNSTACKABLE_ITEM_TYPES        | `Array<string>`                                                                                                                                                                                                                                    | The array of property path strings used to determine item types that cannot stack, no matter what                                                                                                                                                                                                                                                                                                                                                                                                 |
| data.PILE_DEFAULTS                 | `Object`                                                                                                                                                                                                                                           | The system specific default values for item pile actors created in this system, applied on actor creation when item piles are created                                                                                                                                                                                                                                                                                                                                                             |
| data.TOKEN_FLAG_DEFAULTS           | `Object`                                                                                                                                                                                                                                           | The system specific default values for item pile tokens created in this system, applied on token creation when item piles are created                                                                                                                                                                                                                                                                                                                                                             |
| data.ITEM_TRANSFORMER              | `undefined/Function`                                                                                                                                                                                                                               | An optional function that gets run over items before picked up, traded, or bought, mostly used to translate item data or for sanitization (used in D&D5e to turn spells into spell scrolls)                                                                                                                                                                                                                                                                                                       |
| data.ITEM_TYPE_HANDLERS            | `undefined/Object`                                                                                                                                                                                                                                 | An object that determines additional behavior for certain item types, such as containers, see [Item Piles: D&D 5e](https://github.com/fantasycalendar/FoundryVTT-ItemPilesDnD5e/blob/master/dist/module.js#L58-L77)                                                                                                                                                                                                                                                                               |
| data.ITEM_COST_TRANSFORMER         | `undefined/Function`                                                                                                                                                                                                                               | An optional function that gets run when fetching the price of an item - expects the return value to be a number that is the total value in the primary currency                                                                                                                                                                                                                                                                                                                                   |
| data.ITEM_PREVIEW_PERMISSION_LEVEL | `undefined/Number`                                                                                                                                                                                                                                 | An optional number that configures the ownership level of the item window that is shown when players click on items in item piles. In some systems, the description is only visible when the level is set to "Observer" (2), while the default "Limited" (1) is fine for most systems.                                                                                                                                                                                                            |
| data.PRICE_MODIFIER_TRANSFORMER    | `undefined/Function`                                                                                                                                                                                                                               | An optional function that gets run when fetching the price modifier of an actor                                                                                                                                                                                                                                                                                                                                                                                                                   |
| data.VAULT_STYLES                  | `undefined/Array<{ path: string, value: string, styling: Object }>`                                                                                                                                                                                | A list of styles for vaults where the `path` is the property each entry is matched to the `value` (eg, `system.rarity` matches the value `uncommon`) and applies the `styling` to that vault grid item                                                                                                                                                                                                                                                                                            |
| data.SYSTEM_HOOKS                  | `undefined/Function`                                                                                                                                                                                                                               | An optional function that gets executed after the module is ready - mostly used to set up system specific hooks relating to Item Piles                                                                                                                                                                                                                                                                                                                                                            |
| data.CURRENCIES                    | `Array<{ primary: boolean, type: string ["attribute"/"item"], img: string, abbreviation: string, data: Object<{ path: string } / { key: string } / { uuid: string } / { item: object }>, exchangeRate: number, stores: undefined/Array<Object> }>` | The array of currencies for this system, each entry is an object containing data for each currency. Attribute currencies can say where their amounts are kept with `stores` (see [Currency stores](#currency-stores)).                                                                                                                                                                                                                                                                            |
| data.SECONDARY_CURRENCIES          | `Array<{ type: string ["attribute"/"item"], img: string, abbreviation: string, data: Object<{ path: string } / { key: string } / { uuid: string } / { item: object }>, stores: undefined/Array<Object> }>`                                         | The array of secondary currencies for this system. Attribute currencies can say where their amounts are kept with `stores` (see [Currency stores](#currency-stores)).                                                                                                                                                                                                                                                                                                                             |
| data.CURRENCY_DECIMAL_DIGITS       | `undefined/number`                                                                                                                                                                                                                                 | How many decimals should be shown for fractional amounts of currency (only works when only 1 currency is configured)                                                                                                                                                                                                                                                                                                                                                                              |
| data.CURRENCY_HOLDERS              | `undefined/Array<Object>`                                                                                                                                                                                                                          | Optional item types that hold currency, such as credsticks; see [Currency holders](#currency-holders) below                                                                                                                                                                                                                                                                                                                                                                                       |
| version                            | `string`                                                                                                                                                                                                                                           | Which game system version this configuration should be applied to  - default `latest`, but should ideally be the system version it is compatible with.                                                                                                                                                                                                                                                                                                                                            |

---

#### Currency stores

An attribute currency's `stores` list where its amounts are kept, in spending order. Without `stores`, a currency is kept on the actor (`[{ on: "actor" }]`).

| Store                            | Description                                                                                                                                            |
|----------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------|
| `{ on: "actor" }`                | The amount at `data.path` on the actor                                                                                                                 |
| `{ on: "holder", holder, path }` | The amount at `path` in the stored data (`_source`) of each item of the holder type whose `id` is `holder` (see [Currency holders](#currency-holders)) |

**Keys.** A currency's key is `data.key`, or `data.path` when it has none. A currency with an actor store is keyed by `data.path`; a currency without one needs `data.key`. Keys are unique among attribute currencies. `addAttributes`, `removeAttributes`, `setAttributes`, `transferAttributes`, currency strings, hook payloads (`attributeDeltas`, `currencyDeltas`), sharing data and vault logs use the key.

**Spending.** Stores are spent in list order, and a holder store's holders in sheet order. On merchants only the merchant's own holders count (see [Currency holders on merchants](#currency-holders-on-merchants)).

<a id="receiving"></a>
**Receiving.** Income goes to the first store; when that store can't take it, the other stores are tried in list order. An actor store always takes it. A holder store takes it on its first holder, in sheet order; with none, on a new holder made from the holder type's `createItem` when the requesting user is a GM, in the merchant deals described in [Currency holders on merchants](#currency-holders-on-merchants), or when the holder type has `playersCreate` and the requesting user owns the receiving actor (in a trade, the receiving trader's user), and the actor has room for it (a vault needs a free slot). When no store can take it, the action is refused with "{actor} has nothing to hold {currency}." before anything changes. Spending more than the actor has is refused the same way. A holder created to receive money has quantity 1 and is reported as a created item. A merchant with infinite currencies stores no money: income in a currency without an actor store is recorded in the currency changes and goes nowhere.

**Loose money.** A currency with an actor store can lie loose: loot piles, containers, vaults and other piles keep it on their own value, and their holders keep their own money. A currency without an actor store never lies loose: it is never dropped on the canvas, deposited loose, taken by Take All or split as loose money, and piles keep it only on their holders.

**Item currencies.** Stacks of an item currency count wherever they are on the actor: at the top level, or stored inside other items at any depth (with the system's `IS_CONTAINED_PATH` item type handler), unless an item around them has a holder type with `ignoresCurrencyItems`. Top-level stacks are spent first, then stacks inside other items in sheet order; income goes onto the top-level stack. On merchants only stacks inside the merchant's own holders count, and loot piles, containers and vaults count only their top-level stacks. Item currencies have no `stores`.

**Checks.** Currencies and holder types are checked against each other when they are saved (on Submit in the module settings window, a pile's currency editors, `addSystemIntegration`, `setCurrencyHolders`, `setCurrencies` and `setSecondaryCurrencies`): `stores` is a non-empty array on attribute currencies only, with at most one actor store, holder stores that name a holder type in the list with a non-empty `path`, and no holder type named twice; an actor store needs `data.path`, and a currency without one needs `data.key`; keys are unique. A holder type that a store names can't be removed while the store exists. Stored settings are not rechecked when read: a store naming a missing holder type reads as 0.

Coins in D&D 5e, kept on the actor and then in containers:

```js
CURRENCIES: [{
	type: "attribute",
	name: "DND5E.CurrencyGP",
	img: "icons/commodities/currency/coin-embossed-crown-gold.webp",
	abbreviation: "{#}GP",
	data: { path: "system.currency.gp" },
	stores: [{ on: "actor" }, { on: "holder", holder: "containers", path: "system.currency.gp" }],
	primary: true,
	exchangeRate: 1
}],
CURRENCY_HOLDERS: [{
	id: "containers",
	name: "Containers",
	filter: [{ path: "type", filters: "container" }]
}]
```

Credits in Starfinder 2e, kept only on credsticks, which store them at `system.price.value.sp` and prepare them as `system.price.value.credits`. API calls use the key `credits`:

```js
SECONDARY_CURRENCIES: [{
	type: "attribute",
	name: "Credits",
	img: "icons/commodities/currency/coin-embossed-unicorn-silver.webp",
	abbreviation: "{#}C",
	data: { key: "credits" },
	stores: [{ on: "holder", holder: "credstick", path: "system.price.value.sp" }]
}],
CURRENCY_HOLDERS: [{
	id: "credstick",
	name: "Credstick",
	filter: [{ path: "type", filters: "treasure" }, { path: "system.category", filters: "credstick" }],
	createItem: { name: "Credstick", type: "treasure", system: { category: "credstick", quantity: 1, price: { value: {} } } },
	playersCreate: true,
	notSoldByMerchants: true,
	notBoughtByMerchants: true
}]
```

Gems as an item currency, counted in pouches and other containers:

```js
SECONDARY_CURRENCIES: [{
	type: "item",
	name: "Gems",
	img: "icons/commodities/gems/gem-faceted-round-white.webp",
	abbreviation: "{#} Gems",
	data: { uuid: "Compendium.world.currencies.Item.gemItemId" }
}]
```

#### Currency holders

Currency holders are items that hold money, such as coin pouches, containers with coins, or credsticks. A holder keeps the currencies whose stores name its holder type (see [Currency stores](#currency-stores)). Holder types apply on every kind of actor, and holders are listed as items in every Item Piles window. On characters, their money counts as the character's. On merchants, only the holders described in [Currency holders on merchants](#currency-holders-on-merchants) are the merchant's money. On loot piles, containers, vaults and other piles, money on holders stays on them; only currencies without an actor store count as the pile's money on its holders.

Holder types are plain data. GMs configure them in the module's System settings (Currency Holders), and `CURRENCY_HOLDERS` in a system integration is that setting's default, the same as `ITEM_FILTERS`. Amounts are read from and written to the item's stored data (its `_source`), so a store's `path` must be the stored field, even where the system prepares the value under another name.

In a system integration's `SOFT_MIGRATIONS`, each `CURRENCY_HOLDERS` entry replaces the stored holder type with the same `id`, and entries with a new `id` are added. Stored holder types the migration leaves out are kept, and entries without an `id` are skipped. `CURRENCIES` and `SECONDARY_CURRENCIES` entries are matched by key (`data.key`, or `data.path`) to the currencies in the settings: each applies only the fields it gives, and its `stores` replace the list in the settings whole. Entries without a match are skipped, and currencies the migration leaves out are kept, along with a GM's names and deletions. For example, `{ data: { path: "system.currency.gp" }, stores: [...] }` gives the gold currency in the settings its stores and changes nothing else.

**Set up in each world.** Once in each world, when the integration is installed and the Currency Holders setting is empty, Item Piles writes holder settings: the integration's `CURRENCY_HOLDERS`, with the `stores` of its currencies merged into the world's currencies by key (as a soft migration does), or, when the integration has no `CURRENCY_HOLDERS`, a holder type with the id `containers`. Item Piles tells the GMs in a whispered chat message. A world whose currencies fail the checks is set up on a later load, once they pass. Applying the integration's settings (a new world, an integration update without a soft migration, and Reset) counts as this setup, and writes the `containers` holder type when the integration has no `CURRENCY_HOLDERS`.

The `containers` holder type has a `type` filter with the item types that `ITEM_TYPE_HANDLERS` mark with `HAS_CURRENCY` and whose new items have a currency's `data.path`. Each attribute currency without `stores` or `data.key`, at a path one of those types has, is kept on the actor and then on those items at the same path. GMs edit it in Currency Holders like any other holder type.

An integration that ships its own holder type for these items should give it the id `containers`. A soft migration that brings that id replaces the world's `containers` holder type, including one a GM changed. A soft migration that brings other holder types removes the `containers` holder type Item Piles wrote and the stores that name it; one a GM changed, or one a currency is kept on alone, stays and moves after the integration's holder types.

Merchants and item piles with their own currencies (Override Currencies) use those lists, which have no `stores` unless a GM gives them some: on them, money on containers doesn't count for buyers, and Split doesn't share it.

| Key                  | Type                     | Description                                                                                                                                                                    |
|----------------------|--------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| id                   | `string`                 | A unique identifier for this kind of holder                                                                                                                                    |
| name                 | `undefined/string`       | A label for this kind of holder, shown in the Currency Holders editor and the currencies editors                                                                               |
| filter               | `Array<{path, filters}>` | Filters in the same format as `ITEM_FILTERS`, all of which an item must match to be a holder; `filters` values can be strings, numbers or booleans                             |
| createItem           | `undefined/Object`       | Item data for new holders, used only where a holder may be created (see [Receiving](#receiving)); a new holder is a copy of it, with the received amount at its store's `path` |
| deleteWhenEmpty      | `undefined/boolean`      | Whether a holder is deleted once spending empties it                                                                                                                           |
| ignoresCurrencyItems | `undefined/boolean`      | Whether currency items stored inside these items, at any depth, are left out of their owner's money                                                                            |
| playersCreate        | `undefined/boolean`      | Whether a player's action may create a holder of this kind from `createItem` on an actor the player owns; see [Receiving](#receiving)                                          |
| notSoldByMerchants   | `undefined/boolean`      | On merchants, holders of this kind are always the merchant's money, and merchants never sell them                                                                              |
| notBoughtByMerchants | `undefined/boolean`      | Merchants never buy holders of this kind                                                                                                                                       |

**Holders and quantity.** Money on a holder belongs to the whole item, whatever its quantity. Items that match a holder type never stack, including D&D 5e containers when containers are a holder type. Moving a holder moves the whole item at its full quantity (quantity inputs offer only all of it, and vaults can't split it). Holders made from item data (`createItem`, roll tables, compendium or sidebar drops, `addItems`, `createItemPile`) become one item per unit, each with the money in the data. A merchant or item with infinite quantity sells a holder like any item: each buyer gets a copy with its money.

#### Currency holders on merchants

- Holders whose type has `notSoldByMerchants` are always the merchant's own money, whatever their Hidden and Not for sale flags, and only the merchant's owners see them in the merchant window. Buying one directly is refused before anything changes: `getPaymentData` returns `canBuy: false` with "{merchant} doesn't sell {item}.". A container the merchant sells goes without them: each one, with everything stored inside it, stays with the merchant and moves to its top level, and `buyerReceive` doesn't list them.
- Other holders with Hidden and Not for sale both on are also the merchant's own money: they pay change and receive payments. A merchant's other holders are goods: they never pay or receive, and their money goes to the buyer with the item. Item flags on holders use the normal defaults.
- Merchants never buy holders whose type has `notBoughtByMerchants`: the merchant window's sell list leaves them out, and `getPaymentData` refuses a sale that includes one, on its own or stored in an item being sold, with "{merchant} doesn't buy {item}.". Giving, dropping and transferring to a merchant outside a sale are unaffected.
- A holder sold, deposited or added to a merchant, or created with one through `createItemPile`, loses its stored Hidden and Not for sale flags; the merchant's Hide New Items setting, and flags passed with an entry (`{ item, quantity, flags }`), are applied after that. Holders created from `createItem` don't copy its Hidden and Not for sale flags; its other Item Piles item flags, such as a vault size, are kept. A holder created on a merchant to receive its money starts Hidden and Not for sale, unless its type has `notSoldByMerchants`.
- Holders are bought and sold whole, at their full quantity and price. A merchant (or item) with infinite quantity sells each buyer a copy of the holder with its money. A merchant that keeps sold-out items keeps a sold holder at quantity 0 with its money set to 0, and doesn't sell it again until it is restocked.
- Replacing an actor's items (`addItems` with `removeExistingActorItems`, which `refreshMerchantInventory` and `rollItemTable` use) keeps holders with money on them on any actor and, on merchants, holders that are the merchant's own money. Only the holder and its money are kept: item-currency stacks stored directly inside it stay unless its holder type has `ignoresCurrencyItems`, other items stored inside it are removed like other items, and a kept holder inside a removed container is moved to the top level first. Simple Calendar restocks and the Populate tab's Clear All Items keep the same holders.
- A merchant no player owns, or any merchant in a deal a GM makes, gets a holder from `createItem` when it has none to receive money for a holder store. A merchant with infinite currencies takes such money without one. Otherwise the deal is refused before anything changes: `getPaymentData` with both a seller and a buyer returns `canBuy: false` when the seller can't receive the payment or the buyer can't receive the change.

---

### getPrimaryCurrency

`game.itempiles.API.getPrimaryCurrency(actor)` ⇒ `Promise<Array>`

Retrieves the system default currencies, or an actor's default currencies

**Returns
**: `Array<{primary: boolean, name: string, data: Object, img: string, abbreviation: string, exchange: number}>`

| Param | Type            |
|-------|-----------------|
| actor | `boolean/Actor` |

---

### getItemCategories

`game.itempiles.API.getItemCategories()` ⇒ `Object`

Retrieves all the system item types, including custom item piles item categories

---

## Item piles methods

### createItemPile

`game.itempiles.API.createItemPile(options)` ⇒ `Promise<object>`

Creates an item pile token at a location, or an item pile actor, or both at the same time.

**Returns
**: `Promise<object<{tokenUuid: string, actorUuid: string}>>` - The UUID of the token and/or actor that was just created.

| Param                    | Type                    | Default | Description                                                                                                          |
|--------------------------|-------------------------|---------|----------------------------------------------------------------------------------------------------------------------|
| options                  | `object`                |         | Options to pass to the function                                                                                      |
| [options.position]       | `object/boolean`        | `false` | Where to create the item pile, with x and y coordinates                                                              |
| [options.sceneId]        | `string/boolean`        | `false` | Which scene to create the item pile on                                                                               |
| [options.tokenOverrides] | `object`                | `{}`    | Token data to apply onto the newly created token                                                                     |
| [options.actorOverrides] | `object`                | `{}`    | Actor data to apply to the newly created actor (if unlinked)                                                         |
| [options.itemPileFlags]  | `object`                | `{}`    | Item pile specific flags to apply to the token and actor - see [pile flag defaults](constants.md#pile-flag-defaults) |
| [options.items]          | `Array/boolean`         | `false` | Any items to create on the item pile                                                                                 |
| [options.createActor]    | `boolean`               | `false` | Whether to create a new item pile actor                                                                              |
| [options.pileActorName]  | `string/boolean`        | `false` | The UUID, ID, or name of the actor to use when creating this item pile                                               |
| [options.folder]         | `string/boolean/Folder` | `false` | The folder object, folder ID, or folder name to put the new item pile actor                                          |

---

### turnTokensIntoItemPiles

`game.itempiles.API.turnTokensIntoItemPiles(targets, options)` ⇒ `Promise<Array>`

Turns tokens and its actors into item piles

**Returns**: `Promise<Array>` - The uuids of the targets after they were turned into item piles

| Param                 | Type                                             | Description                                                                                                           |
|-----------------------|--------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------|
| targets               | `Token/TokenDocument/Array<Token/TokenDocument>` | The targets to be turned into item piles                                                                              |
| options               | `object`                                         | Options to pass to the function                                                                                       |
| options.pileSettings  | `object`                                         | Overriding settings to be put on the item piles' settings - see [pile flag defaults](constants.md#pile-flag-defaults) |
| options.tokenSettings | `object/Function`                                | Overriding settings that will update the tokens' settings                                                             |

---

### revertTokensFromItemPiles

`game.itempiles.API.revertTokensFromItemPiles(targets, options)` ⇒ `Promise<Array>`

Reverts tokens from an item pile into a normal token and actor

**Returns**: `Promise<Array>` - The uuids of the targets after they were reverted from being item piles

| Param                 | Type                                             | Description                                     |
|-----------------------|--------------------------------------------------|-------------------------------------------------|
| targets               | `Token/TokenDocument/Array<Token/TokenDocument>` | The targets to be reverted from item piles      |
| options               | `object`                                         | Options to pass to the function                 |
| options.tokenSettings | `object/Function`                                | Overriding settings that will update the tokens |

---

### openItemPile

`game.itempiles.API.openItemPile(target, [interactingToken])` ⇒ `Promise/boolean`

Opens a pile if it is enabled and a container

| Param              | Type                          | Default |
|--------------------|-------------------------------|---------|
| target             | `Token/TokenDocument`         |         | 
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |

---

### closeItemPile

`game.itempiles.API.closeItemPile(target, [interactingToken])` ⇒ `Promise/boolean`

Closes a pile if it is enabled and a container

| Param              | Type                          | Default | Description          |
|--------------------|-------------------------------|---------|----------------------|
| target             | `Token/TokenDocument`         |         | Target pile to close |
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |                      |

---

### toggleItemPileClosed

`game.itempiles.API.toggleItemPileClosed(target, [interactingToken])` ⇒ `Promise/boolean`

Toggles a pile's closed state if it is enabled and a container

| Param              | Type                          | Default | Description                  |
|--------------------|-------------------------------|---------|------------------------------|
| target             | `Token/TokenDocument`         |         | Target pile to open or close |
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |                              |

---

### lockItemPile

`game.itempiles.API.lockItemPile(target, [interactingToken])` ⇒ `Promise/boolean`

Locks a pile if it is enabled and a container

| Param              | Type                          | Default | Description         |
|--------------------|-------------------------------|---------|---------------------|
| target             | `Token/TokenDocument`         |         | Target pile to lock |
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |                     |

---

### unlockItemPile

`game.itempiles.API.unlockItemPile(target, [interactingToken])` ⇒ `Promise/boolean`

Unlocks a pile if it is enabled and a container

| Param              | Type                          | Default | Description           |
|--------------------|-------------------------------|---------|-----------------------|
| target             | `Token/TokenDocument`         |         | Target pile to unlock |
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |                       |

---

### toggleItemPileLocked

`game.itempiles.API.toggleItemPileLocked(target, [interactingToken])` ⇒ `Promise/boolean`

Toggles a pile's locked state if it is enabled and a container

| Param              | Type                          | Default | Description                   |
|--------------------|-------------------------------|---------|-------------------------------|
| target             | `Token/TokenDocument`         |         | Target pile to lock or unlock |
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |                               |

---

### rattleItemPile

`game.itempiles.API.rattleItemPile(target, [interactingToken])` ⇒ `Promise<boolean>`

Causes the item pile to play a sound as it was attempted to be opened, but was locked

| Param              | Type                          | Default |
|--------------------|-------------------------------|---------|
| target             | `Token/TokenDocument`         |         | 
| [interactingToken] | `Token/TokenDocument/boolean` | `false` |

---

### isItemPileLocked

`game.itempiles.API.isItemPileLocked(target)` ⇒ `boolean`

Whether an item pile is locked. If it is not enabled or not a container, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileClosed

`game.itempiles.API.isItemPileClosed(target)` ⇒ `boolean`

Whether an item pile is closed. If it is not enabled or not a container, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isValidItemPile

`game.itempiles.API.isValidItemPile(target)` ⇒ `boolean`

Whether an item pile is a valid item pile. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isRegularItemPile

`game.itempiles.API.isRegularItemPile(target)` ⇒ `boolean`

Whether an item pile is a regular item pile. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileContainer

`game.itempiles.API.isItemPileContainer(target)` ⇒ `boolean`

Whether an item pile is a container. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileLootable

`game.itempiles.API.isItemPileLootable(target)` ⇒ `boolean`

Whether an item pile is a lootable. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileVault

`game.itempiles.API.isItemPileVault(target)` ⇒ `boolean`

Whether an item pile is a vault. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileMerchant

`game.itempiles.API.isItemPileMerchant(target)` ⇒ `boolean`

Whether an item pile is a merchant. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileAuctioneer

`game.itempiles.API.isItemPileAuctioneer(target)` ⇒ `boolean`

Whether an item pile is a auctioneer. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description                |
|--------|-----------------------|---------|----------------------------|
| target | `Token/TokenDocument` |         | Target token to check      |
| [data] | `Object/boolean`      | `false` | Existing data flags to use |

---

### isItemPileEmpty

`game.itempiles.API.isItemPileEmpty(target)` ⇒ `boolean`

Whether an item pile is a empty pile. If it is not enabled, it is always false.

| Param  | Type                  | Default | Description           |
|--------|-----------------------|---------|-----------------------|
| target | `Token/TokenDocument` |         | Target token to check |

---

### updateItemPile

`game.itempiles.API.updateItemPile(target, newData, options)` ⇒ `Promise`

Updates a pile with new data.

| Param                      | Type                          | Default | Description                                                                                                 |
|----------------------------|-------------------------------|---------|-------------------------------------------------------------------------------------------------------------|
| target                     | `Actor/TokenDocument`         |         | Target token or actor to update                                                                             |
| newData                    | `object`                      |         | New data to update the actor with                                                                           |
| options                    | `object`                      |         | Options to pass to the function                                                                             |
| [options.interactingToken] | `Token/TokenDocument/boolean` | `false` | If an actor caused this update, you can pass one here to pass it along to macros that the item pile may run |
| [options.tokenSettings]    | `Object/boolean`              | `false` | Updates to make to the target token                                                                         |

---

### deleteItemPile

`game.itempiles.API.deleteItemPile(target)` ⇒ `Promise`

Deletes a pile, calling the relevant hooks.

| Param  | Type                  |
|--------|-----------------------|
| target | `Token/TokenDocument` |

---

### splitItemPileContents

`game.itempiles.API.splitItemPileContents(target, options)` ⇒ `Promise<object/boolean>`

Splits an item pile's content between all players (or a specified set of target actors). When `instigator` is one of the targets and item sharing is on, it keeps the pile's currency holders that have money being split, with its share left on them. Currencies without an actor store that a target has nothing to hold are not split, and stay on the pile with their holders. The returned item deltas include the currency holders given to the instigator.

**Returns
**: `Promise<object/boolean>` - An object containing the changes to the pile actor and each actor that received items and attributes. It returns `false` if the given actor was not an item pile.

| Param                | Type                                                     | Description                     |
|----------------------|----------------------------------------------------------|---------------------------------|
| target               | `Token/TokenDocument/Actor`                              | The item pile to split          |
| options              | `object`                                                 | Options to pass to the function |
| [options.targets]    | `boolean/TokenDocument/Actor/Array<TokenDocument/Actor>` | `false`                         |    The targets to receive the split contents |
| [options.instigator] | `boolean/TokenDocument/Actor`                            | `false`                         | Whether this was triggered by a specific actor        |

---

### renderItemPileInterface

`game.itempiles.API.renderItemPileInterface(target, options)` ⇒ `Promise`

Renders the appropriate interface for a given actor.

**Returns**: `Promise` - Returns a promise that resolves when the interface has been rendered.

| Param                         | Type                  | Description                         |
|-------------------------------|-----------------------|-------------------------------------|
| target                        | `Actor/TokenDocument` | The actor whose interface to render |
| options                       | `object`              | Options to pass to the function     |
| [options.userIds]             | `Array<User/string>`  | `false`                             |   An array of users or user ids for each user to render the interface for (defaults to only self) |
| [options.inspectingTarget]    | `Actor/TokenDocument` | `false`                             | Sets what actor should be viewing the interface        |
| [options.useDefaultCharacter] | `boolean`             | `false`                             | Whether other users should use their assigned character when rendering the interface        |

---

### unrenderItemPileInterface

`game.itempiles.API.unrenderItemPileInterface(target, options)` ⇒ `Promise`

Closes any open interfaces from a given item pile actor

**Returns**: `Promise` - Returns a promise that resolves when all interfaces have been closed.

| Param             | Type                  | Description                                    |
|-------------------|-----------------------|------------------------------------------------|
| target            | `Actor/TokenDocument` | The actor whose interface to potentially close |
| options           | `object`              | Options to pass to the function                |
| [options.userIds] | `Array<User/string>`  | `false`                                        |   An array of users or user ids for each user to close the interface for (defaults to only self) |

---

### getMerchantPriceModifiers

`game.itempiles.API.getMerchantPriceModifiers(target, options)` ⇒ `Object`

Retrieves the price modifiers for a given item piles merchant

**Returns**: `Object` - Returns the merchant's price modifiers

| Param              | Type                                       | Default | Description                                                                                               |
|--------------------|--------------------------------------------|---------|-----------------------------------------------------------------------------------------------------------|
| target             | `Actor/TokenDocument/Token/String`         |         | Target token or actor to retrieve the modifiers from                                                      |
| options            | `object`                                   |         | Options to pass to the function                                                                           |
| [options.actor]    | `Token/TokenDocument/Actor/string/boolean` | `false` | The actor whose price modifiers to consider                                                               |
| [options.absolute] | `boolean`                                  | `false` | Whether to only consider the actor's modifiers (true means not considering the merchant's base modifiers) |

---

### updateMerchantPriceModifiers

`game.itempiles.API.updateMerchantPriceModifiers(target, options)` ⇒ `Promise<Object>`

Updates the price modifiers for a given item piles merchant

**Returns**: `Promise<Object>` - Returns the merchant's updated price modifiers

| Param             | Type                                                                                                                                                             | Default | Description                                       |
|-------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------|---------------------------------------------------|
| target            | `Actor/TokenDocument/Token/String`                                                                                                                               |         | Target token or actor to update modifiers on      |
| priceModifierData | `Array<{ actor?: Actor, actorUuid?: string, relative?: boolean, override?: boolean, buyPriceModifier?: number, sellPriceModifier?: number }>} priceModifierData` |         | The price modifier data to update on the merchant |

---

### refreshMerchantInventory

`game.itempiles.API.refreshMerchantInventory(target, options)` ⇒ `Promise<Array<Item>>`

Refreshes the merchant's inventory, potentially removing existing items and populating it based on its item tables

**Returns**: `Promise<Array<Item>>` - An array of object containing the item data and their quantity

| Param                              | Type                               | Default | Description                                                                    |
|------------------------------------|------------------------------------|---------|--------------------------------------------------------------------------------|
| target                             | `Actor/TokenDocument/Token/String` |         | The merchant actor to refresh the inventory of                                 |
| options                            | `object`                           |         | Options to pass to the function                                                |
| [options.removeExistingActorItems] | `boolean`                          | `true`  | Whether to clear the merchant's existing inventory before adding the new items |

---

## Item and attribute methods

### addItems

`game.itempiles.API.addItems(target, items, options)` ⇒ `Promise<array>`

Adds item to an actor, increasing item quantities if matches were found

**Returns**: `Promise<array>` - An array of objects, each containing the item that was added or updated, and the quantity that was added

| Param                              | Type                        | Default | Description                                                                                                                                                                |
|------------------------------------|-----------------------------|---------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| target                             | `Actor/TokenDocument/Token` |         | The target to add items to                                                                                                                                                 |
| items                              | `Array`                     |         | An array of objects, with the key "item" being an item object or an Item class (the foundry class), with an optional key of "quantity" being the amount of the item to add |
| options                            | `object`                    |         | Options to pass to the function                                                                                                                                            |
| [options.mergeSimilarItems]        | `boolean`                   | `true`  | Whether to merge similar items based on their name and type                                                                                                                |
| [options.removeExistingActorItems] | `boolean`                   | `false` | Whether to remove the actor's existing items before adding the new ones                                                                                                    |
| [options.interactionId]            | `string/boolean`            | `false` | The interaction ID of this action                                                                                                                                          |

---

### removeItems

`game.itempiles.API.removeItems(target, items, options)` ⇒ `Promise<array>`

Subtracts the quantity of items on an actor. If the quantity of an item reaches 0, the item is removed from the actor.

**Returns**: `Promise<array>` - An array of objects, each containing the item that was removed or updated, the quantity that was removed, and whether the item was deleted

| Param                   | Type                        | Default | Description                                                                                                                                                                         |
|-------------------------|-----------------------------|---------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| target                  | `Actor/Token/TokenDocument` |         | The target to remove items from                                                                                                                                                     |
| items                   | `Array`                     |         | An array of objects each containing the item id (key "_id") and the quantity to remove (key "quantity"), or Items (the foundry class) or strings of IDs to remove all quantities of |
| options                 | `object`                    |         | Options to pass to the function                                                                                                                                                     |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action                                                                                                                                                   |

---

### transferItems

`game.itempiles.API.transferItems(source, target, items, options)` ⇒ `Promise<object>`

Transfers items from the source to the target, subtracting a number of quantity from the source's item and adding it to the target's item, deleting items from the source if their quantity reaches 0

**Returns**: `Promise<object>` - An array of objects, each containing the item that was added or updated, and the quantity that was transferred

| Param                   | Type                        | Default | Description                                                                                                                                                                             |
|-------------------------|-----------------------------|---------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| source                  | `Actor/Token/TokenDocument` |         | The source to transfer the items from                                                                                                                                                   |
| target                  | `Actor/Token/TokenDocument` |         | The target to transfer the items to                                                                                                                                                     |
| items                   | `Array`                     |         | An array of objects each containing the item id (key "_id") and the quantity to transfer (key "quantity"), or Items (the foundry class) or strings of IDs to transfer all quantities of |
| options                 | `object`                    |         | Options to pass to the function                                                                                                                                                         |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action                                                                                                                                                       |

---

### transferAllItems

`game.itempiles.API.transferAllItems(source, target, options)` ⇒ `Promise<array>`

Transfers all items between the source and the target.

**Returns**: `Promise<array>` - An array containing all the items that were transferred to the target

| Param                   | Type                        | Default | Description                                                                       |
|-------------------------|-----------------------------|---------|-----------------------------------------------------------------------------------|
| source                  | `Actor/Token/TokenDocument` |         | The actor to transfer all items from                                              |
| target                  | `Actor/Token/TokenDocument` |         | The actor to receive all the items                                                |
| options                 | `object`                    |         | Options to pass to the function                                                   |
| [options.itemFilters]   | `Array/boolean`             | `false` | Array of item types disallowed - will default to module settings if none provided |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action                                                 |

---

### setAttributes

`game.itempiles.API.setAttributes(target, attributes, options)` ⇒ `Promise<object>`

Sets attributes on an actor. A currency kept on the actor has only the actor's own value set, and its holders are left as they are. A currency kept only on holders is set as a total: an increase is received like any income, a decrease is spent in spending order. To set a currency's total, holders included, use [updateCurrencies](#updateCurrencies).

**Returns**: `Promise<object>` - An object with each attribute path and how much its quantity changed, such as `-7` when 10 is set to 3

| Param                      | Type                        | Default | Description                                                                              |
|----------------------------|-----------------------------|---------|------------------------------------------------------------------------------------------|
| target                     | `Actor/Token/TokenDocument` |         | The target whose attribute will have their quantity set                                  |
| attributes                 | `object`                    |         | An object with each key being an attribute path, and its value being the quantity to set |
| options                    | `object`                    |         | Options to pass to the function                                                          |
| [options.skipVaultLogging] | `boolean`                   | `false` | Whether to skip logging this action to the target actor if it is a vault                 |
| [options.interactionId]    | `string/boolean`            | `false` | The interaction ID of this action                                                        |

---

### addAttributes

`game.itempiles.API.addAttributes(target, attributes, options)` ⇒ `Promise<object>`

Adds attributes on an actor. Currency keys are added or removed as money, holders included: an increase is received like any income, a decrease is spent in spending order.

**Returns
**: `Promise<object>` - An array containing a key value pair of the attribute path and the quantity of that attribute that was added

| Param                   | Type                        | Default | Description                                                                              |
|-------------------------|-----------------------------|---------|------------------------------------------------------------------------------------------|
| target                  | `Actor/Token/TokenDocument` |         | The target whose attribute will have a set quantity added to it                          |
| attributes              | `object`                    |         | An object with each key being an attribute path, and its value being the quantity to add |
| options                 | `object`                    |         | Options to pass to the function                                                          |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action                                                        |

---

### removeAttributes

`game.itempiles.API.removeAttributes(target, attributes, options)` ⇒ `Promise<object>`

Subtracts attributes on the target. A currency kept on the actor is subtracted from the actor's own value, even below zero where the system allows it, and its holders are left as they are. A currency kept only on holders is spent in spending order, and removing more of it than the holders have throws an error and changes nothing. To spend money from holders too, use [removeCurrencies](#removeCurrencies).

**Returns
**: `Promise<object>` - An array containing a key value pair of the attribute path and the quantity of that attribute that was removed

| Param                   | Type                  | Default | Description                                                                                                                                                                             |
|-------------------------|-----------------------|---------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| target                  | `Token/TokenDocument` |         | The target whose attributes will be subtracted from                                                                                                                                     |
| attributes              | `Array/object`        |         | This can be either an array of attributes to subtract (to zero out a given attribute), or an object with each key being an attribute path, and its value being the quantity to subtract |
| options                 | `object`              |         | Options to pass to the function                                                                                                                                                         |
| [options.interactionId] | `string/boolean`      | `false` | The interaction ID of this action                                                                                                                                                       |

---

### transferAttributes

`game.itempiles.API.transferAttributes(source, target, attributes, options)` ⇒ `Promise<object>`

Transfers a set quantity of an attribute from a source to a target, removing it or subtracting from the source and adds it the target. Attribute currencies move as money, never as items: from a character or merchant, its own value and then its currency holders; from an item pile, its own money and, for currencies without an actor store, the money on its currency holders. The target receives them by the receiving rules of currency holders, and a currency it has nothing to hold refuses the whole transfer. Currencies are transferred by their key (`data.key`, or `data.path`).

**Returns
**: `Promise<object>` - An object containing a key value pair of each attribute transferred, the key being the attribute path and its value being the quantity that was transferred

| Param                   | Type                        | Default | Description                                                                                                                                                                                    |
|-------------------------|-----------------------------|---------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| source                  | `Actor/Token/TokenDocument` |         | The source to transfer the attribute from                                                                                                                                                      |
| target                  | `Actor/Token/TokenDocument` |         | The target to transfer the attribute to                                                                                                                                                        |
| attributes              | `Array/object`              |         | This can be either an array of attributes to transfer (to transfer all of a given attribute), or an object with each key being an attribute path, and its value being the quantity to transfer |
| options                 | `object`                    |         | Options to pass to the function                                                                                                                                                                |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action                                                                                                                                                              |

---

### transferAllAttributes

`game.itempiles.API.transferAllAttributes(source, target, options)` ⇒ `Promise<object>`

Transfers all dynamic attributes from a source to a target, removing it or subtracting from the source and adding them to the target. Currencies without an actor store are not transferred.

**Returns
**: `Promise<object>` - An object containing a key value pair of each attribute transferred, the key being the attribute path and its value being the quantity that was transferred

| Param                   | Type                        | Default | Description                                |
|-------------------------|-----------------------------|---------|--------------------------------------------|
| source                  | `Actor/Token/TokenDocument` |         | The source to transfer the attributes from |
| target                  | `Actor/Token/TokenDocument` |         | The target to transfer the attributes to   |
| options                 | `object`                    |         | Options to pass to the function            |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action          |

---

### transferEverything

`game.itempiles.API.transferEverything(source, target, options)` ⇒ `Promise<object>`

Transfers all items and attributes between the source and the target.

**Returns**: `Promise<object>` - An object containing `itemsTransferred` and `attributesTransferred` for the target, and `currenciesTransferred`, the change to each attribute currency by key, including currency on currency holders

| Param                      | Type                        | Default | Description                                                                       |
|----------------------------|-----------------------------|---------|-----------------------------------------------------------------------------------|
| source                     | `Actor/Token/TokenDocument` |         | The actor to transfer all items and attributes from                               |
| target                     | `Actor/Token/TokenDocument` |         | The actor to receive all the items and attributes                                 |
| options                    | `object`                    |         | Options to pass to the function                                                   |
| [options.itemFilters]      | `Array/boolean`             | `false` | Array of item types disallowed - will default to module settings if none provided |
| [options.skipVaultLogging] | `boolean`                   | `false` | Whether to skip logging this action to the target actor if it is a vault          |
| [options.interactionId]    | `string/boolean`            | `false` | The ID of this interaction                                                        |

---

### combineItemPiles

`game.itempiles.API.combineItemPiles(target, sources, options)` ⇒ `Promise<object>`

Transfers all items and attributes between the source and the target.

**Returns**: `Promise<object>` - An object containing all items and attributes transferred to the target

| Param                         | Type                        | Default | Description                                                                       |
|-------------------------------|-----------------------------|---------|-----------------------------------------------------------------------------------|
| target                        | `Actor/Token/TokenDocument` |         | The actor to transfer items and currencies to                                     |
| sources                       | `Actor/Token/TokenDocument` |         | The actors to transfer items and currencies from                                  |
| options                       | `object`                    |         | Options to pass to the function                                                   |
| [options.itemFilters]         | `Array/boolean`             | `false` | Array of item types disallowed - will default to module settings if none provided |
| [options.targetItemPileFlags] | `object/boolean`            | `false` | Item pile flags to set on the target as a part of this transfer                   |
| [options.interactionId]       | `string/boolean`            | `false` | The ID of this interaction                                                        |

---

### updateCurrencies

`game.itempiles.API.updateCurrencies(target, currencies, options)` ⇒ `Promise<object>`

Updates currencies to the target. It differs from the add and remove operations in that it "sets" the currency of the target with the passed value. This is useful in cases where you want to pre-fill something with a specific amount of currency. Setting a currency applies the difference from the actor's total, holders included: an increase is received like any income, a decrease is spent in spending order. The currency string is read against the target's currency list, which is the world's list unless the target has its own currencies.

**Returns**: `Promise<object>` - An object containing the items and attributes added to the target, and `currencyDeltas`, the change to each attribute currency by key, including currency on currency holders

| Param                   | Type                             | Default | Description                                    |
|-------------------------|----------------------------------|---------|------------------------------------------------|
| target                  | `Actor/TokenDocument/Token/UUID` |         | The target to add the currencies to            |
| currencies              | `string`                         |         | A string of currencies to add (eg, "5gp 25sp") |
| options                 | `object`                         |         | Options to pass to the function                |
| [options.interactionId] | `string/boolean`                 | `false` | The interaction ID of this action              |

#### Example

```javascript

const tokenOrActor = game.actors.getName("Bharash");

// Set the value on the GP currency with the quantity 10 to the target
game.itempiles.API.updateCurrencies(tokenOrActor, "10gp");

// Set the value on the GP currency with the quantity 10 and on the SP currency with the quantity 5 to the target
game.itempiles.API.updateCurrencies(tokenOrActor, "10gp 5sp");

// Set the value on the GP currency with the quantity 1d4 and on the SP currency with the quantity 1d3 to the target
game.itempiles.API.updateCurrencies(actor, "1d4gp 1d3sp")

```

---

### addCurrencies

`game.itempiles.API.addCurrencies(target, currencies, options)` ⇒ `Promise<object>`

Adds currencies to the target. The currency string is read against the target's currency list, which is the world's list unless the target has its own currencies.

**Returns**: `Promise<object>` - An object containing the items and attributes added to the target, and `currencyDeltas`, the change to each attribute currency by key, including currency on currency holders

| Param                   | Type                             | Default | Description                                    |
|-------------------------|----------------------------------|---------|------------------------------------------------|
| target                  | `Actor/TokenDocument/Token/UUID` |         | The target to add the currencies to            |
| currencies              | `string`                         |         | A string of currencies to add (eg, "5gp 25sp") |
| options                 | `object`                         |         | Options to pass to the function                |
| [options.interactionId] | `string/boolean`                 | `false` | The interaction ID of this action              |

#### Example

```javascript

const tokenOrActor = game.actors.getName("Bharash");

// Add 10 GP to the target
game.itempiles.API.addCurrencies(tokenOrActor, "10gp");

// Add 10 GP and 5 SP to the target
game.itempiles.API.addCurrencies(tokenOrActor, "10gp 5sp");

// Add 1d4 GP to the target
game.itempiles.API.addCurrencies(tokenOrActor, "1d4gp");

```

---

### removeCurrencies

`game.itempiles.API.removeCurrencies(target, currencies, options)` ⇒ `Promise<object>`

Removes currencies from the target. The currency string is read against the target's currency list, which is the world's list unless the target has its own currencies.

**Returns**: `Promise<array>` - An object containing the items and attributes removed from the target, and `currencyDeltas`, the change to each attribute currency by key, including currency on currency holders

| Param                   | Type                             | Default | Description                                       |
|-------------------------|----------------------------------|---------|---------------------------------------------------|
| target                  | `Actor/Token/TokenDocument/UUID` |         | The target to remove currencies from              |
| currencies              | `string`                         |         | A string of currencies to remove (eg, "5gp 25sp") |
| options                 | `object`                         |         | Options to pass to the function                   |
| [options.change]        | `boolean`                        | `true`  | Whether the actor can get change back             |
| [options.interactionId] | `string/boolean`                 | `false` | The interaction ID of this action                 |

#### Example

```javascript

const tokenOrActor = game.actors.getName("Bharash");

// Remove 10 GP from the target
game.itempiles.API.removeCurrencies(tokenOrActor, "10gp");

// Remove 10 GP and 5 SP from the target
game.itempiles.API.removeCurrencies(tokenOrActor, "10gp 5sp");

// Remove 1d4 GP from the target
game.itempiles.API.removeCurrencies(tokenOrActor, "1d4gp");

```

---

### transferCurrencies

`game.itempiles.API.transferCurrencies(source, target, items, options)` ⇒ `Promise<object>`

Transfers currencies between the source and the target. The currency string is read against the source's currency list, which is the world's list unless the source has its own currencies.

**Returns**: `Promise<object>` - An object containing the items and attributes transferred to the target, and `currencyDeltas`, the change to each attribute currency by key, including currency on currency holders

| Param                   | Type                        | Default | Description                                         |
|-------------------------|-----------------------------|---------|-----------------------------------------------------|
| source                  | `Actor/Token/TokenDocument` |         | The source to transfer currencies from              |
| target                  | `Actor/Token/TokenDocument` |         | The target to transfer currencies to                |
| currencies              | `string`                    |         | A string of currencies to transfer (eg, "5gp 25sp") |
| options                 | `object`                    |         | Options to pass to the function                     |
| [options.change]        | `boolean`                   | `true`  | Whether the actor can get change back               |
| [options.exact]         | `boolean`                   | `false` | Whether to move exactly the given amount of each currency, without paying with other currencies or giving change |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action                   |

---

### transferAllCurrencies

`game.itempiles.API.transferAllCurrencies(source, target, options)` ⇒ `Promise<object>`

Transfers all currencies between the source and the target.

**Returns**: `Promise<object>` - An object containing all items and attributes transferred to the target, and `currencyDeltas`, the change to each attribute currency by key, including currency on currency holders

| Param                   | Type                        | Default | Description                               |
|-------------------------|-----------------------------|---------|-------------------------------------------|
| source                  | `Actor/Token/TokenDocument` |         | The actor to transfer all currencies from |
| target                  | `Actor/Token/TokenDocument` |         | The actor to receive all the currencies   |
| options                 | `object`                    |         | Options to pass to the function           |
| [options.interactionId] | `string/boolean`            | `false` | The interaction ID of this action         |

---

### getCurrenciesAbbreviations

`game.itempiles.API.getCurrenciesAbbreviations()` ⇒ `Array.<string>`

Turns an array containing the data and quantities for each currency into a string of currencies

**NOTE:
** This is just a utility method for module intercompatibility to use the other currencies api methods based on a string input.

**Returns
**: `Array.<string>` - An array of string containing the abbreviation for each currency registered (eg, ["GP","SP"])

---

### getStringFromCurrencies

`game.itempiles.API.getStringFromCurrencies(currencies)` ⇒ `string`

Turns an array containing the data and quantities for each currency into a string of currencies

**NOTE:
** This is just a utility method for module intercompatibility to use the other currencies api methods based on a string input.

**Returns**: `string` - A string of currencies to add (eg, "5gp 25sp")

| Param                     | Type      | Default | Description                                                                                                           |
|---------------------------|-----------|---------|-----------------------------------------------------------------------------------------------------------------------|
| currencies                | `Array`   |         | An array of object containing the data and quantity for each currency                                                 |
| currencies[].cost         | `number`  |         | The quantity of the currency                                                                                          |
| currencies[].abbreviation | `string`  |         | The abbreviation of the currency, which are usually {#}GP, which when {#} is replaced with the number it becomes 5GP. |
| currencies[].percent      | `boolean` |         | The cost of the currency is in percentage (NOTE: for work the 'abbreviation' property must includes '%' substring)    |

---

### getCurrenciesFromString

`game.itempiles.API.getCurrenciesFromString(currencies)` ⇒ `object`

Turns a string of currencies into an array containing the data and quantities for each currency

**Returns**: `object` - An array of object containing the data and quantity for each currency

| Param      | Type     | Default | Description                                    |
|------------|----------|---------|------------------------------------------------|
| currencies | `string` |         | A string of currencies to add (eg, "5gp 25sp") |

---

### calculateCurrencies

`game.itempiles.API.calculateCurrencies(firstCurrencies, secondCurrencies, subtract)` ⇒ `string`

This method takes a string, and another string or number, an alternatively a boolean, to modify the first string's currencies.Whether to subtract the second currencies from the first; not needed if the second argument is a number

**Returns**: `string` - The resulting currency string

| Param            | Type            | Default | Description                                                                                             |
|------------------|-----------------|---------|---------------------------------------------------------------------------------------------------------|
| firstCurrencies  | `string`        |         | The starting sum of money as strings (eg, "5gp 25sp")                                                   |
| secondCurrencies | `string/number` |         | A string of currencies to alter the first with, or a number to multiply it                              |
| subtract         | `boolean`       | `false` | Whether to subtract the second currencies from the first; not needed if the second argument is a number |

---

### getPaymentData

`game.itempiles.API.getPaymentData(currencies, options)` ⇒ `object`

Turns a string of currencies or a number into an object containing payment data, and the change an optional target would receive back

**Returns**: `object` - An object containing the price data

| Param              | Type                             | Default | Description                                                |
|--------------------|----------------------------------|---------|------------------------------------------------------------|
| price              | `string/number`                  |         | A string of currencies to add (eg, "5gp 25sp") or a number |
| options            | `object`                         |         | Options to pass to the function                            |
| [options.quantity] | `number`                         | `1`     | The number of this to buy                                  |
| [options.target]   | `Actor/TokenDocument/Token/UUID` | `false` | The target whose currencies to check against               |

**Previously (now deprecated):**
`game.itempiles.API.getPaymentDataFromString`

#### Example

```javascript

// The actor/token can afford a 10 GP item ?

const tokenOrActor = game.actors.getName("Bharash");
const currencies = {
	cost: 10,
	abbreviation: "GP",
};
const currencyS = game.itempiles.API.getStringFromCurrencies(currencies);
const currencyData = game.itempiles.API.getPaymentData(currencyS, { target: tokenOrActor });
return currencyData.canBuy; // true or false

```

---

### getActorItems

`game.itempiles.API.getActorItems(target)` ⇒ `Promise<object>`

Gets all the valid items from a given actor or token, excluding items based on its item type filters

**Returns**: `Array<Item>` - Array containing the target's valid items

| Param  | Type                               | Default | Description                      |
|--------|------------------------------------|---------|----------------------------------|
| target | `string/Actor/TokenDocument/Token` |         | The target to get the items from |

---

### getActorCurrencies

`game.itempiles.API.getActorCurrencies(target, options)` ⇒ `Promise<object>`

Turns a string of currencies into an object containing payment data, and the change an optional target would receive back

**Returns**: `Promise<object>` - An object containing the price data

| Param            | Type                               | Default | Description                                               |
|------------------|------------------------------------|---------|-----------------------------------------------------------|
| target           | `string/Actor/TokenDocument/Token` |         | The target to get the currencies from                     |
| options          | `object`                           |         | Options to pass to the function                           |
| [options.getAll] | `boolean`                          | `false` | Whether to get all the currencies, regardless of quantity |
| [options.secondary] | `boolean`                          | `true`  | Whether to include secondary currencies                   |
| [options.includeHolders] | `boolean`                          | `false` | Whether to add what the target's currency holders hold (such as coins in its containers) to each currency's quantity |

---

### getCostOfItem

`game.itempiles.API.getCostOfItem(item)` ⇒ `number`

Retrieves the total numerical cost of an item

**Returns**: `number`

| Param | Type   | Default | Description                |
|-------|--------|---------|----------------------------|
| item  | `Item` |         | The item whose cost to get |

---

### isItemInvalid

`game.itempiles.API.isItemInvalid(item)` ⇒ `boolean`

Returns a boolean whether the item is a valid physical item

**Returns**: `boolean`

| Param | Type   | Default | Description       |
|-------|--------|---------|-------------------|
| item  | `Item` |         | The item to check |

---

### canItemStack

`game.itempiles.API.canItemStack(item)` ⇒ `boolean`

Returns whether an item can be stacked or not

**Returns**: `boolean`

| Param | Type   | Default | Description       |
|-------|--------|---------|-------------------|
| item  | `Item` |         | The item to check |

---

### getItemQuantity

`game.itempiles.API.getItemQuantity(item)` ⇒ `number`

Returns the item's quantity

**Returns**: `number`

| Param | Type   | Default | Description       |
|-------|--------|---------|-------------------|
| item  | `Item` |         | The item to check |

---

## Misc methods

### rollItemTable

`game.itempiles.API.rollItemTable(table, options)` ⇒ `Promise<Array<Item>>`

Rolls on a table of items and collates them to be able to be added to actors

**Returns**: `Promise<Array<Item>>` - An array of object containing the item data and their quantity

| Param                              | Type                   | Default | Description                                                             |
|------------------------------------|------------------------|---------|-------------------------------------------------------------------------|
| table                              | `string/RollTable`     |         | The name, ID, UUID, or the table itself, or an array of such            |
| options                            | `object`               |         | Options to pass to the function                                         |
| [options.timesToRoll]              | `string/number`        | `"1"`   | The number of times to roll on the tables, which can be a roll formula  |
| [options.resetTable]               | `boolean`              | `true`  | Whether to reset the table before rolling it                            |
| [options.normalizeTable]           | `boolean`              | `false` | Whether to normalize the table before rolling it                        |
| [options.displayChat]              | `boolean`              | `false` | Whether to display the rolls to the chat                                |
| [options.rollData]                 | `object`               | `{}`    | Data to inject into the roll formula                                    |
| [options.targetActor]              | `Actor/string/boolean` | `false` | The target actor to add the items to, or the UUID of an actor           |
| [options.removeExistingActorItems] | `boolean`              | `false` | Whether to clear the target actor's items before adding the ones rolled |
| [options.customCategory]           | `boolean/string`       | `false` | Whether to apply a custom category to the items rolled                  |

---

### getPricesForItem

`game.itempiles.API.getPricesForItem(item, options)` ⇒ `Array`

Get the prices array for a given item

**Returns**: `Array` - Array containing all the different purchase options for this item

| Param              | Type            | Default | Description                     |
|--------------------|-----------------|---------|---------------------------------|
| item               | `Item`          |         | Item to get the price for       |
| options            | `object`        |         | Options to pass to the function |
| [options.seller]   | `Actor/boolean` | `false` | Actor that is selling the item  |
| [options.buyer]    | `Actor/boolean` | `false` | Actor that is buying the item   |
| [options.quantity] | `number`        | `1`     | Quantity of item to buy         |

---

### tradeItems

`game.itempiles.API.tradeItems(seller, buyer, items, options)` ⇒ `Promise<Object>`

Trades multiple items between one actor to another, and currencies and/or change is exchanged between them

**Returns**: `Promise<Object>` - An object containing the buyer's `itemDeltas` and `attributeDeltas`, `currencyDeltas`, the change to each of the buyer's attribute currencies by key, including currency on currency holders, and `itemPrices`, the payment data of the trade

| Param                   | Type                                                                         | Default | Description                                                                                                                                                                                                                                                                                                                   |
|-------------------------|------------------------------------------------------------------------------|---------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| seller                  | `Actor/Token/TokenDocument`                                                  |         | The actor that is selling the item                                                                                                                                                                                                                                                                                            |
| buyer                   | `Actor/Token/TokenDocument`                                                  |         | The actor that is buying the item                                                                                                                                                                                                                                                                                             |
| items                   | `Array<Object<{item: Item/string, quantity: number, paymentIndex: number}>>` |         | An array of objects containing the item or the id of the                                                                                              item to be sold, the quantity to be sold, and the payment                                                                                              index to be used |
| options                 | `object`                                                                     |         | Options to pass to the function                                                                                                                                                                                                                                                                                               |
| [options.interactionId] | `string/boolean`                                                             | `false` | The ID of this interaction                                                                                                                                                                                                                                                                                                    |

---

### registerItemPileType

`game.itempiles.API.registerItemPileType(type, label, flags, options)` ⇒ `Promise`

Registers a custom item pile type, which GMs can then pick in the item pile config.

| Param        | Type           | Default      | Description                                                                                                                                                       |
|--------------|----------------|--------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| type         | `string`       |              | The pile type's key                                                                                                                                               |
| label        | `string`       |              | The name shown for it                                                                                                                                             |
| flags        | `Array/object` | `[]`         | The settings shown for this pile type in the item pile config                                                                                                     |
| options.kind | `string`       | `"physical"` | `"merchant"` for merchant-like piles, whose money is their own value and the holders that are their money; `"physical"` for piles that hold money like loot piles |



