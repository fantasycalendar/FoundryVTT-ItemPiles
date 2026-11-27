<script>

	import { ApplicationShell } from '#runtime/svelte/component/application';
	import { getContext } from 'svelte';
	import { localize } from '#runtime/util/i18n';
	import { getSetting } from "../../../helpers/helpers.js";
	import SETTINGS from "../../../constants/settings.js";
	import { getCurrencySetupProblems } from "../../../helpers/pile-utilities.js";
	import CurrencyList from "./CurrencyList.svelte";
	import CurrencyStore from "./currency-store.js"

	const { application } = getContext('#external');

	export let data;
	export let secondary = false

	export let elementRoot;

	const store = new CurrencyStore(data || getSetting(SETTINGS.CURRENCIES), secondary);

	let form;
	let errors = [];

	// A pile's custom currencies (application.options.override) are checked against the holder types only; the world
	// settings are also checked against the other list as currently saved.
	function getProblems(currencies) {
		const holderTypes = getSetting(SETTINGS.CURRENCY_HOLDERS);
		if (application.options.override) {
			return getCurrencySetupProblems({ currencies, holderTypes });
		}
		return getCurrencySetupProblems(secondary
			? { currencies: getSetting(SETTINGS.CURRENCIES), secondaryCurrencies: currencies, holderTypes }
			: { currencies, secondaryCurrencies: getSetting(SETTINGS.SECONDARY_CURRENCIES), holderTypes });
	}

	function describe(problem) {
		const currency = localize(problem.currency?.name ?? "");
		if (problem.type === "unknownStoreHolder") {
			return localize("ITEM-PILES.Applications.CurrenciesEditor.ErrorStoreHolderMissing", { currency, holder: problem.holder });
		}
		if (problem.type === "repeatedKey") {
			return localize("ITEM-PILES.Applications.CurrenciesEditor.ErrorKeyRepeated", {
				currency, other: localize(problem.other.name), key: problem.key
			});
		}
		const key = { path: "ErrorStorePath", actorPath: "ErrorDataPath", key: "ErrorCurrencyKey" }[problem.code] ?? "ErrorStoresInvalid";
		return localize(`ITEM-PILES.Applications.CurrenciesEditor.${key}`, { currency, holder: problem.holder });
	}

	async function updateSettings() {
		const currencies = store.export();
		errors = getProblems(currencies).map(describe);
		if (errors.length) return;
		application.options.resolve(currencies);
		application.close();
	}

	export function requestSubmit() {
		form.requestSubmit();
	}

</script>

<svelte:options accessors={true}/>

<ApplicationShell bind:elementRoot>

	<form autocomplete=off bind:this={form} on:submit|preventDefault={updateSettings}>

		<p>{localize(`ITEM-PILES.Applications.${secondary ? "Secondary" : ""}CurrenciesEditor.Explanation`)}</p>

		<p class="small">
			{localize("ITEM-PILES.Applications.CurrenciesEditor.ExplanationSmallAttributes")}
		</p>

		<p class="small item-piles-bottom-divider">
			{localize("ITEM-PILES.Applications.CurrenciesEditor.ExplanationSmallItems")}
		</p>

		<CurrencyList {store}/>

		{#if errors.length}
			<ul class="item-piles-currency-errors">
				{#each errors as error}
					<li>{error}</li>
				{/each}
			</ul>
		{/if}

		<footer>
			<button data-action="save" on:click={requestSubmit} type="button">
				<i class="far fa-save"></i> {localize("Save")}
			</button>
			<button on:click|once={() => { application.close(); }} type="button">
				<i class="far fa-times"></i> { localize("Cancel") }
			</button>
		</footer>

	</form>

</ApplicationShell>


<style lang="scss">

  form {
    padding: 0 0.25rem;
    position: relative;
  }

  footer {
    border-top: 1px solid var(--item-piles-divider-strong);
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    display: flex;
  }

  .small {
    font-size: 0.75rem;
  }

  .item-piles-currency-errors {
    color: var(--item-piles-danger);
  }

</style>
