import { expect, test, type Page } from '@playwright/test';
import { dismissInstallHint, readRecords, seed } from './helpers/acceptance';

const INVENTORY = '库存管理系统开发';
const TEMPLE = '第1寺院';
const at = (iso: string) => Date.parse(iso);

async function setSessions(page: Page, times: { start: number; end: number | null }[]) {
	await seed(page, 'idle');
	await page.evaluate(
		async ({ times, inventory, temple }) => {
			const request = indexedDB.open('hourtrail');
			const db = await new Promise<IDBDatabase>((resolve, reject) => {
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			});
			const tx = db.transaction(['work_item', 'session'], 'readwrite');
			const itemStore = tx.objectStore('work_item');
			const items = itemStore.getAll();
			items.onsuccess = () => {
				const inventoryItem = items.result.find((item) => item.name === inventory);
				const templeItem = items.result.find((item) => item.name === 'Building Maintenance');
				itemStore.put({ ...templeItem, name: temple, archived_at: Date.now() });
				const store = tx.objectStore('session');
				const sessions = store.getAll();
				sessions.onsuccess = () => {
					store.clear();
					for (const [index, time] of times.entries()) {
						store.put({
							...sessions.result[index],
							work_item_id: (index === 0 ? inventoryItem : templeItem).id,
							start_at: time.start,
							end_at: time.end,
							end_tz: time.end === null ? null : 'America/New_York',
							note: '',
						});
					}
				};
			};
			await new Promise<void>((resolve, reject) => {
				tx.oncomplete = () => resolve();
				tx.onerror = () => reject(tx.error);
			});
			db.close();
		},
		{ times, inventory: INVENTORY, temple: TEMPLE },
	);
}

async function openHistory(page: Page) {
	await page.goto('/history');
	await dismissInstallHint(page);
}

function headerAdd(page: Page) {
	return page.locator('header').getByRole('button', { name: 'Add session', exact: true });
}

function editor(page: Page, mobile: boolean, mode: 'Add' | 'Edit' = 'Add') {
	return mobile
		? page.getByRole('dialog', { name: `${mode} session`, exact: true })
		: page.getByRole('complementary', { name: 'Session editor' });
}

async function clickRibbon(page: Page, hour: number, dayHours: number, mobile: boolean) {
	const ribbon = page.locator('.left-pane .track.add-at');
	const bounds = (await ribbon.boundingBox())!;
	// Tap in the enlarged area above the visible track and the running/now marks.
	const position = { x: (bounds.width * hour) / dayHours, y: 4 };
	if (mobile) await ribbon.tap({ position });
	else await ribbon.click({ position });
}

test('empty History has one Add and shows the prefilled day until Start is cleared', async ({
	page,
	isMobile,
}) => {
	await page.clock.setFixedTime(new Date('2026-11-12T08:34:05-05:00'));
	await seed(page, 'empty');
	await openHistory(page);
	await expect(page.getByText('No sessions on this day.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add session', exact: true })).toHaveCount(1);
	await expect(page.locator('.left-pane .track.add-at')).toHaveCount(0);
	const add = headerAdd(page);
	await add.click();
	const panel = editor(page, isMobile);
	await expect(panel.getByLabel('Start')).toHaveValue('2026-11-12T07:30');
	await expect(panel.getByLabel('End')).toHaveValue('2026-11-12T08:34');
	const reference = panel.getByRole('region', { name: 'This day · Thu, Nov 12' });
	await expect(reference.getByRole('listitem')).toContainText('New session');
	await expect(reference.locator('.draft')).toBeVisible();
	await panel.getByLabel('Start').fill('2026-11-11T22:30');
	await expect(panel.getByRole('region', { name: 'This day · Wed, Nov 11' })).toBeVisible();
	await panel.getByLabel('Start').fill('');
	await expect(panel.getByRole('region', { name: /This day/ })).toHaveCount(0);
	await panel.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(add).toBeFocused();
});

