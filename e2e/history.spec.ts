import { expect, test } from '@playwright/test';
import { dismissInstallHint, seed } from './helpers/acceptance';
import { seedRecords } from './helpers/scenarios';

test('History fits the short date at 390px and uses the long form at 768px', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.clock.setFixedTime(new Date('2026-11-12T20:00:00-05:00'));
	await seed(page, 'empty');
	await page.goto('/history?day=2026-09-30');
	await dismissInstallHint(page);
	const button = page.getByRole('button', {
		name: 'Wednesday, September 30, choose a day',
		exact: true,
	});
	const short = button.getByText('Wed, Sep 30', { exact: true });
	const long = button.getByText('Wednesday, September 30', { exact: true });
	await expect(short).toBeVisible();
	await expect(long).toBeHidden();
	expect(await short.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
	await page.setViewportSize({ width: 768, height: 844 });
	await expect(long).toBeVisible();
	await expect(short).toBeHidden();
});

test('History refreshes the fallback device zone and today on becoming visible', async ({
	page,
}) => {
	await page.clock.setFixedTime(new Date('2026-11-12T06:50:00Z'));
	await seed(page, 'empty');
	await seedRecords(page, {
		setting: [
			{ id: 'reporting_tz', value: null, rev: 0, created_at: 0, updated_at: 0, deleted_at: null },
		],
	});
	await page.goto('/history');
	await dismissInstallHint(page);
	const nov12 = page.getByRole('button', { name: 'Thursday, November 12, choose a day' });
	const nov11 = page.getByRole('button', { name: 'Wednesday, November 11, choose a day' });
	await expect(nov12).toBeVisible();
	await page.evaluate(() => {
		const original = Intl.DateTimeFormat.prototype.resolvedOptions;
		Intl.DateTimeFormat.prototype.resolvedOptions = function () {
			return { ...original.call(this), timeZone: 'America/Los_Angeles' };
		};
		document.dispatchEvent(new Event('visibilitychange'));
	});
	await expect(nov11).toBeVisible();
	await expect(page.getByText(/Days are shown in/)).toHaveCount(0);

	await page.clock.setFixedTime(new Date('2026-11-12T08:10:00Z'));
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(nov12).toBeVisible();
});

test('History navigates days, shows gaps, opens sessions, and splits midnight sessions', async ({
	page,
}) => {
	// Pin the clock to an evening: the headings below are for Thursday, November 12, and
	// at 20:00 the idle fixture has no midnight crossing of its own (only the one moved below).
	await page.clock.install({ time: new Date('2026-11-12T20:00:00-05:00') });
	await page.goto('/dev/seed?scenario=idle');
	await page.waitForURL('**/dev/seed**');
	await expect(page.locator('[data-seed-status]')).toHaveText('Seeded idle');
	// The shared idle fixture has no 60-minute gap today; lower this test-only setting
	// so its existing 10-minute break exercises the Add affordance.
	await page.evaluate(async () => {
		const request = indexedDB.open('hourtrail');
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const tx = db.transaction('setting', 'readwrite');
		tx.objectStore('setting').put({
			id: 'long_gap_min',
			value: 10,
			rev: 1,
			updated_by: 'test',
			created_at: Date.now(),
			updated_at: Date.now(),
			deleted_at: null,
		});
		tx.objectStore('setting').put({
			id: 'reporting_tz',
			value: 'America/New_York',
			rev: 1,
			updated_by: 'test',
			created_at: Date.now(),
			updated_at: Date.now(),
			deleted_at: null,
		});
		await new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});
	// Move one seeded session across local midnight before History's live read starts.
	await page.evaluate(async () => {
		const request = indexedDB.open('hourtrail');
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const tx = db.transaction('session', 'readwrite');
		const store = tx.objectStore('session');
		const sessions = store.getAll();
		sessions.onsuccess = () => {
			const session = sessions.result[0]!;
			session.start_at = new Date('2026-11-11T22:00:00-05:00').getTime();
			session.end_at = new Date('2026-11-12T02:00:00-05:00').getTime();
			session.start_tz = 'America/New_York';
			session.end_tz = 'America/New_York';
			store.put(session);
		};
		await new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
		});
		db.close();
	});
	await page.goto('/history');
	await expect(page.getByRole('heading', { name: /Thursday, November 12/i })).toBeVisible();
	const notNow = page.getByRole('button', { name: 'Not now' });
	await notNow.waitFor({ state: 'visible', timeout: 2000 }).catch(() => undefined);
	if (await notNow.isVisible().catch(() => false)) await notNow.click();
	await expect(
		page.locator('button.session').filter({ hasText: 'Building Maintenance' }),
	).toBeVisible();
	await expect(page.getByText(/not recorded/).first()).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add', exact: true }).first()).toBeEnabled();
	await page.getByRole('button', { name: 'Previous day' }).click();
	await expect(page.getByRole('heading', { name: /Wednesday, November 11/i })).toBeVisible();
	const openPicker = page.getByRole('button', { name: 'Wednesday, November 11, choose a day' });
	const chooseToday = page
		.getByRole('dialog', { name: 'Choose a day' })
		.getByRole('button', { name: 'Today' });
	await openPicker.click();
	await chooseToday.click();
	await expect(page.getByRole('heading', { name: /Thursday, November 12/i })).toBeVisible();
	await expect(page.getByRole('button', { name: /Continued from yesterday/ })).toHaveCount(1);
	await page.getByRole('button', { name: 'Previous day' }).click();
	await expect(page.getByRole('heading', { name: /Wednesday, November 11/i })).toBeVisible();
	await expect(page.getByRole('button', { name: /Continues tomorrow/ })).toHaveCount(1);
	await openPicker.click();
	await chooseToday.click();
	await expect(page.getByRole('heading', { name: /Thursday, November 12/i })).toBeVisible();
	const session = page.locator('button.session').filter({ hasText: 'Building Maintenance' });
	await expect(session).toBeVisible();
	await expect(session).toHaveAttribute('type', 'button');
});
