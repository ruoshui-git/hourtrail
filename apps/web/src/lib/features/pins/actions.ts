import { movePinEdits, pinEdits } from '@hourtrail/core';
import type { Repo, UndoToken } from '$lib/db/repo';
import type { HourtrailDB } from '$lib/db/schema';

export type PinAction = { pinned: boolean } | { direction: -1 | 1 };

export function applyPinAction(
	db: HourtrailDB,
	repo: Repo,
	id: string,
	action: PinAction,
): Promise<UndoToken | null> {
	return db.transaction('rw', [db.work_item, db.conflict, db.outbox, db.local], async () => {
		const items = await db.work_item.toArray();
		const edits =
			'pinned' in action
				? pinEdits(items, id, action.pinned, Date.now())
				: movePinEdits(items, id, action.direction);
		if (!edits.length) return null;
		const label = 'pinned' in action ? (action.pinned ? 'Pin' : 'Unpin') : 'Reorder pins';
		// Dexie joins the nested repo transaction to this one, keeping the plan and its writes atomic.
		return repo.editMany(
			label,
			edits.map((edit) => ({ entity: 'work_item', ...edit })),
		);
	});
}

export function undoPinAction(db: HourtrailDB, repo: Repo, undo: UndoToken): Promise<void> {
	return db.transaction('rw', [db.work_item, db.conflict, db.outbox, db.local], async () => {
		const current = await db.work_item.bulkGet(
			undo.mutations.map((mutation) => mutation.record_id),
		);
		// A later deletion or archive takes precedence over an earlier pin action.
		const active = current.map((item) => item?.deleted_at === null && item.archived_at === null);
		await repo.undo({
			label: undo.label,
			mutations: undo.mutations.filter((_, index) => active[index]),
			before: undo.before.filter((_, index) => active[index]),
		});
	});
}
