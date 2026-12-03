import { showToast } from '$lib/components/toasts.svelte';
import { db, repo } from '$lib/db/app';
import { applyPinAction, undoPinAction } from './actions';
import type { PinAction } from './actions';

export async function changePin(id: string, action: PinAction): Promise<boolean> {
	try {
		const undo = await applyPinAction(db, repo, id, action);
		if (!undo) return false;
		showToast({
			message:
				'pinned' in action ? (action.pinned ? 'Pinned to Home' : 'Unpinned') : 'Pins reordered',
			undo: async () => {
				try {
					await undoPinAction(db, repo, undo);
				} catch {
					showToast({ message: "Couldn't undo the pin change." });
				}
			},
		});
		return true;
	} catch {
		showToast({ message: "Couldn't update pinned items." });
		return false;
	}
}
