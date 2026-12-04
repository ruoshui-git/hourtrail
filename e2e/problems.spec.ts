import { expect, test, type Page } from '@playwright/test';
import { dismissInstallHint, seed } from './helpers/acceptance';
import {
	patchScenarioRecord,
	scenarioSnapshot,
	seedRecords,
	type ScenarioRow,
} from './helpers/scenarios';

const now = new Date('2026-11-12T20:20:00-05:00');
const at = (time: string) => Date.parse(`${time}:00-05:00`);
const work = '00000000-0000-7000-8000-000000000001';
const id = (number: number) => `00000000-0000-7000-8000-${String(number).padStart(12, '0')}`;
const common = { rev: 0, created_at: +now, updated_at: +now, deleted_at: null };
const item = (recordId: string, name: string) => ({
	...common,
	id: recordId,
	name,
	description: '',
	type_id: work,
	project_id: null,
	place_id: null,
	pinned_at: null,
	pin_sort: 0,
	archived_at: null,
});
const inventory = item(id(10), '库存管理系统开发');
const repair = item(id(11), '修复洗手台');
const place = (recordId: string, name: string) => ({
	...common,
	id: recordId,
	name,
	description: '',
	lat: 0,
	lng: 0,
	radius_m: 50,
	archived_at: null,
});
const temple = place(id(15), '第1寺院');
const courtyard = place(id(16), 'Courtyard');

function session(
	recordId: string,
	itemId: string | null,
	start: string,
	end: string | null,
	fields: ScenarioRow = {},
) {
	return {
		...common,
		id: recordId,
		work_item_id: itemId,
		type_id: work,
		start_at: at(start),
		start_tz: 'America/New_York',
		end_at: end === null ? null : at(end),
		end_tz: end === null ? null : 'America/New_York',
		note: '',
		source: end === null ? 'live' : 'manual',
		place_id: null,
		place_state: 'none',
		place_candidates: [],
		flags: {},
		origin_device_id: 'fixture-device',
		...fields,
	};
}

function conflict(
	recordId: string,
	sessionId: string,
	field: string,
	kept: unknown,
	other: unknown,
) {
	return {
		...common,
		id: recordId,
		entity: 'session',
		record_id: sessionId,
		field,
		kept_value: kept,
		other_value: other,
		kept_device: 'fixture-device',
		other_device: 'other-device',
		at: +now,
		resolved_at: null,
	};
}

async function setup(page: Page, records: Record<string, ScenarioRow[]>) {
	await page.clock.setFixedTime(now);
	await seed(page, 'empty');
	await seedRecords(page, { work_item: [inventory, repair], ...records });
}

async function openHistory(page: Page, day = '2026-11-12') {
	await page.goto(`/history?day=${day}`);
	await dismissInstallHint(page);
}

function trailRow(page: Page, name: string) {
	return page
		.locator('.trail')
		.getByRole('button')
		.filter({ has: page.getByText(name, { exact: true }) });
}

function editor(page: Page) {
	return page
		.getByRole('complementary', { name: 'Session editor' })
		.or(page.getByRole('dialog', { name: /^(Edit|Add) session$/ }));
}

function toast(page: Page, message: string) {
	return page.locator('.toast').filter({ hasText: message });
}

async function undo(page: Page, message: string) {
	const action = toast(page, message).locator('button').filter({ hasText: 'Undo' });
	await expect(action).toHaveCount(1);
	// The shared toast sits outside the phone editor's modal focus trap (D-012).
	await action.evaluate((button) => (button as HTMLButtonElement).click());
	await expect(action).toHaveCount(0);
}

const recorded = async (page: Page, store: string, recordId: string) =>
	(await scenarioSnapshot(page))[store]?.find((record) => record.id === recordId);

