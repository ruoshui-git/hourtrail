import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';
import DayPicker from './DayPicker.svelte';

function showPicker(selected: string, latest = '2026-12-03', weekStartsOn: 1 | 7 = 1) {
	const onselect = vi.fn();
	const view = render(DayPicker, {
		selected,
		latest,
		weekStartsOn,
		marked: new Set(['2026-12-02']),
		onselect,
	});
	return { ...view, onselect };
}

const day = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const tabStop = () =>
	within(screen.getByRole('grid'))
		.getAllByRole('button')
		.filter((b) => b.tabIndex === 0);

it('exposes grid, full labels, marks, selected and current day, and a single tab stop', () => {
	showPicker('2026-12-02', undefined, 7);
	const grid = screen.getByRole('grid', { name: 'December 2026' });
	const selected = day('Wednesday, December 2, 2026, has sessions');
	expect(tabStop()).toEqual([selected]);
	expect(document.activeElement).toBe(selected);
	expect(
		within(grid)
			.getAllByRole('columnheader')
			.map((column) => column.getAttribute('aria-label')),
	).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
	expect(within(grid).getByRole('columnheader', { name: 'Sunday' }).textContent?.trim()).toBe('S');
	expect(within(grid).getByRole('gridcell', { selected: true })).toBe(selected.parentElement);
	expect(day('Thursday, December 3, 2026').getAttribute('aria-current')).toBe('date');
	expect(day('Friday, December 4, 2026').getAttribute('aria-disabled')).toBe('true');
	expect(grid.getAttribute('aria-labelledby')).toBe(screen.getByText('December 2026').id);
	expect(screen.getByText('December 2026').getAttribute('aria-live')).toBe('polite');
});

it.each([
	['ArrowLeft', 'Sunday, November 29, 2026'],
	['ArrowRight', 'Tuesday, December 1, 2026'],
	['ArrowUp', 'Monday, November 23, 2026'],
	['ArrowDown', 'Monday, December 7, 2026'],
	['Home', 'Sunday, November 29, 2026'],
	['End', 'Saturday, December 5, 2026'],
	['PageUp', 'Friday, October 30, 2026'],
	['PageDown', 'Wednesday, December 30, 2026'],
])('moves the roving focus on %s', async (key, expected) => {
	const { onselect } = showPicker('2026-11-30', '2026-12-31', 7);
	await fireEvent.keyDown(day('Monday, November 30, 2026'), { key });
	const target = day(expected);
	expect(tabStop()).toEqual([target]);
	expect(document.activeElement).toBe(target);
	expect(onselect).not.toHaveBeenCalled();
});

it('clamps month and year steps to the last day of the destination month', async () => {
	showPicker('2024-01-31');
	await fireEvent.keyDown(day('Wednesday, January 31, 2024'), { key: 'PageDown' });
	expect(document.activeElement).toBe(day('Thursday, February 29, 2024'));
	await fireEvent.keyDown(day('Thursday, February 29, 2024'), { key: 'PageDown', shiftKey: true });
	expect(document.activeElement).toBe(day('Friday, February 28, 2025'));
	await fireEvent.keyDown(day('Friday, February 28, 2025'), { key: 'PageUp', shiftKey: true });
	expect(document.activeElement).toBe(day('Wednesday, February 28, 2024'));
});

it('keeps focus on the month button until it becomes disabled at the earliest month', async () => {
	showPicker('1970-03-31');
	const previous = day('Previous month');
	await fireEvent.click(previous);
	expect(tabStop()).toEqual([day('Saturday, February 28, 1970')]);
	expect(document.activeElement).toBe(previous);
	await fireEvent.click(previous);
	expect(previous.disabled).toBe(true);
	expect(document.activeElement).toBe(day('Wednesday, January 28, 1970'));
	await fireEvent.keyDown(day('Wednesday, January 28, 1970'), { key: 'PageUp', shiftKey: true });
	expect(document.activeElement).toBe(day('Thursday, January 1, 1970'));
});

it('clamps the initial focus and re-clamps the tab stop when latest moves backward', async () => {
	const { rerender, onselect } = showPicker('2026-12-31');
	expect(tabStop()).toEqual([day('Thursday, December 3, 2026')]);
	await rerender({ latest: '2026-11-30' });
	expect(tabStop()).toEqual([day('Monday, November 30, 2026')]);
	expect(document.activeElement).toBe(day('Monday, November 30, 2026'));
	expect(day('Next month').disabled).toBe(true);
	await fireEvent.click(day('Today'));
	expect(onselect).toHaveBeenCalledExactlyOnceWith('2026-11-30');
});

it('keeps the focused date when the start of the week changes', async () => {
	const { rerender, onselect } = showPicker('2026-12-02');
	const focusedDate = 'Wednesday, December 2, 2026, has sessions';
	expect(document.activeElement).toBe(day(focusedDate));
	await rerender({ weekStartsOn: 7 });
	expect(document.activeElement).toBe(day(focusedDate));
	const focused = document.activeElement!;
	expect(await fireEvent.keyDown(focused, { key: 'Enter' })).toBe(true);
	// jsdom does not synthesize the button click from Enter.
	await fireEvent.click(focused);
	expect(onselect).toHaveBeenCalledExactlyOnceWith('2026-12-02');
});
