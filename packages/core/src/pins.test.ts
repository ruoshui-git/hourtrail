import { describe, expect, it } from 'vitest';
import { movePinEdits, orderPinned, pinEdits } from './pins';
import type { PinnableItem } from './pins';

function item(id: string, changes: Partial<PinnableItem> = {}): PinnableItem {
	return { id, pin_sort: 0, pinned_at: null, archived_at: null, deleted_at: null, ...changes };
}

describe('pin order', () => {
	it('sorts only active pins by rank, timestamp and ID without mutating the input', () => {
		const items = [
			item('d', { pinned_at: 0, pin_sort: 3 }),
			item('c', { pinned_at: 2, pin_sort: 1 }),
			item('b', { pinned_at: 1, pin_sort: 1 }),
			item('a', { pinned_at: 1, pin_sort: 1 }),
			item('archived', { pinned_at: 1, archived_at: 0 }),
			item('deleted', { pinned_at: 1, deleted_at: 0 }),
			item('unpinned'),
		];
		expect(orderPinned(items).map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
		expect(items.map(({ id }) => id)).toEqual([
			'd',
			'c',
			'b',
			'a',
			'archived',
			'deleted',
			'unpinned',
		]);
	});

	it('starts at rank one and appends after the largest active rank', () => {
		const target = item('target');
		const pinned = item('pinned', { pinned_at: 10, pin_sort: 2.5 });
		const archived = item('archived', { pinned_at: 10, pin_sort: 100, archived_at: 20 });
		expect(pinEdits([target, archived], target.id, true, 30)).toEqual([
			{ id: target.id, changes: { pinned_at: 30, pin_sort: 1 } },
		]);
		expect(pinEdits([target, archived, pinned], target.id, true, 30)).toEqual([
			{ id: target.id, changes: { pinned_at: 30, pin_sort: 3.5 } },
		]);
		expect(pinEdits([pinned], pinned.id, false, 30)).toEqual([
			{ id: pinned.id, changes: { pinned_at: null, pin_sort: 0 } },
		]);
	});

	it('compacts ranks when adding one can no longer advance the highest rank', () => {
		const items = [
			item('target'),
			item('old', { pinned_at: 1, pin_sort: 1 }),
			item('large', { pinned_at: 2, pin_sort: 2 ** 53 }),
		];
		expect(pinEdits(items, 'target', true, 30)).toEqual([
			{ id: 'large', changes: { pin_sort: 2 } },
			{ id: 'target', changes: { pinned_at: 30, pin_sort: 3 } },
		]);
	});

	it('rejects redundant, missing, archived and deleted pin actions', () => {
		const items = [
			item('unmatched'),
			item('pinned', { pinned_at: 4 }),
			item('archived', { archived_at: 5 }),
			item('deleted', { pinned_at: 4, deleted_at: 5 }),
		];
		expect(pinEdits(items, 'missing', true, 30)).toEqual([]);
		expect(pinEdits(items, 'archived', true, 30)).toEqual([]);
		expect(pinEdits(items, 'deleted', false, 30)).toEqual([]);
		expect(pinEdits(items, 'pinned', true, 30)).toEqual([]);
		expect(pinEdits(items, 'unmatched', false, 30)).toEqual([]);
	});

	it('swaps adjacent active pins and only emits ranks that change', () => {
		const items = [
			item('a', { pinned_at: 2, pin_sort: 1 }),
			item('b', { pinned_at: 2, pin_sort: 2 }),
			item('c', { pinned_at: 2, pin_sort: 4 }),
			item('archived', { pinned_at: 2, pin_sort: 3, archived_at: 5 }),
		];
		expect(movePinEdits(items, 'c', -1)).toEqual([
			{ id: 'c', changes: { pin_sort: 2 } },
			{ id: 'b', changes: { pin_sort: 3 } },
		]);
		expect(movePinEdits(items, 'a', 1)).toEqual([
			{ id: 'b', changes: { pin_sort: 1 } },
			{ id: 'a', changes: { pin_sort: 2 } },
			{ id: 'c', changes: { pin_sort: 3 } },
		]);
		expect(movePinEdits(items, 'a', -1)).toEqual([]);
		expect(movePinEdits(items, 'c', 1)).toEqual([]);
		expect(movePinEdits(items, 'archived', 1)).toEqual([]);
	});
});