test('a time save rejects a reversed interval even before the live query sees the new end', async ({
	page,
}) => {
	const affected = session(id(20), inventory.id, '2026-11-12T09:00', '2026-11-12T11:00');
	await setup(page, { session: [affected] });
	await openHistory(page);
	await trailRow(page, inventory.name).click();
	const panel = editor(page);
	const start = panel.getByLabel('Start', { exact: true });
	const end = panel.getByLabel('End', { exact: true });
	await expect(end).toHaveValue('2026-11-12T11:00');
	await start.fill('2026-11-12T10:00');
	const newEnd = at('2026-11-12T09:30');
	// This raw IndexedDB write bypasses Dexie's live query notification to force the race.
	await patchScenarioRecord(page, 'session', affected.id, { end_at: newEnd });
	await expect(end).toHaveValue('2026-11-12T11:00');
	const { outbox } = await scenarioSnapshot(page);
	await start.blur();
	await expect(panel.getByText('End must be after start.')).toBeVisible();
	await expect(start).toHaveValue('2026-11-12T10:00');
	await expect(end).toHaveValue('2026-11-12T09:30');
	expect(await recorded(page, 'session', affected.id)).toMatchObject({
		start_at: affected.start_at,
		end_at: newEnd,
	});
	expect((await scenarioSnapshot(page)).outbox).toEqual(outbox);
});

test('undoing a conflict resolution updates an editor reopened on the same session', async ({
	page,
}) => {
	const affected = session(id(20), inventory.id, '2026-11-12T09:00', '2026-11-12T11:00');
	const disagreement = conflict(
		id(30),
		affected.id,
		'end_at',
		affected.end_at,
		at('2026-11-12T09:30'),
	);
	await setup(page, { session: [affected], conflict: [disagreement] });
	await openHistory(page);
	await trailRow(page, inventory.name).click();
	const panel = editor(page);
	const end = panel.getByLabel('End', { exact: true });
	await panel.getByRole('button', { name: 'Use other value' }).click();
	await expect(end).toHaveValue('2026-11-12T09:30');
	// Hold the toast open while the phone sheet closes and reopens.
	await toast(page, 'Used the other value.').dispatchEvent('pointerenter');
	await panel.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(end).toBeHidden();
	await trailRow(page, inventory.name).press('Enter');
	await expect(end).toHaveValue('2026-11-12T09:30');
	await undo(page, 'Used the other value.');
	await expect(end).toHaveValue('2026-11-12T11:00');
	await expect(panel.getByText('9:00 AM–11:00 AM', { exact: true })).toBeVisible();
});

test('History trail shows attention on both days and leaves clean rows alone', async ({ page }) => {
	const overnight = session(id(20), inventory.id, '2026-11-11T23:00', '2026-11-12T01:00');
	const other = session(id(21), repair.id, '2026-11-12T00:30', '2026-11-12T01:10');
	const clean = session(id(22), null, '2026-11-12T10:00', '2026-11-12T11:00');
	await setup(page, {
		session: [overnight, other, clean],
		conflict: [conflict(id(30), overnight.id, 'end_at', overnight.end_at, at('2026-11-12T01:15'))],
	});
	await page.goto('/');
	await dismissInstallHint(page);
	await expect(page.getByRole('link', { name: /Yesterday:.*things to check/ })).toHaveCount(0);
	for (const day of ['2026-11-11', '2026-11-12']) {
		await openHistory(page, day);
		await expect(trailRow(page, inventory.name)).toHaveAccessibleName(
			/Overlaps 修复洗手台, and 1 more/,
		);
		await expect(page.getByRole('button', { name: /^Review/ })).toHaveCount(0);
	}
	await expect(trailRow(page, 'Untitled session').locator('.attention')).toHaveCount(0);

	await page.getByLabel('Search sessions').fill(inventory.name);
	await expect(page.getByText('Overlaps 修复洗手台, and 1 more')).toHaveCount(0);
});

