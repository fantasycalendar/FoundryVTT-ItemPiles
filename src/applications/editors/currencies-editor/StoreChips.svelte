<script context="module">
	import { writable } from "svelte/store";

	// One chip popover or add menu is open at a time, across every row.
	const openPanel = writable(null);
</script>

<script>
	import { createEventDispatcher, onDestroy, tick } from "svelte";
	import { localize } from "#runtime/util/i18n";

	export let item;
	export let holderChoices = [];

	const dispatch = createEventDispatcher();
	const L = (key) => localize(`ITEM-PILES.Applications.CurrenciesEditor.${key}`);
	const DRAG_TYPE = "application/x-item-piles-store";

	const owner = {};
	let chipElements = [];
	let addElement;
	let menuElement;
	let popoverElement;

	$: open = $openPanel?.owner === owner && $openPanel.index !== undefined ? $openPanel.index : null;
	$: menuOpen = $openPanel?.owner === owner && $openPanel.menu === true;

	onDestroy(() => {
		if ($openPanel?.owner === owner) openPanel.set(null);
	});

	function setOpen(index) {
		openPanel.set(index === null ? null : { owner, index });
	}

	function setMenuOpen(value) {
		openPanel.set(value ? { owner, menu: true } : null);
	}

	function closeOnClickElsewhere(event) {
		if (open === null && !menuOpen) return;
		const inside = open !== null
			? [chipElements[open], popoverElement]
			: [addElement, menuElement];
		if (inside.some(element => element?.contains(event.target))) return;
		openPanel.set(null);
	}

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
		setOpen(open === index ? null : index);
	}

	function closeOnEscape(event) {
		if (event.key !== "Escape" || (open === null && !menuOpen)) return;
		event.preventDefault();
		event.stopPropagation();
		openPanel.set(null);
	}

	function onKey(event, action) {
		closeOnEscape(event);
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		action();
	}

	function add(value) {
		item.stores = [...item.stores, value === "actor" ? { on: "actor" } : { on: "holder", holder: value, path: item.data.path ?? "" }];
		setOpen(value === "actor" ? null : item.stores.length - 1);
	}

	function move(from, to) {
		if (from === to || !item.stores[from] || !item.stores[to]) return;
		const [moved] = item.stores.splice(from, 1);
		item.stores.splice(to, 0, moved);
		item.stores = item.stores;
		if (open === from) setOpen(to);
	}

	async function moveByKey(event, index) {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (!step) return;
		event.preventDefault();
		const to = index + step;
		if (!item.stores[to]) return;
		move(index, to);
		await tick();
		chipElements[to]?.querySelector("[data-action=drag-store]")?.focus();
	}

	function remove(index) {
		const [removed] = item.stores.splice(index, 1);
		// Kept off the actor, the currency is found by a key; the old data path keeps working as one.
		if (removed.on === "actor" && !item.data.key) item.data.key = item.data.path ?? "";
		item.stores = item.stores;
		setOpen(null);
	}

	function dragStart(event, index) {
		openPanel.set(null);
		event.dataTransfer.effectAllowed = "move";
		event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ row: item.id, index }));
		if (chipElements[index]) event.dataTransfer.setDragImage(chipElements[index], 0, 0);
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

<svelte:window on:click|capture={closeOnClickElsewhere}/>

<div class="item-piles-store-chips">
	{#each item.stores as store, index (index)}
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<span class="item-piles-store-chip" bind:this={chipElements[index]}
		      class:item-piles-store-chip-open={open === index}
		      class:item-piles-store-chip-missing={isMissing(store, holderChoices)}
		      class:item-piles-store-chip-holder={store.on === "holder"}
		      data-store={store.on === "actor" ? "actor" : store.holder}
		      on:click={() => store.on === "holder" && toggle(index)}
		      on:dragenter|preventDefault|stopPropagation
		      on:dragleave|stopPropagation
		      on:dragover|preventDefault|stopPropagation
		      on:drop|preventDefault|stopPropagation={(event) => drop(event, index)}>
			<span class="item-piles-store-handle" role="button" tabindex="0" draggable="true" data-action="drag-store"
			      aria-label={L("Reorder")} data-tooltip={L("Reorder")}
			      on:click|stopPropagation
			      on:keydown={(event) => moveByKey(event, index)}
			      on:dragstart={(event) => dragStart(event, index)}
			      on:dragend={dragEnd}>
				<i class="fas fa-bars"></i>
			</span>
			{#if store.on === "holder"}
				<span class="item-piles-store-chip-name" role="button" tabindex="0" aria-expanded={open === index}
				      on:keydown={(event) => onKey(event, () => toggle(index))}>
					{label(store, holderChoices)}
				</span>
			{:else}
				<span class="item-piles-store-chip-name">{label(store, holderChoices)}</span>
			{/if}
			{#if item.stores.length > 1}
				<button type="button" class="item-piles-store-remove item-piles-icon-button" data-action="remove-store"
				        aria-label={L("RemoveStore")} data-tooltip={L("RemoveStore")}
				        on:click|stopPropagation={() => remove(index)}>
					<i class="fas fa-times"></i>
				</button>
			{/if}
		</span>
	{/each}
	{#if options.length}
		<span class="item-piles-store-chip item-piles-store-add" role="button" tabindex="0" data-action="add-store"
		      bind:this={addElement}
		      aria-expanded={menuOpen}
		      data-tooltip={L("AddStore")}
		      on:click={() => setMenuOpen(!menuOpen)}
		      on:keydown={(event) => onKey(event, () => setMenuOpen(!menuOpen))}>
			<i class="fas fa-plus"></i>
		</span>
	{/if}
</div>

{#if menuOpen}
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="item-piles-store-menu" bind:this={menuElement} on:keydown={closeOnEscape}>
		{#each options as option (option.value)}
			<button type="button" data-store-option={option.value} on:click={() => add(option.value)}>{option.label}</button>
		{/each}
	</div>
{/if}

{#if open !== null && item.stores[open]?.on === "holder"}
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="item-piles-store-popover" bind:this={popoverElement} on:keydown={closeOnEscape}>
		<input type="text" name="storePath" bind:value={item.stores[open].path} placeholder={L("ItemPath")}
		       data-tooltip={L("ItemPathHint")}/>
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
    gap: 0.25rem;
    white-space: nowrap;

    :focus-visible {
      outline: 1px solid var(--item-piles-divider-strong);
    }
  }

  .item-piles-store-handle {
    cursor: grab;
    opacity: 0.6;

    &:hover {
      opacity: 1;
    }

    i {
      margin: 0;
      font-size: 0.8em;
    }
  }

  .item-piles-store-remove {
    --item-piles-icon-button-size: auto;
    --item-piles-icon-button-icon-size: 0.8em;
    flex: 0 0 auto;
    width: auto;
    height: auto;
    min-height: 0;
    margin: 0 -0.1rem 0 0.1rem;
    padding: 0 0.1rem;
    border: none;
    background: none;
    line-height: 1;
    opacity: 0.6;
    cursor: pointer;

    &:hover {
      opacity: 1;
      color: var(--item-piles-danger);
    }

    i {
      margin: 0;
      font-size: 0.8em;
    }
  }

  .item-piles-store-chip-holder {
    cursor: pointer;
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

    &:focus-visible {
      outline: 1px solid var(--item-piles-divider-strong);
    }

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
