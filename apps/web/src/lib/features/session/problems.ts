import { dayOf, type RecordOf, type SessionProblem } from '@hourtrail/core';
import { formatClock } from '$lib/components/trail';
import { formatMinutes } from '$lib/format';

export function problemLabel(problem: SessionProblem, otherItemName?: string): string {
	switch (problem.kind) {
		case 'running-long':
			return `Running for ${formatMinutes(problem.elapsed_ms / 60_000)}`;
		case 'two-running':
			return 'Another session is running';
		case 'place':
			return 'Place not confirmed';
		case 'overlap':
			return `Overlaps ${otherItemName || 'an untitled session'}`;
		case 'suspect-time':
			return 'Check times';
		case 'conflict':
			return 'Changed on two devices';
	}
}

export const problemMessages = {
	twoRunning: 'Another session is running at the same time.',
	clock: "Recorded while this device's clock was off. Check the times.",
};

const fieldLabels = {
	start_at: 'Start time',
	end_at: 'End time',
	note: 'Note',
	work_item_id: 'Work item',
	type_id: 'Type',
	place_id: 'Place',
} as const;

function hasFieldLabel(field: string): field is keyof typeof fieldLabels {
	return Object.hasOwn(fieldLabels, field);
}

type ConflictNames = {
	items: readonly RecordOf<'work_item'>[];
	types: readonly RecordOf<'activity_type'>[];
	places: readonly RecordOf<'place'>[];
};

export function conflictWording(
	conflict: RecordOf<'conflict'>,
	session: RecordOf<'session'>,
	names: ConflictNames,
	zone: string,
): string {
	const { field, other_value: other } = conflict;
	if (!hasFieldLabel(field)) return 'Other details were changed on two devices.';
	const current = session[field];
	const isTime = field === 'start_at' || field === 'end_at';
	const currentDay = isTime && typeof current === 'number' ? dayOf(current, zone) : null;
	const otherDay = isTime && typeof other === 'number' ? dayOf(other, zone) : null;
	const showDate = currentDay && otherDay && currentDay !== otherDay;
	const showYear = showDate && currentDay.slice(0, 4) !== otherDay.slice(0, 4);

	function formatTime(value: number, showOffset: boolean): string {
		const time = showOffset
			? new Intl.DateTimeFormat(undefined, {
					hour: 'numeric',
					minute: '2-digit',
					timeZoneName: 'shortOffset',
					timeZone: zone,
				}).format(value)
			: formatClock(value, zone);
		if (!showDate) return time;
		const date = new Intl.DateTimeFormat(undefined, {
			month: 'short',
			day: 'numeric',
			year: showYear ? 'numeric' : undefined,
			timeZone: zone,
		}).format(value);
		return `${date}, ${time}`;
	}
	const showOffset =
		isTime &&
		typeof current === 'number' &&
		typeof other === 'number' &&
		current !== other &&
		formatTime(current, false) === formatTime(other, false);

	function format(value: unknown): string {
		if (value == null || (typeof value === 'string' && value.trim() === '')) return 'empty';
		if (isTime && typeof value === 'number') return formatTime(value, showOffset);
		const records =
			field === 'work_item_id'
				? names.items
				: field === 'type_id'
					? names.types
					: field === 'place_id'
						? names.places
						: undefined;
		if (records)
			return (
				records.find((record) => record.id === value && record.deleted_at === null)?.name ??
				'a removed item'
			);
		return String(value);
	}

	return `${fieldLabels[field]} was set on two devices: ${format(current)} here, ${format(other)} on the other device.`;
}
