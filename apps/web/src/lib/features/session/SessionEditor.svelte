<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatMinutes } from '$lib/format';
	import {
		NEW_WORK_ITEM_TYPE_ID,
		readSetting,
		newId,
		planMerge,
		planSplit,
		sessionMinutes,
		sessionProblems,
		type RecordOf,
		parseLocalDateTime,
		toLocalDateTime,
	} from '@hourtrail/core';
	import {
		openSessionEditor,
		resolveEditorTime,
		validateEditorTimes,
		type EditorRequest,
	} from './editor.svelte';
	import { db, repo } from '$lib/db/app';
	import type { UndoToken } from '$lib/db/repo';
	import { live } from '$lib/live.svelte';
	import Field from '$lib/components/Field.svelte';
	import TextInput from '$lib/components/TextInput.svelte';
	import TextArea from '$lib/components/TextArea.svelte';
	import Button from '$lib/components/Button.svelte';
	import Banner from '$lib/components/Banner.svelte';
	import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
	import { showToast } from '$lib/components/toasts.svelte';
	import { sessionTimePatch, sessionWarnings } from './validate';
	import { placeLabel } from '@hourtrail/core';
	import { deleteSessionCoordinates } from '$lib/features/location/capture';
	import Sheet from '$lib/components/Sheet.svelte';
	import { applySessionPlan, findAdjacentCompatibleSession } from './tools';
	import DayReference from './DayReference.svelte';
	import { conflictWording, problemLabel, problemMessages } from './problems';

	let {
		request,
		onclose,
	}: { request: EditorRequest; onclose: (request: EditorRequest) => void | Promise<void> } =
		$props();
	const sessionId = $derived(request.mode === 'edit' ? request.sessionId : null);
	const sessions = live(() => db.session.toArray(), []);
	const items = live(() => db.work_item.toArray(), []);
	const types = live(() => db.activity_type.toArray(), []);
	const places = live(() => db.place.toArray(), []);
	const fixes = live(() => db.local_fix.toArray(), []);
	const conflicts = live(() => (sessionId === null ? [] : db.conflict.toArray()), []);
	const longSessionSetting = live(
		() => (sessionId === null ? undefined : db.setting.get('long_session_min')),
		undefined,
	);
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const durationSetting = live(() => db.setting.get('duration_format'), undefined);
	const durationFormat = $derived(
		readSetting('duration_format', durationSetting.current?.value) ?? 'hm',
	);
	const durationLabel = (minutes: number) => formatMinutes(minutes, durationFormat);
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const session = $derived(
		sessionId
			? sessions.current.find((s) => s.id === sessionId && s.deleted_at === null)
			: undefined,
	);
	const problems = $derived.by(() => {
		if (sessionId === null) return [];
		const problems =
			sessionProblems({
				sessions: sessions.current,
				conflicts: conflicts.current,
				long_session_min: readSetting('long_session_min', longSessionSetting.current?.value) ?? 600,
				now,
			}).get(sessionId) ?? [];
		return problems.filter(
			(problem) =>
				problem.kind !== 'overlap' &&
				(problem.kind !== 'suspect-time' || problem.reasons.includes('clock')),
		);
	});
	const conflictById = $derived(
		new Map(conflicts.current.map((conflict) => [conflict.id, conflict])),
	);
	const placeProblem = $derived(problems.some((problem) => problem.kind === 'place'));
	let editor: HTMLDivElement | undefined = $state();
	const noteId = $props.id();
	let activeId = $state<string | null>(null);
	let itemId = $state<string | null>(null);
	let typeId = $state(NEW_WORK_ITEM_TYPE_ID);
	let startValue = $state('');
	let endValue = $state('');
	let loadedStart: number | undefined = $state();
	let loadedEnd: number | undefined = $state();
	let startEdited = $state(false);
	let endEdited = $state(false);
	let note = $state('');
	let loadedNote = $state('');
	let itemSearch = $state('');
	let saved = $state(false);
	let coordinatesRemovedMessage = $state(false);
	let saveError = $state('');
	let confirmDelete = $state(false);
	let splitOpen = $state(false);
	let splitValue = $state('');
	let mergeOpen = $state(false);
	let busy = $state(false);
	let saveTimer: ReturnType<typeof setTimeout>;

	$effect(() => {
		if (request.mode === 'edit' && session && activeId !== session.id) {
			activeId = session.id;
			itemId = session.work_item_id;
			typeId = session.type_id;
			reloadField('start_at', session);
			reloadField('end_at', session);
			reloadField('note', session);
			if (request.focus === 'note') void tick().then(() => focusField('note'));
		} else if (request.mode === 'new' && activeId !== 'new') {
			activeId = 'new';
			itemId = request.prefill.work_item_id ?? null;
			typeId = items.current.find((item) => item.id === itemId)?.type_id ?? NEW_WORK_ITEM_TYPE_ID;
			startValue =
				request.prefill.start_at === undefined
					? ''
					: toLocalDateTime(request.prefill.start_at, zone);
			endValue =
				request.prefill.end_at == null ? '' : toLocalDateTime(request.prefill.end_at, zone);
			note = '';
		}
	});

	const visibleItems = $derived(
		items.current.filter(
			(item) =>
				item.deleted_at === null &&
				(item.id === itemId ||
					(item.archived_at === null &&
						item.name.toLocaleLowerCase().includes(itemSearch.toLocaleLowerCase()))),
		),
	);
	const visibleTypes = $derived(
		types.current
			.filter(
				(type) => type.deleted_at === null && (type.archived_at === null || type.id === typeId),
			)
			.sort((a, b) => a.sort_key - b.sort_key),
	);
	const allowRunning = $derived(
		request.mode === 'edit' && session !== undefined && session.end_at === null,
	);
	const exactStart = $derived(
		request.mode === 'new'
			? startEdited
				? undefined
				: request.prefill.start_at
			: !startEdited
				? loadedStart
				: session && startValue === toLocalDateTime(session.start_at, zone)
					? session.start_at
					: undefined,
	);
	const exactEnd = $derived(
		request.mode === 'new'
			? endEdited
				? undefined
				: (request.prefill.end_at ?? undefined)
			: !endEdited
				? loadedEnd
				: session?.end_at != null && endValue === toLocalDateTime(session.end_at, zone)
					? session.end_at
					: undefined,
	);
	const startTime = $derived(resolveEditorTime(startValue, zone, exactStart));
	const endTime = $derived(resolveEditorTime(endValue, zone, exactEnd));
	const timeCheck = $derived(
		startValue || startEdited ? validateEditorTimes(startTime, endTime, zone, allowRunning) : null,
	);
	const timeError = $derived(
		(request.mode === 'edit' || startEdited || endEdited) && timeCheck && !timeCheck.ok
			? timeCheck
			: null,
	);
	const warningList = $derived(
		(request.mode === 'edit' || startEdited || endEdited) && startTime.parsed.ok
			? sessionWarnings(
					startTime.parsed.instant,
					timeCheck?.ok ? timeCheck.end : startTime.parsed.instant,
					sessions.current,
					items.current,
					sessionId,
					now,
				)
			: [],
	);
	const duration = $derived(
		timeCheck?.ok ? sessionMinutes(timeCheck.start, timeCheck.end ?? now) : null,
	);
	const sessionFix = $derived(
		session ? fixes.current.find((fix) => fix.session_id === session.id) : undefined,
	);
	const assignedPlace = $derived(
		session?.place_id
			? places.current.find((place) => place.id === session.place_id && place.deleted_at === null)
			: undefined,
	);
	const adjacentSession = $derived(
		session ? findAdjacentCompatibleSession(sessions.current, session) : null,
	);
	const splitAt = $derived(parseLocalDateTime(splitValue, zone));
	const splitPlan = $derived(
		session && splitAt.ok ? planSplit(session, splitAt.instant, newId) : null,
	);
	const mergeResult = $derived(
		session && adjacentSession ? planMerge(session, adjacentSession) : null,
	);
	const mergeLabel = $derived(
		adjacentSession
			? `Merge with the ${formatClock(adjacentSession.start_at, zone)}–${formatClock(adjacentSession.end_at!, zone)} session`
			: '',
	);
	const mergeMessage = $derived(
		mergeResult?.ok && session && adjacentSession
			? `The merged session will run ${formatClock(Math.min(session.start_at, adjacentSession.start_at), zone)}–${formatClock(Math.max(session.end_at!, adjacentSession.end_at!), zone)}${mergeResult.gapMs > 0 ? `, including ${durationLabel(Math.ceil(mergeResult.gapMs / 60_000))} not recorded` : ''}.`
			: '',
	);
	function formatClock(timestamp: number, timeZone: string) {
		return new Intl.DateTimeFormat('en-US', {
			timeZone,
			hour: 'numeric',
			minute: '2-digit',
		}).format(timestamp);
	}
	function beginSplit() {
		if (!session || session.end_at === null) return;
		const midpoint = Math.floor((session.start_at + session.end_at) / 2 / 60_000) * 60_000;
		splitValue = toLocalDateTime(midpoint, zone);
		splitOpen = true;
	}
	async function confirmSplit() {
		if (!session || !splitAt.ok) return;
		const result = planSplit(session, splitAt.instant, newId);
		if (!result.ok) return;
		const undo = await applySessionPlan(repo, 'Split session', result.plan);
		splitOpen = false;
		showToast({ message: 'Session split', undo: () => repo.undo(undo) });
	}
	async function confirmMerge() {
		if (!session || !adjacentSession || !mergeResult?.ok) return;
		const keptId = mergeResult.plan.update[0]?.id;
		const undo = await applySessionPlan(repo, 'Merge sessions', mergeResult.plan);
		mergeOpen = false;
		if (keptId && keptId !== session.id) openSessionEditor(keptId);
		showToast({ message: 'Sessions merged', undo: () => repo.undo(undo) });
	}

	function flashSaved() {
		saved = true;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => (saved = false), 1800);
	}
	function ambiguousHint(field: 'start' | 'end') {
		const value = field === 'start' ? startValue : endValue;
		const [hourText, minute] = value.slice(11).split(':');
		const hour = Number(hourText);
		const suffix = hour >= 12 ? 'PM' : 'AM';
		const displayHour = hour % 12 || 12;
		return `Clocks went back at this time; using the first ${displayHour}:${minute} ${suffix}.`;
	}
	async function saveField(field: 'item' | 'type' | 'start' | 'end' | 'note') {
		if (request.mode !== 'edit' || !session || busy) return;
		if ((field === 'start' && !startEdited) || (field === 'end' && !endEdited)) return;
		const savedStart = startValue;
		const savedEnd = endValue;
		const savedNote = note;
		let changes: Record<string, unknown> = {};
		if (field === 'item') changes = { work_item_id: itemId };
		if (field === 'type') changes = { type_id: typeId };
		if (field === 'note') {
			if (note === loadedNote) return;
			changes = { note };
		}
		if (field === 'start' || field === 'end') {
			if (!timeCheck?.ok) return;
			const times = sessionTimePatch(session, savedStart, savedEnd, timeCheck, zone);
			if (!startEdited) delete times.start_at;
			if (!endEdited) {
				delete times.end_at;
				delete times.end_tz;
			}
			changes = times;
		}
		try {
			if (!Object.keys(changes).length) return;
			const committed = await repo.update('session', session.id, changes);
			saveError = '';
			if (!committed) return;
			if ('start_at' in changes && startValue === savedStart) reloadField('start_at', committed);
			if ('end_at' in changes && endValue === savedEnd) reloadField('end_at', committed);
			if ('note' in changes && note === savedNote) loadedNote = committed.note;
			flashSaved();
		} catch {
			saveError = 'Could not save this change. It is still here; try again.';
		}
	}
	// A resolution replaces the committed field in the draft. Other fields can still
	// contain edits the user has not saved (such as the other half of a time range).
	function reloadField(field: string, committed: RecordOf<'session'>) {
		switch (field) {
			case 'work_item_id':
				itemId = committed.work_item_id;
				break;
			case 'type_id':
				typeId = committed.type_id;
				break;
			case 'start_at':
				loadedStart = committed.start_at;
				startValue = toLocalDateTime(committed.start_at, zone);
				startEdited = false;
				break;
			case 'end_at':
				loadedEnd = committed.end_at ?? undefined;
				endValue = loadedEnd === undefined ? '' : toLocalDateTime(loadedEnd, zone);
				endEdited = false;
				break;
			case 'note':
				loadedNote = note = committed.note;
				break;
		}
	}
	function focusHeading(heading: HTMLElement | null | undefined) {
		if (!heading) return;
		heading.tabIndex = -1;
		heading.focus();
	}
	function editorContainer() {
		return editor?.closest<HTMLElement>('[role="dialog"], aside');
	}
	const editorHeadingSelector = 'h2, [role="heading"][aria-level="2"]';
	function focusField(field: string) {
		if (!editor?.isConnected) return;
		const control = editor.querySelector<HTMLElement>(
			field === 'note' ? 'textarea' : `[data-editor-field="${CSS.escape(field)}"]`,
		);
		if (control) control.focus();
		else focusHeading(editorContainer()?.querySelector(editorHeadingSelector));
	}
	async function resolveOnHome() {
		await onclose(request);
		await goto(resolve('/'));
	}
	async function refreshAfterProblem(
		active: EditorRequest,
		id: string,
		field: string,
		container: HTMLElement | null | undefined,
	) {
		const committed = await db.session.get(id);
		if (!committed) return;
		if (committed.deleted_at !== null && container?.isConnected) {
			const pane = container.matches('aside') ? container : null;
			focusHeading(container.querySelector(editorHeadingSelector));
			await onclose(active);
			await tick();
			focusHeading(pane ?? document.querySelector('main h1'));
		} else if (committed.deleted_at === null && editor?.isConnected) {
			reloadField(field, committed);
			await tick();
			focusField(field);
		}
	}
	async function runProblemAction(
		field: string,
		message: string,
		write: () => Promise<UndoToken | null>,
	) {
		if (!session || busy) return;
		const id = session.id;
		const active = request;
		const container = editorContainer();
		busy = true;
		// Focus date inputs while this is still the user's click on iPhone.
		focusField(field);
		try {
			const undo = await write();
			if (!undo) return;
			saveError = '';
			await refreshAfterProblem(active, id, field, container);
			showToast({
				message,
				undo: async () => {
					busy = true;
					focusField(field);
					try {
						await repo.undo(undo);
						await refreshAfterProblem(active, id, field, editorContainer());
					} finally {
						busy = false;
					}
				},
			});
		} catch {
			saveError = 'Could not resolve this problem. Try again.';
		} finally {
			busy = false;
		}
	}
	function resolveConflict(conflict: RecordOf<'conflict'>, useOther: boolean) {
		const message = !useOther
			? 'Kept the current value.'
			: conflict.field === 'deleted_at'
				? 'Session deleted.'
				: 'Used the other value.';
		return runProblemAction(conflict.field, message, () =>
			repo.resolveConflict(conflict.id, useOther),
		);
	}
	function clearClockFlag() {
		if (!session) return;
		const flags = { ...session.flags };
		delete flags.clock_suspect;
		const id = session.id;
		return runProblemAction('flags', 'Times confirmed.', () =>
			repo.editMany('Confirm times', [{ entity: 'session', id, changes: { flags } }]),
		);
	}
	async function assignPlace(value: string) {
		if (!session) return;
		const id = session.id;
		const changes = {
			place_id: value || null,
			place_state: value ? ('set' as const) : ('dismissed' as const),
			place_candidates: [],
		};
		if (placeProblem) {
			await runProblemAction('place_id', value ? 'Place confirmed.' : 'Place left unnamed.', () =>
				repo.editMany('Confirm place', [{ entity: 'session', id, changes }]),
			);
		} else {
			await repo.update('session', id, changes);
			flashSaved();
		}
	}
	async function removeCoordinates() {
		const targetId = request.mode === 'edit' ? request.sessionId : null;
		if (!targetId) return;
		coordinatesRemovedMessage = true;
		try {
			await deleteSessionCoordinates(targetId);
			flashSaved();
		} catch {
			saveError = 'Could not remove these coordinates. Try again.';
		}
	}
	async function createItem() {
		const name = itemSearch.trim();
		if (!name) return;
		const created = await repo.create('work_item', {
			name,
			description: '',
			type_id: NEW_WORK_ITEM_TYPE_ID,
			project_id: null,
			place_id: null,
			pinned_at: null,
			pin_sort: 0,
			archived_at: null,
		});
		itemId = created.id;
		itemSearch = '';
		if (request.mode === 'edit') await saveField('item');
	}
	async function addSession() {
		if (busy || !timeCheck?.ok || !startValue || !endValue) return;
		const activeRequest = request;
		busy = true;
		try {
			const created = await repo.create('session', {
				work_item_id: itemId,
				type_id: typeId,
				start_at: timeCheck.start,
				start_tz: zone,
				end_at: timeCheck.end,
				end_tz: timeCheck.end === null ? null : zone,
				note,
				source: 'manual',
				place_id: null,
				place_state: 'none',
				place_candidates: [],
				flags: {},
				origin_device_id: await repo.deviceId(),
			});
			void created;
			onclose(activeRequest);
		} catch {
			saveError = 'Could not add this session. Your entry is still here; try again.';
		} finally {
			busy = false;
		}
	}
	async function deleteSession() {
		if (!session) return;
		const activeRequest = request;
		const undo = await repo.remove('session', session.id);
		onclose(activeRequest);
		showToast({ message: 'Session deleted', undo: () => repo.undo(undo) });
	}
