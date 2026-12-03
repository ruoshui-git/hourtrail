/**
 * Opening the session editor from any screen (Home, History, Review).
 * Contract owned by the orchestrator; task 1.6 implements SessionEditorHost.
 */
import { tick } from 'svelte';
import { parseLocalDateTime, type LocalParse } from '@hourtrail/core';
import { validateSessionTimes } from './validate';

export type NewSessionPrefill = {
	/** Epoch ms; e.g. a gap's bounds from History. */
	start_at?: number;
	end_at?: number | null;
	work_item_id?: string | null;
};

export type NewSessionRequest = {
	mode: 'new';
	prefill: NewSessionPrefill;
	invoker?: HTMLElement;
};

export type EditorRequest = { mode: 'edit'; sessionId: string; focus?: 'note' } | NewSessionRequest;

let request = $state.raw<EditorRequest | null>(null);

export const sessionEditor = {
	get request(): EditorRequest | null {
		return request;
	},
	async close(expected: EditorRequest): Promise<void> {
		if (request !== expected) return;
		request = null;
		if (expected.mode === 'new' && expected.invoker) {
			await tick();
			if (!request && expected.invoker.isConnected) expected.invoker.focus();
		}
	},
};

/** Open an existing session; `focus: 'note'` puts the cursor in the note (after Stop's "Add note"). */
export function openSessionEditor(sessionId: string, opts: { focus?: 'note' } = {}): void {
	request = { mode: 'edit', sessionId, ...opts };
}

/** Open the editor for a manual (historical) entry. */
export function openNewSession(prefill: NewSessionPrefill = {}, invoker?: HTMLElement): void {
	request = { mode: 'new', prefill, invoker };
}

type EditorTime = { value: string; parsed: LocalParse };

/** An untouched value already identifies an instant, even when the clock displayed it twice. */
export function resolveEditorTime(value: string, zone: string, exact?: number): EditorTime {
	return {
		value,
		parsed:
			exact === undefined
				? parseLocalDateTime(value, zone)
				: { ok: true, instant: exact, ambiguous: false },
	};
}

export function validateEditorTimes(
	startTime: EditorTime,
	endTime: EditorTime,
	zone: string,
	allowRunning: boolean,
): ReturnType<typeof validateSessionTimes> {
	const { parsed: start } = startTime;
	const { parsed: end } = endTime;
	if (!start.ok || (!end.ok && (endTime.value || !allowRunning))) {
		return validateSessionTimes(startTime.value, endTime.value, zone, allowRunning);
	}
	if (end.ok && end.instant <= start.instant) {
		return { ok: false, field: 'end', message: 'End must be after start.' };
	}
	return {
		ok: true,
		start: start.instant,
		end: end.ok ? end.instant : null,
		ambiguousStart: start.ambiguous,
		ambiguousEnd: end.ok && end.ambiguous,
	};
}
