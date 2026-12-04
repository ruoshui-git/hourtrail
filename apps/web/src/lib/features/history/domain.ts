import { formatMinutes } from '$lib/format';
import {
	dayBounds,
	dayOf,
	floorToQuarterHour,
	parseLocalDateTime,
	splitByDay,
	type Day,
} from '@hourtrail/core';
import type { RibbonSegment, TrailRow } from '$lib/components';
import { formatClock } from '$lib/components/trail';
import type { RecordOf, SessionProblem } from '@hourtrail/core';
import { problemLabel } from '$lib/features/session/problems';

type Session = RecordOf<'session'>;
type WorkItem = RecordOf<'work_item'>;
type ActivityType = RecordOf<'activity_type'>;
type Place = RecordOf<'place'>;
type SessionTimes = Pick<Session, 'start_at' | 'end_at'>;
type Prefill = { start_at: number; end_at: number | null };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function occupiedIntervals(
	sessions: readonly SessionTimes[],
	dayStart: number,
	dayEnd: number,
	now: number,
) {
	return sessions.flatMap((session) => {
		const start = Math.max(dayStart, session.start_at);
		const end = Math.min(dayEnd, session.end_at ?? now);
		return start < end ? [{ start, end, running: session.end_at === null }] : [];
	});
}

function prefill(start: number, end: number): Prefill {
	return { start_at: start, end_at: end - start >= MINUTE ? end : null };
}

export function addSessionPrefill(
	sessions: readonly SessionTimes[],
	day: Day,
	tz: string,
	now: number,
): Prefill {
	const { start: dayStart, end: dayEnd } = dayBounds(day, tz);
	const cap = Math.min(now, dayEnd);
	const occupied = occupiedIntervals(sessions, dayStart, dayEnd, now);
	const lastEnd = occupied.reduce<number | undefined>(
		(latest, slice) => (slice.running ? latest : Math.max(latest ?? slice.end, slice.end)),
		undefined,
	);
	const morning = parseLocalDateTime(`${day}T09:00`, tz);
	const candidate = lastEnd ?? (morning.ok ? morning.instant : dayStart);
	if (candidate >= cap) {
		const start = Math.max(dayStart, floorToQuarterHour(cap - HOUR, tz));
		if (occupied.some((slice) => slice.start < cap && slice.end > start)) {
			// A past day can be full up to midnight; keep the start on the selected day (M6R-03).
			const fallback = cap < dayEnd ? cap : floorToQuarterHour(dayEnd - 1, tz);
			return { start_at: Math.max(dayStart, fallback), end_at: null };
		}
		return prefill(start, cap);
	}
	let end = Math.min(candidate + HOUR, cap);
	for (const slice of occupied) {
		if (slice.start <= candidate && candidate < slice.end) {
			return { start_at: candidate, end_at: null };
		}
		if (slice.start > candidate) end = Math.min(end, slice.start);
	}
	return prefill(candidate, end);
}

export function slotAt(
	sessions: readonly SessionTimes[],
	day: Day,
	tz: string,
	at: number,
	now: number,
): Prefill | null {
	const { start: dayStart, end: dayEnd } = dayBounds(day, tz);
	let freeStart = dayStart;
	let freeEnd = Math.min(dayEnd, now);
	if (at < freeStart || at >= freeEnd) return null;
	for (const slice of occupiedIntervals(sessions, dayStart, dayEnd, now)) {
		if (slice.end <= at) freeStart = Math.max(freeStart, slice.end);
		else if (slice.start > at) freeEnd = Math.min(freeEnd, slice.start);
		else return null;
	}
	const start = Math.max(freeStart, floorToQuarterHour(at, tz));
	const result = prefill(start, Math.min(start + HOUR, freeEnd));
	return result.end_at === null ? null : result;
}

export type HistorySettings = { long_gap_min?: number; duration_format?: 'hm' | 'decimal' };
export type DayModel = {
	dayStart: number;
	dayEnd: number;
	ticks: { at: number; label: string }[];
	segments: RibbonSegment[];
	rows: TrailRow[];
	totals: { work: number; other: number };
};

// One duration style across the app (DESIGN_SYSTEM Voice): "2h 14m", "45m".
const duration = (minutes: number, format: 'hm' | 'decimal') => formatMinutes(minutes, format);

