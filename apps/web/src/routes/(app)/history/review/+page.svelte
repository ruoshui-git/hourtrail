<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	onMount(() => {
		const day = page.url.searchParams.get('day');
		// History applies its usual reporting-zone rules to the forwarded day.
		void goto(resolve(day === null ? '/history' : `/history?day=${encodeURIComponent(day)}`), {
			replaceState: true,
		});
	});
</script>
