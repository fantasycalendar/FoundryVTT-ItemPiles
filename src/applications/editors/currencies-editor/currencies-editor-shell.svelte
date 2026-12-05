<script>

	import { ApplicationShell } from '#runtime/svelte/component/application';
	import { getContext } from 'svelte';
	import { localize } from '#runtime/util/i18n';
	import { getSetting } from "../../../helpers/helpers.js";
	import SETTINGS from "../../../constants/settings.js";
	import { getCurrencySetupProblems, localizeCurrencySetupProblem } from "../../../helpers/pile-utilities.js";
	import CurrencyList from "./CurrencyList.svelte";
	import CurrencyStore from "./currency-store.js"
	import { worldSettingsStore } from "../../../stores/settings-store.js";

	const { application } = getContext('#external');

	export let data;
	export let secondary = false

	export let elementRoot;

	const store = new CurrencyStore(data || getSetting(SETTINGS.CURRENCIES), secondary);
	const settingsStore = application.options.settingsStore ?? worldSettingsStore;
	const holderTypes = settingsStore.setting(SETTINGS.CURRENCY_HOLDERS);

	let form;
	let errors = [];
	let saving = false;

	// A pile's custom currencies (application.options.override) must keep their stores on existing holder types. The
	// world settings are checked against the holder types when the module settings window is submitted.
	function getProblems(currencies) {
		if (!application.options.override) return [];
		return getCurrencySetupProblems({ currencies, holderTypes: $holderTypes });
	}

	async function updateSettings() {
		if (saving) return;
		const currencies = store.export();
		errors = getProblems(currencies).map(problem => localizeCurrencySetupProblem(problem, $holderTypes));
		if (errors.length) return;
		saving = true;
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

		<p class="small">
			{localize("ITEM-PILES.Applications.CurrenciesEditor.ExplanationSmallItems")}
		</p>

		<p class="small item-piles-bottom-divider">
			{localize("ITEM-PILES.Applications.CurrenciesEditor.KeptOnExplanation")}
		</p>

		<CurrencyList {store} {holderTypes}/>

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
