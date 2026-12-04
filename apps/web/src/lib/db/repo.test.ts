import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	applyMutation,
	buildBackup,
	sessionFixId,
	DEFAULT_ACTIVITY_TYPES,
	ENTITIES,
	newId,
	PERSONAL_TYPE_ID,
	planSplit,
	WORK_TYPE_ID,
} from '@hourtrail/core';
import type { AnyRecord, BackupFile } from '@hourtrail/core';
import { createRepo } from './repo';
import type { UndoToken } from './repo';
import { openDb } from './schema';
import type { HourtrailDB } from './schema';
import { setClockOffset } from '$lib/features/clock/clock';
// Reuse the existing core test dependency; this task may not change manifests.
import fc from 'fast-check';

const databases: HourtrailDB[] = [];
function fixture() {
	const db = openDb(`repo-${newId()}`);
	databases.push(db);
	let now = 1000;
	let zone = 'America/Halifax';
	const repo = createRepo(
		db,
		() => now,
		() => zone,
	);
	return {
		db,
		repo,
		at: (value: number) => {
			now = value;
		},
		zone: (value: string) => {
			zone = value;
		},
	};
}
afterEach(async () => {
	vi.restoreAllMocks();
	setClockOffset(0);
	await Promise.all(databases.splice(0).map((db) => db.delete()));
});
const itemFields = (name: string) => ({
	name,
	description: '',
	type_id: WORK_TYPE_ID,
	project_id: null,
	place_id: null,
	pinned_at: null,
	pin_sort: 0,
	archived_at: null,
});

async function assertReplay(db: HourtrailDB) {
	const records = new Map<string, AnyRecord>();
	for (const row of await db.outbox.toArray()) {
		const m = row.mutation;
		const key = `${m.entity}:${m.record_id}`;
		const result = applyMutation(records.get(key) ?? null, m, { now: row.queued_at });
		if (result.next) records.set(key, result.next);
	}
	for (const entity of ENTITIES) {
		const expected = [...records]
			.filter(([key]) => key.startsWith(`${entity}:`))
			.map(([, record]) => record)
			.sort((a, b) => a.id.localeCompare(b.id));
		const actual = (await db.entity(entity).toArray()).sort((a, b) => a.id.localeCompare(b.id));
		expect(actual).toEqual(expected);
	}
}

