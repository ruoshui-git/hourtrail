import { expect, test, type Page } from '@playwright/test';
import { newId, WORK_TYPE_ID, type RecordOf } from '../packages/core/src/index';
import { dismissInstallHint, seed } from './helpers/acceptance';
import { patchScenarioRecord, scenarioSnapshot, seedRecords } from './helpers/scenarios';

const inventory = '库存管理系统开发';
const temple = '第1寺院';
const now = Date.parse('2026-12-03T15:00:00Z');

function common() {
	return {
		id: newId(),
		rev: 0,
		created_at: now,
		updated_at: now,
		updated_by: '',
		deleted_at: null,
	};
}

function workItem(
	name: string,
	fields: Partial<RecordOf<'work_item'>> = {},
): RecordOf<'work_item'> {
	return {
		...common(),
		name,
		description: '',
		type_id: WORK_TYPE_ID,
		project_id: null,
		place_id: null,
		pinned_at: null,
		pin_sort: 0,
		archived_at: null,
		...fields,
	};
}

async function openSeeded(
	page: Page,
	path: string,
	items: RecordOf<'work_item'>[],
	recent?: string,
) {
	await page.clock.setFixedTime(now);
	await seed(page, 'empty');
	await seedRecords(page, {
		work_item: items,
		session: recent
			? [
					{
						...common(),
						work_item_id: recent,
						type_id: WORK_TYPE_ID,
						start_at: now - 75 * 60_000,
						end_at: now - 15 * 60_000,
						start_tz: 'America/New_York',
						end_tz: 'America/New_York',
						note: '',
						source: 'manual',
						place_id: null,
						place_state: 'none',
						place_candidates: [],
						flags: {},
						origin_device_id: 'seed',
					},
				]
			: [],
	});
	await page.goto(path);
	await dismissInstallHint(page);
}

function actions(page: Page, name: string) {
	return page.getByRole('button', { name: `Actions for ${name}`, exact: true });
}

function pinnedRegion(page: Page) {
	return page.getByRole('region', { name: 'Pinned', exact: true });
}

async function expectPinned(page: Page, names: string[]) {
	const triggers = pinnedRegion(page).getByRole('button', { name: /^Actions for / });
	await expect
		.poll(() => triggers.evaluateAll((rows) => rows.map((row) => row.ariaLabel)))
		.toEqual(names.map((name) => `Actions for ${name}`));
}

async function choose(page: Page, name: string, label: string) {
	await actions(page, name).click();
	await page.getByRole('menuitem', { name: label, exact: true }).click();
}

function toast(page: Page, message: string) {
	return page.getByRole('group').filter({ has: page.getByText(message, { exact: true }) });
}

async function readItem(page: Page, id: string) {
	return (await scenarioSnapshot(page)).work_item?.find((row) => row.id === id);
}

test('the Pinned switch saves without blur and description edits preserve a concurrent pin', async ({
	page,
}) => {
	const item = workItem(inventory);
	await openSeeded(page, `/items/${item.id}`, [item]);
	const pinned = page.getByRole('switch', { name: 'Pinned' });
	const description = page.getByLabel('Description');
	await expect(pinned).not.toBeChecked();
	await description.focus();
	// Native activation fires the checked-change handler while focus stays on the earlier field.
	await pinned.evaluate((button: HTMLButtonElement) => button.click());
	await expect(pinned).toBeChecked();
	await expect(description).toBeFocused();
	await expect.poll(() => readItem(page, item.id)).toMatchObject({ pinned_at: now, pin_sort: 1 });
	await toast(page, 'Pinned to Home').getByRole('button', { name: 'Undo' }).click();
	await expect(pinned).not.toBeChecked();
	await expect.poll(() => readItem(page, item.id)).toMatchObject({ pinned_at: null, pin_sort: 0 });

	const externalPin = { pinned_at: now - 60_000, pin_sort: 4 };
	await patchScenarioRecord(page, 'work_item', item.id, externalPin);
	await description.fill('设备同步后更新');
	await description.press('Tab');
	await expect
		.poll(() => readItem(page, item.id))
		.toMatchObject({ description: '设备同步后更新', ...externalPin });
	await expect(pinned).toBeChecked();
});

test('a failed pin write leaves the switch on its committed value and offers no Undo', async ({
	page,
}) => {
	const item = workItem(temple);
	await openSeeded(page, `/items/${item.id}`, [item]);
	await page.evaluate(() => {
		const add = IDBObjectStore.prototype.add;
		IDBObjectStore.prototype.add = function (value, key) {
			if (this.name === 'outbox' && value?.mutation?.fields?.pinned_at) {
				throw new DOMException('Test write failure', 'QuotaExceededError');
			}
			return add.call(this, value, key);
		};
	});
	const pinned = page.getByRole('switch', { name: 'Pinned' });
	await pinned.click();
	const failure = toast(page, "Couldn't update pinned items.");
	await expect(failure).toBeVisible();
	await expect(failure.getByRole('button', { name: 'Undo' })).toHaveCount(0);
	await expect(pinned).not.toBeChecked();
	await expect(pinned).toBeEnabled();
	expect(await readItem(page, item.id)).toMatchObject({ pinned_at: null, pin_sort: 0 });
});

