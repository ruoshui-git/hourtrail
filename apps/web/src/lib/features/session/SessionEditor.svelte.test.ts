import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';
import { PERSONAL_TYPE_ID, WORK_TYPE_ID, toLocalDateTime } from '@hourtrail/core';
import { db, repo } from '$lib/db/app';
import SessionEditor from './SessionEditor.svelte';

vi.mock('$lib/db/app', async () => {
	const { openDb } = await import('$lib/db/schema');
	const { createRepo } = await import('$lib/db/repo');
	const db = openDb('session-editor-test');
	return { db, repo: createRepo(db) };
});

it('refreshes live session fields and This day while keeping a dirty draft', async () => {
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const start = Date.parse('2026-11-12T14:00:00Z');
	const hour = 60 * 60_000;
	const deviceId = await repo.deviceId();
	await repo.ensureSeeded();
	const item = await repo.create('work_item', {
		name: '库存管理系统开发',
		description: '',
		type_id: WORK_TYPE_ID,
		project_id: null,
		place_id: null,
		pinned_at: null,
		pin_sort: 0,
		archived_at: null,
	});
	const place = await repo.create('place', {
		name: '第1寺院',
		description: '',
		lat: 0,
		lng: 0,
		radius_m: 50,
		archived_at: null,
	});
	const session = await repo.create('session', {
		start_at: start,
		end_at: start + 2 * hour,
		start_tz: zone,
		end_tz: zone,
		work_item_id: null,
		type_id: WORK_TYPE_ID,
		note: '',
		source: 'manual',
		place_id: null,
		place_state: 'none',
		place_candidates: [],
		flags: {},
		origin_device_id: deviceId,
	});
	const view = render(SessionEditor, {
		request: { mode: 'edit', sessionId: session.id },
		onclose: vi.fn(),
	});
	try {
		const startField = await screen.findByLabelText<HTMLInputElement>('Start', { exact: true });
		const endField = screen.getByLabelText<HTMLInputElement>('End', { exact: true });
		const note = screen.getByLabelText<HTMLTextAreaElement>('Note');
		await db.session.update(session.id, { start_at: start - hour });
		await waitFor(() => expect(startField.value).toBe(toLocalDateTime(start - hour, zone)));
		await fireEvent.input(startField, { target: { value: toLocalDateTime(start + hour, zone) } });
		await db.session.update(session.id, {
			start_at: start - 24 * hour,
			end_at: start + hour / 2,
			work_item_id: item.id,
			type_id: PERSONAL_TYPE_ID,
			note: '修复洗手台',
			place_id: place.id,
			place_state: 'set',
		});
		await screen.findByText('End must be after start.');
		expect(startField.value).toBe(toLocalDateTime(start + hour, zone));
		expect(endField.value).toBe(toLocalDateTime(start + hour / 2, zone));
		expect(note.value).toBe('修复洗手台');
		expect(screen.getByLabelText<HTMLSelectElement>('Choose work item').value).toBe(item.id);
		expect(screen.getByLabelText<HTMLSelectElement>('Activity type').value).toBe(PERSONAL_TYPE_ID);
		expect(screen.getByLabelText<HTMLSelectElement>('Choose place').value).toBe(place.id);

		await fireEvent.input(note, { target: { value: '第1寺院 draft' } });
		await db.session.update(session.id, { end_at: start + 3 * hour, note: 'Another device' });
		await waitFor(() => expect(endField.value).toBe(toLocalDateTime(start + 3 * hour, zone)));
		expect(note.value).toBe('第1寺院 draft');
		expect(screen.getByText('Duration: 2h 00m')).toBeTruthy();
		const range = new Intl.DateTimeFormat(undefined, {
			hour: 'numeric',
			minute: '2-digit',
			timeZone: zone,
		});
		expect(
			screen.getByText(`${range.format(start + hour)}–${range.format(start + 3 * hour)}`),
		).toBeTruthy();
	} finally {
		view.unmount();
		await db.delete();
	}
});
