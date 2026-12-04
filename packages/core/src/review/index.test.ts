import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dayBounds, sessionProblems } from '../index';
import type { ProblemInput, RecordOf, Session, SessionProblem } from '../index';

const minute = 60_000;
const hour = 60 * minute;
const day = '2026-11-12';
const midnight = Date.parse(`${day}T00:00:00Z`);
const at = (hours: number) => midnight + hours * hour;
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const common = {
	rev: 0,
	created_at: midnight,
	updated_at: midnight,
	updated_by: 'device-a',
	deleted_at: null,
};

function session(changes: Partial<Session> = {}): Session {
	return {
		...common,
		id: id(10),
		work_item_id: id(20),
		type_id: id(1),
		start_at: at(9),
		end_at: at(10),
		start_tz: 'UTC',
		end_tz: 'UTC',
		note: '库存管理系统开发\n修复洗手台',
		source: 'live',
		place_id: null,
		place_state: 'none',
		place_candidates: [],
		origin_device_id: 'device-a',
		flags: {},
		...changes,
	};
}

function conflict(changes: Partial<RecordOf<'conflict'>> = {}): RecordOf<'conflict'> {
	return {
		...common,
		id: id(40),
		entity: 'session',
		record_id: id(10),
		field: 'end_at',
		kept_value: at(10),
		other_value: at(11),
		kept_device: 'device-a',
		other_device: 'device-b',
		at: at(12),
		resolved_at: null,
		...changes,
	};
}

function input(changes: Partial<ProblemInput> = {}): ProblemInput {
	return { sessions: [session()], conflicts: [], long_session_min: 600, now: at(20), ...changes };
}

const ofKind = (data: ProblemInput, kind: SessionProblem['kind'], sessionId = id(10)) =>
	sessionProblems(data)
		.get(sessionId)
		?.filter((problem) => problem.kind === kind) ?? [];

describe('session problems', () => {
	it('has no entry for empty input, clean, untitled, blank-note or deleted sessions', () => {
		expect(sessionProblems(input())).toEqual(new Map());
		expect(sessionProblems(input({ sessions: [] }))).toEqual(new Map());
		expect(
			sessionProblems(
				input({
					sessions: [
						session({ work_item_id: null, note: '' }),
						session({ id: id(11), start_at: at(12), end_at: at(13) }),
						session({ id: id(12), end_at: null, place_state: 'unresolved', deleted_at: at(12) }),
					],
				}),
			),
		).toEqual(new Map());
	});

	it('reports running-long only strictly past the configured threshold', () => {
		const data = input({ sessions: [session({ end_at: null })], now: at(19) });
		expect(ofKind(data, 'running-long')).toEqual([]);
		data.now++;
		expect(ofKind(data, 'running-long')).toEqual([
			{ kind: 'running-long', elapsed_ms: 10 * hour + 1 },
		]);
		data.sessions[0]!.end_at = data.now;
		expect(ofKind(data, 'running-long')).toEqual([]);
		data.sessions[0]!.end_at = null;
		data.long_session_min = 601;
		expect(ofKind(data, 'running-long')).toEqual([]);
	});

	it('reports two-running on each live running session across days', () => {
		const data = input({
			sessions: [
				session({ id: id(12), start_at: at(-1), end_at: null }),
				session({ id: id(11), start_at: at(10), end_at: null }),
				session({ end_at: null }),
				session({ id: id(13), start_at: at(25), end_at: null }),
				session({ id: id(14), end_at: null, deleted_at: at(12) }),
			],
		});
		const ids = [id(10), id(11), id(12), id(13)];
		for (const sessionId of ids) {
			expect(ofKind(data, 'two-running', sessionId)).toEqual([
				{ kind: 'two-running', other_ids: ids.filter((otherId) => otherId !== sessionId) },
			]);
		}
		expect(sessionProblems(data).has(id(14))).toBe(false);
		expect(ofKind(input({ sessions: [session({ end_at: null })] }), 'two-running')).toEqual([]);
	});

	it.each(['none', 'pending', 'set', 'suggested', 'ambiguous', 'unresolved', 'dismissed'] as const)(
		'checks place state %s',
		(place_state) => {
			expect(ofKind(input({ sessions: [session({ place_state })] }), 'place')).toEqual(
				['suggested', 'ambiguous', 'unresolved'].includes(place_state) ? [{ kind: 'place' }] : [],
			);
		},
	);

	it('reports the same positive overlap on both sessions and excludes touching sessions', () => {
		const a = session();
		const b = session({ id: id(11), start_at: at(9.5), end_at: at(11) });
		const c = session({ id: id(12), start_at: at(11), end_at: at(12) });
		const problems = sessionProblems(input({ sessions: [c, b, a] }));
		expect(problems).toEqual(
			new Map([
				[a.id, [{ kind: 'overlap', other_id: b.id, start: at(9.5), end: at(10) }]],
				[b.id, [{ kind: 'overlap', other_id: a.id, start: at(9.5), end: at(10) }]],
			]),
		);
		expect(problems.has(c.id)).toBe(false);
	});

	it.each([
		[{ start_at: at(0), end_at: at(16) }, []],
		[{ start_at: at(0), end_at: at(16) + 1 }, ['over-16h']],
		[{ start_at: at(20), end_at: at(21) }, []],
		[{ start_at: at(20) + 1, end_at: at(21) }, ['future']],
		[{ start_at: at(10), end_at: at(9) }, ['end-before-start']],
		[{ start_at: at(10), end_at: at(10) }, []],
		[{ flags: { clock_suspect: true } }, ['clock']],
		[{ start_at: at(0), end_at: null }, ['over-16h']],
		[
			{ start_at: at(22), end_at: at(21), flags: { clock_suspect: true } },
			['future', 'clock', 'end-before-start'],
		],
		[
			{ start_at: at(22), end_at: at(40), flags: { clock_suspect: true } },
			['over-16h', 'future', 'clock'],
		],
	] as const)('checks suspicious times %j', (changes, reasons) => {
		expect(ofKind(input({ sessions: [session(changes)] }), 'suspect-time')).toEqual(
			reasons.length ? [{ kind: 'suspect-time', reasons }] : [],
		);
	});

	it('reports each unresolved session conflict by conflict id, excluding unrelated records', () => {
		const data = input({
			conflicts: [
				conflict({ id: id(41), field: 'start_at' }),
				conflict(),
				conflict({ id: id(42), resolved_at: at(13) }),
				conflict({ id: id(43), deleted_at: at(13) }),
				conflict({ id: id(44), entity: 'work_item' }),
				conflict({ id: id(45), record_id: id(99) }),
			],
		});
		expect(sessionProblems(data).get(id(10))).toEqual([
			{ kind: 'conflict', conflict_id: id(40), field: 'end_at' },
			{ kind: 'conflict', conflict_id: id(41), field: 'start_at' },
		]);
		data.sessions[0]!.deleted_at = at(13);
		expect(sessionProblems(data)).toEqual(new Map());
	});

	it('uses actual elapsed times and retains the full midnight-crossing overlap on a 25-hour day', () => {
		const bounds = dayBounds('2026-11-01', 'America/New_York');
		expect(bounds.end - bounds.start).toBe(25 * hour);
		const a = session({ start_at: bounds.start - hour, end_at: bounds.start + 17 * hour });
		const b = session({ id: id(11), start_at: a.start_at, end_at: bounds.start + hour });
		const data = input({ now: bounds.end, sessions: [b, a] });
		const before = structuredClone(data);
		expect(sessionProblems(data).get(a.id)).toEqual([
			{ kind: 'overlap', other_id: b.id, start: a.start_at, end: b.end_at },
			{ kind: 'suspect-time', reasons: ['over-16h'] },
		]);
		expect(ofKind(data, 'overlap', b.id)).toEqual([
			{ kind: 'overlap', other_id: a.id, start: a.start_at, end: b.end_at },
		]);
		expect(data).toEqual(before);
	});

	it('sorts by contract priority and uses ids to order pairs and conflicts', () => {
		const a = session({ start_at: at(0), end_at: null, place_state: 'unresolved' });
		const b = session({ id: id(11), start_at: at(10), end_at: null });
		const c = session({ id: id(12), start_at: at(9), end_at: at(12) });
		expect(
			sessionProblems(
				input({
					sessions: [c, b, a],
					conflicts: [conflict({ id: id(41) }), conflict()],
				}),
			).get(a.id),
		).toEqual([
			{ kind: 'running-long', elapsed_ms: 20 * hour },
			{ kind: 'two-running', other_ids: [b.id] },
			{ kind: 'place' },
			{ kind: 'overlap', other_id: b.id, start: at(10), end: at(20) },
			{ kind: 'overlap', other_id: c.id, start: at(9), end: at(12) },
			{ kind: 'suspect-time', reasons: ['over-16h'] },
			{ kind: 'conflict', conflict_id: id(40), field: 'end_at' },
			{ kind: 'conflict', conflict_id: id(41), field: 'end_at' },
		]);
	});
});