test('Home appends recent pins and Items moves them in the full order under search', async ({
	page,
}) => {
	const first = workItem(inventory, { pinned_at: now - 100, pin_sort: 2 });
	const middle = workItem('Maintenance', { pinned_at: now - 200, pin_sort: 8 });
	const last = workItem(temple);
	await openSeeded(page, '/', [first, middle, last], last.id);
	await expectPinned(page, [inventory, 'Maintenance']);

	await actions(page, inventory).click();
	await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await choose(page, temple, 'Pin to Home');
	await expectPinned(page, [inventory, 'Maintenance', temple]);
	await expect(
		pinnedRegion(page).getByRole('button', { name: `Actions for ${temple}` }),
	).toBeFocused();

	await page.getByRole('link', { name: 'Items', exact: true }).click();
	await expect(page).toHaveURL('/items');
	await expectPinned(page, [inventory, 'Maintenance', temple]);
	const search = page.getByLabel('Search work items');
	await search.fill('第1');
	await expectPinned(page, [temple]);
	await actions(page, temple).click();
	await expect(page.getByRole('menuitem', { name: 'Move down' })).toBeDisabled();
	await page.getByRole('menuitem', { name: 'Move up' }).click();
	const moved = toast(page, 'Pins reordered');
	await expect(moved).toBeVisible();
	await expect(actions(page, temple)).toBeFocused();
	await search.clear();
	await expectPinned(page, [inventory, temple, 'Maintenance']);
	await moved.getByRole('button', { name: 'Undo' }).click();
	await expectPinned(page, [inventory, 'Maintenance', temple]);

	await page.getByRole('link', { name: 'Home', exact: true }).click();
	await expect(page).toHaveURL('/');
	await choose(page, temple, 'Unpin from Home');
	await expectPinned(page, [inventory, 'Maintenance']);
	const recent = page.getByRole('region', { name: 'Recent' });
	await expect(recent.getByRole('button', { name: `Actions for ${temple}` })).toBeFocused();

	await pinnedRegion(page)
		.getByRole('button', { name: `Start ${inventory}` })
		.click();
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	const picker = page.getByRole('dialog', { name: 'Switch activity' });
	await expect(picker.getByRole('button', { name: `Details for ${inventory}` })).toBeVisible();
	await expect(picker.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
});

test('Items pins from its row menu, archived items have no action, and Home restores heading focus', async ({
	page,
}) => {
	const item = workItem(inventory);
	const archivedPin = { pinned_at: now - 10, pin_sort: 9 };
	const archived = workItem(temple, { ...archivedPin, archived_at: now });
	await openSeeded(page, '/items', [item, archived]);

	await choose(page, inventory, 'Pin to Home');
	await expectPinned(page, [inventory]);
	await expect(actions(page, inventory)).toBeFocused();
	await choose(page, inventory, 'Unpin from Home');
	await expect(
		page.getByRole('region', { name: 'No project' }).getByRole('button', {
			name: `Actions for ${inventory}`,
		}),
	).toBeFocused();
	await choose(page, inventory, 'Pin to Home');
	await expectPinned(page, [inventory]);
	await page.getByRole('button', { name: 'Archived (1)', exact: true }).click();
	await expect(actions(page, temple)).toHaveCount(0);
	await page.getByRole('button', { name: `Details for ${temple}`, exact: true }).click();
	await expect(page.getByRole('switch', { name: 'Pinned' })).toBeDisabled();
	expect(await readItem(page, archived.id)).toMatchObject(archivedPin);

	await page.getByRole('link', { name: 'Home', exact: true }).click();
	await expect(page).toHaveURL('/');
	await choose(page, inventory, 'Unpin from Home');
	const heading = pinnedRegion(page).getByRole('heading', { name: 'Pinned', exact: true });
	await expect(heading).toBeFocused();
	await expect(actions(page, inventory)).toHaveCount(0);
	await toast(page, 'Unpinned').last().getByRole('button', { name: 'Undo' }).click();
	await expectPinned(page, [inventory]);
});

test('keyboard moves keep focus on the moved row and the Pinned switch keeps focus (M6R-01, M6R-02)', async ({
	page,
}) => {
	// Equal ranks: moving the second item up leaves its own pin_sort at 1, so focus must follow
	// the row's position rather than its rank.
	const first = workItem(inventory, { pinned_at: now - 200, pin_sort: 1 });
	const second = workItem(temple, { pinned_at: now - 100, pin_sort: 1 });
	await openSeeded(page, '/', [first, second]);
	await expectPinned(page, [inventory, temple]);

	await actions(page, inventory).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('menuitem', { name: 'Move down', exact: true }).press('Enter');
	await expectPinned(page, [temple, inventory]);
	await expect(actions(page, inventory)).toBeFocused();

	await actions(page, inventory).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('menuitem', { name: 'Move up', exact: true }).press('Enter');
	await expectPinned(page, [inventory, temple]);
	await expect(actions(page, inventory)).toBeFocused();

	await page.goto('/items');
	await expectPinned(page, [inventory, temple]);
	await actions(page, inventory).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('menuitem', { name: 'Move down', exact: true }).press('Enter');
	await expectPinned(page, [temple, inventory]);
	await expect(actions(page, inventory)).toBeFocused();

	await page.goto(`/items/${second.id}`);
	const pinned = page.getByRole('switch', { name: 'Pinned' });
	await expect(pinned).toBeChecked();
	await pinned.focus();
	await page.keyboard.press('Space');
	await expect(pinned).not.toBeChecked();
	await expect.poll(() => readItem(page, second.id)).toMatchObject({ pinned_at: null });
	await expect(pinned).toBeFocused();
});