describe('repository transactions', () => {
	it('flags sessions started or stopped while the device clock is suspect', async () => {
		const { repo, at } = fixture();
		setClockOffset(3 * 60_000);
		const flagged = await repo.start();
		expect(flagged.session.flags.clock_suspect).toBe(true);
		setClockOffset(0);
		at(2000);
		const stopped = await repo.stop();
		expect(stopped?.session.flags.clock_suspect).toBe(true);
		setClockOffset(0);
		await repo.start();
		setClockOffset(3 * 60_000);
		const stoppedWithSuspectClock = await repo.stop();
		expect(stoppedWithSuspectClock?.session.flags.clock_suspect).toBe(true);

		const other = openDb(`repo-${newId()}`);
		databases.push(other);
		const normal = createRepo(
			other,
			() => 1000,
			() => 'UTC',
		);
		setClockOffset(60_000);
		const ordinary = await normal.start();
		expect(ordinary.session.flags.clock_suspect).toBeUndefined();
	});

	it('starts once, persists every session field and ignores a second tap', async () => {
		const { db, repo, at } = fixture();
		const first = await repo.start();
		expect(first.alreadyRunning).toBe(false);
		expect(first.session).toMatchObject({
			rev: 0,
			created_at: 1000,
			updated_at: 1000,
			updated_by: await repo.deviceId(),
			deleted_at: null,
			start_at: 1000,
			start_tz: 'America/Halifax',
			end_at: null,
			end_tz: null,
			work_item_id: null,
			type_id: WORK_TYPE_ID,
			note: '',
			source: 'live',
			place_id: null,
			place_state: 'none',
			place_candidates: [],
			flags: {},
			origin_device_id: await repo.deviceId(),
		});
		at(2000);
		expect(await repo.start()).toEqual({
			session: first.session,
			alreadyRunning: true,
			undo: { label: 'Start', mutations: [], before: [] },
		});
		expect(await db.session.count()).toBe(1);
		const queue = await db.outbox.toArray();
		expect(queue).toHaveLength(1);
		expect(queue[0]).toMatchObject({ seq: 1, batch_id: null, queued_at: 1000 });
		await assertReplay(db);
	});

	it('serializes twenty concurrent starts across repository/database connections', async () => {
		const { db, repo } = fixture();
		const other = openDb(db.name);
		databases.push(other);
		const second = createRepo(
			other,
			() => 1000,
			() => 'UTC',
		);
		const results = await Promise.all(
			Array.from({ length: 20 }, (_, i) => (i % 2 ? repo : second).start()),
		);
		expect(results.filter((r) => !r.alreadyRunning)).toHaveLength(1);
		expect(new Set(results.map((r) => r.session.id)).size).toBe(1);
		expect(await db.session.count()).toBe(1);
		expect(await db.outbox.count()).toBe(1);
	});

	it('stops with the current zone, queues a patch and undoes the stop', async () => {
		const { db, repo, at, zone } = fixture();
		await repo.start();
		const initialCount = await db.outbox.count();
		at(2000);
		zone('Asia/Tokyo');
		const stopped = (await repo.stop())!;
		expect(stopped.session).toMatchObject({ end_at: 2000, end_tz: 'Asia/Tokyo' });
		expect(await repo.running()).toEqual([]);
		expect((await db.outbox.toArray()).at(-1)?.mutation).toMatchObject({
			kind: 'patch',
			fields: { end_at: { from: null, to: 2000 }, end_tz: { from: null, to: 'Asia/Tokyo' } },
		});
		at(3000);
		await repo.undo(stopped.undo);
		expect(await repo.running()).toHaveLength(1);
		expect((await repo.running())[0]).toMatchObject({ end_at: null, end_tz: null });
		expect((await db.outbox.count()) - initialCount).toBe(2);
		await assertReplay(db);
	});

	it('returns oldest running first, ignores tombstones, and stops the newest', async () => {
		const { db, repo, at } = fixture();
		const first = (await repo.start()).session;
		at(2000);
		const second = await repo.create('session', { ...first, id: newId(), start_at: 2000 });
		at(3000);
		const third = await repo.create('session', { ...first, id: newId(), start_at: 3000 });
		await repo.remove('session', third.id);
		expect((await repo.running()).map((s) => s.id)).toEqual([first.id, second.id]);
		expect((await repo.stop())?.session.id).toBe(second.id);
		await assertReplay(db);
	});

	it('switches at one timestamp and undoes both mutations in reverse order', async () => {
		const { db, repo, at } = fixture();
		const first = (await repo.start()).session;
		at(2000);
		const switched = await repo.switchTo({ workItemId: null });
		expect(switched.stopped?.end_at).toBe(switched.started.start_at);
		expect(switched.started.start_at).toBe(2000);
		expect(switched.undo.mutations.map((m) => m.kind)).toEqual(['patch', 'put']);
		at(3000);
		await repo.undo(switched.undo);
		expect((await repo.running()).map((s) => s.id)).toEqual([first.id]);
		expect((await db.session.get(switched.started.id))?.deleted_at).toBe(3000);
		expect((await db.outbox.toArray()).slice(-2).map((r) => r.mutation.kind)).toEqual([
			'delete',
			'patch',
		]);
		await assertReplay(db);
	});

	it('rolls back the stopped session and first outbox row when switch creation fails', async () => {
		const { db, repo, at } = fixture();
		const before = (await repo.start()).session;
		const queue = await db.outbox.toArray();
		at(2000);
		const add = db.outbox.add.bind(db.outbox);
		vi.spyOn(db.outbox, 'add').mockImplementation((...args) => {
			if (args[0].mutation.kind === 'put') throw new Error('Second half failed');
			return add(...args);
		});
		await expect(repo.switchTo({ workItemId: null })).rejects.toThrow('Second half failed');
		expect(await db.session.toArray()).toEqual([before]);
		expect(await db.outbox.toArray()).toEqual(queue);
	});

	it('rolls back a first write, including the lazy device id, on an outbox failure', async () => {
		const { db, repo } = fixture();
		vi.spyOn(db.outbox, 'add').mockImplementation(() => {
			throw new Error('Disk full');
		});
		await expect(repo.start()).rejects.toThrow('Disk full');
		expect(await db.session.count()).toBe(0);
		expect(await db.outbox.count()).toBe(0);
		expect(await db.local.count()).toBe(0);
	});

	it.each(['库存管理系统开发', '第1寺院', '修复洗手台'])(
		'reuses exact Unicode name %s and undoes named creation',
		async (name) => {
			const { db, repo, at } = fixture();
			const first = await repo.startNamed(name);
			expect(first.workItem.name).toBe(name);
			expect(first.session.work_item_id).toBe(first.workItem.id);
			expect(first.workItem).toMatchObject(itemFields(name));
			await repo.stop();
			at(2000);
			const second = await repo.startNamed(name);
			expect(second.workItem.id).toBe(first.workItem.id);
			expect(await db.work_item.count()).toBe(1);
			await repo.undo(second.undo);
			await repo.undo(first.undo);
			expect((await db.work_item.get(first.workItem.id))?.deleted_at).toBe(2000);
			await assertReplay(db);
		},
	);

	it('matches names case-sensitively and excludes archived or deleted items', async () => {
		const { db, repo } = fixture();
		const upper = await repo.create('work_item', itemFields('Task'));
		const lower = await repo.startNamed('task');
		expect(lower.workItem.id).not.toBe(upper.id);
		await repo.stop();
		await repo.update('work_item', lower.workItem.id, { archived_at: 1000 });
		const next = await repo.startNamed('task');
		expect(next.workItem.id).not.toBe(lower.workItem.id);
		await repo.stop();
		await repo.remove('work_item', next.workItem.id);
		expect((await repo.startNamed('task')).workItem.id).not.toBe(next.workItem.id);
		await assertReplay(db);
	});

	it('copies type by id and leaves previous sessions independent', async () => {
		const { repo } = fixture();
		const item = await repo.create('work_item', {
			...itemFields('Work'),
			type_id: PERSONAL_TYPE_ID,
		});
		const started = await repo.start({ workItemId: item.id });
		expect(started.session.type_id).toBe(PERSONAL_TYPE_ID);
		await repo.update('work_item', item.id, { type_id: WORK_TYPE_ID });
		expect((await repo.running())[0]?.type_id).toBe(PERSONAL_TYPE_ID);
		await repo.stop();
		expect((await repo.start({ workItemId: newId() })).session.type_id).toBe(WORK_TYPE_ID);
	});

	it('seeds identical fixed records on two devices only when missing', async () => {
		const a = fixture();
		const b = fixture();
		b.at(5000);
		await a.repo.ensureSeeded();
		await a.repo.ensureSeeded();
		await b.repo.ensureSeeded();
		const stripDevice = (records: AnyRecord[]) => records.map(({ updated_by: _by, ...r }) => r);
		expect(stripDevice(await a.db.activity_type.toArray())).toEqual(
			stripDevice(DEFAULT_ACTIVITY_TYPES),
		);
		expect(stripDevice(await b.db.activity_type.toArray())).toEqual(
			stripDevice(DEFAULT_ACTIVITY_TYPES),
		);
		expect(await a.repo.deviceId()).not.toBe(await b.repo.deviceId());
		expect(await a.db.outbox.count()).toBe(4);
		expect((await a.db.outbox.toArray()).map((row) => row.queued_at)).toEqual([
			1000, 1000, 1000, 1000,
		]);
		await a.repo.update('activity_type', WORK_TYPE_ID, { name: 'Renamed' });
		await a.repo.remove('activity_type', PERSONAL_TYPE_ID);
		await a.repo.ensureSeeded();
		expect((await a.db.activity_type.get(WORK_TYPE_ID))?.name).toBe('Renamed');
		expect((await a.db.activity_type.get(PERSONAL_TYPE_ID))?.deleted_at).not.toBeNull();
		await assertReplay(a.db);
		await assertReplay(b.db);
	});

	it('rolls back all seeding if an outbox insert fails', async () => {
		const { db, repo } = fixture();
		const add = db.outbox.add.bind(db.outbox);
		vi.spyOn(db.outbox, 'add').mockImplementation((...args) => {
			if (args[0].mutation.record_id === PERSONAL_TYPE_ID) throw new Error('Seed failed');
			return add(...args);
		});
		await expect(repo.ensureSeeded()).rejects.toThrow('Seed failed');
		expect(await db.activity_type.count()).toBe(0);
		expect(await db.local.count()).toBe(0);
		expect(await db.outbox.count()).toBe(0);
	});

	it('validates writes, detects no-ops, and preserves revisions through edits and restore', async () => {
		const { db, repo, at } = fixture();
		expect(await repo.stop()).toBeNull();
		expect(await repo.update('project', newId(), { name: 'Missing' })).toBeNull();
		expect(await db.local.count()).toBe(0);
		await expect(
			repo.create('work_item', { ...itemFields('Invalid'), type_id: 'invalid' }),
		).rejects.toThrow();
		expect(await db.local.count()).toBe(0);
		const item = await repo.create('work_item', itemFields('Before'));
		expect(await repo.update('work_item', item.id, { name: 'Before' })).toBeNull();
		expect(await db.outbox.count()).toBe(1);
		await expect(repo.update('work_item', item.id, { rev: 10 })).rejects.toThrow();
		at(2000);
		const changed = await repo.update('work_item', item.id, { name: 'After' });
		expect(changed).toMatchObject({ name: 'After', rev: 0, updated_at: 2000 });
		const removed = await repo.remove('work_item', item.id);
		expect((await db.work_item.get(item.id))?.deleted_at).toBe(2000);
		await repo.undo(removed);
		expect((await db.work_item.get(item.id))?.deleted_at).toBeNull();
		await repo.remove('work_item', item.id);
		await repo.restore('work_item', item.id);
		await assertReplay(db);
	});

	it('persists a single device id through concurrent calls and reopening', async () => {
		const { db, repo } = fixture();
		const ids = await Promise.all(Array.from({ length: 20 }, () => repo.deviceId()));
		expect(new Set(ids).size).toBe(1);
		db.close();
		await db.open();
		expect(await createRepo(db).deviceId()).toBe(ids[0]);
		expect(await db.local.count()).toBe(1);
		expect(await db.outbox.count()).toBe(0);
	});

	it('preserves a pulled server revision when editing locally', async () => {
		const { db, repo, at } = fixture();
		const item = await repo.create('work_item', itemFields('Before'));
		// Model a future sync pull; revision ownership stays with the server.
		await db.work_item.put({ ...item, rev: 42 });
		at(2000);
		expect(await repo.update('work_item', item.id, { name: 'After' })).toMatchObject({
			rev: 42,
			name: 'After',
			updated_at: 2000,
			updated_by: await repo.deviceId(),
		});
	});

	it('preserves and queues a conflict when undo restores a subsequently deleted session', async () => {
		const { db, repo, at } = fixture();
		const started = await repo.start();
		at(2000);
		const stopped = (await repo.stop())!;
		at(3000);
		await repo.remove('session', started.session.id);
		at(4000);
		await repo.undo(stopped.undo);
		expect((await repo.running())[0]?.id).toBe(started.session.id);
		expect(await db.conflict.count()).toBe(1);
		expect((await db.conflict.toArray())[0]).toMatchObject({
			entity: 'session',
			field: 'deleted_at',
			kept_value: null,
			other_value: 3000,
		});
		expect((await db.outbox.toArray()).at(-1)?.mutation.entity).toBe('conflict');
		await assertReplay(db);
	});

	it('undoes start and can switch when nothing is running', async () => {
		const { db, repo } = fixture();
		const first = await repo.start();
		await repo.undo(first.undo);
		expect(await repo.running()).toEqual([]);
		const next = await repo.switchTo({ workItemId: null });
		expect(next.stopped).toBeNull();
		expect(await repo.running()).toHaveLength(1);
		await assertReplay(db);
	});
});

