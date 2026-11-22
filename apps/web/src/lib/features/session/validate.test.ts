import { describe, expect, it } from 'vitest';
import { toLocalDateTime } from '@hourtrail/core';
import { sessionTimePatch, validateSessionTimes, sessionWarnings } from './validate';

describe('session editor validation', () => {
	it('blocks reversed and nonexistent local ranges', () => {
		expect(
			validateSessionTimes('2026-01-01T12:00', '2026-01-01T11:00', 'America/New_York'),
		).toMatchObject({ ok: false, message: 'End must be after start.' });
		expect(validateSessionTimes('2026-03-08T02:30', '', 'America/New_York')).toMatchObject({
			ok: false,
			message: "That time doesn't exist on this day (clocks went forward).",
		});
	});

	it('requires an end time unless the session is already running', () => {
		expect(validateSessionTimes('2026-01-01T12:00', '', 'America/New_York', false)).toMatchObject({
			ok: false,
			field: 'end',
			message: 'Enter an end time for this session.',
		});
		expect(validateSessionTimes('2026-01-01T12:00', '', 'America/New_York', true)).toMatchObject({
			ok: true,
			end: null,
		});
	});

	it('accepts ambiguous fall-back times using the first occurrence', () => {
		expect(
			validateSessionTimes('2026-11-01T01:30', '2026-11-01T02:30', 'America/New_York'),
		).toMatchObject({ ok: true, ambiguousStart: true });
	});

	it('warns for overlapping, long, and future sessions', () => {
		const start = Date.UTC(2026, 0, 1, 10);
		const other = {
			id: 'other',
			deleted_at: null,
			start_at: start + 10 * 60000,
			end_at: start + 30 * 60000,
			work_item_id: null,
		} as never;
		expect(sessionWarnings(start, start + 17 * 3600000, [other], [], null, start - 1)).toEqual([
			'Overlaps another session by 20m',
			'This session is longer than 16 hours.',
			'This session starts in the future.',
		]);
	});
});

describe('session editor time patch', () => {
	const zone = 'America/Halifax';
	const start = Date.parse('2026-11-12T14:00:37Z');
	const end = Date.parse('2026-11-12T16:00:00Z');
	const fill = (instant: number) => toLocalDateTime(instant, zone);

	it('round-trips filled values to the same minutes, including on a DST day', () => {
		for (const [a, b] of [
			[start, end],
			[Date.parse('2026-11-01T04:30:00Z'), Date.parse('2026-11-01T06:30:00Z')],
			[Date.parse('2026-03-08T05:00:00Z'), Date.parse('2026-03-08T07:00:00Z')],
		] as const) {
			const check = validateSessionTimes(fill(a), fill(b), zone);
			expect(check).toMatchObject({
				ok: true,
				start: Math.floor(a / 60_000) * 60_000,
				end: Math.floor(b / 60_000) * 60_000,
			});
		}
	});

	it('writes nothing when the fields are untouched, even with seconds in start_at', () => {
		const check = validateSessionTimes(fill(start), fill(end), zone);
		if (!check.ok) throw new Error('expected valid times');
		expect(
			sessionTimePatch({ start_at: start, end_at: end }, fill(start), fill(end), check, zone),
		).toEqual({});
		const running = validateSessionTimes(fill(start), '', zone);
		if (!running.ok) throw new Error('expected valid times');
		expect(
			sessionTimePatch({ start_at: start, end_at: null }, fill(start), '', running, zone),
		).toEqual({});
	});

	it('writes only the changed field and keeps capture zones', () => {
		const startValue = '2026-11-12T10:15';
		const check = validateSessionTimes(startValue, fill(end), zone);
		if (!check.ok) throw new Error('expected valid times');
		expect(
			sessionTimePatch({ start_at: start, end_at: end }, startValue, fill(end), check, zone),
		).toEqual({ start_at: Date.parse('2026-11-12T14:15:00Z') });
	});

	it('records the device zone when a running session gains an end', () => {
		const check = validateSessionTimes(fill(start), fill(end), zone);
		if (!check.ok) throw new Error('expected valid times');
		expect(
			sessionTimePatch({ start_at: start, end_at: null }, fill(start), fill(end), check, zone),
		).toEqual({ end_at: end, end_tz: zone });
	});
});
