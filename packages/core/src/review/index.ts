import type { RecordOf } from '../schema';
import { findOverlaps } from '../sessions';
import { dayBounds, sessionMinutes, splitByDay } from '../time';

export type SessionProblem =
	| { kind: 'running-long'; elapsed_ms: number }
	| { kind: 'two-running'; other_ids: string[] }
	| { kind: 'place' }
	| { kind: 'overlap'; other_id: string; start: number; end: number }
	| { kind: 'suspect-time'; reasons: ('over-16h' | 'future' | 'clock' | 'end-before-start')[] }
	| { kind: 'conflict'; conflict_id: string; field: string };

export type ProblemInput = {
	sessions: RecordOf<'session'>[];
	conflicts: RecordOf<'conflict'>[];
	long_session_min: number;
	now: number;
};

const minute = 60_000;
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const problemOrder: SessionProblem['kind'][] = [
	'running-long',
	'two-running',
	'place',
	'overlap',
	'suspect-time',
	'conflict',
];

function compareProblems(a: SessionProblem, b: SessionProblem): number {
	if (a.kind === 'overlap' && b.kind === 'overlap') return compareText(a.other_id, b.other_id);
	if (a.kind === 'conflict' && b.kind === 'conflict')
		return compareText(a.conflict_id, b.conflict_id);
	return problemOrder.indexOf(a.kind) - problemOrder.indexOf(b.kind);
}

/** Problems on live sessions, with the highest-priority kind first. */
export function sessionProblems(input: ProblemInput): Map<string, SessionProblem[]> {
	const sessions = input.sessions.filter((session) => session.deleted_at === null);
	const liveIds = new Set(sessions.map((session) => session.id));
	const running = sessions
		.filter((session) => session.end_at === null)
		.map(({ id }) => id)
		.sort();
	const problems = new Map<string, SessionProblem[]>();
	const add = (id: string, problem: SessionProblem) => {
		const existing = problems.get(id);
		if (existing) existing.push(problem);
		else problems.set(id, [problem]);
	};

	for (const session of sessions) {
		const end = session.end_at ?? input.now;
		const elapsed = end - session.start_at;
		if (session.end_at === null) {
			if (elapsed > input.long_session_min * minute)
				add(session.id, { kind: 'running-long', elapsed_ms: elapsed });
			if (running.length > 1)
				add(session.id, {
					kind: 'two-running',
					other_ids: running.filter((id) => id !== session.id),
				});
		}
		if (['unresolved', 'ambiguous', 'suggested'].includes(session.place_state))
			add(session.id, { kind: 'place' });

		const reasons: Extract<SessionProblem, { kind: 'suspect-time' }>['reasons'] = [];
		if (elapsed > 16 * 60 * minute) reasons.push('over-16h');
		if (session.start_at > input.now) reasons.push('future');
		if (session.flags.clock_suspect) reasons.push('clock');
		if (session.end_at !== null && end < session.start_at) reasons.push('end-before-start');
		if (reasons.length) add(session.id, { kind: 'suspect-time', reasons });
	}
	for (const { a, b, start, end } of findOverlaps(sessions, input.now)) {
		add(a, { kind: 'overlap', other_id: b, start, end });
		add(b, { kind: 'overlap', other_id: a, start, end });
	}
	for (const conflict of input.conflicts) {
		if (
			conflict.entity === 'session' &&
			conflict.deleted_at === null &&
			conflict.resolved_at === null &&
			liveIds.has(conflict.record_id)
		) {
			add(conflict.record_id, {
				kind: 'conflict',
				conflict_id: conflict.id,
				field: conflict.field,
			});
		}
	}
	for (const list of problems.values()) list.sort(compareProblems);
	return problems;
}

// BEGIN M7 TRANSITIONAL SHIM. Remove this block and the ../time import when
// the History route switches from review/openIssueCount to sessionProblems.
export type ReviewIssue = {
	key: string;
	kind:
		| 'running-long'
		| 'two-running'
		| 'untitled'
		| 'no-note'
		| 'place'
		| 'overlap'
		| 'suspect-time'
		| 'gap'
		| 'conflict';
	severity: 'caution' | 'neutral';
	message: string;
	session_ids: string[];
	start?: number;
	end?: number;
	state: 'open' | 'reviewed' | 'dismissed';
};

export type ReviewInput = {
	sessions: RecordOf<'session'>[];
	items: RecordOf<'work_item'>[];
	types: RecordOf<'activity_type'>[];
	places: RecordOf<'place'>[];
	conflicts: RecordOf<'conflict'>[];
	marks: RecordOf<'review_mark'>[];
	settings: {
		long_gap_min: number;
		long_session_min: number;
		note_prompt: 'work' | 'all' | 'none';
	};
	tz: string;
	now: number;
	formatTime: (ms: number) => string;
};

// SPEC's table order also breaks ties when several checks concern the same time.
const kindOrder: ReviewIssue['kind'][] = [
	'running-long',
	'two-running',
	'untitled',
	'no-note',
	'place',
	'overlap',
	'suspect-time',
	'gap',
	'conflict',
];
const cautions = new Set<ReviewIssue['kind']>([
	'running-long',
	'two-running',
	'overlap',
	'suspect-time',
	'conflict',
]);