it('replaying the outbox reproduces every store for random repository sequences (200 runs)', async () => {
	await fc.assert(
		fc.asyncProperty(
			fc.array(
				fc.record({
					operation: fc.integer({ min: 0, max: 9 }),
					text: fc.oneof(fc.string(), fc.constantFrom('库存管理系统开发', '第1寺院', '修复洗手台')),
					index: fc.nat(20),
				}),
				{ minLength: 1, maxLength: 35 },
			),
			async (operations) => {
				const { db, repo, at } = fixture();
				const items: string[] = [];
				const undos: UndoToken[] = [];
				try {
					for (const [i, op] of operations.entries()) {
						at(1000 + i);
						const id = items[op.index % items.length];
						switch (op.operation) {
							case 0:
								items.push((await repo.create('work_item', itemFields(op.text))).id);
								break;
							case 1:
								if (id) await repo.update('work_item', id, { name: op.text });
								break;
							case 2:
								if (id) undos.push(await repo.remove('work_item', id));
								break;
							case 3:
								undos.push((await repo.start({ workItemId: id ?? null })).undo);
								break;
							case 4: {
								const stopped = await repo.stop();
								if (stopped) undos.push(stopped.undo);
								break;
							}
							case 5:
								undos.push((await repo.switchTo({ workItemId: id ?? null })).undo);
								break;
							case 6:
								if (undos.length) await repo.undo(undos.splice(op.index % undos.length, 1)[0]!);
								break;
							case 7:
								await repo.ensureSeeded();
								break;
							case 8:
								if (id) await repo.restore('work_item', id);
								break;
							case 9: {
								const named = await repo.startNamed(op.text);
								items.push(named.workItem.id);
								undos.push(named.undo);
								break;
							}
						}
						await assertReplay(db);
					}
				} finally {
					await db.delete();
					databases.splice(databases.indexOf(db), 1);
				}
			},
		),
		{ numRuns: 200 },
	);
}, 60000);

