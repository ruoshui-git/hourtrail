import { expect, test, type Page } from '@playwright/test';

// Device in Halifax (UTC-4 in November), synced reporting zone New York (UTC-5): one hour apart.
test.use({ timezoneId: 'America/Halifax', locale: 'en-US', viewport: { width: 390, height: 844 } });

const START = Date.parse('2026-11-12T14:00:37Z');
const END = Date.parse('2026-11-12T16:00:00Z');

async function readSession(page: Page) {
	return page.evaluate(async () => {
		const request = indexedDB.open('hourtrail');
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const all = await new Promise<
			{ note: string; start_at: number; end_at: number; start_tz: string; end_tz: string }[]
		>((resolve, reject) => {
			const get = database.transaction('session').objectStore('session').getAll();
			get.onsuccess = () => resolve(get.result);
			get.onerror = () => reject(get.error);
		});
		database.close();
		const session = all.find((s) => s.note === 'editor zone fixture')!;
		return {
			start_at: session.start_at,
			end_at: session.end_at,
			start_tz: session.start_tz,
			end_tz: session.end_tz,
		};
	});
}

test('opening and closing the editor never moves a session; it shows device-zone times', async ({
	page,
}) => {
	await page.clock.install({ time: new Date('2026-11-12T20:00:00Z') });
	await page.goto('/dev/seed?scenario=idle');
	await expect(page.locator('[data-seed-status]')).toHaveText('Seeded idle');
	await page.evaluate(
		async ({ start, end }) => {
			const request = indexedDB.open('hourtrail');
			const database = await new Promise<IDBDatabase>((resolve, reject) => {
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			});
			const tx = database.transaction(['setting', 'session', 'work_item'], 'readwrite');
			tx.objectStore('setting').put({
				id: 'reporting_tz',
				value: 'America/New_York',
				rev: 1,
				updated_by: 'test',
				created_at: Date.now(),
				updated_at: Date.now(),
				deleted_at: null,
			});
			const sessions = tx.objectStore('session').getAll();
			sessions.onsuccess = () => {
				const session = sessions.result[0]!;
				session.start_at = start;
				session.end_at = end;
				session.start_tz = 'Asia/Tokyo';
				session.end_tz = 'Asia/Tokyo';
				session.note = 'editor zone fixture';
				tx.objectStore('session').put(session);
				if (session.work_item_id) {
					const items = tx.objectStore('work_item');
					const itemRequest = items.get(session.work_item_id);
					itemRequest.onsuccess = () => {
						itemRequest.result.name = '库存管理系统开发';
						items.put(itemRequest.result);
					};
				}
			};
			await new Promise<void>((resolve, reject) => {
				tx.oncomplete = () => resolve();
				tx.onerror = () => reject(tx.error);
			});
			database.close();
		},
		{ start: START, end: END },
	);
	// History labels rows in the reporting zone (New York); the editor must show device time.
	await page.goto('/history');
	await page
		.getByRole('dialog', { name: 'Add Hourtrail to your Home Screen' })
		.getByRole('button', { name: 'Not now' })
		.click({ timeout: 4000 })
		.catch(() => {});
	const row = page.getByRole('button', { name: /库存管理系统开发, 9:00 AM to 11:00 AM/ });
	const before = await readSession(page);
	expect(before).toEqual({
		start_at: START,
		end_at: END,
		start_tz: 'Asia/Tokyo',
		end_tz: 'Asia/Tokyo',
	});

	for (let round = 0; round < 3; round++) {
		await row.click();
		const editor = page.getByRole('dialog', { name: 'Edit session' });
		await expect(editor).toBeVisible();
		const startInput = editor.getByLabel('Start');
		const endInput = editor.getByLabel('End');
		await expect(startInput).toHaveValue('2026-11-12T10:00');
		await expect(endInput).toHaveValue('2026-11-12T12:00');
		await startInput.focus();
		await endInput.focus();
		await editor.getByRole('button', { name: 'Close' }).click();
		await expect(editor).toHaveCount(0);
		expect(await readSession(page)).toEqual(before);
	}

	await row.click();
	const editor = page.getByRole('dialog', { name: 'Edit session' });
	const startInput = editor.getByLabel('Start');
	await startInput.fill('2026-11-12T10:15');
	await startInput.blur();
	await expect
		.poll(() => readSession(page))
		.toEqual({ ...before, start_at: Date.parse('2026-11-12T14:15:00Z') });
	await editor.getByRole('button', { name: 'Close' }).click();
	await page.getByRole('button', { name: /库存管理系统开发, 9:15 AM to 11:00 AM/ }).click();
	await expect(page.getByRole('dialog', { name: 'Edit session' }).getByLabel('Start')).toHaveValue(
		'2026-11-12T10:15',
	);
});