export function buildDay(
	day: Day,
	tz: string,
	sessions: Session[],
	items: WorkItem[],
	types: ActivityType[],
	places: Place[],
	settings: HistorySettings,
	now: number,
	problems?: ReadonlyMap<string, readonly SessionProblem[]>,
): DayModel {
	const { start: dayStart, end: dayEnd } = dayBounds(day, tz);
	const sessionById = problems && new Map(sessions.map((session) => [session.id, session]));
	const itemById = new Map(items.map((item) => [item.id, item]));
	const typeById = new Map(types.map((type) => [type.id, type]));
	const placeById = new Map(places.map((place) => [place.id, place]));
	const slices = sessions.flatMap((session) =>
		splitByDay(session, tz, now)
			.filter((slice) => slice.day === day)
			.map((slice) => ({ session, slice })),
	);
	slices.sort((a, b) => a.slice.start - b.slice.start || a.session.id.localeCompare(b.session.id));
	const longGapMs = (settings.long_gap_min ?? 60) * 60_000;
	const rows: TrailRow[] = [];
	let work = 0;
	let other = 0;
	let previousEnd: number | undefined;
	for (const { session, slice } of slices) {
		const type = typeById.get(session.type_id);
		if (type?.counts_as_work) work += slice.minutes;
		else other += slice.minutes;
		if (previousEnd !== undefined && slice.start - previousEnd >= longGapMs) {
			const gapStart = previousEnd;
			const gapEnd = slice.start;
			const gapMinutes = Math.round((gapEnd - gapStart) / 60_000);
			rows.push({
				kind: 'gap',
				id: `gap:${gapStart}`,
				start: gapStart,
				end: gapEnd,
				rangeLabel: `${formatClock(gapStart, tz)} to ${formatClock(gapEnd, tz)}`,
				durationLabel: duration(gapMinutes, settings.duration_format ?? 'hm'),
			});
		}
		const item = itemById.get(session.work_item_id ?? '');
		const place = placeById.get(session.place_id ?? '');
		const sessionProblems = problems?.get(session.id);
		const first = sessionProblems?.[0];
		const overlappingSession =
			first?.kind === 'overlap' ? sessionById?.get(first.other_id) : undefined;
		const label =
			first && problemLabel(first, itemById.get(overlappingSession?.work_item_id ?? '')?.name);
		const more = (sessionProblems?.length ?? 0) - 1;
		const attention = label && (more > 0 ? `${label}, and ${more} more` : label);
		rows.push({
			kind: 'session',
			id: session.id,
			startLabel:
				slice.start <= dayStart ? formatClock(dayStart, tz) : formatClock(slice.start, tz),
			endLabel: session.end_at === null ? null : formatClock(slice.end, tz),
			name: item?.name ?? null,
			typeName: type?.name ?? 'Work',
			typeColor: type?.color ?? 'lake',
			placeName: place?.name,
			note: session.note || undefined,
			...(attention ? { attention } : {}),
			durationLabel: duration(slice.minutes, settings.duration_format ?? 'hm'),
			pending: false,
			continuesFromPreviousDay: !slice.first,
			continuesNextDay: !slice.last,
			running: session.end_at === null,
		});
		previousEnd = Math.max(previousEnd ?? slice.end, slice.end);
	}
	const ticks = [0, 6, 12, 18].flatMap((hour) => {
		const parsed = parseLocalDateTime(`${day}T${String(hour).padStart(2, '0')}:00`, tz);
		return parsed.ok
			? [
					{
						at: parsed.instant,
						label: new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: tz }).format(
							parsed.instant,
						),
					},
				]
			: [];
	});
	const segments = slices.map(({ session, slice }) => ({
		id: session.id,
		start: slice.start,
		end: session.end_at === null ? null : slice.end,
		color: typeById.get(session.type_id)?.color ?? 'lake',
		label: `${itemById.get(session.work_item_id ?? '')?.name ?? 'Untitled session'}, ${formatClock(slice.start, tz)} to ${session.end_at === null ? 'now' : formatClock(slice.end, tz)}`,
	}));
	return { dayStart, dayEnd, ticks, segments, rows, totals: { work, other } };
}

export function dayOfTimestamp(instant: number, tz: string): Day {
	return dayOf(instant, tz);
}