test('corrects a title, resolves both conflict choices and adds a History gap', async ({
	page,
}) => {
	test.setTimeout(60_000);
	const untitled = session(id(20), null, '2026-11-11T09:00', '2026-11-11T10:30');
	const later = session(id(21), repair.id, '2026-11-11T15:00', '2026-11-11T16:00');
	const first = conflict(
		id(30),
		untitled.id,
		'end_at',
		at('2026-11-11T10:00'),
		at('2026-11-11T09:45'),
	);
	const second = conflict(id(31), later.id, 'end_at', later.end_at, at('2026-11-11T15:45'));
	const day = '2026-11-11';
	const issueKey = `conflict:${first.id}`;
	const storedMark = {
		...common,
		id: `${day}|${issueKey}`,
		day,
		issue_key: issueKey,
		state: 'dismissed',
	};
	const storedReview = { ...common, id: day, finished_at: +now };
	await setup(page, {
		session: [untitled, later],
		conflict: [first, second],
		review_mark: [storedMark],
		day_review: [storedReview],
	});
	await openHistory(page, '2026-11-11');

	await trailRow(page, 'Untitled session').click();
	const panel = editor(page);
	await panel.getByLabel('Choose work item').selectOption({ label: inventory.name });
	await expect(
		panel.getByText('End time was set on two devices: 10:30 AM here, 9:45 AM on the other device.'),
	).toBeVisible();
	const start = panel.getByLabel('Start', { exact: true });
	const end = panel.getByLabel('End', { exact: true });
	await start.fill('2026-11-11T11:00');
	await panel.getByRole('button', { name: 'Use other value' }).click();
	await expect(end).toHaveValue('2026-11-11T09:45');
	await expect(end).toBeFocused();
	await expect(start).toHaveValue('2026-11-11T11:00');
	await expect(panel.getByText('End must be after start.')).toBeVisible();
	expect(await recorded(page, 'conflict', first.id)).toMatchObject({
		resolved_at: expect.any(Number),
	});
	expect(await recorded(page, 'session', untitled.id)).toMatchObject({
		start_at: untitled.start_at,
		end_at: first.other_value,
		work_item_id: inventory.id,
	});
	await expect(panel.getByRole('button', { name: 'Use other value' })).toHaveCount(0);

	await undo(page, 'Used the other value.');
	await expect(end).toHaveValue('2026-11-11T10:30');
	await expect(end).toBeFocused();
	await expect(start).toHaveValue('2026-11-11T11:00');
	await expect(panel.getByRole('button', { name: 'Use other value' })).toBeVisible();
	expect(await recorded(page, 'conflict', first.id)).toMatchObject({ resolved_at: null });
	await start.fill('2026-11-11T09:00');
	await panel.getByRole('button', { name: 'Use other value' }).click();
	await expect(panel.getByText('9:00 AM–9:45 AM', { exact: true })).toBeVisible();
	await panel.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(trailRow(page, 'Untitled session')).toHaveCount(0);
	await expect(trailRow(page, inventory.name)).toBeVisible();

	await trailRow(page, repair.name).click();
	await expect(panel.getByText(/End time was set on two devices/)).toBeVisible();
	await panel.getByRole('button', { name: 'Keep current value' }).click();
	await expect(panel.getByText(/End time was set on two devices/)).toHaveCount(0);
	await expect(toast(page, 'Kept the current value.')).toBeVisible();
	await expect(end).toHaveValue('2026-11-11T16:00');
	expect(await recorded(page, 'conflict', second.id)).toMatchObject({
		resolved_at: expect.any(Number),
	});
	expect(await recorded(page, 'session', later.id)).toMatchObject({ end_at: later.end_at });
	await panel.getByRole('button', { name: 'Close', exact: true }).click();

	const gap = page.locator('.trail .gap');
	await expect(gap.getByText('5h 15m not recorded')).toBeVisible();
	await gap.getByRole('button', { name: 'Add' }).click();
	await expect(panel.getByRole('heading', { name: 'Add session' })).toBeVisible();
	await expect(start).toHaveValue('2026-11-11T09:45');
	await expect(end).toHaveValue('2026-11-11T15:00');
	await expect(panel.getByRole('group', { name: 'Resolve sync conflict' })).toHaveCount(0);
	await panel.getByRole('button', { name: 'Add session', exact: true }).click();
	await expect(gap).toHaveCount(0);
	const snapshot = await scenarioSnapshot(page);
	expect(snapshot.review_mark).toMatchObject([storedMark]);
	expect(snapshot.day_review).toMatchObject([storedReview]);
	expect(snapshot.session).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				start_at: first.other_value,
				end_at: later.start_at,
				source: 'manual',
			}),
		]),
	);
});

