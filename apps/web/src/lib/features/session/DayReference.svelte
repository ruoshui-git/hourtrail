<script lang="ts">
	import { dayOf, readSetting } from '@hourtrail/core';
	import Blaze from '$lib/components/Blaze.svelte';
	import DayRibbon from '$lib/components/DayRibbon.svelte';
	import { formatClock } from '$lib/components/trail';
	import { db } from '$lib/db/app';
	import { buildDay } from '$lib/features/history/domain';
	import { live } from '$lib/live.svelte';

	let {
		start,
		end,
		running,
		typeId,
		excludeId,
		label,
	}: {
		start: number | null;
		end: number | null;
		running: boolean;
		typeId: string;
		excludeId?: string;
		label: 'New session' | 'This session';
	} = $props();
	const headingId = $props.id();
	const data = live(
		async () => {
			const [sessions, items, types, setting] = await Promise.all([
				db.session.toArray(),
				db.work_item.toArray(),
				db.activity_type.toArray(),
				db.setting.get('reporting_tz'),
			]);
			return { sessions, items, types, zone: readSetting('reporting_tz', setting?.value) };
		},
		{ sessions: [], items: [], types: [], zone: null },
	);
	const zone = $derived(data.current.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
	const type = $derived(data.current.types.find((entry) => entry.id === typeId));
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const model = $derived(
		start === null
			? null
			: buildDay(
					dayOf(start, zone),
					zone,
					data.current.sessions.filter((s) => s.id !== excludeId && s.deleted_at === null),
					data.current.items,
					data.current.types,
					[],
					{},
					now,
				),
	);
	const titleDate = $derived(
		start === null
			? ''
			: new Intl.DateTimeFormat(undefined, {
					weekday: 'short',
					month: 'short',
					day: 'numeric',
					timeZone: zone,
				}).format(start),
	);
	const draftEnd = $derived(running ? now : end);
	const draft = $derived(
		start !== null && draftEnd !== null && draftEnd > start ? { start, end: draftEnd } : null,
	);
	const rows = $derived(model?.rows.filter((row) => row.kind === 'session') ?? []);
	const draftIndex = $derived(
		start === null ? -1 : (model?.segments.findIndex((segment) => segment.start > start) ?? -1),
	);
</script>

{#if model && start !== null}
	{@const startLabel = formatClock(start, zone)}
	{@const endLabel = running
		? 'Running'
		: draft
			? formatClock(Math.min(draft.end, model.dayEnd), zone)
			: null}
	{#snippet draftRow()}
		<li class="draft-row">
			<Blaze color={type?.color ?? 'lake'} size="sm" archived={type?.archived_at != null} />
			<span class="time">{startLabel}{endLabel ? `–${endLabel}` : ''}</span>
			<span class="name">{label}</span>
		</li>
	{/snippet}
	<section aria-labelledby={headingId}>
		<h3 id={headingId}>This day · {titleDate}</h3>
		<DayRibbon
			dayStart={model.dayStart}
			dayEnd={model.dayEnd}
			segments={model.segments}
			ticks={model.ticks}
			{now}
			{draft}
			interactive={false}
		/>
		<ul class="reference-list">
			{#each rows as row, index (row.id)}
				{#if index === draftIndex}{@render draftRow()}{/if}
				<li>
					<Blaze color={row.typeColor} size="sm" />
					<span class="time">{row.startLabel}–{row.endLabel ?? 'Running'}</span>
					<span class="name">{row.name ?? 'Untitled session'}</span>
				</li>
			{/each}
			{#if draftIndex === -1}{@render draftRow()}{/if}
		</ul>
	</section>
{/if}

<style>
	section,
	.reference-list {
		display: grid;
		gap: var(--ht-space-2);
		min-width: 0;
	}

	h3 {
		font: var(--ht-type-body-strong);
	}

	li {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		column-gap: var(--ht-space-2);
		font: var(--ht-type-label);
	}

	.time {
		color: var(--ht-ink-2);
		font-variant-numeric: tabular-nums;
	}

	.name {
		overflow-wrap: anywhere;
	}

	.draft-row .name {
		font-weight: var(--ht-weight-strong);
	}
</style>
