<script>
	import { getContext } from 'svelte';
	import { localize } from '#runtime/util/i18n';
	import { ApplicationShell } from "#runtime/svelte/component/application";
	import { getSetting } from "../../../helpers/helpers.js";
	import * as Helpers from "../../../helpers/helpers.js";
	import { validateCurrencyHolders } from "../../../helpers/pile-utilities.js";
	import SETTINGS from "../../../constants/settings.js";
	import PropertyPathInput from "../../components/PropertyPathInput.svelte";
	import DropZone from "../../components/DropZone.svelte";
	import { worldSettingsStore } from "../../../stores/settings-store.js";

	const { application } = getContext('#external');

	export let data;
	export let elementRoot;

	const L = (key, data) => localize(`ITEM-PILES.Applications.CurrencyHoldersEditor.${key}`, data);
	const OPTIONS = ["deleteWhenEmpty", "ignoresCurrencyItems", "playersCreate", "notSoldByMerchants", "notBoughtByMerchants"];

	const settingsStore = application.options.settingsStore ?? worldSettingsStore;
	const currencyStore = settingsStore.setting(SETTINGS.CURRENCIES);
	const secondaryCurrencyStore = settingsStore.setting(SETTINGS.SECONDARY_CURRENCIES);

	$: allCurrencies = ($currencyStore ?? []).concat($secondaryCurrencyStore ?? []);

	$: keptOn = getKeptOn(allCurrencies);

	// The currencies kept on each holder type, by holder type id.
	function getKeptOn(currencyList) {
		const kept = new Map();
		for (const currency of currencyList) {
			for (const store of Array.isArray(currency.stores) ? currency.stores : []) {
				if (store?.on !== "holder" || !store.holder) continue;
				kept.set(store.holder, [...(kept.get(store.holder) ?? []), localize(currency.name)]);
			}
		}
		return kept;
	}

	const seenIds = new Set();

	function toForm(holderType) {
		const { id, name, filter, createItem, ...rest } = holderType;
		const formId = typeof id === "string" && id && !seenIds.has(id) ? id : foundry.utils.randomID();
		seenIds.add(formId);
		return {
			id: formId,
			name: name ?? "",
			filter: (filter ?? []).map(entry => ({
				path: entry.path,
				filters: Array.isArray(entry.filters) ? entry.filters.join(", ") : entry.filters
			})),
			createItem: createItem ?? null,
			...Object.fromEntries(OPTIONS.map(option => [option, !!rest[option]]))
		};
	}

	function fromForm(form) {
		const holderType = {
			id: form.id,
			filter: form.filter.map(entry => ({ path: entry.path.trim(), filters: entry.filters }))
		};
		if (form.name.trim()) holderType.name = form.name.trim();
		if (form.createItem) holderType.createItem = form.createItem;
		for (const option of OPTIONS) {
			if (form[option]) holderType[option] = true;
		}
		return holderType;
	}

	let holderTypes = foundry.utils.deepClone(data || getSetting(SETTINGS.CURRENCY_HOLDERS) || []).map(toForm);
	let saveAttempted = false;
	let errors = [];

	// Card messages appear after the first Save and then follow the GM's edits.
	$: cardErrors = saveAttempted ? getFormErrors(holderTypes) : {};

	function addHolderType() {
		holderTypes = [...holderTypes, toForm({ id: foundry.utils.randomID(), filter: [] })];
	}

	function removeHolderType(index) {
		holderTypes.splice(index, 1);
		holderTypes = holderTypes;
	}

	function addFilter(holderType) {
		holderType.filter = [...holderType.filter, { path: "", filters: "" }];
		holderTypes = holderTypes;
	}

	function removeFilter(holderType, index) {
		holderType.filter.splice(index, 1);
		holderTypes = holderTypes;
	}

	async function dropItem(holderType, dropData) {
		if (dropData?.type !== "Item") {
			Helpers.custom_warning(L("OnlyItems"), true);
			return;
		}
		const item = await foundry.utils.fromUuid(dropData.uuid);
		if (!item) return;
		const itemData = item.toObject();
		for (const key of ["_id", "folder", "sort", "ownership", "_stats"]) {
			delete itemData[key];
		}
		holderType.createItem = itemData;
		holderTypes = holderTypes;
	}

	function clearItem(holderType) {
		holderType.createItem = null;
		holderTypes = holderTypes;
	}

	// Messages for GMs about each card, keyed by holder type id; validateCurrencyHolders in save() checks the data that
	// is stored.
	function getFormErrors(forms) {
		const messages = {};
		for (const form of forms) {
			const cardMessages = [];
			if (!form.filter.length) {
				cardMessages.push(L("ErrorNoFilter"));
			} else if (form.filter.some(entry => !entry.path.trim() || !String(entry.filters).trim())) {
				cardMessages.push(L("ErrorFilterIncomplete"));
			}
			if (cardMessages.length) messages[form.id] = [...new Set(cardMessages)];
		}
		return messages;
	}

	function save() {
		saveAttempted = true;
		errors = [];
		if (Object.keys(getFormErrors(holderTypes)).length) return;
		const result = holderTypes.map(fromForm);
		errors = validateCurrencyHolders(result);
		if (errors.length) return;
		application.options.resolve(result);
		application.close();
	}
</script>

<svelte:options accessors={true}/>