describe('updateIfLive', () => {
	it('skips deleted, missing and inapplicable sessions without writing', async () => {
		const { db, repo } = fixture();
		const { session } = await repo.start();
		const changes = { place_state: 'dismissed' as const };
		const outbox = await db.outbox.toArray();
		expect(await repo.updateIfLive('session', session.id, () => null)).toBeNull();
		expect(await repo.updateIfLive('session', newId(), changes)).toBeNull();
		expect(await db.session.get(session.id)).toEqual(session);
		expect(await db.outbox.toArray()).toEqual(outbox);

		await db.session.update(session.id, { deleted_at: 2000 });
		expect(await repo.updateIfLive('session', session.id, changes)).toBeNull();
		expect(await db.session.get(session.id)).toEqual({ ...session, deleted_at: 2000 });
		expect(await db.outbox.toArray()).toEqual(outbox);
	});

	it('patches the live record with one outbox entry and one inverse edit', async () => {
		const { db, repo, at } = fixture();
		const { session } = await repo.start();
		at(2000);
		const undo = await repo.updateIfLive('session', session.id, { note: '第1寺院' });
		expect(undo?.mutations).toHaveLength(1);
		expect(await db.outbox.count()).toBe(2);
		expect(await db.session.get(session.id)).toMatchObject({ note: '第1寺院' });
		await repo.undo(undo!);
		expect(await db.session.get(session.id)).toMatchObject({ note: session.note });
		expect(await db.outbox.count()).toBe(3);
	});
});

