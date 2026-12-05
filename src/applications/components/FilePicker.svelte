<script>
	import { localize } from "#runtime/util/i18n";

	export let value;
	export let type;
	export let placeholder = "";
	export let showImage = false;
	export let showInput = true;

	let filePicker = false;

	function handleClick(ev) {
		if (ev.ctrlKey) {
			value = "";
			return;
		}
		if (!filePicker) {
			const FilePickerImpl = foundry.applications.apps.FilePicker.implementation;
			filePicker = new FilePickerImpl({
				type: type,
				current: value,
				callback: path => {
					value = path;
					filePicker = false;
				}
			});
		}

		filePicker.render(true, { focus: true });
	}

</script>

<div>
	{#if showImage}
		<div class="item-piles-img-container">
			<img class="item-piles-img" src={value}/>
		</div>
	{/if}
	{#if showInput}
		<input type="text" placeholder="{placeholder}" bind:value="{value}"/>
	{/if}
	<button class="item-piles-icon-button" on:click={handleClick} type="button" title="{localize('ITEM-PILES.Hints.CtrlClear')}"><i
		class="fas fa-file-import"></i></button>
</div>

<style lang="scss">

  div {
    width: 100%;
    display: inline-flex;
    flex-direction: row;
    align-items: center;

    button {
      padding: 0.25rem 0.25rem;
      line-height: 1rem !important;
      flex: 0;
    }
  }

</style>
