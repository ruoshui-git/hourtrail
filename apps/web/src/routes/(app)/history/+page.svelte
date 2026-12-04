<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { ChevronDown, ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { formatMinutes } from '$lib/format';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import {
		EARLIEST_DAY,
		addDays,
		dayOf,
		isValidDay,
		readSetting,
		review,
		openIssueCount,
		toLocalDateTime,
		parseLocalDateTime,
		type Day,
	} from '@hourtrail/core';
	import {
		Banner,
		Button,
		DayPicker,
		DayRibbon,
		EmptyState,
		FilterChip,
		IconButton,
		Sheet,
		TrailList,
	} from '$lib/components';
	import { db, repo } from '$lib/db/app';
	import { live } from '$lib/live.svelte';
	import {
		openNewSession,
		openSessionEditor,
		type EditorRequest,
		type NewSessionPrefill,
		type NewSessionRequest,
	} from '$lib/features/session/editor.svelte';
	import { addSessionPrefill, buildDay, slotAt } from '$lib/features/history/domain';
	import { sessionDays } from '$lib/features/history/days';
	import { searchSessions } from '$lib/features/search/search';
	import { formatClock } from '$lib/components/trail';
	import MatchText from '$lib/features/search/MatchText.svelte';
	import SearchRows from '$lib/features/search/SearchRows.svelte';
	import SessionEditor from '$lib/features/session/SessionEditor.svelte';

	let deviceZone = $state(Intl.DateTimeFormat().resolvedOptions().timeZone);
	function refreshDeviceZone() {
		deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	}
	onMount(() => {
		window.addEventListener('pageshow', refreshDeviceZone);
		document.addEventListener('visibilitychange', refreshDeviceZone);
		return () => {
			window.removeEventListener('pageshow', refreshDeviceZone);
			document.removeEventListener('visibilitychange', refreshDeviceZone);
		};
	});
	const initialNow = Date.now();
	let now = $state(initialNow);
	let timer: ReturnType<typeof setInterval>;
	$effect(() => {
		timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const data = live(
		async () => {
			const [
				sessions,
				items,
				types,
				places,
				setting,
				weekStartSetting,
				outbox,
				conflicts,
				marks,
				longSession,
				notePrompt,
				durationSetting,
			] = await Promise.all([
				db.session.toArray(),
				db.work_item.toArray(),
				db.activity_type.toArray(),
				db.place.toArray(),
				db.setting.get('reporting_tz'),
				db.setting.get('week_start'),
				db.outbox.toArray(),
				db.conflict.toArray(),
				db.review_mark.toArray(),
				db.setting.get('long_session_min'),
				db.setting.get('note_prompt'),
				db.setting.get('duration_format'),
			]);
			const gap = await db.setting.get('long_gap_min');
			return {
				sessions,
				items,
				types,
				places,
				zone: readSetting('reporting_tz', setting?.value) ?? deviceZone,
				weekStartsOn: readSetting('week_start', weekStartSetting?.value),
				gap: readSetting('long_gap_min', gap?.value),
				outbox,
				conflicts,
				marks,
				longSession: readSetting('long_session_min', longSession?.value) ?? 600,
				notePrompt: readSetting('note_prompt', notePrompt?.value) ?? 'work',
				durationFormat: readSetting('duration_format', durationSetting?.value) ?? 'hm',
			};
		},
		{
			sessions: [],
			items: [],
			types: [],
			places: [],
			zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			weekStartsOn: readSetting('week_start', undefined),
			gap: 60,
			outbox: [],
			conflicts: [],
			marks: [],
			longSession: 600,
			notePrompt: 'work' as const,
			durationFormat: 'hm' as const,
		},
	);
	const projects = live(() => db.project.toArray(), []);
	const query = $derived(page.url.searchParams.get('q') ?? '');
	const selectedId = $derived(page.url.searchParams.get('session'));
	let draft = $state.raw<NewSessionRequest | null>(null);
	let editorHeading: HTMLHeadingElement | undefined = $state();
	const editorRequest: EditorRequest | null = $derived(
		draft ?? (selectedId ? { mode: 'edit', sessionId: selectedId } : null),
	);
	const selectedTypes = $derived(page.url.searchParams.getAll('type'));
	let typeChipStates = $state<Record<string, boolean>>({});
	let clearingFilters = false;
	const filterTypes = $derived(
		data.current.types.filter(
			(type) => type.deleted_at === null && typeChipStates[type.id] !== undefined,
		),
	);
	const projectId = $derived(page.url.searchParams.get('project') ?? '');
	const placeId = $derived(page.url.searchParams.get('place') ?? '');
	const from = $derived(page.url.searchParams.get('from') ?? '');
	const to = $derived(page.url.searchParams.get('to') ?? '');
	const filtered = $derived(
		!!(query || selectedTypes.length || projectId || placeId || from || to),
	);
	const searchResult = $derived(
		searchSessions(
			{ ...data.current, projects: projects.current },
			{ query, types: selectedTypes, project: projectId, place: placeId, from, to },
			data.current.zone,
			now,
		),
	);
	$effect(() => {
		if (clearingFilters) return;
		for (const type of data.current.types.filter((entry) => entry.deleted_at === null)) {
			const active = selectedTypes.includes(type.id);
			if (typeChipStates[type.id] === undefined) typeChipStates[type.id] = active;
			else if (typeChipStates[type.id] !== active) void updateFilter('type', type.id, true);
		}
	});
	let desktop = $state(false);
	$effect(() => {
		const media = matchMedia('(min-width: 1024px)');
		const update = () => (desktop = media.matches);
		update();
		media.addEventListener('change', update);
		return () => media.removeEventListener('change', update);
	});
	async function updateFilter(key: string, value: string, multi = false) {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		if (multi) {
			const values = params.getAll(key);
			params.delete(key);
			for (const item of values.filter((entry) => entry !== value)) params.append(key, item);
			if (!values.includes(value)) params.append(key, value);
		} else if (value) params.set(key, value);
		else params.delete(key);
		await goto(resolve(`/history?${params.toString()}`), { keepFocus: true, noScroll: true });
	}
	async function clearFilters() {
		clearingFilters = true;
		for (const type of data.current.types) typeChipStates[type.id] = false;
		await goto(resolve('/history'), { keepFocus: true, noScroll: true });
		clearingFilters = false;
	}
	async function setPreset(preset: string) {
		const currentDay = dayOf(now, data.current.zone);
		const start =
			preset === 'This month'
				? `${currentDay.slice(0, 7)}-01`
				: addDays(currentDay, preset === 'Last 7 days' ? -6 : -29);
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.set('from', `${start}T00:00`);
		params.set('to', toLocalDateTime(now, data.current.zone));
		await goto(resolve(`/history?${params.toString()}`), { keepFocus: true, noScroll: true });
	}
	async function selectSession(id: string) {
		draft = null;
		if (!desktop) {
			openSessionEditor(id);
			return;
		}
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.set('session', id);
		await goto(resolve(`/history?${params.toString()}`), { keepFocus: true, noScroll: true });
	}
	async function clearSelectedSession() {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.delete('session');
		await goto(resolve(`/history?${params.toString()}`), { keepFocus: true, noScroll: true });
	}
	const urlDay = $derived(page.url.searchParams.get('day'));
	const today = $derived(dayOf(now, data.current.zone));
	const selectedDay: Day = $derived(
		urlDay && urlDay >= EARLIEST_DAY && urlDay <= today && isValidDay(urlDay) ? urlDay : today,
	);
	const sessions = $derived(data.current.sessions.filter((session) => session.deleted_at === null));
	let pickerOpen = $state(false);
	let dayTitleButton = $state<HTMLButtonElement>();
	const markedDays = $derived(
		pickerOpen ? sessionDays(data.current.sessions, data.current.zone, now) : undefined,
	);
	const model = $derived.by(() =>
		buildDay(
			selectedDay,
			data.current.zone,
			sessions,
			data.current.items.filter((i) => i.deleted_at === null),
			data.current.types.filter((t) => t.deleted_at === null),
			data.current.places.filter((p) => p.deleted_at === null),
			{
				long_gap_min: typeof data.current.gap === 'number' ? data.current.gap : 60,
				duration_format: data.current.durationFormat,
			},
			now,
		),
	);
	const hasSessions = $derived(model.segments.length > 0);
	const pendingIds = $derived(
		new Set(
			data.current.outbox.flatMap((entry) =>
				entry.mutation.record_id ? [entry.mutation.record_id] : [],
			),
		),
	);
	const rows = $derived(
		model.rows.map((row) =>
			row.kind === 'session' && pendingIds.has(row.id) ? { ...row, pending: true } : row,
		),
	);
	const dayTitle = $derived.by(() => {
		const parsed = parseLocalDateTime(`${selectedDay}T12:00`, data.current.zone);
		return parsed.ok
			? new Intl.DateTimeFormat(undefined, {
					weekday: 'long',
					day: 'numeric',
					month: 'long',
					timeZone: data.current.zone,
				}).format(parsed.instant)
			: selectedDay;
	});
	const isToday = $derived(selectedDay === today);
	const dayOpenIssues = $derived(
		openIssueCount(
			review(selectedDay, {
				sessions: data.current.sessions,
				items: data.current.items,
				types: data.current.types,
				places: data.current.places,
				conflicts: data.current.conflicts,
				marks: data.current.marks,
				settings: {
					long_gap_min: typeof data.current.gap === 'number' ? data.current.gap : 60,
					long_session_min: data.current.longSession,
					note_prompt: data.current.notePrompt,
				},
				tz: data.current.zone,
				now,
				formatTime: (instant) => formatClock(instant, data.current.zone),
			}),
		),
	);
	const shortDuration = (minutes: number) => formatMinutes(minutes, data.current.durationFormat);
	// A desktop Add draft belongs to the day it was opened on (M6R-04).
	$effect(() => {
		void selectedDay;
		draft = null;
	});
	async function selectDay(day: Day) {
		await goto(resolve(day === today ? '/history' : `/history?day=${day}`), { keepFocus: true });
	}
	function openDayPicker() {
		dayTitleButton?.focus({ preventScroll: true });
		pickerOpen = true;
	}
	async function restoreDayTitleFocus() {
		await tick();
		if (!pickerOpen && dayTitleButton?.isConnected) dayTitleButton.focus({ preventScroll: true });
	}
	async function pickDay(day: Day) {
		pickerOpen = false;
		if (day !== selectedDay) await selectDay(day);
		await restoreDayTitleFocus();
	}
	async function openAdd(prefill: NewSessionPrefill, event?: MouseEvent) {
		const invoker = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
		if (!desktop) {
			draft = null;
			openNewSession(prefill, invoker);
			return;
		}
		const request: NewSessionRequest = { mode: 'new', prefill, invoker };
		draft = request;
		if (selectedId) void clearSelectedSession();
		await tick();
		if (draft === request) editorHeading?.focus();
	}
	function addFromHeader(event: MouseEvent) {
		void openAdd(addSessionPrefill(sessions, selectedDay, data.current.zone, Date.now()), event);
	}
	function addGap(gap: { start: number; end: number }, event: MouseEvent) {
		void openAdd({ start_at: gap.start, end_at: gap.end }, event);
	}
	function addAt(at: number) {
		const prefill = slotAt(sessions, selectedDay, data.current.zone, at, Date.now());
		if (prefill) void openAdd(prefill);
	}
	async function closeEditor(request: EditorRequest) {
		if (editorRequest !== request) return;
		if (request.mode === 'edit') {
			await clearSelectedSession();
			return;
		}
		draft = null;
		await tick();
		if (!editorRequest && request.invoker?.isConnected) request.invoker.focus();
	}
	async function useDeviceZone() {
		const existing = await db.setting.get('reporting_tz');
		if (existing) await repo.update('setting', 'reporting_tz', { value: deviceZone });
		else await repo.create('setting', { id: 'reporting_tz', value: deviceZone });
	}
</script>

<svelte:head><title>History · Hourtrail</title></svelte:head>
<section class:two-pane={desktop} class="history">
	{#if desktop}<a class="skip-editor" href="#history-editor">Skip to session editor</a>{/if}
	<div class="left-pane">
		<div class="search-controls">
			<label class="search-label"
				>Search sessions<input
					aria-label="Search sessions"
					type="search"
					value={query}
					oninput={(event) => updateFilter('q', event.currentTarget.value)}
					placeholder="Search work, notes, projects, places"
				/></label
			>
			<div class="filters" aria-label="Session filters">
				<div class="presets" role="group" aria-label="Date range presets">
					{#each ['Last 7 days', 'Last 30 days', 'This month'] as preset (preset)}
						<Button variant="secondary" size="sm" onclick={() => setPreset(preset)}>{preset}</Button
						>
					{/each}
				</div>
				{#each filterTypes as type (type.id)}<FilterChip
						label={type.name}
						bind:selected={typeChipStates[type.id]}
					/>{/each}
				<select
					aria-label="Project"
					value={projectId}
					onchange={(event) => updateFilter('project', event.currentTarget.value)}
					><option value="">All projects</option
					>{#each projects.current.filter((project) => project.deleted_at === null) as project (project.id)}<option
							value={project.id}>{project.name}</option
						>{/each}</select
				>
				<select
					aria-label="Place"
					value={placeId}
					onchange={(event) => updateFilter('place', event.currentTarget.value)}
					><option value="">All places</option
					>{#each data.current.places.filter((place) => place.deleted_at === null) as place (place.id)}<option
							value={place.id}>{place.name}</option
						>{/each}</select
				>
				<label
					>From<input
						aria-label="From"
						type="datetime-local"
						value={from}
						onchange={(event) => updateFilter('from', event.currentTarget.value)}
					/></label
				>
				<label
					>To<input
						aria-label="To"
						type="datetime-local"
						value={to}
						onchange={(event) => updateFilter('to', event.currentTarget.value)}
					/></label
				>
			</div>
		</div>
		{#if filtered}
			<h1 class="results-title">Search results</h1>
			<div class="result-summary">
				{searchResult.sessions.length}
				{searchResult.sessions.length === 1 ? 'session' : 'sessions'}, {formatMinutes(
					searchResult.minutes,
					data.current.durationFormat,
				)}
				<Button variant="quiet" size="sm" onclick={clearFilters}>Clear</Button>
			</div>
			{#if searchResult.sessions.length === 0}
				<p class="empty-results">No sessions found. Change your search or clear the filters.</p>
			{:else if desktop}<div class="results-table">
					<table>
						<thead
							><tr
								><th>Date</th><th>Time</th><th>Work item</th><th>Type</th><th>Place</th><th
									>Duration</th
								><th>Note</th></tr
							></thead
						><tbody
							>{#each searchResult.sessions as session (session.id)}{@const item =
									data.current.items.find(
										(entry) => entry.id === session.work_item_id,
									)}{@const type = data.current.types.find(
									(entry) => entry.id === session.type_id,
								)}{@const place = data.current.places.find(
									(entry) => entry.id === (session.place_id ?? item?.place_id),
								)}<tr
									class:selected={session.id === selectedId}
									tabindex="0"
									onclick={() => selectSession(session.id)}
									onkeydown={(event) => {
										if (event.key === 'Enter' || event.key === ' ') selectSession(session.id);
									}}
									><td
										><button class="result-button" onclick={() => selectSession(session.id)}
											>{new Intl.DateTimeFormat(undefined, {
												dateStyle: 'medium',
												timeZone: data.current.zone,
											}).format(session.start_at)}</button
										></td
									><td
										>{new Intl.DateTimeFormat(undefined, {
											hour: 'numeric',
											minute: '2-digit',
											timeZone: data.current.zone,
										}).format(session.start_at)}</td
									><td><MatchText text={item?.name ?? 'Untitled session'} {query} /></td><td
										>{type?.name ?? 'Work'}</td
									><td
										>{#if place}<MatchText text={place.name} {query} />{/if}</td
									><td
										>{formatMinutes(
											Math.round(((session.end_at ?? now) - session.start_at) / 60000),
											data.current.durationFormat,
										)}</td
									><td><MatchText text={session.note.split('\n')[0] ?? ''} {query} /></td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			{:else}<SearchRows
					sessions={searchResult.sessions}
					items={data.current.items}
					format={data.current.durationFormat}
					types={data.current.types}
					places={data.current.places}
					{query}
					{now}
					onselect={selectSession}
				/>
			{/if}
		{:else}
			<header>
				<nav class="day-nav" aria-label="History day navigation">
					<IconButton
						label="Previous day"
						icon={ChevronLeft}
						disabled={selectedDay === EARLIEST_DAY}
						onclick={() => selectDay(addDays(selectedDay, -1))}
					/>
					<h1>
						<button
							class="day-title"
							type="button"
							aria-label={`${dayTitle}, choose a day`}
							aria-haspopup="dialog"
							bind:this={dayTitleButton}
							onclick={openDayPicker}
						>
							<span>{dayTitle}</span><ChevronDown aria-hidden="true" />
						</button>
					</h1>
					<IconButton
						label="Next day"
						icon={ChevronRight}
						disabled={isToday}
						onclick={() => selectDay(addDays(selectedDay, 1))}
					/>
				</nav>
				<Button variant="secondary" size="sm" onclick={addFromHeader}>Add session</Button>
			</header>
			<Sheet bind:open={pickerOpen} title="Choose a day" onclose={restoreDayTitleFocus}>
				{#if pickerOpen}
					<DayPicker
						selected={selectedDay}
						latest={today}
						weekStartsOn={data.current.weekStartsOn}
						marked={markedDays}
						onselect={pickDay}
					/>
				{/if}
			</Sheet>
			{#if dayOpenIssues > 0}
				<div>
					<Button
						variant="secondary"
						size="sm"
						onclick={() => goto(resolve(`/history/review?day=${selectedDay}`))}
						>Review {dayOpenIssues}</Button
					>
				</div>
			{/if}
			{#if data.current.zone !== deviceZone}
				<div class="zone-banner">
					<Banner message={`Days are shown in ${data.current.zone}.`} /><Button
						variant="quiet"
						size="sm"
						onclick={() => void useDeviceZone()}>Use {deviceZone}</Button
					>
				</div>
			{/if}
			<DayRibbon
				dayStart={model.dayStart}
				dayEnd={model.dayEnd}
				segments={model.segments}
				ticks={model.ticks}
				onselect={selectSession}
				onaddat={hasSessions ? addAt : undefined}
			/>
			<p class="totals">
				{shortDuration(model.totals.work)} work, {shortDuration(model.totals.other)} other
			</p>
			{#if hasSessions}
				<TrailList {rows} onselect={selectSession} onaddgap={addGap} />
			{:else}
				<EmptyState message="No sessions on this day." />
			{/if}
		{/if}
	</div>
	{#if desktop}<aside
			id="history-editor"
			tabindex="-1"
			class="editor-pane"
			aria-label="Session editor"
		>
			{#if editorRequest}
				<div class="editor-heading">
					<h2 tabindex="-1" bind:this={editorHeading}>
						{editorRequest.mode === 'new' ? 'Add session' : 'Edit session'}
					</h2>
					<Button
						variant="quiet"
						size="sm"
						onclick={() => editorRequest && void closeEditor(editorRequest)}>Close</Button
					>
				</div>
				{#key editorRequest}
					<SessionEditor request={editorRequest} onclose={(active) => void closeEditor(active)} />
				{/key}
			{:else}<p>Select a session to see its details.</p>{/if}
		</aside>{/if}
</section>

<style>
	.history {
		position: relative;
		display: grid;

		/* minmax(0, 1fr): never let a wide child widen the page past the gutter. */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--ht-space-4);
	}

	.results-title {
		margin: 0;
		font: var(--ht-type-title);
	}

	.skip-editor {
		position: absolute;
		inset-block-start: 0;
		inset-inline-start: 0;
		transform: translateY(-200%);
		padding: var(--ht-space-2) var(--ht-space-3);
		border-radius: var(--ht-radius-control);
		background: var(--ht-paper);
		color: var(--ht-ink);
	}

	.skip-editor:focus {
		transform: translateY(0);
	}

	.two-pane {
		grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.7fr);
		align-items: start;
	}

	.left-pane {
		min-width: 0;
		display: grid;
		gap: var(--ht-space-4);
	}

	.editor-pane {
		position: sticky;
		top: var(--ht-space-4);
		min-width: 0;
		max-height: calc(100vh - var(--ht-space-8));
		overflow: auto;
		border-inline-start: var(--ht-hairline) solid var(--ht-line);
		padding-inline-start: var(--ht-space-4);
	}

	.editor-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ht-space-2);
	}

	.editor-heading h2 {
		margin: 0;
		font: var(--ht-type-title);
	}

	.search-controls {
		display: grid;
		gap: var(--ht-space-2);
	}

	.search-label,
	.filters label {
		display: grid;
		gap: var(--ht-space-1);
		font: var(--ht-type-label);
		color: var(--ht-ink-2);
	}

	.search-label input,
	.filters select,
	.filters input {
		min-height: var(--ht-control-height);
		border: var(--ht-hairline) solid var(--ht-line-strong);
		border-radius: var(--ht-radius-control);
		padding: var(--ht-space-2) var(--ht-space-3);
		background: var(--ht-surface);
		color: var(--ht-ink);
		font: var(--ht-type-body);
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: var(--ht-space-2);
	}

	.filters > :global(button),
	.presets :global(button) {
		min-height: var(--ht-control-height);
	}

	.result-summary {
		display: flex;
		align-items: center;
		gap: var(--ht-space-2);
		color: var(--ht-ink-2);
		font: var(--ht-type-label);
	}

	.empty-results {
		padding-block: var(--ht-space-5);
		color: var(--ht-ink-2);
	}

	.results-table {
		overflow-x: auto;
	}

	.results-table table {
		width: 100%;
		border-collapse: collapse;
		font: var(--ht-type-label);
	}

	.results-table th,
	.results-table td {
		text-align: start;
		padding: var(--ht-space-2);
		border-bottom: var(--ht-hairline) solid var(--ht-line);
	}

	.results-table th {
		color: var(--ht-ink-2);
	}

	.results-table tr.selected {
		background: var(--ht-sunken);
	}

	.result-button {
		border: 0;
		background: none;
		color: var(--ht-ink);
		text-decoration: underline;
		text-decoration-color: var(--ht-ink);
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ht-space-3);
		flex-wrap: wrap;
	}

	.day-nav {
		display: grid;
		grid-template-columns: var(--ht-target) minmax(0, 1fr) var(--ht-target);
		align-items: center;
		flex: 1 1 calc(7 * var(--ht-target));
		min-width: 0;
	}

	.day-title {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--ht-space-2);
		width: 100%;
		min-height: var(--ht-target);
		padding-inline: var(--ht-space-2);
		border: 0;
		border-radius: var(--ht-radius-control);
		background: transparent;
	}

	.day-title span {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.day-title :global(svg) {
		flex: none;
		width: var(--ht-icon);
		height: var(--ht-icon);
		stroke-width: var(--ht-icon-stroke);
	}

	@media (hover: hover) {
		.day-title:hover {
			background: var(--ht-hover);
		}
	}

	.day-title:active {
		background: var(--ht-pressed);
	}

	.totals {
		margin: 0;
		font: var(--ht-type-label);
		color: var(--ht-ink-2);
	}
</style>