const randomInput = fc
	.array(
		fc.record({
			start: fc.integer({ min: -12 * 60, max: 36 * 60 }),
			length: fc.option(fc.integer({ min: -60, max: 30 * 60 }), { nil: null }),
			deleted: fc.boolean(),
			place_state: fc.constantFrom('none', 'unresolved', 'ambiguous', 'suggested', 'dismissed'),
			clock_suspect: fc.boolean(),
		}),
		{ maxLength: 15 },
	)
	.map((records) =>
		input({
			sessions: records.map((record, index) =>
				session({
					id: id(100 + index),
					start_at: midnight + record.start * minute,
					end_at:
						record.length === null ? null : midnight + (record.start + record.length) * minute,
					deleted_at: record.deleted ? at(12) : null,
					place_state: record.place_state,
					flags: { clock_suspect: record.clock_suspect },
				}),
			),
			conflicts: records.flatMap((_, index) => [
				conflict({ id: id(200 + 2 * index), record_id: id(100 + index) }),
				conflict({ id: id(201 + 2 * index), record_id: id(100 + index) }),
			]),
		}),
	);

describe('session problem properties (500 runs each)', () => {
	it('returns one problem per kind, overlapping session or conflict on each session', () => {
		fc.assert(
			fc.property(randomInput, (data) => {
				for (const list of sessionProblems(data).values()) {
					const keys = list.map((problem) => {
						if (problem.kind === 'overlap') return `overlap:${problem.other_id}`;
						if (problem.kind === 'conflict') return `conflict:${problem.conflict_id}`;
						return problem.kind;
					});
					expect(new Set(keys).size).toBe(list.length);
				}
			}),
			{ numRuns: 500 },
		);
	});

	it('is deterministic for shuffled input arrays', () => {
		const shuffle = <T>(values: T[]) =>
			fc.shuffledSubarray(values, { minLength: values.length, maxLength: values.length });
		const shuffled = randomInput.chain((data) =>
			fc
				.tuple(shuffle(data.sessions), shuffle(data.conflicts))
				.map(([sessions, conflicts]) => ({ data, shuffled: { ...data, sessions, conflicts } })),
		);
		fc.assert(
			fc.property(shuffled, ({ data, shuffled }) => {
				expect(sessionProblems(shuffled)).toEqual(sessionProblems(data));
			}),
			{ numRuns: 500 },
		);
	});
});
