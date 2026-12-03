# Contracts

**Frozen.** Change only through a root-approved amendment plus a decision. Version 1.2 (2026-12-03, Milestone 6; v1.0 amended after review M6C (D-008), v1.1 after review M6R (D-009); see REVIEW_FINDINGS.md).

## C-1 Pins (`packages/core/src/pins.ts`, exported from `@hourtrail/core`)

Pure, no browser APIs. `PinnableItem = Pick<WorkItem, 'id' | 'pinned_at' | 'pin_sort' | 'archived_at' | 'deleted_at'>`. `PinEdit = { id: string; changes: { pinned_at?: number | null; pin_sort?: number } }`.

- `orderPinned<T extends PinnableItem>(items: T[]): T[]`: items with `pinned_at !== null`, not deleted, not archived, sorted by `pin_sort`, then `pinned_at`, then `id`. This is the **active pinned list**.
- `pinEdits(items: PinnableItem[], id: string, pinned: boolean, now: number): PinEdit[]`:
  - Returns `[]` when the target is missing, deleted or archived, when pinning an already pinned item, or when unpinning an unpinned one.
  - Pin: `{ pinned_at: now, pin_sort: max + 1 }`, where `max` is the largest `pin_sort` in the active pinned list (0 when empty). If `max + 1` is not strictly greater than `max` (unsafe integers), it renumbers the active pinned list `1..n` in its current order and appends the new pin as `n + 1`, all in the returned edits.
  - Unpin: `{ pinned_at: null, pin_sort: 0 }`.
- `movePinEdits(items: PinnableItem[], id: string, direction: -1 | 1): PinEdit[]`: swaps the item with its neighbour in the active pinned list, then renumbers the whole list `1..n`, returning only items whose `pin_sort` changes. Returns `[]` at either end, or when the target is missing, deleted, archived or not pinned.
- Archiving an item never touches its pin fields; it is hidden from Pinned until restored.

