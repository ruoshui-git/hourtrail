import type { RecordOf } from './schema';

export type PinnableItem = Pick<
	RecordOf<'work_item'>,
	'id' | 'pinned_at' | 'pin_sort' | 'archived_at' | 'deleted_at'
>;

export type PinEdit = {
	id: string;
	changes: { pinned_at?: number | null; pin_sort?: number };
};

export function orderPinned<T extends PinnableItem>(items: T[]): T[] {
	return items
		.filter(
			(item) => item.pinned_at !== null && item.archived_at === null && item.deleted_at === null,
		)
		.sort(
			(a, b) => a.pin_sort - b.pin_sort || a.pinned_at! - b.pinned_at! || a.id.localeCompare(b.id),
		);
}

function renumber(items: PinnableItem[]): PinEdit[] {
	return items.flatMap((item, index) => {
		const rank = index + 1;
		return item.pin_sort === rank ? [] : [{ id: item.id, changes: { pin_sort: rank } }];
	});
}

export function pinEdits(
	items: PinnableItem[],
	id: string,
	pinned: boolean,
	now: number,
): PinEdit[] {
	const item = items.find((item) => item.id === id);
	if (!item || item.archived_at !== null || item.deleted_at !== null) return [];
	if ((item.pinned_at !== null) === pinned) return [];
	if (!pinned) return [{ id, changes: { pinned_at: null, pin_sort: 0 } }];

	const ordered = orderPinned(items);
	const max = ordered.at(-1)?.pin_sort ?? 0;
	if (max + 1 > max) return [{ id, changes: { pinned_at: now, pin_sort: max + 1 } }];
	return [...renumber(ordered), { id, changes: { pinned_at: now, pin_sort: ordered.length + 1 } }];
}

export function movePinEdits(items: PinnableItem[], id: string, direction: -1 | 1): PinEdit[] {
	const ordered = orderPinned(items);
	const index = ordered.findIndex((item) => item.id === id);
	const neighbour = index + direction;
	if (index === -1 || neighbour < 0 || neighbour >= ordered.length) return [];
	[ordered[index], ordered[neighbour]] = [ordered[neighbour]!, ordered[index]!];
	return renumber(ordered);
}
