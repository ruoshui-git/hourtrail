import { splitByDay, type Day, type Session } from '@hourtrail/core';

export function sessionDays(
	sessions: ReadonlyArray<Pick<Session, 'start_at' | 'end_at' | 'deleted_at'>>,
	tz: string,
	now: number,
): Set<Day> {
	const days = new Set<Day>();
	for (const session of sessions) {
		if (session.deleted_at !== null) continue;
		for (const slice of splitByDay(session, tz, now)) days.add(slice.day);
	}
	return days;
}