function duration(start: number, end: number): string {
	const minutes = sessionMinutes(start, end);
	const hours = Math.floor(minutes / 60);
	return hours > 0 ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`;
}

/** List a day's checks without changing records or assuming unrecorded time was work. */
export function review(day: string, input: ReviewInput): ReviewIssue[] {
	const bounds = dayBounds(day, input.tz);
	const onDay = input.sessions
		.filter((session) => session.deleted_at === null)
		.flatMap((session) =>
			splitByDay(session, input.tz, input.now)
				.filter((slice) => slice.day === day)
				.map((slice) => ({ session, slice })),
		)
		.sort((a, b) => a.slice.start - b.slice.start || compareText(a.session.id, b.session.id));
	const byId = new Map(onDay.map((entry) => [entry.session.id, entry]));
	const types = new Map(input.types.map((type) => [type.id, type]));
	const marks = new Map(
		input.marks
			.filter((mark) => mark.deleted_at === null && mark.day === day)
			.map((mark) => [mark.issue_key, mark.state]),
	);
	const issues: ReviewIssue[] = [];
	const range = (start: number, end: number) =>
		`${input.formatTime(start)}–${input.formatTime(end)}`;
	function add(
		kind: ReviewIssue['kind'],
		key: string,
		message: string,
		session_ids: string[],
		start: number,
		end: number,
	): void {
		issues.push({
			key,
			kind,
			severity: cautions.has(kind) ? 'caution' : 'neutral',
			message,
			session_ids,
			start,
			end,
			state: marks.get(key) ?? 'open',
		});
	}

	for (const { session: s, slice } of onDay) {
		const end = s.end_at ?? input.now;
		const elapsed = end - s.start_at;
		const addSession = (kind: ReviewIssue['kind'], message: string) =>
			add(kind, `${kind}:${s.id}`, message, [s.id], slice.start, slice.end);
		if (s.end_at === null && elapsed > input.settings.long_session_min * minute) {
			addSession('running-long', `Running for ${duration(s.start_at, end)}`);
		}
		if (s.work_item_id === null) {
			addSession('untitled', `Untitled session, ${range(slice.start, slice.end)}`);
		}
		const noteCovered =
			input.settings.note_prompt === 'all' ||
			(input.settings.note_prompt === 'work' && types.get(s.type_id)?.counts_as_work === true);
		if (s.note === '' && elapsed >= 15 * minute && noteCovered) {
			addSession('no-note', 'No note');
		}
		if (['unresolved', 'ambiguous', 'suggested'].includes(s.place_state)) {
			addSession('place', 'Place not confirmed');
		}
		if (
			elapsed > 16 * 60 * minute ||
			s.start_at > input.now ||
			s.flags.clock_suspect ||
			end < s.start_at
		) {
			addSession('suspect-time', 'Check session times');
		}
	}

	const running = onDay.filter(({ session }) => session.end_at === null);
	if (running.length > 1) {
		add(
			'two-running',
			'two-running',
			'More than one session is running',
			running.map(({ session }) => session.id),
			running[0]!.slice.start,
			Math.max(...running.map(({ slice }) => slice.end)),
		);
	}
	for (const overlap of findOverlaps(
		onDay.map(({ session }) => session),
		input.now,
	)) {
		const start = Math.max(bounds.start, overlap.start);
		const end = Math.min(bounds.end, overlap.end);
		if (end <= start) continue;
		add(
			'overlap',
			`overlap:${overlap.a}:${overlap.b}`,
			`Sessions overlap by ${duration(start, end)}`,
			[overlap.a, overlap.b],
			start,
			end,
		);
	}

	// Track the union's furthest end: a nested session must not create a false gap.
	let previousEnd: number | undefined;
	for (const { slice } of onDay) {
		if (
			previousEnd !== undefined &&
			slice.start > previousEnd &&
			slice.start - previousEnd >= input.settings.long_gap_min * minute
		) {
			add(
				'gap',
				`gap:${day}:${previousEnd}`,
				`${duration(previousEnd, slice.start)} not recorded, ${range(previousEnd, slice.start)}`,
				[],
				previousEnd,
				slice.start,
			);
		}
		previousEnd = Math.max(previousEnd ?? slice.end, slice.end);
	}
	for (const conflict of input.conflicts) {
		const entry = byId.get(conflict.record_id);
		if (
			!entry ||
			conflict.entity !== 'session' ||
			conflict.deleted_at !== null ||
			conflict.resolved_at !== null
		) {
			continue;
		}
		add(
			'conflict',
			`conflict:${conflict.id}`,
			'Session has an unresolved sync conflict',
			[entry.session.id],
			entry.slice.start,
			entry.slice.end,
		);
	}
	return issues.sort(
		(a, b) =>
			a.start! - b.start! ||
			kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
			compareText(a.key, b.key),
	);
}

export function openIssueCount(issues: ReviewIssue[]): number {
	return issues.filter((issue) => issue.state === 'open').length;
}
// END M7 TRANSITIONAL SHIM.
