import { dayBounds, DEFAULT_ACTIVITY_TYPES, parseLocalDateTime } from '@hourtrail/core';
import type { RecordOf } from '@hourtrail/core';
import { describe, expect, it } from 'vitest';
import { addSessionPrefill, buildDay, slotAt } from './domain';
import { formatClock } from '$lib/components/trail';

const HOUR = 3_600_000;
const zone = 'America/New_York';
function makeSession(start_at: number, end_at: number | null, id = 'session'): RecordOf<'session'> {
	return {
		id,
		rev: 1,
		updated_by: 'test',
		created_at: start_at,
		updated_at: start_at,
		deleted_at: null,
		work_item_id: null,
		type_id: DEFAULT_ACTIVITY_TYPES[0]!.id,
		start_at,
		end_at,
		start_tz: zone,
		end_tz: end_at === null ? null : zone,
		note: '',
		source: 'manual',
		place_id: null,
		place_state: 'none',
		place_candidates: [],
		origin_device_id: 'test',
		flags: {},
	};
}

describe('History Add prefills', () => {
	const day = '2026-11-12';
	const { start, end } = dayBounds(day, zone);
	const minute = 60_000;
	const at = (hour: number, minutes = 0, seconds = 0) =>
		start + hour * HOUR + minutes * minute + seconds * 1000;
	const session = (from: number, to: number | null) => ({ start_at: from, end_at: to });
	const range = (from: number, to: number | null) => ({ start_at: from, end_at: to });

	it('uses 9 AM wall time on empty days and falls back before 9 AM', () => {
		const fall = '2026-11-01';
		expect(addSessionPrefill([], fall, zone, end)).toEqual(
			range(Date.parse(`${fall}T14:00:00Z`), Date.parse(`${fall}T15:00:00Z`)),
		);
		expect(addSessionPrefill([], day, zone, at(8, 6, 47))).toEqual(range(at(7), at(8, 6, 47)));
		expect(addSessionPrefill([], day, zone, at(0, 0, 37))).toEqual(range(start, null));
	});

	it('starts at the latest ended slice and caps at the next occupied span or now', () => {
		const sessions = [session(at(8), at(9, 2, 30)), session(at(9, 46, 59), null)];
		expect(addSessionPrefill(sessions, day, zone, at(11))).toEqual(
			range(at(9, 2, 30), at(9, 46, 59)),
		);
		expect(addSessionPrefill(sessions, day, zone, at(9, 6))).toEqual(range(at(9, 2, 30), at(9, 6)));
		expect(addSessionPrefill(sessions, day, zone, at(9, 3))).toEqual(range(at(9, 2, 30), null));
	});

	it('leaves End blank when the fallback overlaps or the candidate is inside a running interval', () => {
		expect(addSessionPrefill([session(at(7), at(8))], day, zone, at(8))).toEqual(
			range(at(8), null),
		);
		expect(addSessionPrefill([session(at(8), null)], day, zone, at(10))).toEqual(
			range(at(9), null),
		);
		// M6R-03: a past day full up to midnight keeps the start on that day.
		expect(addSessionPrefill([session(at(23), end + HOUR)], day, zone, end + HOUR)).toEqual(
			range(at(23, 45), null),
		);
		const fall = dayBounds('2026-11-01', zone);
		expect(
			addSessionPrefill(
				[session(fall.end - 90 * 60_000, fall.end)],
				'2026-11-01',
				zone,
				fall.end + HOUR,
			),
		).toEqual(range(fall.end - 15 * 60_000, null));
	});

	it('keeps rounded taps after a preceding short session and before the next session', () => {
		const sessions = [session(at(9, 47), at(10, 4, 37)), session(at(10, 44, 53), at(11))];
		expect(slotAt(sessions, day, zone, at(10, 8), at(14))).toEqual(
			range(at(10, 4, 37), at(10, 44, 53)),
		);
		expect(slotAt(sessions, day, zone, at(10, 4, 37), at(14))).toEqual(
			range(at(10, 4, 37), at(10, 44, 53)),
		);
		expect(slotAt(sessions, day, zone, at(10, 44, 53), at(14))).toBeNull();
	});

	it('denies taps in clipped, running, future and sub-minute intervals', () => {
		const sessions = [
			session(start - HOUR, at(1)),
			session(at(1, 0, 50), at(2)),
			session(at(10), null),
		];
		for (const tap of [start - 1, start, at(1, 0, 30), at(10), at(10, 30), at(12), at(13), end]) {
			expect(slotAt(sessions, day, zone, tap, at(12))).toBeNull();
		}
		expect(slotAt(sessions, day, zone, at(2), at(12))).toEqual(range(at(2), at(3)));
	});

	it('preserves the second 1 AM occurrence when rounding a tap', () => {
		const fall = '2026-11-01';
		expect(slotAt([], fall, zone, Date.parse(`${fall}T06:07:10Z`), end)).toEqual(
			range(Date.parse(`${fall}T06:00:00Z`), Date.parse(`${fall}T07:00:00Z`)),
		);
	});
});