</script>

{#if request.mode === 'edit' && !session}
	<p>This session is unavailable.</p>
{:else}
	<div class="editor" bind:this={editor}>
		<Field label="Work item">
			{#snippet children(props)}<TextInput
					{...props}
					bind:value={itemSearch}
					placeholder={itemId
						? (items.current.find((item) => item.id === itemId)?.name ?? 'Untitled session')
						: 'Untitled session'}
				/>{/snippet}
		</Field>
		<div class="item-actions">
			<select
				aria-label="Choose work item"
				data-editor-field="work_item_id"
				value={itemId ?? ''}
				onchange={(event) => {
					itemId = event.currentTarget.value || null;
					void saveField('item');
				}}
			>
				<option value="">Untitled session</option>
				{#each visibleItems as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
			</select>
			{#if itemSearch.trim()}<Button variant="secondary" onclick={() => void createItem()}
					>Create “{itemSearch.trim()}”</Button
				>{/if}
		</div>
		<Field label="Activity type">
			{#snippet children(props)}<select
					{...props}
					data-editor-field="type_id"
					bind:value={typeId}
					onchange={() => void saveField('type')}
					>{#each visibleTypes as type (type.id)}<option value={type.id}
							>{type.name}{type.archived_at !== null ? ' (archived)' : ''}</option
						>{/each}</select
				>{/snippet}
		</Field>
		<Field
			label="Start"
			error={timeError?.field === 'start' ? timeError.message : undefined}
			hint={timeCheck?.ok && timeCheck.ambiguousStart ? ambiguousHint('start') : undefined}
		>
			{#snippet children(props)}<input
					id={props.id}
					aria-invalid={props.invalid}
					aria-describedby={props.describedBy}
					type="datetime-local"
					data-editor-field="start_at"
					value={startValue}
					onblur={() => void saveField('start')}
					oninput={(event) => {
						startEdited = true;
						startValue = event.currentTarget.value;
					}}
				/>{/snippet}
		</Field>
		<Field
			label="End"
			error={timeError?.field === 'end' ? timeError.message : undefined}
			hint={timeCheck?.ok && timeCheck.ambiguousEnd
				? ambiguousHint('end')
				: endValue === '' && request.mode === 'edit' && session?.end_at === null
					? 'Still running'
					: undefined}
		>
			{#snippet children(props)}<input
					id={props.id}
					aria-invalid={props.invalid}
					aria-describedby={props.describedBy}
					type="datetime-local"
					data-editor-field="end_at"
					value={endValue}
					onblur={() => void saveField('end')}
					oninput={(event) => {
						endEdited = true;
						endValue = event.currentTarget.value;
					}}
				/>{/snippet}
		</Field>
		<p class="duration">
			Duration: {duration === null ? '—' : durationLabel(duration)}
		</p>
		<DayReference
			start={startTime.parsed.ok ? startTime.parsed.instant : null}
			end={endTime.parsed.ok ? endTime.parsed.instant : null}
			running={allowRunning && !endValue}
			{typeId}
			excludeId={sessionId ?? undefined}
			label={request.mode === 'new' ? 'New session' : 'This session'}
		/>
		<Field label="Note" id={noteId}>
			{#snippet children(props)}<div onfocusout={() => void saveField('note')}>
					<TextArea {...props} bind:value={note} rows={3} placeholder="Add a note" />
				</div>{/snippet}
		</Field>
		{#if request.mode === 'edit' && session}
			{#if session.end_at !== null}
				<div class="tool-actions">
					<Button variant="secondary" onclick={beginSplit}>Split</Button>
					{#if adjacentSession}<Button variant="secondary" onclick={() => (mergeOpen = true)}
							>{mergeLabel}</Button
						>{/if}
				</div>
			{/if}
			<Field label="Place">
				{#snippet children(props)}
					<div class="place-field">
						<p>
							{assignedPlace
								? sessionFix
									? placeLabel(assignedPlace.name, sessionFix.accuracy_m)
									: assignedPlace.name
								: 'No place assigned'}
						</p>
						<select
							{...props}
							value={session.place_id ?? ''}
							aria-label="Choose place"
							data-editor-field="place_id"
							onchange={(event) => void assignPlace(event.currentTarget.value)}
						>
							<option value="">None</option>
							{#each places.current.filter((place) => place.deleted_at === null && (place.archived_at === null || place.id === session.place_id)) as place (place.id)}
								<option value={place.id}>{place.name}</option>
							{/each}
						</select>
						<button
							class="remove-coordinates"
							type="button"
							disabled={!sessionFix}
							onclick={() => void removeCoordinates()}>Remove coordinates</button
						>
						{#if coordinatesRemovedMessage}<p role="status">Coordinates removed</p>{/if}
					</div>
				{/snippet}
			</Field>
		{/if}
		{#if saved}<p class="saved" role="status">Saved</p>{/if}
		{#if saveError}<p class="error" role="alert">{saveError}</p>{/if}
		{#each warningList as warning (warning)}<Banner tone="caution" message={warning} />{/each}
		{#if session}
			{#each problems as problem (problem.kind === 'conflict' ? problem.conflict_id : problem.kind)}
				{#if problem.kind === 'running-long'}
					<Banner
						tone="caution"
						message={`${problemLabel(problem)}.`}
						action={{ label: 'Edit end time', onclick: () => focusField('end_at') }}
					/>
				{:else if problem.kind === 'two-running'}
					<Banner
						tone="caution"
						message={problemMessages.twoRunning}
						action={{ label: 'Resolve on Home', onclick: () => void resolveOnHome() }}
					/>
				{:else if problem.kind === 'place'}
					<div class="problem" role="group" aria-label="Resolve unconfirmed place">
						<Banner tone="caution" message={`${problemLabel(problem)}.`} />
						<div class="problem-actions">
							{#if session.place_id}
								{@const placeId = session.place_id}
								<Button
									variant="secondary"
									size="sm"
									disabled={busy}
									onclick={() => void assignPlace(placeId)}
									>Confirm {assignedPlace?.name ?? 'a removed item'}</Button
								>
							{/if}
							<Button
								variant="secondary"
								size="sm"
								disabled={busy}
								onclick={() => void assignPlace('')}>Leave unnamed</Button
							>
						</div>
					</div>
				{:else if problem.kind === 'suspect-time'}
					<Banner
						tone="caution"
						message={problemMessages.clock}
						action={{ label: 'Times are right', onclick: () => void clearClockFlag() }}
					/>
				{:else if problem.kind === 'conflict'}
					{@const conflict = conflictById.get(problem.conflict_id)}
					{#if conflict}
						{@const deletion = conflict.field === 'deleted_at'}
						<div class="problem" role="group" aria-label="Resolve sync conflict">
							<Banner
								tone="caution"
								message={conflictWording(
									conflict,
									session,
									{ items: items.current, types: types.current, places: places.current },
									zone,
								)}
							/>
							<div class="problem-actions">
								<Button
									variant="secondary"
									size="sm"
									disabled={busy}
									onclick={() => void resolveConflict(conflict, false)}
									>{deletion ? 'Keep session' : 'Keep current value'}</Button
								>
								<Button
									variant="secondary"
									size="sm"
									disabled={busy}
									onclick={() => void resolveConflict(conflict, true)}
									>{deletion ? 'Delete session' : 'Use other value'}</Button
								>
							</div>
						</div>
					{/if}
				{/if}
			{/each}
		{/if}
		{#if request.mode === 'new'}<Button
				wide
				disabled={!timeCheck?.ok || !startValue || !endValue}
				{busy}
				onclick={() => void addSession()}>Add session</Button
			>
		{:else}<div class="delete-row">
				<Button variant="danger" onclick={() => (confirmDelete = true)}>Delete session</Button>
			</div>{/if}
	</div>
{/if}
<ConfirmDialog
	bind:open={confirmDelete}
	title="Delete this session?"
	message="This session will be deleted."
	confirmLabel="Delete session"
	danger
	onconfirm={deleteSession}
/>
<Sheet bind:open={splitOpen} title="Split session">
	<div class="editor">
		<Field
			label="Split at"
			error={splitPlan && !splitPlan.ok
				? splitPlan.error === 'running'
					? "A running session can't be split. Stop it first."
					: 'Choose a time at least one minute inside the session.'
				: undefined}
		>
			{#snippet children(props)}<input
					{...props}
					type="datetime-local"
					bind:value={splitValue}
				/>{/snippet}
		</Field>
		{#if session && session.end_at !== null && splitAt.ok}
			<p class="duration">
				{formatClock(session.start_at, zone)}–{formatClock(splitAt.instant, zone)}, {durationLabel(
					sessionMinutes(session.start_at, splitAt.instant),
				)}
			</p>
			<p class="duration">
				{formatClock(splitAt.instant, zone)}–{formatClock(session.end_at, zone)}, {durationLabel(
					sessionMinutes(splitAt.instant, session.end_at),
				)}
			</p>
		{/if}
		<Button wide disabled={!splitPlan?.ok} onclick={() => void confirmSplit()}>Split session</Button
		>
	</div>
</Sheet>
<ConfirmDialog
	bind:open={mergeOpen}
	title="Merge sessions?"
	message={mergeMessage}
	confirmLabel="Merge sessions"
	onconfirm={confirmMerge}
/>

<style>
	.editor {
		display: grid;
		gap: var(--ht-space-4);
	}

	.editor :global(select),
	.editor :global(input[type='datetime-local']) {
		width: 100%;
		min-height: var(--ht-control-height);
		border: var(--ht-hairline) solid var(--ht-line-strong);
		border-radius: var(--ht-radius-control);
		padding: var(--ht-space-2) var(--ht-space-3);
		background: var(--ht-surface);
		color: var(--ht-ink);
		font: var(--ht-type-body);
	}

	.item-actions {
		display: grid;
		gap: var(--ht-space-2);
	}

	.duration,
	.saved,
	.error {
		font: var(--ht-type-label);
		color: var(--ht-ink-2);
	}

	.place-field {
		display: grid;
		gap: var(--ht-space-2);
	}

	.place-field p {
		margin: 0;
		color: var(--ht-ink-2);
		font: var(--ht-type-label);
	}

	.remove-coordinates {
		justify-self: start;
		min-height: var(--ht-target);
		padding: var(--ht-space-2) var(--ht-space-3);
		border: var(--ht-hairline) solid var(--ht-line-strong);
		border-radius: var(--ht-radius-control);
		background: transparent;
		color: var(--ht-ink);
		font: var(--ht-type-body-strong);
	}

	.remove-coordinates:disabled {
		color: var(--ht-ink-3);
	}

	.error {
		color: var(--ht-danger);
	}

	.saved {
		color: var(--ht-ink-2);
	}

	.problem {
		display: grid;
		gap: var(--ht-space-2);
		min-width: 0;
	}

	.problem-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--ht-space-2);
	}

	.delete-row {
		display: flex;
		justify-content: flex-end;
	}

	.tool-actions {
		display: grid;
		gap: var(--ht-space-2);
	}
</style>
