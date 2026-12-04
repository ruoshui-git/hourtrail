import { describe, expect, it } from 'vitest';
import { WORK_TYPE_ID, type RecordOf, type SessionProblem } from '@hourtrail/core';
import { conflictWording, problemLabel } from './problems';

const zone = 'America/New_York';
const at = (value: string) => Date.parse(`${value}:00-05:00`);
const common = {
	id: 'session',
	rev: 0,
	created_at: 0,
	updated_at: 0,
	updated_by: 'test',
	deleted_at: null,
};
const session: RecordOf<'session'> = {
	...common,
	work_item_id: 'inventory',
	type_id: WORK_TYPE_ID,
	start_at: at('2026-12-02T22:00'),
	start_tz: 'UTC',
	end_at: at('2026-12-02T23:30'),
	end_tz: 'UTC',
	note: '修复洗手台',
	source: 'live',
	place_id: 'temple',
	place_state: 'set',
	place_candidates: [],
	flags: {},
	origin_device_id: 'test',
};

const names = {
	items: [
		{
			...common,
			id: 'inventory',
			name: '库存管理系统开发',
			archived_at: 1,
			description: '',
			type_id: WORK_TYPE_ID,
			project_id: null,
			place_id: null,
			pinned_at: null,
			pin_sort: 0,
		},
		{
			...common,
			id: 'removed',
			name: 'Removed place',
			deleted_at: 1,
			archived_at: null,
			description: '',
			type_id: WORK_TYPE_ID,
			project_id: null,
			place_id: null,
			pinned_at: null,
			pin_sort: 0,
		},
	],
	types: [
		{
			...common,
			id: WORK_TYPE_ID,
			name: 'Work',
			color: 'lake' as const,
			counts_as_work: true,
			remind: false,
			sort_key: 0,
			archived_at: 1,
		},
	],
	places: [
		{
			...common,
			id: 'temple',
			name: '第1寺院',
			lat: 0,
			lng: 0,
			radius_m: 100,
			description: '',
			archived_at: 1,
		},
	],
};

function conflict(
	field: string,
	other_value: RecordOf<'conflict'>['other_value'],
): RecordOf<'conflict'> {
	return {
		...common,
		id: 'conflict',
		entity: 'session',
		record_id: session.id,
		field,
		kept_value: 'stale',
		other_value,
		kept_device: 'here',
		other_device: 'there',
		at: 0,
		resolved_at: null,
	};
}

describe('problem labels', () => {
	it.each<[SessionProblem, string]>([
		[{ kind: 'running-long', elapsed_ms: (11 * 60 + 20) * 60_000 + 29_000 }, 'Running for 11h 20m'],
		[{ kind: 'two-running', other_ids: ['other'] }, 'Another session is running'],
		[{ kind: 'place' }, 'Place not confirmed'],
		[{ kind: 'overlap', other_id: 'other', start: 1, end: 2 }, 'Overlaps an untitled session'],
		[{ kind: 'suspect-time', reasons: ['clock'] }, 'Check times'],
		[{ kind: 'conflict', conflict_id: 'conflict', field: 'note' }, 'Changed on two devices'],
	])('labels %j', (problem, label) => expect(problemLabel(problem)).toBe(label));
});

describe('conflict wording', () => {
	it('distinguishes the two occurrences of the same time when clocks go back', () => {
		const first = Date.parse('2026-11-01T01:30:00-04:00');
		const second = at('2026-11-01T01:30');
		expect(
			conflictWording(conflict('end_at', second), { ...session, end_at: first }, names, zone),
		).toBe(
			'End time was set on two devices: 1:30 AM GMT-4 here, 1:30 AM GMT-5 on the other device.',
		);
	});

	it('includes both years for times on opposite sides of New Year', () => {
		const end_at = at('2026-12-31T23:30');
		const nextYear = at('2027-01-01T00:15');
		expect(conflictWording(conflict('end_at', nextYear), { ...session, end_at }, names, zone)).toBe(
			'End time was set on two devices: Dec 31, 2026, 11:30 PM here, Jan 1, 2027, 12:15 AM on the other device.',
		);
	});

	it('shows the live time on the device clock and dates both values across midnight', () => {
		expect(conflictWording(conflict('end_at', at('2026-12-03T00:15')), session, names, zone)).toBe(
			'End time was set on two devices: Dec 2, 11:30 PM here, Dec 3, 12:15 AM on the other device.',
		);
		expect(
			conflictWording(conflict('start_at', at('2026-12-02T22:15')), session, names, zone),
		).toBe('Start time was set on two devices: 10:00 PM here, 10:15 PM on the other device.');
	});

	it.each([
		['work_item_id', 'removed', 'Work item', '库存管理系统开发', 'a removed item'],
		['type_id', null, 'Type', 'Work', 'empty'],
		['place_id', 'unknown', 'Place', '第1寺院', 'a removed item'],
		['note', '  ', 'Note', '修复洗手台', 'empty'],
		['end_at', null, 'End time', '11:30 PM', 'empty'],
	] as const)('resolves the display values for %s', (field, value, label, current, other) => {
		expect(conflictWording(conflict(field, value), session, names, zone)).toBe(
			`${label} was set on two devices: ${current} here, ${other} on the other device.`,
		);
	});

	it.each(['flags', 'deleted_at', '__proto__'])('uses generic wording for %s', (field) => {
		expect(conflictWording(conflict(field, {}), session, names, zone)).toBe(
			'Other details were changed on two devices.',
		);
	});
});
