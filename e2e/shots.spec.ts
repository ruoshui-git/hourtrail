import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Conflict } from '../packages/core/src/index';
import { readRecords } from './helpers/acceptance';
import { SHOT_ROUTES } from './shots.routes';

const directory =
	process.env.HT_SHOTS_DIR ??
	(process.env.HT_RUN_DIR ? `${process.env.HT_RUN_DIR}/shots` : 'shots');

const conflictedItemName = '库存管理系统开发';

async function seedSessionConflict(page: Page) {
	const records = await readRecords(page);
	const item = records.work_item.find((row) => row.name === conflictedItemName);
	const session = records.session.find((row) => row.work_item_id === item?.id);
	if (!session || session.end_at === null)
		throw new Error('Expected a completed inventory session');
	const conflict: Conflict = {
		id: '00000000-0000-7000-8000-000000000001',
		rev: 1,
		created_at: session.end_at,
		updated_at: session.end_at,
		updated_by: 'screenshot-device',
		deleted_at: null,
		entity: 'session',
		record_id: session.id,
		field: 'end_at',
		kept_value: session.end_at,
		other_value: session.end_at - 15 * 60_000,
		kept_device: 'This device',
		other_device: 'Other device',
		at: session.end_at,
		resolved_at: null,
	};
	await page.evaluate(async (record) => {
		const request = indexedDB.open('hourtrail');
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		try {
			await new Promise<void>((resolve, reject) => {
				const transaction = db.transaction('conflict', 'readwrite');
				transaction.oncomplete = () => resolve();
				transaction.onabort = () => reject(transaction.error);
				transaction.objectStore('conflict').add(record);
			});
		} finally {
			db.close();
		}
	}, conflict);
}