<ApplicationShell bind:elementRoot>

	<form autocomplete=off on:submit|preventDefault={save} class="item-piles-currency-holders-editor">

		<p>{L("Explanation")}</p>

		{#each holderTypes as holderType, index (holderType.id)}
			<fieldset class="item-piles-holder-type">
				<div class="item-piles-flexrow item-piles-holder-header">
					<input type="text" name="name" placeholder={L("Name")} bind:value={holderType.name}/>
					<span class="item-piles-holder-remove-wrap"
					      data-tooltip={keptOn.has(holderType.id) ? L("StoresCurrency", { currency: keptOn.get(holderType.id).join(", ") }) : null}>
						<button type="button" class="item-piles-holder-remove" data-action="delete-holder"
						        disabled={keptOn.has(holderType.id)}
						        on:click={() => removeHolderType(index)}>
							<i class="fas fa-trash"></i>
						</button>
					</span>
				</div>

				<h4 data-tooltip={L("WhichItemsHint")}>{L("WhichItems")}</h4>
				<table>
					<tr>
						<th>{localize("ITEM-PILES.Applications.FilterEditor.Path")}</th>
						<th>{localize("ITEM-PILES.Applications.FilterEditor.Filters")}</th>
						<th class="custom-small">
							<a class="item-piles-clickable" data-action="add-filter" on:click={() => addFilter(holderType)}>
								<i class="fas fa-plus"></i>
							</a>
						</th>
					</tr>
					{#each holderType.filter as entry, filterIndex (filterIndex)}
						<tr class="item-piles-holder-filter">
							<td><PropertyPathInput name="path" placeholder="type" templateType="Item" bind:value={entry.path}/></td>
							<td><input type="text" name="filters" placeholder="loot, container" bind:value={entry.filters}/></td>
							<td class="custom-small">
								<button type="button" on:click={() => removeFilter(holderType, filterIndex)}><i class="fas fa-times"></i></button>
							</td>
						</tr>
					{/each}
				</table>

				<h4 data-tooltip={L("ItemToCreateHint")}>{L("ItemToCreate")}</h4>
				<DropZone class="item-piles-holder-item" callback={(dropData) => dropItem(holderType, dropData)}>
					{#if holderType.createItem}
						<div class="item-piles-flexrow item-piles-holder-item-row">
							<img class="item-piles-img" src={holderType.createItem.img}/>
							<span>{holderType.createItem.name}</span>
							<button type="button" on:click={() => clearItem(holderType)}><i class="fas fa-times"></i></button>
						</div>
					{:else}
						<p class="item-piles-holder-drop">{L("DropItem")}</p>
					{/if}
				</DropZone>

				<div class="item-piles-holder-options">
					<label><input type="checkbox" name="deleteWhenEmpty" bind:checked={holderType.deleteWhenEmpty}/>
						{L("DeleteWhenSpent")}</label>
					<label data-tooltip={L("IgnoresCurrencyItemsHint")}>
						<input type="checkbox" name="ignoresCurrencyItems" bind:checked={holderType.ignoresCurrencyItems}/>
						{L("IgnoresCurrencyItems")}</label>
					<label data-tooltip={L("PlayersCreateHint")}>
						<input type="checkbox" name="playersCreate" bind:checked={holderType.playersCreate}/>
						{L("PlayersCreate")}</label>
					<label data-tooltip={L("NotSoldByMerchantsHint")}>
						<input type="checkbox" name="notSoldByMerchants" bind:checked={holderType.notSoldByMerchants}/>
						{L("NotSoldByMerchants")}</label>
					<label data-tooltip={L("NotBoughtByMerchantsHint")}>
						<input type="checkbox" name="notBoughtByMerchants" bind:checked={holderType.notBoughtByMerchants}/>
						{L("NotBoughtByMerchants")}</label>
				</div>

				{#if cardErrors[holderType.id]}
					<ul class="item-piles-holder-errors">
						{#each cardErrors[holderType.id] as error}
							<li>{error}</li>
						{/each}
					</ul>
				{/if}
			</fieldset>
		{:else}
			<p class="item-piles-holder-none">{L("NoKinds")}</p>
		{/each}

		{#if errors.length}
			<ul class="item-piles-holder-errors">
				{#each errors as error}
					<li>{error}</li>
				{/each}
			</ul>
		{/if}

		<footer>
			<button type="button" data-action="add-holder" on:click={addHolderType}>
				<i class="fas fa-plus"></i> {L("AddKind")}
			</button>
			<button type="button" data-action="save" on:click={save}>
				<i class="far fa-save"></i> {localize("Save")}
			</button>
			<button type="button" on:click|once={() => { application.close(); }}>
				<i class="far fa-times"></i> {localize("Cancel")}
			</button>
		</footer>

	</form>

</ApplicationShell>

<style lang="scss">

  .item-piles-holder-type {
    margin-bottom: 0.5rem;

    h4 {
      margin: 0.5rem 0 0.25rem;
    }

    table {
      vertical-align: middle;
      margin: 0;
    }

    .custom-small {
      width: 26px;
    }

    .custom-check {
      width: 70px;
      text-align: center;
    }

    button {
      padding: 0.25rem;
      line-height: 1rem;
      flex: 0 0 auto;
      width: auto;
    }
  }

  .item-piles-holder-header {
    gap: 0.5rem;
  }

  .item-piles-holder-remove-wrap {
    flex: 0 0 auto;
    display: flex;
  }

  :global(.item-piles-holder-item) {
    border: 1px dashed var(--item-piles-divider);
    border-radius: 4px;
    padding: 0.25rem;
    min-height: 2rem;
  }

  .item-piles-holder-item-row {
    align-items: center;
    gap: 0.5rem;

    img {
      flex: 0 0 28px;
      height: 28px;
    }
  }

  .item-piles-holder-drop {
    margin: 0.25rem;
    text-align: center;
    opacity: 0.7;
  }

  .item-piles-holder-options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    margin-top: 0.5rem;

    label {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }

    input[type=number] {
      width: 4rem;
    }
  }

  .item-piles-holder-errors {
    color: var(--item-piles-danger);
  }

</style>
