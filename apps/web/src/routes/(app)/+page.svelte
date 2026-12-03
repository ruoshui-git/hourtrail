<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import {
		dayBounds,
		dayOf,
		addDays,
		openIssueCount,
		review,
		readSetting,
		WORK_TYPE_ID,
		DEFAULT_ACTIVITY_TYPES,
		MAX_MATCH_ACCURACY_M,
		placeLabel,
		orderPinned,
	} from '@hourtrail/core';
	import type { RecordOf } from '@hourtrail/core';
	import {
		Banner,
		Button,
		DayRibbon,
		Field,
		RunningPanel,
		Sheet,
		TextInput,
		TypeTag,
		WorkItemRow,
		showToast,
	} from '$lib/components';
	import SyncControl from '$lib/features/sync/ui/SyncControl.svelte';
	import { db, ensureReportingZone, repo } from '$lib/db/app';
	import { live } from '$lib/live.svelte';
	import { requestPersistence } from '$lib/pwa/persist';
	import { openSessionEditor } from '$lib/features/session/editor.svelte';
	import {
		runningPairKey,
		runningResolutionChoices,
		selectRecentItems,
		todayRibbonSegments,
		todayTotals,
	} from '$lib/features/home/domain';
	import { formatClock } from '$lib/components/trail';
	import { formatMinutes } from '$lib/format';
	import { captureFor } from '$lib/features/location/capture';
	import { promptChoice } from '$lib/features/location/domain';
	import { clockOffsetMinutes, observeClock, setClockOffset } from '$lib/features/clock/clock';
	import { page } from '$app/state';
	import { parseLocalDateTime, toLocalDateTime } from '@hourtrail/core';
	import { defaultReminderEnd, shouldPromptReminder } from '$lib/features/reminders/domain';
	import DateTimeInput from '$lib/components/DateTimeInput.svelte';
	import { onMount } from 'svelte';
	import { changePin } from '$lib/features/pins/toast';
	import { pinRowFocus } from '$lib/features/pins/focus.svelte';

	type Session = RecordOf<'session'>;
	type WorkItem = RecordOf<'work_item'>;
	type ActivityType = RecordOf<'activity_type'>;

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
	const today = live(
		async () => {
			const stored = await db.setting.get('reporting_tz');
			const reportingZone = readSetting('reporting_tz', stored?.value);
			const [
				sessions,
				types,
				items,
				places,
				fixes,
				gapSetting,
				longSetting,
				noteSetting,
				durationSetting,
				conflicts,
				marks,
				dayReviews,
				outbox,
				clockRow,
				authRow,
				cursorRow,
			] = await Promise.all([
				db.session.filter((row) => row.deleted_at === null).toArray(),
				db.activity_type.filter((row) => row.deleted_at === null).toArray(),
				db.work_item.filter((row) => row.deleted_at === null).toArray(),
				db.place.filter((row) => row.deleted_at === null).toArray(),
				db.local_fix.toArray(),
				db.setting.get('long_gap_min'),
				db.setting.get('long_session_min'),
				db.setting.get('note_prompt'),
				db.setting.get('duration_format'),
				db.conflict.toArray(),
				db.review_mark.toArray(),
				db.day_review.toArray(),
				db.outbox.toArray(),
				db.local.get('clock_offset_ms'),
				db.local.get('auth_device'),
				db.local.get('sync_cursor'),
			]);
			setClockOffset(clockRow?.value);
			return {
				sessions,
				types,
				items,
				places,
				fixes,
				reportingZone: reportingZone ?? null,
				conflicts,
				marks,
				dayReviews,
				longGap: readSetting('long_gap_min', gapSetting?.value) ?? 60,
				longSession: readSetting('long_session_min', longSetting?.value) ?? 600,
				notePrompt: readSetting('note_prompt', noteSetting?.value) ?? 'work',
				durationFormat: readSetting('duration_format', durationSetting?.value) ?? 'hm',
				outbox,
				clockOffsetMs: typeof clockRow?.value === 'number' ? clockRow.value : 0,
				syncCursor: cursorRow?.value,
				hasSignedIn: Boolean(authRow),
			};
		},
		{
			sessions: [],
			types: [],
			items: [],
			places: [],
			fixes: [],
			reportingZone: null as string | null,
			conflicts: [],
			marks: [],
			dayReviews: [],
			outbox: [],
			clockOffsetMs: 0,
			syncCursor: undefined,
			hasSignedIn: false,
			longGap: 60,
			longSession: 600,
			notePrompt: 'work' as const,
			durationFormat: 'hm' as const,
		},
	);
	$effect(() => {
		// A newly linked device waits for its first pull before creating this shared setting.
		void today.current.syncCursor;
		void today.current.hasSignedIn;
		if (today.current.reportingZone === null) void ensureReportingZone().catch(() => {});
	});
	const running = live(() => repo.running(), [] as Session[]);
	const keepBoth = live(
		() => db.local.get('home_keep_both' as never),
		null as { value?: unknown } | null,
	);
	let now = $state(Date.now());
	let busy = $state(false);
	let announcement = $state('');
	let search = $state('');
	let sheet = $state<'items' | 'types' | 'current' | null>(null);
	let sheetQuery = $state('');
	let currentNameDraft = $state('');
	let persistenceAsked = $state(false);
	let placeSheet = $state<'name' | 'choose' | null>(null);
	let newPlaceName = $state('');
	let reminderSessionId = $state<string | null>(null);
	let stopAtOpen = $state(false);
	let reminderEndValue = $state('');
	let reminderError = $state('');
	let reminderThresholdMin = $state(240);
	let prompted = $state(false);
	const currentDay = $derived(dayOf(now, deviceZone));
	const clockCaution = $derived(clockOffsetMinutes(today.current.clockOffsetMs));
	const pendingKeys = $derived(
		new Set(today.current.outbox.map(({ mutation }) => `${mutation.entity}:${mutation.record_id}`)),
	);
	const bounds = $derived(dayBounds(currentDay, deviceZone));
	const allSessions = $derived(today.current.sessions);
	const daySessions = $derived(
		allSessions.filter((session) => {
			const end = session.end_at ?? now;
			return end > bounds.start && session.start_at < bounds.end;
		}),
	);
	const totals = $derived(
		todayTotals(daySessions, today.current.types, currentDay, deviceZone, now),
	);
	const yesterday = $derived(addDays(currentDay, -1));
	const yesterdayIssues = $derived(
		review(yesterday, {
			sessions: allSessions,
			items: today.current.items,
			types: today.current.types,
			places: today.current.places,
			conflicts: today.current.conflicts,
			marks: today.current.marks,
			settings: {
				long_gap_min: today.current.longGap,
				long_session_min: today.current.longSession,
				note_prompt: today.current.notePrompt,
			},
			tz: deviceZone,
			now,
			formatTime: (instant) =>
				new Intl.DateTimeFormat(undefined, {
					hour: 'numeric',
					minute: '2-digit',
					timeZone: deviceZone,
				}).format(instant),
		}),
	);
	const yesterdayOpenIssues = $derived(openIssueCount(yesterdayIssues));
	const yesterdayReviewFinished = $derived(
		today.current.dayReviews.some((entry) => entry.id === yesterday),
	);
	const allItems = $derived(today.current.items);
	const pinned = $derived(orderPinned(allItems));
	const pinFocus = pinRowFocus(() => allItems);
	// Recent leaves out pinned items and the item already running on the panel.
	const recent = $derived(
		selectRecentItems(
			allItems.filter((item) => item.archived_at === null),
			allSessions,
			new Set([
				...pinned.map((item) => item.id),
				...running.current
					.map((session) => session.work_item_id)
					.filter((id): id is string => id !== null),
			]),
		),
	);
	const filtered = $derived(
		allItems.filter(
			(item) =>
				item.deleted_at === null &&
				item.archived_at === null &&
				item.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
		),
	);
	const current = $derived(running.current.at(-1) ?? null);
	const reminderSession = $derived(
		allSessions.find((s) => s.id === reminderSessionId && s.end_at === null) ?? null,
	);
	const reminderName = $derived(
		reminderSession
			? (allItems.find((item) => item.id === reminderSession.work_item_id)?.name ??
					'Untitled session')
			: '',
	);
	const currentItem = $derived(
		current ? (allItems.find((item) => item.id === current.work_item_id) ?? undefined) : undefined,
	);
	const currentType = $derived(
		current
			? (today.current.types.find((type) => type.id === current.type_id) ??
					DEFAULT_ACTIVITY_TYPES.find((type) => type.id === current.type_id))
			: undefined,
	);
	const currentPlace = $derived(
		current?.place_id
			? today.current.places.find((place) => place.id === current.place_id)?.name
			: undefined,
	);
	const currentNameSuggestions = $derived(
		allItems
			.filter(
				(item) =>
					item.deleted_at === null &&
					item.archived_at === null &&
					item.name.toLocaleLowerCase().includes(currentNameDraft.trim().toLocaleLowerCase()),
			)
			.slice(0, 6),
	);
	const placePromptSession = $derived(
		[...daySessions].reverse().find((session) => {
			if (!promptChoice(session.place_state)) return false;
			const fix = today.current.fixes.find((row) => row.session_id === session.id);
			return !fix || fix.accuracy_m <= MAX_MATCH_ACCURACY_M;
		}),
	);
	const placePrompt = $derived(
		placePromptSession ? promptChoice(placePromptSession.place_state) : null,
	);
	const promptFix = $derived(
		placePromptSession
			? (today.current.fixes.find(
					(fix) => fix.session_id === placePromptSession.id && fix.kind === 'start',
				) ?? today.current.fixes.find((fix) => fix.session_id === placePromptSession.id))
			: undefined,
	);
	const promptCandidates = $derived(
		(placePromptSession?.place_candidates ?? [])
			.map((id) => today.current.places.find((place) => place.id === id))
			.filter((place) => place !== undefined),
	);
	const suggestedCandidate = $derived(promptCandidates[0]);
	const ribbon = $derived(
		todayRibbonSegments(
			daySessions,
			today.current.items,
			today.current.types,
			deviceZone,
			currentDay,
			now,
		),
	);
	const ticks = $derived(
		[0, 6, 12, 18].flatMap((hour) => {
			const parsed = parseLocalDateTime(
				`${currentDay}T${String(hour).padStart(2, '0')}:00`,
				deviceZone,
			);
			return parsed.ok
				? [{ at: parsed.instant, label: ['12a', '6a', '12p', '6p'][hour / 6]! }]
				: [];
		}),
	);
	const keepBothKey = $derived(running.current.length === 2 ? runningPairKey(running.current) : '');
	const resolutions = $derived(
		runningResolutionChoices(
			running.current,
			new Map(allItems.map((item) => [item.id, item.name])),
		),
	);
	const showRunningBanner = $derived(
		running.current.length > 2 ||
			(running.current.length === 2 && keepBoth.current?.value !== keepBothKey),
	);
	const runningBannerMessage = $derived(
		running.current.length === 2
			? 'Two sessions are running.'
			: `${running.current.length} sessions are running: ${running.current
					.map(
						(session) =>
							allItems.find((item) => item.id === session.work_item_id)?.name ?? 'Untitled session',
					)
					.join(', ')}.`,
	);

	$effect(() => {
		const refresh = () => {
			now = Date.now();
			observeClock(Date.now(), performance.now(), running.current.length > 0);
		};
		observeClock(Date.now(), performance.now(), running.current.length > 0);
		const id = setInterval(refresh, 1000);
		document.addEventListener('visibilitychange', refresh);
		window.addEventListener('pageshow', refresh);
		return () => {
			clearInterval(id);
			document.removeEventListener('visibilitychange', refresh);
			window.removeEventListener('pageshow', refresh);
		};
	});
	$effect(() => {
		const checkId = page.url.searchParams.get('check');
		if (checkId) {
			void db.setting.get('reminder').then((row) => {
				reminderThresholdMin = readSetting('reminder', row?.value).threshold_min;
			});
			reminderSessionId = checkId;
			void gotoRemoveCheck();
			return;
		}
		if (prompted || !today.current.sessions.length) return;
		const settingRow = today.current.sessions.length
			? db.setting.get('reminder')
			: Promise.resolve(undefined);
		void settingRow.then(async (row) => {
			const setting = readSetting('reminder', row?.value);
			reminderThresholdMin = setting.threshold_min;
			for (const session of running.current) {
				const type = today.current.types.find((entry) => entry.id === session.type_id);
				const dismissed = await db.local.get(`reminder_dismiss:${session.id}` as never);
				if (
					shouldPromptReminder({
						session,
						setting,
						typeReminds: type?.remind === true,
						dismissedAt: typeof dismissed?.value === 'number' ? dismissed.value : null,
						now,
					})
				) {
					reminderSessionId = session.id;
					prompted = true;
					return;
				}
			}
		});
	});
	async function gotoRemoveCheck() {
		await goto(resolve('/'), { replaceState: true, keepFocus: true });
	}
	async function keepReminderRunning() {
		if (reminderSessionId)
			await db.local.put({
				key: `reminder_dismiss:${reminderSessionId}` as never,
				value: Date.now(),
			});
		reminderSessionId = null;
	}
	async function stopReminderNow() {
		if (!reminderSessionId) return;
		await repo.update('session', reminderSessionId, {
			end_at: Date.now(),
			end_tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
		});
		reminderSessionId = null;
	}
	async function stopReminderAt() {
		if (!reminderSession) return;
		const parsed = parseLocalDateTime(
			reminderEndValue,
			Intl.DateTimeFormat().resolvedOptions().timeZone,
		);
		if (!parsed.ok || parsed.instant < reminderSession.start_at || parsed.instant > now) {
			reminderError = 'Choose a time between the session start and now.';
			return;
		}
		await repo.update('session', reminderSession.id, {
			end_at: parsed.instant,
			end_tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
		});
		reminderSessionId = null;
	}

	async function resolvePlace(placeId: string | null, state: 'set' | 'dismissed' = 'set') {
		if (!placePromptSession) return;
		await repo.update('session', placePromptSession.id, {
			place_id: placeId,
			place_state: state,
			place_candidates: [],
		});
	}
	async function createPlaceFromFix() {
		if (!placePromptSession || !promptFix || !newPlaceName.trim()) return;
		const place = await repo.create('place', {
			name: newPlaceName.trim(),
			lat: promptFix.lat,
			lng: promptFix.lng,
			radius_m: 100,
			description: '',
			archived_at: null,
		});
		await resolvePlace(place.id);
		newPlaceName = '';
		placeSheet = null;
	}

	function duration(minutes: number) {
		return formatMinutes(minutes, today.current.durationFormat);
	}
	async function announceFirstSession() {
		if (persistenceAsked) return;
		if (await db.local.get('home_persistence_asked' as never)) {
			persistenceAsked = true;
			return;
		}
		persistenceAsked = true;
		void db.local.put({ key: 'home_persistence_asked' as never, value: true });
		void requestPersistence();
	}
	async function startItem(id: string | null) {
		if (busy) return;
		busy = true;
		try {
			if (current) {
				const result = await repo.switchTo({ workItemId: id });
				if (result.stopped) void captureFor(result.stopped.id, 'end');
				void captureFor(result.started.id, 'start');
				await announceFirstSession();
				showToast({
					message: `Switched to ${id ? (allItems.find((item) => item.id === id)?.name ?? 'Untitled session') : 'Untitled session'}`,
					undo: () => repo.undo(result.undo),
				});
			} else {
				const result = await repo.start({ workItemId: id });
				if (!result.alreadyRunning) void captureFor(result.session.id, 'start');
				if (!result.alreadyRunning) await announceFirstSession();
				if (!result.alreadyRunning)
					announcement = `Started ${id ? (allItems.find((item) => item.id === id)?.name ?? 'Untitled session') : 'Untitled session'}`;
			}
			search = '';
			sheet = null;
		} finally {
			busy = false;
		}
	}
	async function nameCurrent(name: string) {
		if (busy || !name.trim()) return;
		busy = true;
		try {
			const normalized = name.trim();
			let item = await db.work_item
				.where('name')
				.equals(normalized)
				.filter((row) => row.archived_at === null && row.deleted_at === null)
				.first();
			item ??= await repo.create('work_item', {
				name: normalized,
				description: '',
				type_id: WORK_TYPE_ID,
				project_id: null,
				place_id: null,
				pinned_at: null,
				pin_sort: 0,
				archived_at: null,
			});
			if (current) {
				await repo.update('session', current.id, { work_item_id: item.id });
			} else {
				const result = await repo.start({ workItemId: item.id });
				if (!result.alreadyRunning) void captureFor(result.session.id, 'start');
				await announceFirstSession();
				showToast({ message: `${normalized} started.`, undo: () => repo.undo(result.undo) });
				announcement = `Started ${normalized}`;
			}
			search = '';
			sheet = null;
		} finally {
			busy = false;
		}
	}
	function openCurrentSession() {
		currentNameDraft = currentItem?.name ?? '';
		sheet = 'current';
	}
	async function saveCurrentName(name = currentNameDraft) {
		const normalized = name.trim();
		if (busy || !current || !normalized || normalized === (currentItem?.name ?? '')) return;
		busy = true;
		try {
			let item = await db.work_item
				.where('name')
				.equals(normalized)
				.filter((row) => row.archived_at === null && row.deleted_at === null)
				.first();
			item ??= await repo.create('work_item', {
				name: normalized,
				description: '',
				type_id: WORK_TYPE_ID,
				project_id: null,
				place_id: null,
				pinned_at: null,
				pin_sort: 0,
				archived_at: null,
			});
			const sessionId = current.id;
			const previousWorkItemId = current.work_item_id;
			await repo.update('session', sessionId, { work_item_id: item.id });
			showToast({
				message: `Renamed to ${normalized}.`,
				undo: async () => {
					await repo.update('session', sessionId, { work_item_id: previousWorkItemId });
				},
			});
			currentNameDraft = normalized;
			sheet = null;
		} finally {
			busy = false;
		}
	}
	async function startNamed(name: string) {
		if (busy || !name.trim()) return;
		busy = true;
		try {
			const normalized = name.trim();
			if (!current) {
				const result = await repo.startNamed(normalized);
				void captureFor(result.session.id, 'start');
				await announceFirstSession();
				showToast({ message: `${normalized} started.`, undo: () => repo.undo(result.undo) });
				announcement = `Started ${normalized}`;
				search = '';
				sheetQuery = '';
				sheet = null;
				return;
			}
			let item = await db.work_item
				.where('name')
				.equals(normalized)
				.filter((row) => row.archived_at === null && row.deleted_at === null)
				.first();
			item ??= await repo.create('work_item', {
				name: normalized,
				description: '',
				type_id: WORK_TYPE_ID,
				project_id: null,
				place_id: null,
				pinned_at: null,
				pin_sort: 0,
				archived_at: null,
			});
			const result = await repo.switchTo({ workItemId: item.id });
			if (result.stopped) void captureFor(result.stopped.id, 'end');
			void captureFor(result.started.id, 'start');
			showToast({ message: `Switched to ${item.name}`, undo: () => repo.undo(result.undo) });
			search = '';
			sheetQuery = '';
			sheet = null;
		} finally {
			busy = false;
		}
	}
	async function stop() {
		if (busy) return;
		busy = true;
		try {
			const result = await repo.stop();
			if (!result) return;
			void captureFor(result.session.id, 'end');
			const elapsed = Math.max(
				0,
				Math.round((result.session.end_at! - result.session.start_at) / 60_000),
			);
			showToast({
				message: `Stopped at ${formatClock(result.session.end_at!, deviceZone)}. ${duration(elapsed)}`,
				undo: async () => {
					await repo.undo(result.undo);
				},
				action: {
					label: 'Add note',
					run: () => openSessionEditor(result.session.id, { focus: 'note' }),
				},
			});
		} finally {
			busy = false;
		}
	}
	async function resolveRunning(
		kind: string,
		ids: string[],
		endAt?: number,
		endTz?: string | null,
	) {
		if (busy) return;
		busy = true;
		try {
			if (kind === 'keep-both') {
				await db.local.put({
					key: 'home_keep_both' as never,
					value: runningPairKey(running.current),
				});
				return;
			}
			const resolvedAt = endAt ?? Date.now();
			const zone = endTz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
			const undo = await repo.editMany(
				'Resolve running sessions',
				ids.map((id) => ({
					entity: 'session' as const,
					id,
					changes: { end_at: resolvedAt, end_tz: zone },
				})),
			);
			showToast({
				message: 'Running sessions resolved.',
				undo: () => repo.undo(undo),
			});
		} finally {
			busy = false;
		}
	}
	async function chooseType(type: ActivityType) {
		if (current) await repo.update('session', current.id, { type_id: type.id });
		sheet = null;
	}
	function itemName(item: WorkItem) {
		window.location.assign(`/items/${encodeURIComponent(item.id)}`);
	}
	function exactMatch() {
		return filtered.find((item) => item.name === search.trim());
	}