describe('buildDay', () => {
	it('formats History row, gap, segment and tick labels in the reporting zone', () => {
		const bounds = dayBounds('2026-11-12', 'Asia/Tokyo');
		const result = buildDay(
			'2026-11-12',
			'Asia/Tokyo',
			[makeSession(Date.parse('2026-11-12T00:00:00Z'), Date.parse('2026-11-12T02:00:00Z'))],
			[],
			[...DEFAULT_ACTIVITY_TYPES],
			[],
			{ long_gap_min: 1 },
			0,
		);
		expect(result.rows[0]).toMatchObject({ startLabel: '9:00 AM', endLabel: '11:00 AM' });
		expect(result.segments[0]?.label).toContain('9:00 AM to 11:00 AM');
		expect(result.ticks[0]?.label).toBe('12 AM');
		expect(formatClock(Date.parse('2026-11-12T00:00:00Z'), 'Asia/Tokyo')).toBe('9:00 AM');
		const gap = buildDay(
			'2026-11-12',
			'Asia/Tokyo',
			[
				makeSession(bounds.start + 8 * HOUR, bounds.start + 9 * HOUR, 'first'),
				makeSession(bounds.start + 11 * HOUR, bounds.start + 12 * HOUR, 'second'),
			],
			[],
			[...DEFAULT_ACTIVITY_TYPES],
			[],
			{ long_gap_min: 60 },
			bounds.start + 12 * HOUR,
		);
		expect(gap.rows.find((row) => row.kind === 'gap')).toMatchObject({
			rangeLabel: '9:00 AM to 11:00 AM',
		});
	});
	it('allocates a midnight crossing across days without double counting', () => {
		const first = dayBounds('2026-11-11', zone).start + 22 * HOUR;
		const session = makeSession(first, first + 4 * HOUR);
		const types = [...DEFAULT_ACTIVITY_TYPES];
		const yesterday = buildDay('2026-11-11', zone, [session], [], types, [], {}, first + 5 * HOUR);
		const today = buildDay('2026-11-12', zone, [session], [], types, [], {}, first + 5 * HOUR);
		expect(yesterday.rows).toMatchObject([{ continuesNextDay: true, durationLabel: '2h 00m' }]);
		expect(today.rows).toMatchObject([{ continuesFromPreviousDay: true, durationLabel: '2h 00m' }]);
		expect(yesterday.totals.work + today.totals.work).toBe(240);
	});

	it('uses local tick times and real 23 and 25 hour DST bounds', () => {
		const spring = buildDay('2026-03-08', zone, [], [], [...DEFAULT_ACTIVITY_TYPES], [], {}, 0);
		const fall = buildDay('2026-11-01', zone, [], [], [...DEFAULT_ACTIVITY_TYPES], [], {}, 0);
		expect(spring.dayEnd - spring.dayStart).toBe(23 * HOUR);
		expect(fall.dayEnd - fall.dayStart).toBe(25 * HOUR);
		expect(spring.ticks.map((tick) => tick.at)).toContain(
			(parseLocalDateTime('2026-03-08T06:00', zone) as { ok: true; instant: number }).instant,
		);
		expect(fall.ticks.map((tick) => tick.at)).toContain(
			(parseLocalDateTime('2026-11-01T06:00', zone) as { ok: true; instant: number }).instant,
		);
	});

	it('shows only qualifying gaps between sessions and clips a running slice at now', () => {
		const bounds = dayBounds('2026-11-12', zone);
		const sessions = [
			makeSession(bounds.start + 8 * HOUR, bounds.start + 9 * HOUR, 'a'),
			makeSession(bounds.start + 10 * HOUR, null, 'b'),
		];
		const result = buildDay(
			'2026-11-12',
			zone,
			sessions,
			[],
			[...DEFAULT_ACTIVITY_TYPES],
			[],
			{ long_gap_min: 60 },
			bounds.start + 10.5 * HOUR,
		);
		expect(result.rows.filter((row) => row.kind === 'gap')).toHaveLength(1);
		expect(result.rows.at(-1)).toMatchObject({ running: true, durationLabel: '30m' });
		const hidden = buildDay(
			'2026-11-12',
			zone,
			sessions,
			[],
			[...DEFAULT_ACTIVITY_TYPES],
			[],
			{ long_gap_min: 61 },
			bounds.start + 10.5 * HOUR,
		);
		expect(hidden.rows.filter((row) => row.kind === 'gap')).toHaveLength(0);
	});
});