test('ribbon fits around a short session and saves exact seconds in the repeated hour', async ({
	page,
	isMobile,
}) => {
	await page.clock.setFixedTime(new Date('2026-11-01T08:00:00-05:00'));
	const exactStart = at('2026-11-01T01:04:37-05:00');
	const exactEnd = at('2026-11-01T01:44:53-05:00');
	await setSessions(page, [
		{ start: at('2026-11-01T01:02:00-05:00'), end: exactStart },
		{ start: exactEnd, end: at('2026-11-01T02:24:00-05:00') },
	]);
	await openHistory(page);
	await expect(page.locator('.left-pane .session').filter({ hasText: INVENTORY })).toBeVisible();
	await clickRibbon(page, 11, 25, isMobile); // 10 AM EST, after now.
	await expect(page.getByRole('heading', { name: 'Add session', exact: true })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Edit session', exact: true })).toHaveCount(0);
	await clickRibbon(page, 2 + 10 / 60, 25, isMobile); // The second 1:10 AM.
	const panel = editor(page, isMobile);
	await expect(panel.getByLabel('Start')).toHaveValue('2026-11-01T01:04');
	await expect(panel.getByLabel('End')).toHaveValue('2026-11-01T01:44');
	const reference = panel.getByRole('region', { name: 'This day · Sun, Nov 1' });
	await expect(reference.getByRole('listitem')).toHaveText([
		new RegExp(INVENTORY),
		/New session/,
		new RegExp(TEMPLE),
	]);
	await expect(reference.getByRole('button')).toHaveCount(0);
	await expect(reference.locator('.draft')).toBeVisible();
	await panel.getByLabel('Activity type').selectOption({ label: 'Volunteer' });
	await expect(reference.locator('.draft-row .blaze')).toHaveAttribute(
		'style',
		/--ht-blaze-saffron/,
	);
	await panel.getByRole('button', { name: 'Add session', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Add session', exact: true })).toHaveCount(0);
	const added = (await readRecords(page)).session.filter((session) => session.source === 'manual');
	expect(added).toHaveLength(1);
	expect(added[0]).toMatchObject({ start_at: exactStart, end_at: exactEnd });

	await clickRibbon(page, 3 + 10 / 60, 25, isMobile); // Occupied by the session at 第1寺院.
	const edit = editor(page, isMobile, 'Edit');
	await expect(edit.getByRole('heading', { name: 'Edit session', exact: true })).toBeVisible();
	const editReference = edit.getByRole('region', { name: 'This day · Sun, Nov 1' });
	await expect(editReference.getByRole('listitem')).toHaveText([
		new RegExp(INVENTORY),
		/Untitled session/,
		/This session/,
	]);
	await expect(editReference.getByText(TEMPLE)).toHaveCount(0);
});

test('header overlap fallback has a blank End and no running draft', async ({ page, isMobile }) => {
	const cap = '2026-11-12T08:10:23-05:00';
	await page.clock.setFixedTime(new Date(cap));
	await setSessions(page, [{ start: at('2026-11-12T08:00:00-05:00'), end: at(cap) }]);
	await openHistory(page);
	await expect(page.locator('.left-pane .session').filter({ hasText: INVENTORY })).toBeVisible();
	const add = headerAdd(page);
	await add.click();
	const panel = editor(page, isMobile);
	await expect(panel.getByLabel('Start')).toHaveValue('2026-11-12T08:10');
	await expect(panel.getByLabel('End')).toHaveValue('');
	const reference = panel.getByRole('region', { name: 'This day · Thu, Nov 12' });
	await expect(reference.locator('.draft')).toHaveCount(0);
	await expect(reference.locator('.draft-row')).toHaveText(/8:10 AM\s*New session/);
	const save = panel.getByRole('button', { name: 'Add session', exact: true });
	await expect(save).toBeDisabled();
	await panel.getByLabel('End').fill('2026-11-12T08:10');
	await expect(reference.locator('.draft')).toHaveCount(0);
	await expect(save).toBeDisabled();
	await panel.getByLabel('End').fill('2026-11-12T08:12');
	await expect(reference.locator('.draft')).toBeVisible();
	await save.click();
	await expect(add).toBeFocused();
	const added = (await readRecords(page)).session.find((session) => session.source === 'manual');
	expect(added).toMatchObject({ start_at: at(cap), end_at: at('2026-11-12T08:12:00-05:00') });
});

test('History opens a fresh request with each Add and restores the current invoker', async ({
	page,
	isMobile,
}) => {
	await page.clock.setFixedTime(new Date('2026-11-12T14:00:00-05:00'));
	await setSessions(page, [
		{ start: at('2026-11-12T08:00:00-05:00'), end: at('2026-11-12T09:00:00-05:00') },
		{ start: at('2026-11-12T11:00:00-05:00'), end: at('2026-11-12T12:00:00-05:00') },
	]);
	await openHistory(page);
	const gap = page.getByRole('button', { name: 'Add', exact: true });
	await expect(gap).toBeVisible();
	const add = headerAdd(page);
	await add.click();
	const panel = editor(page, isMobile);
	const heading = panel.getByRole('heading', { name: 'Add session', exact: true });
	if (!isMobile) await expect(heading).toBeFocused();
	await expect(panel.getByLabel('Start')).toHaveValue('2026-11-12T12:00');
	await expect(panel.getByLabel('End')).toHaveValue('2026-11-12T13:00');
	await panel.getByLabel('Note').fill(TEMPLE);
	await panel.getByLabel('Activity type').selectOption({ label: 'Volunteer' });
	if (isMobile) await panel.getByRole('button', { name: 'Close', exact: true }).click();
	await gap.click();
	if (!isMobile) {
		await expect(heading).toBeFocused();
		await expect(page.getByRole('dialog', { name: 'Add session' })).toHaveCount(0);
	}
	await expect(panel.getByLabel('Note')).toHaveValue('');
	await expect(panel.getByLabel('Activity type').locator('option:checked')).toHaveText('Work');
	await expect(panel.getByLabel('Start')).toHaveValue('2026-11-12T09:00');
	await expect(panel.getByLabel('End')).toHaveValue('2026-11-12T11:00');
	await panel.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(gap).toBeFocused();
	if (!isMobile) {
		await gap.click();
		await page.locator('.left-pane .session').filter({ hasText: INVENTORY }).click();
		await expect(panel.getByRole('heading', { name: 'Edit session', exact: true })).toBeVisible();
		await expect(panel.getByLabel('Start')).toHaveValue('2026-11-12T08:00');
	}
});

test('changing day clears a desktop Add draft (M6R-04)', async ({ page, isMobile }) => {
	test.skip(isMobile, 'The desktop pane holds drafts; phones use a modal sheet.');
	await page.clock.setFixedTime(new Date('2026-11-12T14:00:00-05:00'));
	await setSessions(page, [
		{ start: at('2026-11-12T08:00:00-05:00'), end: at('2026-11-12T09:00:00-05:00') },
		{ start: at('2026-11-12T11:00:00-05:00'), end: at('2026-11-12T12:00:00-05:00') },
	]);
	await openHistory(page);
	await headerAdd(page).click();
	const panel = editor(page, false);
	await expect(panel.getByRole('heading', { name: 'Add session', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Previous day', exact: true }).click();
	await expect(page).toHaveURL(/day=2026-11-11/);
	await expect(panel.getByRole('heading', { name: 'Add session', exact: true })).toHaveCount(0);
	await expect(panel.getByText('Select a session to see its details.')).toBeVisible();
});
