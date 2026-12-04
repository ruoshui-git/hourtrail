import { expect, test, type Page } from '@playwright/test';
import { dismissInstallHint, seed } from './helpers/acceptance';
import { seedRecords } from './helpers/scenarios';

const fixedTime = new Date('2026-11-12T10:30:00-05:00');
const todayTitle = 'Thursday, November 12';
const yesterdayTitle = 'Wednesday, November 11';

const title = (page: Page, date: string) =>
	page.getByRole('button', { name: `${date}, choose a day`, exact: true });
const picker = (page: Page) => page.getByRole('dialog', { name: 'Choose a day', exact: true });

async function openHistory(page: Page, suffix = '') {
	await page.goto(`/history${suffix}`);
	await dismissInstallHint(page);
}

test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(fixedTime);
});

test('every calendar day has a 44 by 44 target on a 320px phone', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await seed(page, 'empty');
	await openHistory(page);
	await title(page, todayTitle).click();
	const days = picker(page).getByRole('gridcell').getByRole('button', { includeHidden: true });
	await expect(days).toHaveCount(30);
	const targets = await days.evaluateAll((buttons) =>
		buttons.map((button) => {
			const { width, height } = button.getBoundingClientRect();
			return { width, height };
		}),
	);
	for (const { width, height } of targets) {
		expect(width).toBeGreaterThanOrEqual(44);
		expect(height).toBeGreaterThanOrEqual(44);
	}
});

test('Enter picks the focused date after the live week start changes', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-12-03T10:30:00-05:00'));
	await seed(page, 'empty');
	await openHistory(page, '?day=2026-12-01');
	await title(page, 'Tuesday, December 1').click();
	const sheet = picker(page);
	const firstWeekday = sheet.getByRole('columnheader').first();
	const december2 = sheet.getByRole('button', { name: 'Wednesday, December 2, 2026', exact: true });
	await expect(firstWeekday).toHaveAccessibleName('Monday');
	await page.keyboard.press('ArrowRight');
	await expect(december2).toBeFocused();

	await seedRecords(page, {
		setting: [
			{ id: 'week_start', value: 7, rev: 1, created_at: 0, updated_at: 0, deleted_at: null },
		],
	});
	// The fixture uses raw IndexedDB. Notify Dexie's live query of the setting change.
	await page.evaluate(() => {
		window.dispatchEvent(
			new CustomEvent('x-storagemutated-1', {
				detail: { 'idb://hourtrail/setting/': { d: 1, from: 'week_start', to: 'week_start' } },
			}),
		);
	});
	await expect(firstWeekday).toHaveAccessibleName('Sunday');
	await expect(december2).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(sheet).toBeHidden();
	await expect(page).toHaveURL(/\?day=2026-12-02$/);
});

test('day arrows stay in place and stop at today and the earliest day', async ({ page }) => {
	await seed(page, 'empty');
	await openHistory(page);
	const nav = page.getByRole('navigation', { name: 'History day navigation' });
	const previous = nav.getByRole('button', { name: 'Previous day', exact: true });
	const next = nav.getByRole('button', { name: 'Next day', exact: true });
	await expect(title(page, todayTitle)).toBeVisible();
	await expect(previous).toBeEnabled();
	await expect(next).toBeDisabled();
	const previousPosition = await previous.boundingBox();
	const nextPosition = await next.boundingBox();
	expect(previousPosition).not.toBeNull();
	expect(nextPosition).not.toBeNull();
	await previous.click();
	await expect(title(page, yesterdayTitle)).toBeVisible();
	await expect(next).toBeEnabled();
	expect(await previous.boundingBox()).toEqual(previousPosition);
	expect(await next.boundingBox()).toEqual(nextPosition);
	await expect(
		page.locator('header').getByRole('button', { name: 'Today', exact: true }),
	).toHaveCount(0);
	await next.click();
	await expect(title(page, todayTitle)).toBeVisible();
	await expect(next).toBeDisabled();

	await page.goto('/history?day=1970-01-01');
	await expect(title(page, 'Thursday, January 1')).toBeVisible();
	await expect(previous).toBeDisabled();
	await expect(next).toBeEnabled();
	await title(page, 'Thursday, January 1').click();
	const sheet = picker(page);
	const earliest = sheet.getByRole('button', { name: 'Thursday, January 1, 1970', exact: true });
	await expect(sheet.getByRole('button', { name: 'Previous month' })).toBeDisabled();
	await expect(earliest).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(earliest).toBeFocused();
	await page.keyboard.press('Shift+PageUp');
	await expect(earliest).toBeFocused();
});