for (const route of SHOT_ROUTES) {
	test(route.name, async ({ page }, testInfo) => {
		// A fixed clock makes elapsed times, today's ribbon and dates repeatable.
		await page.clock.setFixedTime(new Date('2026-11-12T10:30:00-05:00'));
		if (route.seed) {
			await page.goto(`/dev/seed?scenario=${route.seed}`);
			await expect(page.locator('[data-seed-status]')).toHaveText(`Seeded ${route.seed}`);
		}
		if (route.fixture === 'session-conflict') await seedSessionConflict(page);
		await page.goto(route.path);
		await expect(page.locator('main h1')).toBeVisible();
		// Live queries fill the page asynchronously after the heading renders: wait
		// until the main content stops changing (checked every 250 ms, up to 5 s).
		let previous = '';
		for (let i = 0; i < 20; i++) {
			const text = await page.locator('main').innerText();
			if (text === previous) break;
			previous = text;
			await page.waitForTimeout(250);
		}
		// SvelteKit's SPA fallback mounts asynchronously. A usable control proves hydration.
		if (route.name === 'gallery') {
			await expect(page.getByRole('radio', { name: 'System', exact: true })).toBeChecked();
			await expect(page.getByRole('heading', { name: 'Choices', exact: true })).toBeVisible();
			await expect(page.getByLabel('Work item', { exact: true })).toHaveValue('库存管理系统开发');
		}
		await page.evaluate(() => document.fonts.ready);
		if (route.name === 'gallery') {
			await page.getByRole('radio', { name: 'Dark', exact: true }).click();
			await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
			await page.getByRole('radio', { name: 'Light', exact: true }).click();
			await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
			await page.getByRole('radio', { name: 'System', exact: true }).click();
			await expect(page.locator('html')).not.toHaveAttribute('data-theme');

			const input = page.getByRole('textbox', { name: 'Work item', exact: true });
			expect((await input.boundingBox())?.height).toBe(48);
			// Every single-line control is 48 px, whichever column or state it is in.
			const heights = await page
				.locator('main input:not([type=checkbox]):not([type=radio]), main select')
				.evaluateAll((els) =>
					els.map((el) => ({
						label: el.id || el.getAttribute('aria-label') || el.outerHTML.slice(0, 60),
						height: Math.round(el.getBoundingClientRect().height),
					})),
				);
			expect(heights.length).toBeGreaterThan(5);
			expect(heights.filter((h) => h.height !== 48)).toEqual([]);
			expect(
				(await page.getByRole('button', { name: 'Start', exact: true }).boundingBox())?.height,
			).toBe(60);
			const note = page.getByRole('textbox', { name: 'Note', exact: true });
			const original = await note.inputValue();
			const initialHeight = (await note.boundingBox())!.height;
			await note.fill(Array(12).fill('库存管理系统开发 at 第1寺院').join('\n'));
			await expect
				.poll(async () => (await note.boundingBox())!.height)
				.toBeGreaterThan(initialHeight);
			await note.fill(original);
			await expect.poll(async () => (await note.boundingBox())!.height).toBe(initialHeight);
		}

		if (route.open === 'item' || route.open === 'item-menu') {
			await page.getByRole('button', { name: 'Actions for 库存管理系统开发', exact: true }).click();
			const menu = page.getByRole('menu');
			await expect(menu.getByRole('menuitem', { name: 'Unpin from Home' })).toBeVisible();
			if (route.open === 'item') {
				await menu.getByRole('menuitem', { name: 'Details', exact: true }).click();
				await expect(
					page.getByRole('heading', { name: '库存管理系统开发', exact: true }),
				).toBeVisible();
				await expect(page.getByRole('switch', { name: 'Pinned' })).toBeChecked();
			}
		}
		if (route.open === 'history-add') {
			await page.getByRole('button', { name: 'Add session', exact: true }).click();
			const editor = testInfo.project.use.isMobile
				? page.getByRole('dialog', { name: 'Add session' })
				: page.getByRole('complementary', { name: 'Session editor' });
			await expect(editor.getByRole('heading', { name: 'Add session', exact: true })).toBeVisible();
			const reference = editor.getByRole('heading', { name: /^This day/ });
			await expect(reference).toBeVisible();
			await expect(editor.getByText('New session', { exact: true })).toBeVisible();
			await editor.getByText('New session', { exact: true }).scrollIntoViewIfNeeded();
			await expect(reference).toBeInViewport();
		}
		if (route.name === 'home-idle') {
			await expect(page.getByRole('link', { name: /Yesterday:.*things to check/ })).toHaveCount(0);
		}
		if (route.open === 'day-picker') {
			await page.getByRole('button', { name: /choose a day$/i }).click();
			const picker = page.getByRole('dialog', { name: 'Choose a day' });
			const month = picker.getByRole('grid', { name: 'November 2026' });
			await expect(month).toBeVisible();
			await expect(
				month.getByRole('button', { name: 'Wednesday, November 11, 2026, has sessions' }),
			).toBeFocused();
		}
		if (route.fixture === 'session-conflict') {
			const row = page.getByRole('button', {
				name: new RegExp(`${conflictedItemName}.*Changed on two devices`),
			});
			await expect(row).toBeVisible();
			if (route.open === 'history-conflict') {
				await row.click();
				const editor = testInfo.project.use.isMobile
					? page.getByRole('dialog', { name: 'Edit session' })
					: page.getByRole('complementary', { name: 'Session editor' });
				const conflict = editor.getByRole('group', { name: 'Resolve sync conflict' });
				await conflict.scrollIntoViewIfNeeded();
				await expect(conflict).toBeInViewport({ ratio: 1 });
				await expect(conflict.getByText(/^End time was set on two devices:/)).toBeVisible();
				await expect(conflict.getByRole('button', { name: 'Keep current value' })).toBeVisible();
				await expect(conflict.getByRole('button', { name: 'Use other value' })).toBeVisible();
			}
		}
		await expect(page.locator('main')).not.toBeEmpty();
		await expect(page.locator('body')).toHaveJSProperty(
			'scrollWidth',
			await page.evaluate(() => window.innerWidth),
		);
		const overlay =
			route.path.includes('?open=') || route.open === 'item-menu' || route.open === 'day-picker';
		if (overlay) {
			// Overlays are captured in the viewport, with the open overlay in view.
			const open = page.locator('[role="dialog"], [role="alertdialog"], [role="menu"]').first();
			await expect(open).toBeVisible();
			await open.scrollIntoViewIfNeeded();
		}
		await mkdir(directory, { recursive: true });
		if (route.name === 'gallery') {
			// The whole gallery is taller than the 32767 px screenshot limit at 2x, so
			// capture one image per section (named after its heading order).
			const sections = page.locator('main > section');
			const count = await sections.count();
			expect(count).toBeGreaterThan(5);
			for (let i = 0; i < count; i++) {
				await sections.nth(i).screenshot({
					path: join(
						directory,
						`${route.name}-${String(i + 1).padStart(2, '0')}-${testInfo.project.name}.png`,
					),
					animations: 'disabled',
				});
			}
			return;
		}
		await page.screenshot({
			path: join(directory, `${route.name}-${testInfo.project.name}.png`),
			fullPage: !overlay && route.open !== 'history-add' && route.open !== 'history-conflict',
			animations: 'disabled',
		});
	});
}
