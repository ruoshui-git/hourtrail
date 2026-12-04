<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import {
		EARLIEST_DAY,
		addDays,
		addMonths,
		monthBounds,
		monthGrid,
		monthOf,
		weekStart,
		type Day,
	} from '@hourtrail/core';
	import Button from './Button.svelte';
	import IconButton from './IconButton.svelte';

	let {
		selected,
		latest,
		weekStartsOn,
		marked,
		onselect,
	}: {
		selected: Day;
		latest: Day;
		weekStartsOn: 1 | 2 | 3 | 4 | 5 | 6 | 7;
		marked?: ReadonlySet<Day>;
		onselect: (day: Day) => void;
	} = $props();

	const monthLabelId = $props.id();
	const monthFormat = new Intl.DateTimeFormat(undefined, {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC',
	});
	const dateFormat = new Intl.DateTimeFormat(undefined, {
		dateStyle: 'full',
		timeZone: 'UTC',
	});
	const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' });
	const initialFormat = new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' });

	function utcDate(day: Day): number {
		return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)));
	}

	function clampDay(day: Day): Day {
		if (day < EARLIEST_DAY) return EARLIEST_DAY;
		return day > latest ? latest : day;
	}

	let tabStop = $state(untrack(() => clampDay(selected)));
	const month = $derived(monthOf(tabStop));
	const weeks = $derived(monthGrid(month, weekStartsOn));
	const weekdays = $derived(
		Array.from({ length: 7 }, (_, index) => {
			// January 5, 1970 was a Monday.
			const instant = Date.UTC(1970, 0, 4 + weekStartsOn + index);
			return { name: weekdayFormat.format(instant), initial: initialFormat.format(instant) };
		}),
	);
	let grid: HTMLDivElement;
	let previousWeekStart: typeof weekStartsOn | undefined;

	function focusDay() {
		grid?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
	}
	onMount(focusDay);

	$effect.pre(() => {
		const clamped = clampDay(tabStop);
		const weekChanged = previousWeekStart !== undefined && previousWeekStart !== weekStartsOn;
		previousWeekStart = weekStartsOn;
		if (clamped === tabStop && !weekChanged) return;
		const restoreDayFocus = grid?.contains(document.activeElement);
		tabStop = clamped;
		if (restoreDayFocus) void tick().then(focusDay);
	});

	function stepMonth(day: Day, delta: number): Day {
		const targetMonth = addMonths(monthOf(day), delta);
		const { last } = monthBounds(`${targetMonth}-01`);
		const target = `${targetMonth}-${day.slice(8)}`;
		return target > last ? last : target;
	}

	async function navigateMonth(delta: number, event: MouseEvent) {
		const button = event.currentTarget as HTMLButtonElement;
		button.focus({ preventScroll: true });
		tabStop = clampDay(stepMonth(tabStop, delta));
		await tick();
		if (button.disabled) focusDay();
	}

	async function navigateDay(event: KeyboardEvent, day: Day) {
		let target: Day;
		switch (event.key) {
			case 'ArrowLeft':
				target = addDays(day, -1);
				break;
			case 'ArrowRight':
				target = addDays(day, 1);
				break;
			case 'ArrowUp':
				target = addDays(day, -7);
				break;
			case 'ArrowDown':
				target = addDays(day, 7);
				break;
			case 'Home':
				target = weekStart(day, weekStartsOn);
				break;
			case 'End':
				target = addDays(weekStart(day, weekStartsOn), 6);
				break;
			case 'PageUp':
				target = stepMonth(day, event.shiftKey ? -12 : -1);
				break;
			case 'PageDown':
				target = stepMonth(day, event.shiftKey ? 12 : 1);
				break;
			default:
				return;
		}
		event.preventDefault();
		tabStop = clampDay(target);
		await tick();
		focusDay();
	}
</script>

