import { tick } from 'svelte';
import { orderPinned, type PinnableItem } from '@hourtrail/core';
import { changePin } from './toast';
import type { PinAction } from './actions';

type FocusRequest = {
	id: string;
	section: string;
	committed: boolean;
	/** True once the live list shows the committed change, so the row is in its final place. */
	settled: (item: PinnableItem) => boolean;
};

/** Keep the source heading available until the new row or that heading receives focus. */
export function pinRowFocus(items: () => PinnableItem[]) {
	let request = $state.raw<FocusRequest | null>(null);
	let focusedHeading = $state<string>();

	$effect(() => {
		const current = request;
		if (!current?.committed) return;
		const item = items().find((item) => item.id === current.id);
		if (item?.deleted_at === null && item.archived_at === null && !current.settled(item)) return;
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

	async function run(
		id: string,
		action: PinAction,
		section: string,
		settled: FocusRequest['settled'],
	) {
		const current: FocusRequest = { id, section, committed: false, settled };
		request = current;
		const committed = await changePin(id, action);
		if (request === current) request = committed ? { ...current, committed } : null;
	}

	return {
		change(id: string, pinned: boolean, section: string) {
			return run(id, { pinned }, section, (item) => (item.pinned_at !== null) === pinned);
		},
		/** Moving reorders the keyed rows, which can detach the focused trigger; refocus it after. */
		move(id: string, direction: -1 | 1, section: string) {
			const position = () => orderPinned(items()).findIndex((item) => item.id === id);
			const before = position();
			return run(id, { direction }, section, () => position() !== before);
		},
		holds(section: string) {
			return request?.section === section || focusedHeading === section;
		},
		release(section: string) {
			if (focusedHeading === section) focusedHeading = undefined;
		},
	};
}