**Web application of pin actions.** One shared web helper (in `apps/web/src/lib/features/`, PIN slice) performs every pin, unpin and move: it reads the current `work_item` records from Dexie and applies the computed edits **in the same Dexie read-write transaction** (so a stale snapshot or a concurrent tombstone cannot be patched back to life), with one Undo token for a non-empty action and no write for `[]`. Only this helper writes `pinned_at` or `pin_sort`; every other work item save (the item page's name, description, type, project) omits both fields. Every Pinned list (Home, Items) renders `orderPinned`. Move eligibility and neighbours always come from the full active pinned list, never from a search-filtered list; search filters only what is rendered.

## C-2 `WorkItemRow` (additive props)

```ts
onpin?: (pinned: boolean) => void; // set: the trailing "…" opens a Menu instead of Details
onmove?: (direction: -1 | 1) => void; // set: Menu adds Move up / Move down
canMoveUp?: boolean; // default false; the item is disabled when false
canMoveDown?: boolean;
```

- Without `onpin`, the row behaves exactly as today. With it, the trailing button is the `Menu` trigger labelled `Actions for {name}`, with items in order: `Pin to Home` (icon `Pin`) or `Unpin from Home` (icon `PinOff`), `Move up`, `Move down` (only with `onmove`, which is passed only for rows in a Pinned section), `Details`. A long press still opens Details.
- `onpin` is passed for non-archived items on Home's Pinned and Recent lists and on the Items lists. It is **not** passed inside Home's Switch picker sheet (that keeps its direct Details control; the Menu layers below sheets) or for archived items.
- After a pin action from a row, focus goes to the item's action trigger in its new section if that row is visible; otherwise to the heading of the list the row left.
- The item page's Pinned switch shows the committed Dexie value, writes through the shared pin helper on change (not on blur), and is disabled for archived items. If the write fails, the switch shows the committed value and a toast reports the failure.

## C-3 `DayRibbon` (additive props)

```ts
draft?: { start: number; end: number } | null; // drawn per DESIGN_SYSTEM "DayRibbon draft"
onaddat?: (at: number) => void; // pointer tap on free time of the track
interactive?: boolean; // default true; false renders segments as non-focusable, non-interactive spans
```

- The track spans the full local day `[dayStart, dayEnd)`, including 23- and 25-hour days. `at = Math.floor(dayStart + fraction × (dayEnd − dayStart))`, integer epoch ms, unrounded otherwise.
- When `onaddat` is set, a pointer tap inside the track's enlarged vertical hit area is resolved **by the time under the pointer**: inside a segment's `[start, end)` (running segments through `now`) it selects that segment (`onselect`); otherwise it calls `onaddat`. Segment hit areas may extend vertically but never horizontally into free time when `onaddat` is set. Taps at or after `now` call nothing. The now tick and the draft never intercept input.
- Keyboard and assistive-tech users add through History's header Add session and GapRows; the ribbon tap is a pointer shortcut, so the track itself is not a focus stop. Segment buttons stay focusable when `interactive` is true.
- The draft is drawn above segments, hidden from assistive tech, and never interactive.

## C-4 History prefill (`apps/web/src/lib/features/history/domain.ts`)

Pure. `sessions` are the non-deleted sessions. Times are epoch ms. Everything is computed on the selected day's slices in `tz` (the reporting zone): a session's occupied interval on the day is its slice `[start, end)` clipped to `[dayStart, dayEnd)`; a running session is occupied through `now`; empty slices are ignored. "Quarter" rounding is down to a wall-clock quarter hour in `tz`, done in `packages/core/src/time` (add a helper there if needed), preserving which occurrence of a repeated DST hour the instant falls in. The result is `{ start_at: number; end_at: number | null }`; `end_at: null` means "open Add with this start and a blank End".

- `addSessionPrefill(sessions, day, tz, now)`:
  - cap = `min(now, dayEnd)`.
  - Candidate start: the latest clipped end of an **ended** slice on the day; if there is none, 09:00 wall time in `tz` on `day`.
  - If the candidate start ≥ cap (an empty today before 9:00, or a last session ending now or later): start = `max(dayStart, quarter(cap − 60 min))`, end = cap, unless that range overlaps an occupied interval, in which case end = null and start = `cap` when `cap < dayEnd` (today), otherwise `quarter(dayEnd − 1 ms)` so the start stays on the selected day (v1.2, M6R-03).
  - Otherwise: if the candidate start lies inside an occupied interval (a running session), end = null. Else end = `min(start + 60 min, next occupied start > start, cap)`.
  - end = null whenever the computed end − start < 1 min.
- `slotAt(sessions, day, tz, at, now)`:
  - Returns null when `at` is outside `[dayStart, min(dayEnd, now))` or inside an occupied interval (a tap exactly at a session's end is free unless another session starts there).
  - Find the free interval `[freeStart, freeEnd)` containing `at` (bounded by occupied intervals, `dayStart`, and `min(dayEnd, now)`).
  - start = `max(freeStart, quarter(at))`; end = `min(start + 60 min, freeEnd)`. Null when end − start < 1 min.

**Exact instants.** The session editor keeps the exact prefilled instants for fields the user has not edited, for validation, the draft and Save (the `datetime-local` string is display only for them). Fields the user edits are parsed with the existing device-zone rules. This applies to every `openNewSession` prefill.

## C-5 Editor day reference (`apps/web/src/lib/features/session/DayReference.svelte`, feature-local)

Props: `{ start: number | null; end: number | null; running: boolean; typeId: string; excludeId?: string; label: 'New session' | 'This session' }`.

- It reads sessions, items (archived included, names kept), types and `reporting_tz` from Dexie itself; `reporting_tz` falls back to the device zone while loading (display only, never saved).
- Hidden when `start` is null (no valid start). Otherwise the day is the `reporting_tz` day of `start`, and the heading uses it even when End is blank or invalid.
- The draft: `running` draws through `now`; an ended draft with a valid `end` > `start` draws `[start, end)`; otherwise (blank or invalid end) no draft span is drawn, but the list row still shows the start. Spans are clipped to the day.
- The ribbon is a `DayRibbon` with `interactive={false}` and no `onaddat`. The list shows that day's sessions except `excludeId`, in time order, with the draft row inserted in place, its blaze in the editor's current `typeId` colour.

## C-6 History Add lifecycle (HIST-1, HIST-3, HIST-4)

- Every Add action on History's day view (header button, GapRow Add, ribbon tap) goes through one opener with a prefill. On phones it opens the global Add session sheet; at desktop width it replaces the right pane's request with the new draft and moves focus to the pane heading "Add session".
- Each new request starts a fresh editor (no fields carried from the previous draft). Save and Close clear the draft and return focus to the invoking control when it still exists. Selecting a session replaces the draft with that session's editor. Changing the selected day clears the draft (v1.2, M6R-04).
- On an empty day the header's Add session is the only Add action (the empty state keeps its message without its own button).