<div class="picker">
	<div class="month-header">
		<IconButton
			label="Previous month"
			icon={ChevronLeft}
			disabled={month === monthOf(EARLIEST_DAY)}
			onclick={(event) => navigateMonth(-1, event)}
		/>
		<p id={monthLabelId} aria-live="polite">{monthFormat.format(utcDate(`${month}-01`))}</p>
		<IconButton
			label="Next month"
			icon={ChevronRight}
			disabled={month === monthOf(latest)}
			onclick={(event) => navigateMonth(1, event)}
		/>
	</div>
	<div class="month-grid" role="grid" aria-labelledby={monthLabelId} bind:this={grid}>
		<div class="week" role="row">
			{#each weekdays as weekday (weekday.name)}
				<div class="weekday" role="columnheader" aria-label={weekday.name}>
					{weekday.initial}
				</div>
			{/each}
		</div>
		{#each weeks as week (week.find((day) => day !== null))}
			<div class="week" role="row">
				{#each week as day, column (column)}
					<div role="gridcell" aria-selected={day === selected ? true : undefined}>
						{#if day}
							{@const hasSessions = marked?.has(day)}
							<button
								type="button"
								class="day"
								class:selected={day === selected}
								class:today={day === latest}
								aria-label={dateFormat.format(utcDate(day)) + (hasSessions ? ', has sessions' : '')}
								aria-current={day === latest ? 'date' : undefined}
								aria-disabled={day > latest ? true : undefined}
								tabindex={day === tabStop ? 0 : -1}
								onpointerdown={(event) => {
									if (day > latest) event.preventDefault();
								}}
								onclick={() => {
									if (day <= latest) onselect(day);
								}}
								onkeydown={(event) => navigateDay(event, day)}
							>
								{Number(day.slice(8))}
								{#if hasSessions}<span class="mark" aria-hidden="true"></span>{/if}
							</button>
						{/if}
					</div>
				{/each}
			</div>
		{/each}
	</div>
	<Button variant="secondary" onclick={() => onselect(latest)}>Today</Button>
</div>

<style>
	.picker {
		display: grid;
		justify-items: center;
		gap: var(--ht-space-3);
	}

	.month-header {
		display: grid;
		grid-template-columns: var(--ht-target) minmax(0, 1fr) var(--ht-target);
		align-items: center;
		width: 100%;
		text-align: center;
		font: var(--ht-type-body-strong);
	}

	.month-grid {
		width: min(100%, 7 * var(--ht-target));
	}

	@media (width < 360px) {
		/* Reclaim the sheet gutter inside this scroll area so seven day targets fit. */
		:global(.sheet > .body:has(.month-grid)) {
			margin-inline: calc(var(--ht-space-1) - var(--ht-gutter));
		}

		.month-header {
			padding-inline: calc(var(--ht-gutter) - var(--ht-space-1));
		}
	}

	.week {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
	}

	.weekday {
		padding-block-end: var(--ht-space-1);
		text-align: center;
		font: var(--ht-type-caption);
		color: var(--ht-ink-2);
	}

	.day {
		position: relative;
		display: grid;
		place-items: center;
		width: 100%;
		height: var(--ht-target);
		padding: 0;
		border: var(--ht-hairline) solid transparent;
		border-radius: var(--ht-radius-control);
		background: transparent;
		color: var(--ht-ink);
		font: var(--ht-type-body);
		font-variant-numeric: tabular-nums;
		transition:
			background var(--ht-duration-press) var(--ht-ease),
			transform var(--ht-duration-press) var(--ht-ease);
	}

	.mark {
		position: absolute;
		inset-block-end: var(--ht-space-1);
		width: var(--ht-space-3);
		height: calc(var(--ht-space-1) - var(--ht-hairline));
		border-radius: var(--ht-radius-blaze);
		background: var(--ht-ink-2);
	}

	.today {
		border-color: var(--ht-line-strong);
		font-weight: var(--ht-weight-strong);
	}

	.day[aria-disabled='true'] {
		color: var(--ht-ink-3);
		cursor: default;
	}

	.selected {
		background: var(--ht-ink);
		color: var(--ht-paper);
	}

	.selected .mark {
		background: var(--ht-paper);
	}

	@media (hover: hover) {
		.day:not([aria-disabled]):hover {
			background: var(--ht-hover);
		}

		.selected:not([aria-disabled]):hover {
			background: var(--ht-ink-hover);
		}
	}

	.day:not([aria-disabled]):active {
		background: var(--ht-pressed);
		transform: scale(var(--ht-press-scale));
	}

	.selected:not([aria-disabled]):active {
		background: var(--ht-ink-hover);
	}
</style>
