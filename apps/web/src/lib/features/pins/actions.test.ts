import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { newId, orderPinned, WORK_TYPE_ID } from '@hourtrail/core';
import { afterEach, expect, it, vi } from 'vitest';
import { createRepo } from '$lib/db/repo';
import { openDb } from '$lib/db/schema';
import type { HourtrailDB } from '$lib/db/schema';
import { applyPinAction, undoPinAction } from './actions';

const databases: HourtrailDB[] = [];
function fixture() {
	const db = openDb(`pins-${newId()}`);
	databases.push(db);
	const repo = createRepo(db);
	const createItem = (name: string, rank?: number) =>
		repo.create('work_item', {
			name,
			description: '',
			type_id: WORK_TYPE_ID,
			project_id: null,
			place_id: null,
			pinned_at: rank === undefined ? null : Date.now(),
			pin_sort: rank ?? 0,
			archived_at: null,
		});
	return { db, repo, createItem };
}

afterEach(async () => {
	vi.restoreAllMocks();
	await Promise.all(databases.splice(0).map((db) => db.delete()));
});

it('skips stale actions on a tombstone or archived item without writing the outbox', async () => {
	const { db, repo, createItem } = fixture();
	const deleted = await createItem('库存管理系统开发');
	const archived = await createItem('第1寺院', 2);
	await repo.remove('work_item', deleted.id);
	await repo.update('work_item', archived.id, { archived_at: Date.now() });
	const outbox = await db.outbox.toArray();

	expect(await applyPinAction(db, repo, deleted.id, { pinned: true })).toBeNull();
	expect(await applyPinAction(db, repo, archived.id, { pinned: false })).toBeNull();
	expect(await applyPinAction(db, repo, archived.id, { direction: -1 })).toBeNull();
	expect(await db.work_item.get(deleted.id)).toMatchObject({
		deleted_at: expect.any(Number),
		pinned_at: null,
	});
	expect(await db.work_item.get(archived.id)).toMatchObject({
		pinned_at: archived.pinned_at,
		pin_sort: archived.pin_sort,
	});
	expect(await db.outbox.toArray()).toEqual(outbox);
});

it('keeps the planning read and repository write locked against an intervening deletion', async () => {
	const { db, repo, createItem } = fixture();
	const item = await createItem('库存管理系统开发');
	const editMany = repo.editMany;
	let deletion: ReturnType<typeof repo.remove> | undefined;
	vi.spyOn(repo, 'editMany').mockImplementation((...args) => {
		deletion = Dexie.ignoreTransaction(() => repo.remove('work_item', item.id));
		return editMany(...args);
	});

	expect(await applyPinAction(db, repo, item.id, { pinned: true })).not.toBeNull();
	await deletion;
	const writes = (await db.outbox.toArray()).map(({ mutation }) => mutation.kind);
	expect(writes).toEqual(['put', 'patch', 'delete']);
	expect(await db.work_item.get(item.id)).toMatchObject({ deleted_at: expect.any(Number) });
	expect(await db.conflict.count()).toBe(0);
});

it('returns one undo for a multi-item move and leaves later deletions and archives intact', async () => {
	const { db, repo, createItem } = fixture();
	const first = await createItem('库存管理系统开发', 5);
	const second = await createItem('第1寺院', 7);
	const third = await createItem('Maintenance', 9);
	const undo = await applyPinAction(db, repo, second.id, { direction: -1 });
	expect(undo?.mutations.map((mutation) => mutation.record_id)).toEqual([
		second.id,
		first.id,
		third.id,
	]);
	expect(orderPinned(await db.work_item.toArray()).map(({ pin_sort }) => pin_sort)).toEqual([
		1, 2, 3,
	]);

	await repo.remove('work_item', first.id);
	await repo.update('work_item', third.id, { archived_at: Date.now() });
	const beforeUndo = await db.outbox.count();
	await undoPinAction(db, repo, undo!);
	expect(await db.work_item.get(first.id)).toMatchObject({
		deleted_at: expect.any(Number),
		pin_sort: 2,
	});
	expect(await db.work_item.get(third.id)).toMatchObject({
		archived_at: expect.any(Number),
		pin_sort: 3,
	});
	expect(await db.work_item.get(second.id)).toMatchObject({ pin_sort: 7 });
	expect(await db.outbox.count()).toBe(beforeUndo + 1);
	expect(await db.conflict.count()).toBe(0);
});
