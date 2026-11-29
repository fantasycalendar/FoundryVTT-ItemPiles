<script>

	import { localize } from '#runtime/util/i18n';
	import * as Helpers from "../../helpers/helpers.js";
	import * as Utilities from "../../helpers/utilities.js";
	import * as PileUtilities from "../../helpers/pile-utilities.js";
	import SETTINGS from "../../constants/settings.js";
	import { SYSTEMS } from "../../systems.js";

	export let store;
	export let data;
	export let editable = true;
	export let refusal = "";

	$: quantityEditable = editable && !data.holder;

	const canPreview = data.id && (Helpers.getSetting(SETTINGS.INSPECT_ITEMS_IN_TRADE) || editable)

	const ownerActor = [store.leftTraderActor, store.rightTraderActor].find(actor => actor?.items.has(data.id));
	const heldMoney = data.currency ? "" : PileUtilities.describeMoneyHeldByItem(
		ownerActor?.items.get(data.id) ?? data.data, ownerActor
	);

	function previewItem() {
		if (!canPreview || !data.id) return;
		const item = store.leftTraderActor.items.get(data.id) ?? store.rightTraderActor.items.get(data.id);
		if (!item) return;
		if (SYSTEMS.DATA?.PREVIEW_ITEM_TRANSFORMER && !SYSTEMS.DATA.PREVIEW_ITEM_TRANSFORMER(item)) return;
		return Utilities.renderReadOnlyItemPreview(item);
	}

	function onKeyDown(e) {
		if (e.keyCode === 13) {
			updateQuantity();
		}
	}

	function updateQuantity() {
		data.quantity = Math.max(0, Math.min(data.maxQuantity, data.newQuantity));
		if (data.quantity === 0) {
			return store.removeEntry(data);
		}
		data.newQuantity = data.quantity;
		data.editing = false;
	}

</script>

<svelte:window on:click={() => {
  if(data.editing && editable) updateQuantity();
}}/>

<div class="item-piles-flexrow item-piles-item-row item-piles-even-color">

	{#if editable}
		<div style="flex: 0 1 auto; margin: 0 6px;">
			<a class="item-piles-clickable-red" on:click={() => { store.removeEntry(data) }}>
				<i class="fas fa-times"></i>
			</a>
		</div>
	{/if}

	<div class="item-piles-img-container">
		<img class="item-piles-img" src="{data.img}"/>
	</div>

	<div class="item-piles-name item-piles-text">
		<div class="item-piles-name-container">
			<p class:item-piles-clickable-link="{canPreview}" on:click={previewItem}>{data.name}</p>
			{#if heldMoney}
				<i class="fas fa-coins item-piles-holds-money" style="margin-left: 0.25rem;"
				   data-tooltip={localize("ITEM-PILES.Dialogs.ItemHoldsMoney.RowHolds", { money: heldMoney })}></i>
			{/if}
		</div>
	</div>

	{#if quantityEditable}
		<div style="flex: 0 1 17px; margin: 0 5px;">
			{#if data.editing}
				<a class="item-piles-clickable-green item-piles-confirm-quantity" on:click="{updateQuantity}">
					<i class="fas fa-check"></i>
				</a>
			{/if}
		</div>
	{/if}

	<div class="item-piles-text-right" class:item-piles-quantity-container={quantityEditable}
	     on:click={(evt) => evt.stopPropagation()}>
		{#if quantityEditable}
			<div class="item-piles-quantity-container">
				{#if data.editing}
					<div class="item-piles-quantity-input-container">
						<input
							class="item-piles-quantity"
							type="number"
							bind:value={data.newQuantity}
							on:keydown={onKeyDown}
						/>
					</div>
				{:else}
            <span class="item-piles-quantity-text"
                  on:click="{ () => { data.editing = true } }">
              {data.quantity}
            </span>
				{/if}
			</div>
		{:else}
			<span class="item-piles-text" style="padding-right:0.5rem;">{data.quantity}</span>
		{/if}
	</div>
</div>

{#if refusal}
	<p class="item-piles-trade-refusal">{refusal}</p>
{/if}

<style lang="scss">

  .item-piles-trade-refusal {
    color: var(--item-piles-danger);
    margin: 0 0.5rem 0.25rem;
    font-size: 0.85em;
  }

</style>