describe('editMany', () => {
	it('patches several records in one transaction with one undo token', async () => {
		const { db, repo } = fixture();
		const a = await repo.create('project', { name: 'A', archived_at: null });
		const b = await repo.create('project', { name: 'B', archived_at: null });
		const before = await db.outbox.count();
		const undo = await repo.editMany('Rename', [
			{ entity: 'project', id: a.id, changes: { name: '甲' } },
			{ entity: 'project', id: b.id, changes: { name: 'B' } }, // no change: skipped
			{ entity: 'project', id: b.id, changes: { archived_at: 5 } },
		]);
		expect(undo.mutations).toHaveLength(2);
		expect((await db.project.get(a.id))?.name).toBe('甲');
		expect((await db.project.get(b.id))?.archived_at).toBe(5);
		expect(await db.outbox.count()).toBe(before + 2);
		await repo.undo(undo);
		expect((await db.project.get(a.id))?.name).toBe('A');
		expect((await db.project.get(b.id))?.archived_at).toBeNull();
	});

	it('writes nothing when any record is missing', async () => {
		const { db, repo } = fixture();
		const a = await repo.create('project', { name: 'A', archived_at: null });
		const before = await db.outbox.count();
		await expect(
			repo.editMany('Rename', [
				{ entity: 'project', id: a.id, changes: { name: 'changed' } },
				{ entity: 'project', id: '00000000-0000-7000-8000-00000000dead', changes: { name: 'x' } },
			]),
		).rejects.toThrow();
		expect((await db.project.get(a.id))?.name).toBe('A');
		expect(await db.outbox.count()).toBe(before);
	});
});

describe('applyPlan', () => {
	it('applies a core split plan in one transaction and undoes it with one token', async () => {
		const { db, repo, at } = fixture();
		at(Date.parse('2026-11-12T13:00:00Z'));
		const session = await repo.create('session', {
			work_item_id: null,
			type_id: WORK_TYPE_ID,
			start_at: Date.parse('2026-11-12T09:00:00Z'),
			end_at: Date.parse('2026-11-12T11:00:00Z'),
			start_tz: 'UTC',
			end_tz: 'UTC',
			note: '修复洗手台',
			source: 'manual',
			place_id: null,
			place_state: 'none',
			place_candidates: [],
			flags: {},
			origin_device_id: 'test',
		});
		const result = planSplit(session, Date.parse('2026-11-12T10:00:00Z'), () => newId());
		if (!result.ok) throw new Error(result.error);
		const undo = await repo.applyPlan('Split', 'session', result.plan);
		const live = (await db.session.toArray()).filter((s) => s.deleted_at === null);
		expect(live).toHaveLength(2);
		expect(live.map((s) => s.end_at).sort()).toEqual([
			Date.parse('2026-11-12T10:00:00Z'),
			Date.parse('2026-11-12T11:00:00Z'),
		]);
		await repo.undo(undo);
		const after = (await db.session.toArray()).filter((s) => s.deleted_at === null);
		expect(after).toHaveLength(1);
		expect(after[0]).toMatchObject({ id: session.id, end_at: session.end_at, note: '修复洗手台' });
	});

	it('writes nothing when a step fails', async () => {
		const { db, repo } = fixture();
		const before = await db.outbox.count();
		await expect(
			repo.applyPlan('Merge', 'project', {
				create: [],
				update: [{ id: '00000000-0000-7000-8000-00000000dead', changes: { name: 'x' } }],
				remove: [],
			}),
		).rejects.toThrow();
		expect(await db.outbox.count()).toBe(before);
	});
});

