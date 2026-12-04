<script lang="ts">
	import { Button, DayPicker, Sheet } from '$lib/components';
	import type { Day } from '@hourtrail/core';

	let open = $state(false);
	let selected = $state<Day>('2026-12-02');
	const latest: Day = '2026-12-03';
	const marked = new Set<Day>(['2026-12-01', '2026-12-02', '2026-12-03']);
</script>

<section>
	<h2>Day picker</h2>
	<div class="examples">
		<Button variant="secondary" onclick={() => (open = true)}>Choose a day</Button>
	</div>
	<Sheet bind:open title="Choose a day">
		{#if open}
			<DayPicker
				{selected}
				{latest}
				{marked}
				weekStartsOn={1}
				onselect={(day) => {
					selected = day;
					open = false;
				}}
			/>
		{/if}
	</Sheet>
</section>
