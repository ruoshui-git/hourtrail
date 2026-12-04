import { describe, expect, it } from 'vitest';
import { EARLIEST_DAY, addMonths, isoWeekday, monthGrid, monthOf } from './index';

describe('month calendar', () => {
	it('uses four-digit ISO years and steps over year boundaries', () => {
		expect(EARLIEST_DAY).toBe('1970-01-01');
		expect(monthOf('2024-02-29')).toBe('2024-02');
		expect(monthOf('0000-02-29')).toBe('0000-02');
		expect(addMonths('2026-01', -1)).toBe('2025-12');
		expect(addMonths('2026-12', 1)).toBe('2027-01');
		expect(addMonths('2026-12', 12)).toBe('2027-12');
		expect(() => monthOf('2026-02-29')).toThrow(RangeError);
		expect(() => addMonths('2026-13', 1)).toThrow(RangeError);
		expect(() => addMonths('2026-02', 0.5)).toThrow(RangeError);
		expect(() => addMonths('9999-12', 1)).toThrow(RangeError);
	});

	it.each([
		['2021-02', 1, 4, 0, 0, 28],
		['2015-02', 7, 4, 0, 0, 28],
		['2024-02', 1, 5, 3, 3, 29],
		['2024-02', 7, 5, 4, 2, 29],
		['2026-03', 1, 6, 6, 5, 31],
		['2026-03', 7, 5, 0, 4, 31],
		['2026-05', 7, 6, 5, 6, 31],
	] as const)('lays out %s with ISO week start %d', (month, start, rows, before, after, count) => {
		const grid = monthGrid(month, start);
		const days = Array.from(
			{ length: count },
			(_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
		);
		expect(grid).toHaveLength(rows);
		for (const week of grid) {
			expect(week).toHaveLength(7);
			expect(week.some((day) => day !== null)).toBe(true);
		}
		expect(grid.flat()).toEqual([...Array(before).fill(null), ...days, ...Array(after).fill(null)]);
		for (const [index, day] of grid.flat().entries()) {
			if (day !== null) expect(isoWeekday(day)).toBe(((index + start - 1) % 7) + 1);
		}
	});
});