async function backupOf(db: HourtrailDB): Promise<BackupFile> {
	return buildBackup({
		records: Object.fromEntries(
			await Promise.all(
				ENTITIES.map(async (entity) => [entity, await db.entity(entity).toArray()]),
			),
		) as BackupFile['records'],
		localFixes: await db.local_fix.toArray(),
		exportedAt: 900,
		device: { id: 'backup-device', name: null },
	});
}

describe('restoreRecords', () => {
	it('adds absent ids including tombstones and fixes, preserving every field and existing ids', async () => {
		const source = fixture();
		const { session, workItem } = await source.repo.startNamed('库存管理系统开发');
		await source.repo.stop();
		const removed = await source.repo.create('project', { name: '修复洗手台', archived_at: null });
		await source.repo.remove('project', removed.id);
		const fix = {
			id: sessionFixId(session.id, 'start'),
			session_id: session.id,
			kind: 'start' as const,
			lat: 44,
			lng: -63,
			accuracy_m: 12,
			captured_at: 123,
		};
		await source.db.local_fix.put(fix);
		const backup = await backupOf(source.db);
		backup.records.session[0]!.rev = 42;
		const target = fixture();
		const present = { ...workItem, name: '第1寺院', deleted_at: 500 };
		await target.db.work_item.put(present);
		const counts = await target.repo.restoreRecords(backup, 'add-missing');
		expect(counts).toEqual({ added: 3, skipped: 1, replaced: 0, removed: 0 });
		expect(await target.db.work_item.get(workItem.id)).toEqual(present);
		expect(await target.db.session.toArray()).toEqual(backup.records.session);
		expect(await target.db.project.toArray()).toEqual(backup.records.project);
		expect(await target.db.local_fix.toArray()).toEqual([fix]);
		const queue = await target.db.outbox.toArray();
		expect(queue).toHaveLength(2);
		expect(queue.every((row) => row.mode === undefined && row.mutation.kind === 'put')).toBe(true);
		expect(queue.map((row) => row.mutation.value)).toEqual([
			backup.records.project[0],
			backup.records.session[0],
		]);
		expect((await target.db.local.get('last_restore'))?.value).toEqual({
			at: 1000,
			mode: 'add-missing',
			exported_at: 900,
			counts,
		});
		await target.db.local_fix.put({ ...fix, lat: 45 });
		const before = await target.db.outbox.toArray();
		expect(await target.repo.restoreRecords(backup, 'add-missing')).toEqual({
			added: 0,
			skipped: 4,
			replaced: 0,
			removed: 0,
		});
		expect(await target.db.outbox.toArray()).toEqual(before);
		expect((await target.db.local_fix.get(fix.id))?.lat).toBe(45);
	});

	it('replaces records and raw fixes, tombstones extras, and queues valid ordered deletion transitions', async () => {
		const source = fixture();
		const live = await source.repo.create('project', { name: '第1寺院', archived_at: null });
		const dead = await source.repo.create('project', { name: '修复洗手台', archived_at: null });
		await source.repo.remove('project', dead.id);
		const session = (await source.repo.start()).session;
		const fix = {
			id: sessionFixId(session.id, 'start'),
			session_id: session.id,
			kind: 'start' as const,
			lat: 44,
			lng: -63,
			accuracy_m: 10,
			captured_at: 123,
		};
		await source.db.local_fix.put(fix);
		const backup = await backupOf(source.db);
		const target = fixture();
		await target.db.project.bulkPut([
			{ ...live, name: 'newer', deleted_at: 200 },
			{ ...dead, name: 'newer', deleted_at: null },
		]);
		const extra = await target.repo.create('project', { name: 'Extra', archived_at: null });
		await target.db.outbox.clear();
		await target.db.local_fix.bulkPut([
			{ ...fix, lat: 45 },
			{ ...fix, id: sessionFixId(session.id, 'end'), kind: 'end' },
		]);
		const counts = await target.repo.restoreRecords(backup, 'replace');
		expect(counts).toEqual({ added: 1, replaced: 3, skipped: 0, removed: 2 });
		for (const entity of ENTITIES) {
			const actual = (await target.db.entity(entity).toArray()).filter(
				(record) => record.id !== extra.id,
			);
			expect(actual).toEqual(backup.records[entity]);
		}
		expect((await target.db.project.get(extra.id))?.deleted_at).toBe(1000);
		expect(await target.db.local_fix.toArray()).toEqual([fix]);
		const queue = await target.db.outbox.toArray();
		for (const entity of ENTITIES)
			for (const record of backup.records[entity]) {
				const rows = queue.filter(
					(row) => row.mutation.entity === entity && row.mutation.record_id === record.id,
				);
				expect(rows.map((row) => [row.mutation.kind, row.mode])).toEqual([
					['undelete', undefined],
					['put', 'restore'],
					...(record.deleted_at === null ? [] : [['delete', undefined]]),
				]);
				expect(rows[1]!.mutation.value).toEqual({ ...record, deleted_at: null });
				const server =
					record.id === live.id
						? { ...record, deleted_at: 200 }
						: record.id === dead.id
							? { ...record, deleted_at: null }
							: null;
				let next: AnyRecord | null = server;
				for (const row of rows)
					next = applyMutation(next, row.mutation, { now: 1000, mode: row.mode }).next;
				expect(next?.deleted_at !== null).toBe(record.deleted_at !== null);
				expect(next).toMatchObject({ id: record.id, created_at: record.created_at });
			}
		expect(queue.at(-1)).toMatchObject({ mutation: { kind: 'delete', record_id: extra.id } });
		expect(queue.at(-1)!.mode).toBeUndefined();
	});

	it('commits at most 500 records and their outbox rows per chunk and reports committed progress', async () => {
		const { db, repo } = fixture();
		const backup = await backupOf(db);
		backup.records.project = Array.from({ length: 1001 }, (_, i) => ({
			id: newId(),
			rev: 0,
			created_at: 10,
			updated_at: 20,
			updated_by: 'old-device',
			deleted_at: null,
			name: `库存管理系统开发 ${i}`,
			archived_at: null,
		}));
		const progress: number[][] = [];
		const snapshots: Promise<number[]>[] = [];
		await repo.restoreRecords(backup, 'add-missing', (done, total) => {
			progress.push([done, total]);
			snapshots.push(Promise.all([db.project.count(), db.outbox.count()]));
		});
		expect(progress).toEqual([
			[0, 1001],
			[500, 1001],
			[1000, 1001],
			[1001, 1001],
		]);
		expect(await Promise.all(snapshots)).toEqual([
			[0, 0],
			[500, 500],
			[1000, 1000],
			[1001, 1001],
		]);
		expect(await db.project.toArray()).toEqual(
			[...backup.records.project].sort((a, b) => a.id.localeCompare(b.id)),
		);
	});

	it('rolls back a failed chunk together with its outbox while keeping prior chunks', async () => {
		const { db, repo } = fixture();
		const backup = await backupOf(db);
		backup.records.project = Array.from({ length: 502 }, (_, i) => ({
			id: newId(),
			rev: 0,
			created_at: 10,
			updated_at: 20,
			updated_by: 'old-device',
			deleted_at: null,
			name: `Project ${i}`,
			archived_at: null,
		}));
		const add = db.outbox.add.bind(db.outbox);
		vi.spyOn(db.outbox, 'add').mockImplementation((...args) => {
			if (args[0].mutation.value?.name === 'Project 501') throw new Error('Disk full');
			return add(...args);
		});
		await expect(repo.restoreRecords(backup, 'replace')).rejects.toThrow('Disk full');
		expect(await db.project.count()).toBe(500);
		expect(await db.outbox.count()).toBe(1000);
		expect(await db.local.get('last_restore')).toBeUndefined();
	});

	it('validates raw fixes before writing any records and replaces raw fixes with an empty list', async () => {
		const { db, repo } = fixture();
		const session = (await repo.start()).session;
		const backup = await backupOf(db);
		const fix = {
			id: sessionFixId(session.id, 'start'),
			session_id: session.id,
			kind: 'start' as const,
			lat: 44,
			lng: -63,
			accuracy_m: 10,
			captured_at: 123,
		};
		backup.local_fixes = [{ ...fix, id: 'bad' }];
		const queue = await db.outbox.toArray();
		await expect(repo.restoreRecords(backup, 'replace')).rejects.toThrow();
		expect(await db.outbox.toArray()).toEqual(queue);
		backup.local_fixes = [];
		await db.local_fix.put(fix);
		await repo.restoreRecords(backup, 'replace');
		expect(await db.local_fix.count()).toBe(0);
	});
});