test('invalid, pre-1970 and future day links show today', async ({ page }) => {
	await seed(page, 'empty');
	for (const day of ['not-a-day', '2026-02-29', '1969-12-31', '2026-11-13']) {
		await openHistory(page, `?day=${day}`);
		await expect(title(page, todayTitle)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Next day', exact: true })).toBeDisabled();
	}
});

test('picker marks both parts of a midnight session and restores focus for each close path', async ({
	page,
}) => {
	await seed(page, 'idle');
	await openHistory(page);
	await expect(page.getByText('库存管理系统开发', { exact: true })).toBeVisible();
	await title(page, todayTitle).click();
	const sheet = picker(page);
	const today = sheet.getByRole('button', {
		name: 'Thursday, November 12, 2026, has sessions',
		exact: true,
	});
	const yesterday = sheet.getByRole('button', {
		name: 'Wednesday, November 11, 2026, has sessions',
		exact: true,
	});
	await expect(today).toBeFocused();
	await expect(today).toHaveAttribute('aria-current', 'date');
	await expect(sheet.getByRole('gridcell', { selected: true }).getByRole('button')).toHaveText(
		'12',
	);
	await expect(
		sheet.getByRole('button', { name: 'Tuesday, November 10, 2026', exact: true }),
	).toBeVisible();
	await yesterday.click();
	await expect(sheet).toBeHidden();
	await expect(page).toHaveURL(/\?day=2026-11-11$/);
	const shownTitle = title(page, yesterdayTitle);
	await expect(shownTitle).toBeFocused();
	await expect(page.getByText('修复洗手台', { exact: true })).toBeVisible();
	await expect(page.getByText('夜间检查 第1寺院.', { exact: true })).toBeVisible();

	for (const dismiss of [
		() => sheet.getByRole('button', { name: 'Close', exact: true }).click(),
		() => page.keyboard.press('Escape'),
		() => page.locator('.scrim').click({ position: { x: 12, y: 12 } }),
		() => page.keyboard.press('Enter'),
	]) {
		await shownTitle.click();
		await expect(yesterday).toBeFocused();
		await dismiss();
		await expect(sheet).toBeHidden();
		await expect(shownTitle).toBeFocused();
		await expect(page).toHaveURL(/\?day=2026-11-11$/);
	}
	await shownTitle.click();
	await sheet.getByRole('button', { name: 'Today', exact: true }).click();
	await expect(sheet).toBeHidden();
	await expect(title(page, todayTitle)).toBeFocused();
});

test('month controls and the roving grid keep future days out of navigation and activation', async ({
	page,
}) => {
	await seed(page, 'empty');
	await openHistory(page);
	await title(page, todayTitle).click();
	const sheet = picker(page);
	const previous = sheet.getByRole('button', { name: 'Previous month', exact: true });
	const next = sheet.getByRole('button', { name: 'Next month', exact: true });
	const today = sheet.getByRole('button', { name: 'Thursday, November 12, 2026', exact: true });
	const future = sheet.getByRole('button', { name: 'Friday, November 13, 2026', exact: true });
	const tabStop = sheet.locator('[role="grid"] button[tabindex="0"]');
	await expect(today).toBeFocused();
	await expect(next).toBeDisabled();
	await expect(future).toBeDisabled();
	await future.click({ force: true });
	await expect(sheet).toBeVisible();
	await expect(today).toBeFocused();
	await future.press('Enter');
	await future.press('Space');
	await expect(sheet).toBeVisible();
	await today.focus();
	await page.keyboard.press('ArrowRight');
	await expect(today).toBeFocused();
	await page.keyboard.press('Shift+PageDown');
	await expect(today).toBeFocused();
	await expect(tabStop).toHaveCount(1);
	await expect(tabStop).toHaveText('12');
	await page.keyboard.press('Tab');
	await expect(sheet.getByRole('button', { name: 'Today', exact: true })).toBeFocused();

	await previous.click();
	await expect(sheet.getByRole('grid', { name: 'October 2026' })).toBeVisible();
	await expect(previous).toBeFocused();
	await expect(tabStop).toHaveAccessibleName('Monday, October 12, 2026');
	await next.click();
	await expect(next).toBeDisabled();
	await expect(today).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(tabStop).toHaveAccessibleName('Wednesday, November 11, 2026');
	await page.keyboard.press('Space');
	await expect(sheet).toBeHidden();
	await expect(title(page, yesterdayTitle)).toBeFocused();
});