test('confirms, dismisses and picks a place, and clears the clock flag only on acknowledgment', async ({
	page,
}) => {
	const flagged = session(id(20), inventory.id, '2026-11-12T09:00', '2026-11-12T10:00', {
		place_id: temple.id,
		place_state: 'suggested',
		place_candidates: [temple.id],
		flags: { clock_suspect: true },
	});
	await setup(page, {
		session: [flagged],
		place: [temple, courtyard],
		conflict: [conflict(id(30), flagged.id, 'note', '', repair.name)],
	});
	await openHistory(page);
	await page.getByRole('button', { name: 'Add session', exact: true }).click();
	const panel = editor(page);
	await expect(panel.getByText('Place not confirmed.')).toHaveCount(0);
	await expect(panel.getByText(/device's clock was off/)).toHaveCount(0);
	await expect(panel.getByRole('group', { name: 'Resolve sync conflict' })).toHaveCount(0);
	await panel.getByRole('button', { name: 'Close', exact: true }).click();

	await trailRow(page, inventory.name).click();
	const end = panel.getByLabel('End', { exact: true });
	await end.fill('2026-11-12T10:15');
	await end.blur();
	await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
	const clock = panel.getByText("Recorded while this device's clock was off. Check the times.");
	await expect(clock).toBeVisible();
	expect(await recorded(page, 'session', flagged.id)).toMatchObject({
		flags: { clock_suspect: true },
	});

	const choosePlace = panel.getByLabel('Choose place');
	await panel.getByRole('button', { name: 'Confirm 第1寺院' }).click();
	await expect(panel.getByText('Place not confirmed.')).toHaveCount(0);
	await expect(choosePlace).toBeFocused();
	expect(await recorded(page, 'session', flagged.id)).toMatchObject({
		place_id: temple.id,
		place_state: 'set',
		place_candidates: [],
	});
	await undo(page, 'Place confirmed.');
	await expect(panel.getByText('Place not confirmed.')).toBeVisible();
	await expect(choosePlace).toBeFocused();

	await panel.getByRole('button', { name: 'Leave unnamed' }).click();
	await expect(choosePlace).toHaveValue('');
	expect(await recorded(page, 'session', flagged.id)).toMatchObject({
		place_id: null,
		place_state: 'dismissed',
	});
	await undo(page, 'Place left unnamed.');
	await expect(choosePlace).toHaveValue(temple.id);
	await choosePlace.selectOption({ label: courtyard.name });
	await expect(panel.getByText('Place not confirmed.')).toHaveCount(0);
	await expect(toast(page, 'Place confirmed.')).toBeVisible();
	expect(await recorded(page, 'session', flagged.id)).toMatchObject({
		place_id: courtyard.id,
		place_state: 'set',
	});

	await panel.getByRole('button', { name: 'Times are right' }).click();
	await expect(clock).toHaveCount(0);
	await expect(panel.getByRole('heading', { name: 'Edit session' })).toBeFocused();
	expect((await recorded(page, 'session', flagged.id))?.flags).toEqual({});
	await undo(page, 'Times confirmed.');
	await expect(clock).toBeVisible();
	await expect(panel.getByRole('heading', { name: 'Edit session' })).toBeFocused();
});

test('checks stored overlap, long, future and reversed times on open', async ({ page }) => {
	const long = session(id(20), inventory.id, '2026-11-11T06:00', '2026-11-12T00:00');
	const overlapping = session(id(21), repair.id, '2026-11-11T07:30', '2026-11-11T08:00');
	const future = session(id(22), repair.id, '2026-11-12T21:00', '2026-11-12T20:45');
	await setup(page, { session: [long, overlapping, future] });
	await openHistory(page, '2026-11-11');
	await trailRow(page, inventory.name).click();
	const panel = editor(page);
	await expect(panel.getByText('Overlaps 修复洗手台 by 30m')).toBeVisible();
	await expect(panel.getByText('This session is longer than 16 hours.')).toBeVisible();
	const end = panel.getByLabel('End', { exact: true });
	await end.fill('2026-11-11T07:00');
	await end.blur();
	await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
	await expect(panel.getByText('Overlaps 修复洗手台 by 30m')).toHaveCount(0);
	await expect(panel.getByText('This session is longer than 16 hours.')).toHaveCount(0);

	await openHistory(page);
	await trailRow(page, repair.name).click();
	await expect(panel.getByText('This session starts in the future.')).toBeVisible();
	await expect(panel.getByText('End must be after start.')).toBeVisible();
});

test('a long running session points to End and simultaneous runs can be resolved on Home', async ({
	page,
}) => {
	const first = session(id(20), inventory.id, '2026-11-12T09:00', null);
	const second = session(id(21), repair.id, '2026-11-12T19:30', null);
	await setup(page, { session: [first, second] });
	await openHistory(page);
	await trailRow(page, inventory.name).click();
	const panel = editor(page);
	await expect(panel.getByText('Running for 11h 20m.')).toBeVisible();
	await panel.getByRole('button', { name: 'Edit end time' }).click();
	await expect(panel.getByLabel('End', { exact: true })).toBeFocused();
	await expect(panel.getByText('Another session is running at the same time.')).toBeVisible();
	await panel.getByRole('button', { name: 'Resolve on Home' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByText('Two sessions are running.')).toBeVisible();
	await openHistory(page);
	await trailRow(page, inventory.name).click();
	const end = panel.getByLabel('End', { exact: true });
	await panel.getByRole('button', { name: 'Edit end time' }).click();
	await end.fill('2026-11-12T19:00');
	await end.blur();
	await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
	await expect(panel.getByText('Running for 11h 20m.')).toHaveCount(0);
	await expect(panel.getByText('Another session is running at the same time.')).toHaveCount(0);
	expect(await recorded(page, 'session', first.id)).toMatchObject({
		end_at: at('2026-11-12T19:00'),
	});
});

test('keeps or deletes a session with a deletion conflict and restores both with Undo', async ({
	page,
}, testInfo) => {
	const affected = session(id(20), inventory.id, '2026-11-12T09:00', '2026-11-12T10:00');
	const deletion = conflict(id(30), affected.id, 'deleted_at', null, +now - 60_000);
	await setup(page, { session: [affected], conflict: [deletion] });
	await openHistory(page);
	await trailRow(page, inventory.name).click();
	const panel = editor(page);
	const group = panel.getByRole('group', { name: 'Resolve sync conflict' });
	await expect(group.getByText('Other details were changed on two devices.')).toBeVisible();
	await group.getByRole('button', { name: 'Keep session' }).click();
	await expect(group).toHaveCount(0);
	expect(await recorded(page, 'session', affected.id)).toMatchObject({ deleted_at: null });
	expect(await recorded(page, 'conflict', deletion.id)).toMatchObject({
		resolved_at: expect.any(Number),
	});
	await undo(page, 'Kept the current value.');

	await group.getByRole('button', { name: 'Delete session' }).click();
	await expect(panel.getByRole('heading', { name: 'Edit session' })).toHaveCount(0);
	const afterClose =
		testInfo.project.name === 'chromium'
			? page.getByRole('complementary', { name: 'Session editor' })
			: page.locator('main h1');
	await expect(afterClose).toBeFocused();
	await expect(trailRow(page, inventory.name)).toHaveCount(0);
	await expect(toast(page, 'Session deleted.')).toBeVisible();
	expect(await recorded(page, 'session', affected.id)).toMatchObject({
		deleted_at: expect.any(Number),
	});
	expect(await recorded(page, 'conflict', deletion.id)).toMatchObject({
		resolved_at: expect.any(Number),
	});
	await undo(page, 'Session deleted.');
	await expect(trailRow(page, inventory.name)).toBeVisible();
	expect(await recorded(page, 'session', affected.id)).toMatchObject({ deleted_at: null });
	expect(await recorded(page, 'conflict', deletion.id)).toMatchObject({ resolved_at: null });
});
