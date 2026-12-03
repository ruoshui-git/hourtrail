import { describe, expect, it } from 'vitest';
import { resolveEditorTime, validateEditorTimes } from './editor.svelte';

const zone = 'America/New_York';
const start = Date.parse('2026-11-01T05:49:17.125Z');
const end = Date.parse('2026-11-01T06:10:43.750Z');

describe('editor time resolution', () => {
	it('validates the actual range when the displayed end precedes the displayed start', () => {
		expect(
			validateEditorTimes(
				resolveEditorTime('2026-11-01T01:49', zone, start),
				resolveEditorTime('2026-11-01T01:10', zone, end),
				zone,
				false,
			),
		).toEqual({ ok: true, start, end, ambiguousStart: false, ambiguousEnd: false });
	});

	it('parses an edited field in the device zone and keeps the other exact instant', () => {
		const edited = resolveEditorTime('2026-11-01T01:11', zone);
		expect(
			validateEditorTimes(edited, resolveEditorTime('2026-11-01T01:10', zone, end), zone, false),
		).toEqual({
			ok: true,
			start: Date.parse('2026-11-01T05:11:00Z'),
			end,
			ambiguousStart: true,
			ambiguousEnd: false,
		});
		expect(
			validateEditorTimes(resolveEditorTime('2026-11-01T01:49', zone, start), edited, zone, false),
		).toMatchObject({ ok: false, field: 'end' });
	});
});