describe('session conflict resolution', () => {
	async function conflictedSession(field = 'note', other: string | number | null = '修复洗手台') {
		const { db, repo, at } = fixture();
		const { session } = await repo.start();
		await repo.update('session', session.id, { note: '库存管理系统开发' });
		const conflict = await repo.create('conflict', {
			entity: 'session',
			record_id: session.id,
			field,
			kept_value: null,
			other_value: other,
			kept_device: await repo.deviceId(),
			other_device: 'other-device',
			at: 1000,
			resolved_at: null,
		});
		at(2000);
		return { db, repo, session, conflict, at };
	}

	it('applies the other value using the live before-image and undoes both edits in one Undo', async () => {
		const { db, repo, session, conflict, at } = await conflictedSession();
		const undo = await repo.resolveConflict(conflict.id, true);
		expect(undo?.mutations).toMatchObject([
			{
				entity: 'session',
				kind: 'patch',
				fields: { note: { from: '库存管理系统开发', to: '修复洗手台' } },
			},
			{ entity: 'conflict', kind: 'patch', fields: { resolved_at: { from: null, to: 2000 } } },
		]);
		expect(await db.session.get(session.id)).toMatchObject({ note: '修复洗手台' });
		expect(await db.conflict.get(conflict.id)).toMatchObject({ resolved_at: 2000 });
		at(3000);
		await repo.undo(undo!);
		expect(await db.session.get(session.id)).toMatchObject({ note: '库存管理系统开发' });
		expect(await db.conflict.get(conflict.id)).toMatchObject({ resolved_at: null });
		await assertReplay(db);
	});

	it('keeps the live value and enqueues one write when two resolutions race', async () => {
		const { db, repo, session, conflict } = await conflictedSession();
		const count = await db.outbox.count();
		const [kept, repeated] = await Promise.all([
			repo.resolveConflict(conflict.id, false),
			repo.resolveConflict(conflict.id, true),
		]);
		expect(kept?.mutations).toMatchObject([{ entity: 'conflict' }]);
		expect(repeated).toBeNull();
		expect(await db.outbox.count()).toBe(count + 1);
		expect(await db.session.get(session.id)).toMatchObject({ note: '库存管理系统开发' });
		expect(await db.conflict.get(conflict.id)).toMatchObject({ resolved_at: 2000 });
	});

	it('uses a delete mutation for deleted_at and restores the session and conflict in one Undo', async () => {
		const { db, repo, session, conflict, at } = await conflictedSession('deleted_at', 999);
		const undo = await repo.resolveConflict(conflict.id, true);
		expect(undo?.mutations).toMatchObject([
			{ entity: 'session', kind: 'delete', record_id: session.id },
			{ entity: 'conflict', kind: 'patch', record_id: conflict.id },
		]);
		expect(await db.session.get(session.id)).toMatchObject({ deleted_at: 2000 });
		expect(await db.conflict.get(conflict.id)).toMatchObject({ resolved_at: 2000 });
		at(3000);
		await repo.undo(undo!);
		expect(await db.session.get(session.id)).toMatchObject({
			deleted_at: null,
			note: '库存管理系统开发',
		});
		expect(await db.conflict.get(conflict.id)).toMatchObject({ resolved_at: null });
		await assertReplay(db);
	});

	it.each([
		'resolved',
		'deleted conflict',
		'deleted session',
		'missing conflict',
		'missing session',
		'unrelated entity',
	])('returns null with zero writes for a %s', async (condition) => {
		const { db, repo, session, conflict } = await conflictedSession();
		if (condition === 'resolved') await db.conflict.update(conflict.id, { resolved_at: 1500 });
		if (condition === 'deleted conflict')
			await db.conflict.update(conflict.id, { deleted_at: 1500 });
		if (condition === 'deleted session') await db.session.update(session.id, { deleted_at: 1500 });
		if (condition === 'missing conflict') await db.conflict.delete(conflict.id);
		if (condition === 'missing session') await db.session.delete(session.id);
		if (condition === 'unrelated entity')
			await db.conflict.update(conflict.id, { entity: 'work_item' });
		await db.local.delete('device_id');
		const before = await Promise.all([
			db.session.toArray(),
			db.conflict.toArray(),
			db.outbox.toArray(),
			db.local.toArray(),
		]);
		expect(await repo.resolveConflict(conflict.id, true)).toBeNull();
		expect(
			await Promise.all([
				db.session.toArray(),
				db.conflict.toArray(),
				db.outbox.toArray(),
				db.local.toArray(),
			]),
		).toEqual(before);
	});

	it('rolls back the session and outbox if resolving the conflict fails midway', async () => {
		const { db, repo, session, conflict } = await conflictedSession();
		const before = await db.outbox.toArray();
		db.conflict.hook('updating', () => {
			throw new Error('could not write');
		});
		await expect(repo.resolveConflict(conflict.id, true)).rejects.toThrow('could not write');
		expect(await db.session.get(session.id)).toMatchObject({ note: '库存管理系统开发' });
		expect(await db.conflict.get(conflict.id)).toMatchObject({ resolved_at: null });
		expect(await db.outbox.toArray()).toEqual(before);
	});
});
