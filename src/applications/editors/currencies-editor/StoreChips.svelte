<script>
	import { createEventDispatcher } from "svelte";
	import { localize } from "#runtime/util/i18n";

	export let item;
	export let holderChoices = [];

	const dispatch = createEventDispatcher();
	const L = (key) => localize(`ITEM-PILES.Applications.CurrenciesEditor.${key}`);
	const DRAG_TYPE = "application/x-item-piles-store";

	let open = null;
	let menuOpen = false;

	$: options = [
		...(item.stores.some(store => store.on === "actor") ? [] : [{ value: "actor", label: L("Actor") }]),
		...holderChoices
			.filter(choice => !item.stores.some(store => store.on === "holder" && store.holder === choice.id))
			.map(choice => ({ value: choice.id, label: choice.name }))
	];

	function label(store, holderChoices) {
		if (store.on === "actor") return L("Actor");
		return holderChoices.find(choice => choice.id === store.holder)?.name ?? store.holder;
	}

	function isMissing(store, holderChoices) {
		return store.on === "holder" && !holderChoices.some(choice => choice.id === store.holder);
	}

	function toggle(index) {
		menuOpen = false;
		open = open === index ? null : index;
	}

	function closeOnEscape(event) {
		if (event.key !== "Escape" || (open === null && !menuOpen)) return;
		event.preventDefault();
		event.stopPropagation();
		open = null;
		menuOpen = false;
	}

	function onKey(event, action) {
		closeOnEscape(event);
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		action();
	}

	function add(value) {
		menuOpen = false;
		item.stores = [...item.stores, value === "actor" ? { on: "actor" } : { on: "holder", holder: value, path: "" }];
		open = value === "actor" ? null : item.stores.length - 1;
	}

	function move(from, to) {
		if (from === to || !item.stores[from] || !item.stores[to]) return;
		const [moved] = item.stores.splice(from, 1);
		item.stores.splice(to, 0, moved);
		item.stores = item.stores;
		if (open === from) open = to;
	}

	function remove(index) {
		const [removed] = item.stores.splice(index, 1);
		// Kept off the actor, the currency is found by a key; the old data path keeps working as one.
		if (removed.on === "actor" && !item.data.key) item.data.key = item.data.path ?? "";
		item.stores = item.stores;
		open = null;
	}

	function dragStart(event, index) {
		open = null;
		menuOpen = false;
		event.dataTransfer.effectAllowed = "move";
		event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ row: item.id, index }));
		dispatch("dragging", true);
	}

	function dragEnd() {
		dispatch("dragging", false);
	}

	function drop(event, index) {
		dragEnd();
		if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
		const dragged = JSON.parse(event.dataTransfer.getData(DRAG_TYPE));
		if (dragged.row !== item.id) return;
		move(dragged.index, index);
	}
</script>

<div class="item-piles-store-chips">
	{#each item.stores as store, index (index)}
		<span class="item-piles-store-chip" role="button" tabindex="0" draggable="true"
		      aria-expanded={open === index}
		      class:item-piles-store-chip-open={open === index}
		      class:item-piles-store-chip-missing={isMissing(store, holderChoices)}
		      data-store={store.on === "actor" ? "actor" : store.holder}
		      on:click={() => toggle(index)}
		      on:keydown={(event) => onKey(event, () => toggle(index))}
		      on:dragstart={(event) => dragStart(event, index)}
		      on:dragend={dragEnd}
		      on:dragenter|preventDefault|stopPropagation
		      on:dragleave|stopPropagation
		      on:dragover|preventDefault|stopPropagation
		      on:drop|preventDefault|stopPropagation={(event) => drop(event, index)}>
			{label(store, holderChoices)}
		</span>
	{/each}
	{#if options.length}
		<span class="item-piles-store-chip item-piles-store-add" role="button" tabindex="0" data-action="add-store"
		      aria-expanded={menuOpen}
		      data-tooltip={L("AddStore")}
		      on:click={() => { open = null; menuOpen = !menuOpen; }}
		      on:keydown={(event) => onKey(event, () => { open = null; menuOpen = !menuOpen; })}>
			<i class="fas fa-plus"></i>
		</span>
	{/if}
</div>

{#if menuOpen}
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="item-piles-store-menu" on:keydown={closeOnEscape}>
		{#each options as option (option.value)}
			<button type="button" data-store-option={option.value} on:click={() => add(option.value)}>{option.label}</button>
		{/each}
	</div>
{/if}

{#if open !== null && item.stores[open]}
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="item-piles-store-popover" on:keydown={closeOnEscape}>
		{#if item.stores[open].on === "holder"}
			<input type="text" name="storePath" bind:value={item.stores[open].path} placeholder={L("ItemPath")}/>
		{/if}
		<button type="button" data-action="move-earlier" disabled={open === 0} on:click={() => move(open, open - 1)}>
			<i class="fas fa-arrow-left"></i> {L("MoveEarlier")}
		</button>
		<button type="button" data-action="move-later" disabled={open === item.stores.length - 1} on:click={() => move(open, open + 1)}>
			<i class="fas fa-arrow-right"></i> {L("MoveLater")}
		</button>
		<button type="button" data-action="remove-store" disabled={item.stores.length === 1} on:click={() => remove(open)}>
			<i class="fas fa-times"></i> {L("RemoveStore")}
		</button>
	</div>
{/if}

<style lang="scss">
  .item-piles-store-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    width: 100%;
  }

  .item-piles-store-chip {
    display: inline-flex;
    align-items: center;
    height: 24px;
    padding: 0 0.5rem;
    border-radius: 12px;
    border: 1px solid var(--item-piles-divider);
    white-space: nowrap;
    cursor: grab;

    &:focus-visible {
      outline: 1px solid var(--item-piles-divider-strong);
    }
  }

  .item-piles-store-chip-open {
    border-color: var(--item-piles-divider-strong);
  }

  .item-piles-store-chip-missing {
    color: var(--item-piles-danger);
  }

  .item-piles-store-add {
    cursor: pointer;
    padding: 0 0.4rem;

    i {
      margin: 0;
    }
  }

  .item-piles-store-menu, .item-piles-store-popover {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: 0.25rem;
    width: 100%;
    margin-top: 0.25rem;
    padding: 0.25rem;
    border: 1px solid var(--item-piles-divider);
    border-radius: 5px;

    button {
      flex: 0 0 auto;
      width: auto;
      height: 24px;
      line-height: 22px;
      margin: 0;
    }

    input[type=text] {
      flex: 1 1 100%;
    }
  }
</style>
