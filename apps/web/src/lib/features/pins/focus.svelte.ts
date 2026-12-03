import { tick } from 'svelte';
import type { PinnableItem } from '@hourtrail/core';
import { changePin } from './toast';

type FocusRequest = { id: string; pinned: boolean; section: string; committed: boolean };

/** Keep the source heading available until the new row or that heading receives focus. */
export function pinRowFocus(items: () => PinnableItem[]) {
	let request = $state.raw<FocusRequest | null>(null);
	let focusedHeading = $state<string>();

	$effect(() => {
		const current = request;
		if (!current?.committed) return;
		const item = items().find((item) => item.id === current.id);
		if (item?.deleted_at === null && item.archived_at === null) {
			if ((item.pinned_at !== null) !== current.pinned) return;
		}
		void tick().then(() => {
			if (request !== current) return;
			const trigger = document.querySelector<HTMLButtonElement>(
				`[data-pin-row="${CSS.escape(current.id)}"] button[aria-haspopup="menu"]`,
			);
			if (trigger) {
				trigger.focus();
			} else {
				const heading = document.getElementById(current.section);
				heading?.focus();
				if (heading && document.activeElement === heading) focusedHeading = current.section;
			}
			request = null;
		});
	});

	return {
		async change(id: string, pinned: boolean, section: string) {
			const current = { id, pinned, section, committed: false };
			request = current;
			const committed = await changePin(id, { pinned });
			if (request === current) request = committed ? { ...current, committed } : null;
		},
		holds(section: string) {
			return request?.section === section || focusedHeading === section;
		},
		release(section: string) {
			if (focusedHeading === section) focusedHeading = undefined;
		},
	};
}
