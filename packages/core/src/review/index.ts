import type { RecordOf } from '../schema';
import { findOverlaps } from '../sessions';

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
