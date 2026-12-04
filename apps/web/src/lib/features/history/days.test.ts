import { expect, it } from 'vitest';
import { sessionDays } from './days';

const zone = 'America/New_York';
const at = (iso: string) => Date.parse(iso);
const session = (start: string, end: string | null, deleted_at: number | null = null) => ({
	start_at: at(start),
	end_at: end === null ? null : at(end),
	deleted_at,
});

it('marks each reporting day once, including both sides of midnight and running slices', () => {
	const sessions = [
		session('2026-12-01T23:00-05:00', '2026-12-02T02:00-05:00'),
		session('2026-12-02T08:00-05:00', '2026-12-02T09:00-05:00'),
		session('2026-12-03T21:00-05:00', null),
	];
	expect(sessionDays(sessions, zone, at('2026-12-04T08:00-05:00'))).toEqual(
		new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']),
	);
});

it('skips tombstones and the next day after an exact-midnight end', () => {
	const sessions = [
		session('2026-12-01T22:30-05:00', '2026-12-02T00:00-05:00'),
		session('2026-12-03T10:00-05:00', '2026-12-03T12:00-05:00', at('2026-12-04T00:00-05:00')),
	];
	expect(sessionDays(sessions, zone, at('2026-12-04T08:00-05:00'))).toEqual(
		new Set(['2026-12-01']),
	);
});

it('marks empty and reversed sessions on their start day', () => {
	const sessions = [
		session('2026-12-01T10:00-05:00', '2026-12-01T10:00-05:00'),
		session('2026-12-03T00:15-05:00', '2026-12-02T23:45-05:00'),
	];
	expect(sessionDays(sessions, zone, at('2026-12-04T08:00-05:00'))).toEqual(
		new Set(['2026-12-01', '2026-12-03']),
	);
	expect(sessionDays([], zone, at('2026-12-04T08:00-05:00'))).toEqual(new Set());
});

it.each([
	['2026-03-07T23:30-05:00', '2026-03-09T00:00-04:00', ['2026-03-07', '2026-03-08']],
	['2026-10-31T23:30-04:00', '2026-11-02T00:30-05:00', ['2026-10-31', '2026-11-01', '2026-11-02']],
])('uses New York civil dates through the DST change after %s', (start, end, days) => {
	expect(sessionDays([session(start, end)], zone, at(end))).toEqual(new Set(days));
});
