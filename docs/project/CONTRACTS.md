# Contracts

**Frozen.** Change only through a root-approved amendment plus a decision. Version 1.0 (2026-12-03, Milestone 6).

## C-1 Pins (`packages/core/src/pins.ts`, exported from `@hourtrail/core`)

Pure, no browser APIs. `PinnableItem = Pick<WorkItem, 'id' | 'pinned_at' | 'pin_sort' | 'archived_at' | 'deleted_at'>`. `PinEdit = { id: string; changes: { pinned_at?: number | null; pin_sort?: number } }`.

- `orderPinned<T extends PinnableItem>(items: T[]): T[]` — items with `pinned_at !== null`, not deleted, not archived, sorted by `pin_sort`, then `pinned_at`, then `id`.
- `pinEdits(items: PinnableItem[], id: string, pinned: boolean, now: number): PinEdit[]` — pin: `{ pinned_at: now, pin_sort: max(pin_sort of orderPinned) + 1 }` (1 when none); unpin: `{ pinned_at: null, pin_sort: 0 }`. Pinning an already pinned item or unpinning an unpinned one returns `[]`.
- `movePinEdits(items: PinnableItem[], id: string, direction: -1 | 1): PinEdit[]` — swaps the item with its neighbour in `orderPinned`, then renumbers the whole list `1..n`, returning only items whose `pin_sort` changes. At either end, or for an unpinned item, it returns `[]`.

The web app applies these with `repo.editMany(label, edits.map(e => ({ entity: 'work_item', ...e })))`, one transaction and one Undo token. Every Pinned list (Home, Items) uses `orderPinned`.

## C-2 `WorkItemRow` (additive props)

```ts
onpin?: (pinned: boolean) => void; // set: the trailing "…" opens a Menu instead of Details
onmove?: (direction: -1 | 1) => void; // set: Menu adds Move up / Move down
canMoveUp?: boolean; // default false; the item is disabled when false
canMoveDown?: boolean;
```

Without `onpin`, the row behaves exactly as today. With it, the trailing button is the `Menu` trigger labelled `Actions for {name}`, with items in order: `Pin to Home` (icon `Pin`) or `Unpin from Home` (icon `PinOff`), `Move up`, `Move down` (only with `onmove`), `Details`. Archived items get no `onpin`.

## C-3 `DayRibbon` (additive props)

```ts
draft?: { start: number; end: number } | null; // drawn per DESIGN_SYSTEM "DayRibbon draft"
onaddat?: (at: number) => void; // tap on the empty track; `at` = dayStart + fraction × (dayEnd − dayStart), unrounded
```

Segments keep their own taps; a tap that lands on a segment never calls `onaddat`. A tap later than `now` on today's ribbon does not call `onaddat`. The draft is not interactive and is hidden from assistive tech (the editor's fields describe it).

## C-4 History prefill (`apps/web/src/lib/features/history/domain.ts`)

Pure; `sessions` are the non-deleted sessions; times in epoch ms; 15-minute rounding is in `tz`.

- `addSessionPrefill(sessions, day, tz, now): { start_at: number; end_at: number }` — start = the latest `end_at` among ended sessions whose day slice falls on `day`, else `day` 09:00. End = start + 60 min. Cap = `min(now, dayEnd)`; if end > cap, end = cap and start = `max(dayStart, min(start, cap − 60 min))`.
- `slotAt(sessions, day, tz, at, now): { start_at: number; end_at: number } | null` — t = `at` rounded down to 15 min. Null when `at > now` or `at` lies inside a session. prev = the latest session end ≤ t (else dayStart); next = the earliest session start > t (else dayEnd), capped at `now`. start = `max(prev, t)`, end = `min(start + 60 min, next)`. Null when end − start < 1 min.

## C-5 Editor day reference (`apps/web/src/lib/features/session/DayReference.svelte`, feature-local)

Props: `{ draft: { start: number; end: number | null } | null; excludeId?: string; label: 'New session' | 'This session' }`. It reads sessions, items, types and `reporting_tz` from Dexie itself (`reporting_tz` falls back to the device zone while loading; display only, never saved). The day is the `reporting_tz` day of `draft.start`; a running draft ends at now. Hidden when `draft` is null (no valid start).