</script>

<svelte:head><title>Today · Hourtrail</title></svelte:head>
<p class="ht-visually-hidden" aria-live="polite" aria-atomic="true">{announcement}</p>
<header class="page-header">
	<div class="date-line">
		<h1>
			{new Intl.DateTimeFormat(undefined, {
				weekday: 'short',
				day: 'numeric',
				month: 'short',
				timeZone: deviceZone,
			}).format(now)}
		</h1>
		<!-- Phones show the badge here; desktop shows it in the sidebar footer instead. -->
		<div class="home-sync"><SyncControl /></div>
	</div>
</header>

{#if today.current.reportingZone && today.current.reportingZone !== deviceZone}
	<p class="zone-note">
		Statistics and History use {today.current.reportingZone} days.
		<a href={resolve('/settings/time')}>Time zone settings</a>
	</p>
{/if}

{#if clockCaution}
	<Banner
		tone="caution"
		message={`This device's clock is ${clockCaution.minutes} minutes ${clockCaution.direction}. Sessions started or stopped now are marked for review.`}
	/>
{/if}

<div class="home-grid">
	<section class="summary" aria-label="Today">
		{#if showRunningBanner}
			<Banner tone="caution" message={runningBannerMessage} />
			<div class="resolution-actions" aria-label="Resolve running sessions">
				{#each resolutions as resolution (`${resolution.kind}:${resolution.label}`)}
					<Button
						variant="quiet"
						{busy}
						onclick={() =>
							resolveRunning(
								resolution.kind,
								resolution.targetIds,
								resolution.endAt,
								resolution.endTz,
							)}>{resolution.label}</Button
					>
				{/each}
			</div>
		{/if}
		{#if current && currentType}
			<RunningPanel
				typeName={currentType.name}
				typeColor={currentType.color}
				workItemName={currentItem?.name ?? null}
				{busy}
				startAt={current.start_at}
				placeName={currentPlace}
				{now}
				onstop={stop}
				onswitch={() => {
					sheetQuery = '';
					sheet = 'items';
				}}
				onname={nameCurrent}
				ontypeclick={() => (sheet = 'types')}
				onnameclick={openCurrentSession}
			/>
		{:else}
			<p class="status">Not tracking</p>
			<Button variant="primary" size="lg" wide {busy} onclick={() => startItem(null)}>Start</Button>
			<Field label="Search or name a work item">
				{#snippet children({ id, describedBy, invalid })}
					<form
						onsubmit={(event) => {
							event.preventDefault();
							void startNamed(search);
						}}
					>
						<TextInput
							bind:value={search}
							{id}
							{describedBy}
							{invalid}
							placeholder="Search or name a work item"
						/>
					</form>
				{/snippet}
			</Field>
			{#if search && !exactMatch()}<Button variant="secondary" onclick={() => startNamed(search)}
					>Start “{search.trim()}”</Button
				>{/if}
			{#if search}<ul class="matches">
					{#each filtered as item (item.id)}<li>
							<button onclick={() => startItem(item.id)}>{item.name}</button>
						</li>{/each}
				</ul>{/if}
		{/if}
		{#if placePromptSession && placePrompt}
			<section class="place-prompt" aria-label="Place recognition">
				{#if placePrompt === 'suggested' && suggestedCandidate}
					<p>
						{promptFix
							? placeLabel(suggestedCandidate.name, promptFix.accuracy_m)
							: `Near ${suggestedCandidate.name}`}?
					</p>
					<Button variant="quiet" onclick={() => resolvePlace(suggestedCandidate.id)}
						>Confirm</Button
					>
					<Button variant="quiet" onclick={() => resolvePlace(null, 'dismissed')}>Not this</Button>
				{:else if placePrompt === 'ambiguous'}
					<p>Choose the place you were near.</p>
					{#each promptCandidates as candidate (candidate.id)}
						<Button variant="quiet" onclick={() => resolvePlace(candidate.id)}
							>{candidate.name}</Button
						>
					{/each}
				{:else}
					<p>Name this place</p>
					{#if promptFix && promptFix.accuracy_m <= 150}
						<Button variant="quiet" onclick={() => (placeSheet = 'name')}>Name this place</Button>
					{/if}
					<Button variant="quiet" onclick={() => (placeSheet = 'choose')}>Choose a place</Button>
					<Button variant="quiet" onclick={() => resolvePlace(null, 'dismissed')}
						>Leave unnamed</Button
					>
					<Button
						variant="quiet"
						onclick={() =>
							placePromptSession &&
							void repo.update('session', placePromptSession.id, { place_state: 'unresolved' })}
						>Later</Button
					>
				{/if}
			</section>
		{/if}
		<section class="today-summary">
			<h2>Today</h2>
			<p>
				{duration(totals.work)} work{#if totals.other > 0}, {duration(totals.other)} other{/if}
			</p>
			<DayRibbon
				dayStart={bounds.start}
				dayEnd={bounds.end}
				segments={ribbon}
				{ticks}
				{now}
				onselect={(id) => openSessionEditor(id)}
			/>
		</section>
		{#if yesterdayOpenIssues > 0 && !yesterdayReviewFinished}
			<a class="review-row" href={resolve(`/history/review?day=${yesterday}`)}
				>Yesterday: {yesterdayOpenIssues} things to check</a
			>
		{/if}
	</section>
	<aside class="item-lists">
		{#if pinned.length || pinFocus.holds('home-pinned')}<section aria-labelledby="home-pinned">
				<h2 id="home-pinned" tabindex="-1" onblur={() => pinFocus.release('home-pinned')}>
					Pinned
				</h2>
				{#each pinned as item, index (item.id)}{@const type =
						today.current.types.find((row) => row.id === item.type_id) ??
						DEFAULT_ACTIVITY_TYPES.find((row) => row.id === item.type_id)}{#if type}
						<div data-pin-row={item.id}>
							<WorkItemRow
								name={item.name}
								typeName={type.name}
								typeColor={type.color}
								pinned
								pending={pendingKeys.has(`work_item:${item.id}`)}
								disabled={busy}
								onstart={() => startItem(item.id)}
								onopen={() => itemName(item)}
								onpin={(value) => pinFocus.change(item.id, value, 'home-pinned')}
								onmove={(direction) => changePin(item.id, { direction })}
								canMoveUp={index > 0}
								canMoveDown={index < pinned.length - 1}
							/>
						</div>
					{/if}{/each}
			</section>{/if}
		{#if recent.length || pinFocus.holds('home-recent')}<section aria-labelledby="home-recent">
				<h2 id="home-recent" tabindex="-1" onblur={() => pinFocus.release('home-recent')}>
					Recent
				</h2>
				{#each recent as item (item.id)}{@const type =
						today.current.types.find((row) => row.id === item.type_id) ??
						DEFAULT_ACTIVITY_TYPES.find((row) => row.id === item.type_id)}{#if type}
						<div data-pin-row={item.id}>
							<WorkItemRow
								name={item.name}
								typeName={type.name}
								typeColor={type.color}
								pending={pendingKeys.has(`work_item:${item.id}`)}
								disabled={busy}
								onstart={() => startItem(item.id)}
								onopen={() => itemName(item)}
								onpin={(value) => pinFocus.change(item.id, value, 'home-recent')}
							/>
						</div>
					{/if}{/each}
			</section>{/if}
	</aside>
</div>

<Sheet
	open={sheet !== null}
	title={sheet === 'types'
		? 'Choose a type'
		: sheet === 'current'
			? 'Current session'
			: 'Switch activity'}
	onclose={() => (sheet = null)}
>
	{#if sheet === 'types'}
		{#each today.current.types.filter((type) => type.archived_at === null) as type (type.id)}<button
				class="choice"
				onclick={() => chooseType(type)}><TypeTag name={type.name} color={type.color} /></button
			>{/each}
	{:else if sheet === 'current' && current}
		<form
			class="current-form"
			onsubmit={(event) => {
				event.preventDefault();
				void saveCurrentName();
			}}
		>
			<Field label="Name" hint="Changes this session only. Earlier sessions keep their name.">
				{#snippet children({ id, describedBy, invalid })}
					<TextInput bind:value={currentNameDraft} {id} {describedBy} {invalid} />
				{/snippet}
			</Field>
			{#if currentNameDraft.trim() && currentNameSuggestions.length}
				<section class="picker-list" aria-label="Suggestions">
					{#each currentNameSuggestions as item (item.id)}
						<button
							type="button"
							class="choice"
							disabled={busy}
							onclick={() => saveCurrentName(item.name)}>{item.name}</button
						>
					{/each}
				</section>
			{/if}
			<Button
				type="submit"
				variant="primary"
				wide
				{busy}
				disabled={!currentNameDraft.trim() || currentNameDraft.trim() === (currentItem?.name ?? '')}
				>Save</Button
			>
		</form>
		<div class="current-meta">
			{#if currentType}
				<button class="choice" onclick={() => (sheet = 'types')} aria-label="Change type"
					><TypeTag name={currentType.name} color={currentType.color} /></button
				>
			{/if}
			<p>Started {formatClock(current.start_at, deviceZone)}</p>
			<Button
				variant="quiet"
				onclick={() => {
					sheet = null;
					openSessionEditor(current.id);
				}}>Edit times…</Button
			>
		</div>
		<Button
			variant="secondary"
			wide
			onclick={() => {
				sheetQuery = '';
				sheet = 'items';
			}}>Switch to another activity</Button
		>
	{:else}
		{#if pinned.length}
			<section class="picker-list" aria-label="Pinned">
				<h2>Pinned</h2>
				{#each pinned as item (item.id)}{@const type =
						today.current.types.find((row) => row.id === item.type_id) ??
						DEFAULT_ACTIVITY_TYPES.find((row) => row.id === item.type_id)}{#if type}<WorkItemRow
							name={item.name}
							typeName={type.name}
							typeColor={type.color}
							pinned
							disabled={busy}
							onstart={() => startItem(item.id)}
							onopen={() => itemName(item)}
						/>{/if}{/each}
			</section>
		{/if}
		{#if recent.length}
			<section class="picker-list" aria-label="Recent">
				<h2>Recent</h2>
				{#each recent as item (item.id)}{@const type =
						today.current.types.find((row) => row.id === item.type_id) ??
						DEFAULT_ACTIVITY_TYPES.find((row) => row.id === item.type_id)}{#if type}<WorkItemRow
							name={item.name}
							typeName={type.name}
							typeColor={type.color}
							disabled={busy}
							onstart={() => startItem(item.id)}
							onopen={() => itemName(item)}
						/>{/if}{/each}
			</section>
		{/if}
		<Field label="Search items"
			>{#snippet children({ id, describedBy, invalid })}<TextInput
					bind:value={sheetQuery}
					{id}
					{describedBy}
					{invalid}
				/>{/snippet}</Field
		>
		{#if sheetQuery}
			{#if !allItems.some((item) => item.name === sheetQuery.trim() && item.archived_at === null && item.deleted_at === null)}
				<Button variant="secondary" {busy} onclick={() => startNamed(sheetQuery)}
					>Start “{sheetQuery.trim()}”</Button
				>
			{/if}
			{#each allItems.filter((item) => item.archived_at === null && item.deleted_at === null && item.name
						.toLocaleLowerCase()
						.includes(sheetQuery.toLocaleLowerCase())) as item (item.id)}
				<button class="choice" disabled={busy} onclick={() => startItem(item.id)}
					>{item.name}</button
				>
			{/each}
		{/if}
		<Button variant="secondary" {busy} onclick={() => startItem(null)}>Untitled session</Button>
	{/if}
</Sheet>

<Sheet
	open={reminderSessionId !== null}
	title="Still working?"
	onclose={() => (reminderSessionId = null)}
>
	{#if reminderSession}
		<p>
			{reminderName} has been running since {formatClock(reminderSession.start_at, deviceZone)} ({duration(
				Math.round((now - reminderSession.start_at) / 60_000),
			)}).
		</p>
		{#if stopAtOpen}
			<Field label="End time" error={reminderError}
				>{#snippet children(props)}<DateTimeInput
						{...props}
						bind:value={reminderEndValue}
						min={toLocalDateTime(
							reminderSession.start_at,
							Intl.DateTimeFormat().resolvedOptions().timeZone,
						)}
						max={toLocalDateTime(now, Intl.DateTimeFormat().resolvedOptions().timeZone)}
					/>{/snippet}</Field
			>
			<Button onclick={stopReminderAt}>Stop at…</Button>
		{:else}<Button
				variant="secondary"
				onclick={() => {
					reminderError = '';
					stopAtOpen = true;
					reminderEndValue = toLocalDateTime(
						defaultReminderEnd(reminderSession.start_at, reminderThresholdMin, now),
						Intl.DateTimeFormat().resolvedOptions().timeZone,
					);
				}}>Stop at…</Button
			>{/if}
		<Button onclick={stopReminderNow}>Stop now</Button>
		<Button variant="quiet" onclick={keepReminderRunning}>Keep running</Button>
	{/if}
</Sheet>

<Sheet
	open={placeSheet !== null}
	title={placeSheet === 'name' ? 'Name this place' : 'Choose a place'}
	onclose={() => (placeSheet = null)}
>
	{#if placeSheet === 'name'}
		<Field label="Place name">
			{#snippet children(props)}<TextInput
					{...props}
					bind:value={newPlaceName}
					placeholder="Place name"
				/>{/snippet}
		</Field>
		<Button wide disabled={!newPlaceName.trim() || !promptFix} onclick={createPlaceFromFix}
			>Save place</Button
		>
	{:else}
		{#each today.current.places.filter((place) => place.deleted_at === null && place.archived_at === null) as place (place.id)}
			<Button
				variant="quiet"
				onclick={() => {
					void resolvePlace(place.id);
					placeSheet = null;
				}}>{place.name}</Button
			>
		{/each}
		<Button
			variant="quiet"
			onclick={() => {
				void resolvePlace(null);
				placeSheet = null;
			}}>None</Button
		>
	{/if}
</Sheet>

<style>
	.zone-note {
		max-width: var(--ht-content-max);
		margin: 0 0 var(--ht-space-3);
		color: var(--ht-ink-2);
		font: var(--ht-type-label);
	}

	.zone-note a {
		color: var(--ht-ink);
	}

	.page-header {
		margin-bottom: var(--ht-space-4);
	}

	.date-line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--ht-space-3);
	}

	h1 {
		margin: 0;
		font: var(--ht-type-title);
	}

	.date-line h1 {
		white-space: nowrap;
	}

	.status {
		font: var(--ht-type-body-strong);
		color: var(--ht-ink-2);
	}

	.review-row {
		min-height: var(--ht-target);
		display: flex;
		align-items: center;
		color: var(--ht-ink-2);
		font: var(--ht-type-label);
	}

	.home-grid {
		display: grid;
		gap: var(--ht-space-6);
	}

	.place-prompt {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--ht-space-2);
		padding: var(--ht-space-3) 0;
		border-bottom: var(--ht-hairline) solid var(--ht-line);
		color: var(--ht-ink-2);
		font: var(--ht-type-label);
	}

	.place-prompt p {
		margin: 0;
	}

	.summary,
	.item-lists,
	.today-summary {
		display: grid;
		gap: var(--ht-space-4);
		min-width: 0;
	}

	.today-summary {
		padding-top: var(--ht-space-4);
		border-top: var(--ht-hairline) solid var(--ht-line);
	}

	h2 {
		font: var(--ht-type-heading);
	}

	.today-summary p {
		font: var(--ht-type-body-strong);
	}

	.item-lists section {
		display: grid;
		gap: var(--ht-space-2);
	}

	.picker-list {
		display: grid;
		gap: var(--ht-space-2);
	}

	.picker-list h2 {
		font: var(--ht-type-label);
	}

	.resolution-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--ht-space-1);
	}

	.matches {
		display: grid;
		gap: var(--ht-space-1);
		list-style: none;
	}

	.matches button,
	.current-form {
		display: grid;
		gap: var(--ht-space-3);
	}

	.current-meta {
		display: grid;
		gap: var(--ht-space-1);
		margin-block: var(--ht-space-4);
		padding-block: var(--ht-space-3);
		border-block: var(--ht-hairline) solid var(--ht-line);
	}

	.current-meta p {
		margin: 0;
		padding-inline: var(--ht-space-3);
		color: var(--ht-ink-2);
		font: var(--ht-type-label);
	}

	.choice {
		width: 100%;
		min-height: var(--ht-target);
		text-align: start;
		padding: var(--ht-space-3);
		border: 0;
		border-radius: var(--ht-radius-control);
		background: transparent;
		color: var(--ht-ink);
	}

	@media (width >= 1024px) {
		.home-sync {
			display: none;
		}

		.home-grid {
			grid-template-columns: minmax(0, 1fr) minmax(0, 0.8fr);
			align-items: start;
			gap: var(--ht-space-6);
		}
	}
</style>
