<script lang="ts">
	import { isInDay, percentOfDay, ribbonSpan, type RibbonSegment } from './trail';

	let {
		dayStart,
		dayEnd,
		segments,
		ticks,
		now,
		onselect,
		draft = null,
		onaddat,
		interactive = true,
	}: {
		dayStart: number;
		dayEnd: number;
		segments: RibbonSegment[];
		ticks: { at: number; label: string }[];
		now?: number;
		onselect?: (id: string) => void;
		draft?: { start: number; end: number } | null;
		onaddat?: (at: number) => void;
		interactive?: boolean;
	} = $props();

	// Without a pinned `now`, the tick and running segments refresh once a minute.
	let clock = $state(Date.now());
	const current = $derived(now ?? clock);
	const canAdd = $derived(interactive && onaddat !== undefined);

	$effect(() => {
		if (now !== undefined) return;
		const id = setInterval(() => (clock = Date.now()), 60_000);
		return () => clearInterval(id);
	});

	const placed = $derived(
		segments.flatMap((segment) => {
			const span = ribbonSpan(segment.start, segment.end, current, dayStart, dayEnd);
			return span ? [{ segment, ...span }] : [];
		}),
	);
	const nowLeft = $derived(
		isInDay(current, dayStart, dayEnd) ? percentOfDay(current, dayStart, dayEnd) : null,
	);
	const draftSpan = $derived(
		draft ? ribbonSpan(draft.start, draft.end, current, dayStart, dayEnd) : null,
	);
	const captions = $derived(
		ticks
			.filter((tick) => isInDay(tick.at, dayStart, dayEnd))
			.map((tick) => {
				const left = percentOfDay(tick.at, dayStart, dayEnd);
				const edge = left <= 0.5 ? 'start' : left >= 99.5 ? 'end' : 'middle';
				return { ...tick, left, edge };
			}),
	);

	function tapTrack(event: MouseEvent & { currentTarget: HTMLDivElement }) {
		if (event.detail === 0) return; // Keyboard and assistive clicks use the segment button.
		const { left, width } = event.currentTarget.getBoundingClientRect();
		if (width <= 0) return;
		const fraction = (event.clientX - left) / width;
		const at = Math.floor(dayStart + fraction * (dayEnd - dayStart));
		const tapNow = now ?? Date.now();
		if (!isInDay(at, dayStart, dayEnd) || at >= tapNow) return;
		const segment = segments.findLast(({ start, end }) => start <= at && at < (end ?? tapNow));
		if (segment) onselect?.(segment.id);
		else onaddat?.(at);
	}
</script>

<div class="ribbon">
	<div
		class="track"
		class:add-at={canAdd}
		role="presentation"
		onclick={canAdd ? tapTrack : undefined}
	>
		{#each placed as { segment, left, width } (segment.id)}
			{#if interactive}
				<button
					type="button"
					class="segment"
					style:--blaze={`var(--ht-blaze-${segment.color})`}
					style:left={`${left}%`}
					style:width={`${width}%`}
					aria-label={segment.label}
					onclick={(event) => {
						if (!canAdd || event.detail === 0) onselect?.(segment.id);
					}}
				></button>
			{:else}
				<span
					class="segment"
					style:--blaze={`var(--ht-blaze-${segment.color})`}
					style:left={`${left}%`}
					style:width={`${width}%`}
					aria-hidden="true"
				></span>
			{/if}
		{/each}
		{#if draftSpan}
			<span
				class="draft"
				style:left={`${draftSpan.left}%`}
				style:width={`${draftSpan.width}%`}
				aria-hidden="true"
			></span>
		{/if}
		{#if nowLeft !== null}
			<span class="now" style:left={`${nowLeft}%`} aria-hidden="true"></span>
		{/if}
	</div>
	<div class="captions" aria-hidden="true">
		{#each captions as caption (caption.at)}
			<span class="caption {caption.edge}" style:left={`${caption.left}%`}>{caption.label}</span>
		{/each}
	</div>
</div>

<style>
	.ribbon {
		display: grid;
		gap: var(--ht-space-2);
		min-width: 0;
	}

	.track {
		--ribbon-inset: 0;

		position: relative;
		isolation: isolate;
		height: var(--ht-ribbon-height);
	}

	.track.add-at {
		--ribbon-inset: calc((var(--ht-target) - var(--ht-ribbon-height)) / 2);

		height: var(--ht-target);
		cursor: pointer;
	}

	.track::before {
		content: '';
		position: absolute;
		inset: var(--ribbon-inset) 0;
		border-radius: var(--ht-radius-blaze);
		background: var(--ht-sunken);
	}

	.segment {
		position: absolute;
		inset-block: var(--ribbon-inset);
		min-width: 0;
		padding: 0;
		border: 0;
		background: var(--blaze);
	}

	/* Keep a touch target around a thin segment without changing its drawn size. */
	button.segment::after {
		content: '';
		position: absolute;
		inset-block: calc((var(--ht-target) - var(--ht-ribbon-height)) / -2);
		inset-inline: calc(var(--ht-space-1) * -1);
	}

	.add-at .segment::after {
		inset-inline: 0;
	}

	.segment:focus-visible {
		z-index: var(--ht-z-nav);
	}

	.now {
		position: absolute;
		inset-block: calc(var(--ribbon-inset) - var(--ht-space-1));
		width: var(--ht-now-tick);
		margin-inline-start: calc(var(--ht-now-tick) / -2);
		background: var(--ht-ink);
		pointer-events: none;
	}

	.draft {
		position: absolute;
		z-index: var(--ht-z-nav);
		inset-block: var(--ribbon-inset);
		border-radius: var(--ht-radius-blaze);
		outline: var(--ht-focus-width) solid var(--ht-ink);
		outline-offset: calc(var(--ht-focus-width) * -1);
		pointer-events: none;
	}

	.captions {
		position: relative;
		height: var(--ht-space-5);
		font: var(--ht-type-caption);
		color: var(--ht-ink-2);
	}

	.caption {
		position: absolute;
		top: 0;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
		transform: translateX(-50%);
	}

	.caption.start {
		transform: none;
	}

	.caption.end {
		transform: translateX(-100%);
	}
</style>
