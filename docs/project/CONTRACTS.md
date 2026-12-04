# Contracts

**Frozen.** Change only through a root-approved amendment plus a decision. Version 1.5 (2026-12-03). C-1..C-6: Milestone 6 (v1.0 amended after review M6C (D-008), v1.1 after review M6R (D-009)). C-7..C-11: Milestone 7 (D-010, D-011), added in v1.3 and amended in v1.4 after review M7C (D-012) and v1.5 after review M7R (D-013). See REVIEW_FINDINGS.md.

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

## C-7 Month grid (`packages/core/src/time`, exported from `@hourtrail/core`)

Pure civil-date arithmetic on `Day` strings (`YYYY-MM-DD`, four-digit years only), using Temporal plain dates, no zone.

- `monthOf(day: Day): string` returns `YYYY-MM`. `addMonths(month: string, n: number): string`.
- `monthGrid(month: string, weekStartsOn: 1 | 2 | 3 | 4 | 5 | 6 | 7): (Day | null)[][]`: the month's weeks, each exactly 7 cells, first column = `weekStartsOn` (ISO: 1 Monday … 7 Sunday, the same numbering as `weekStart` and the synced `week_start` setting). Cells outside the month are `null`; the grid has 4–6 rows and no all-null row.
- `isoWeekday(day: Day): 1..7`.
- Navigation in the UI is bounded to `EARLIEST_DAY = '1970-01-01'` (exported from core time) and `latest`.

## C-8 `DayPicker` (`apps/web/src/lib/components/DayPicker.svelte`, new shared component, authorized by D-010)

```ts
selected: Day; // the day History shows (always <= latest, see C-9)
latest: Day; // today in reporting_tz; later days cannot be chosen
weekStartsOn: 1 | 2 | 3 | 4 | 5 | 6 | 7; // the synced week_start setting
marked?: ReadonlySet<Day>; // days with at least one session row (C-9 sessionDays)
onselect: (day: Day) => void;
```

- Content only; History renders it inside a `Sheet` titled "Choose a day", and mounts it only while the sheet is open. On mount it focuses its tab-stop day (initially `selected`, clamped to `[EARLIEST_DAY, latest]`). Export it from the components barrel and show it in the `/dev/gallery` (with marks, today and a selected day).
- Layout per DESIGN_SYSTEM "DayPicker": month header with "Previous month" and "Next month" icon buttons at its two ends and the month name between them; weekday initials row; the grid; a "Today" secondary button below. Opens on the focused day's month. "Next month" is disabled on `latest`'s month and "Previous month" on `EARLIEST_DAY`'s month.
- Labels use the same locale as History's title (`undefined`). Month names and weekday names are formatted from a UTC surrogate (`Date.UTC(...)`) with `timeZone: 'UTC'`, so the device zone can never shift them.
- Accessibility follows the WAI-ARIA APG date picker dialog grid: `role="grid"` labelled by the month name; a header row of `columnheader`s whose visible text is the narrow weekday and whose accessible name is the full weekday ("Monday"); rows of `gridcell`s with one `button` per day; empty cells for out-of-month positions. Exactly one day button is tabbable (roving `tabindex`).
- Keys on a day: ArrowLeft/Right ±1 day, ArrowUp/Down ±7 days, Home/End to the first/last day of the configured week (crossing months when needed), PageUp/PageDown ±1 month and Shift+PageUp/PageDown ±1 year (same day number, clamped to the target month's last day). Every destination is clamped to `[EARLIEST_DAY, latest]`; the displayed month follows the focused day. Enter or Space (or a click) calls `onselect(day)`.
- Month buttons move the tab stop to the same day number in the new month (clamped to its last day and to `latest`) without moving focus off the button, unless that button became disabled, in which case focus goes to the new tab-stop day.
- Each day button's accessible name is the full date ("Wednesday, December 2, 2026"), plus ", has sessions" when marked; `aria-selected="true"` on `selected`'s gridcell; `aria-current="date"` on `latest`. Days after `latest` render `aria-disabled="true"`, are skipped by keys and ignore activation. The month name is in a polite live region.
- If `latest` changes while open (midnight, zone change), the tab stop and month are re-clamped. If `weekStartsOn` changes while open, focus stays on the same date (v1.5, M7R-03).
- Day cells stay at least `--ht-target` × `--ht-target` down to a 320 px viewport; on narrow screens the grid may reclaim the sheet's inline padding (v1.5, M7R-06).
- "Today" calls `onselect(latest)`.

## C-9 History day header and day selection (`apps/web/src/routes/(app)/history/+page.svelte`)

- One row, a grid `var(--ht-target) minmax(0, 1fr) var(--ht-target)`: `IconButton` "Previous day" (ChevronLeft) at the start, the `h1` in the middle, `IconButton` "Next day" (ChevronRight) at the end. The `h1` contains one button at least `--ht-target` tall showing the day title (below 768 px the short form "Thu, Nov 12"; from 768 px the long form "Thursday, November 12"; ellipsized only if even that does not fit; v1.5, M7R-07) and a ChevronDown icon; its accessible name is "{long day title}, choose a day", `aria-haspopup="dialog"`. Next day is `disabled` on today; Previous day is disabled on `EARLIEST_DAY`; neither arrow ever disappears or moves. No Today and no Review button in the header.
- Add session stays in the header after the day row (wrapping to its own line at narrow widths), with the C-4/C-6 behavior unchanged.
- **Zone and clock:** the effective zone derives reactively from the live `reporting_tz` and the device zone; on returning to visible, History refreshes `now` and the device zone (v1.5, M7R-05).
- **Day parameter:** an absent, invalid, pre-`EARLIEST_DAY` or future `?day=` shows today in `reporting_tz` (future-dated sessions stay reachable through History search).
- The title button opens the `Sheet` "Choose a day" with `DayPicker` (`selected` = shown day, `latest` = today in `reporting_tz`, `weekStartsOn` = `week_start`, `marked` = `sessionDays(...)` computed only while the sheet is open). Choosing a different day closes the sheet and navigates with the existing `selectDay` (using `keepFocus`); choosing the shown day just closes it. On every close (selection, Close, Escape, scrim), focus returns to the title button, after the navigation has rendered the new title.
- `sessionDays(sessions, tz, now): Set<Day>` in a new module `apps/web/src/lib/features/history/days.ts`: every day for which `buildDay` would render a session row, i.e. the day of each `splitByDay(session, tz, now)` slice of every non-deleted session, including the zero-length start-day slice of an empty or reversed interval. A session ending exactly at midnight marks no following day (as `splitByDay` already does).

## C-10 Session problems (`packages/core/src/review/index.ts`, exported from `@hourtrail/core`)

Replaces `review`, `ReviewIssue`, `ReviewInput` and `openIssueCount`, which are removed. Keep `reviewMarkId` and the `review_mark` / `day_review` schemas (sync and backup still carry the records).

```ts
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
export function sessionProblems(input: ProblemInput): Map<string, SessionProblem[]>;
```

- Considers non-deleted sessions only; a session with no problems has no entry. Rules match the old review checks of the same kind: `running-long` when `end_at === null` and `now − start_at > long_session_min` minutes; `two-running` on every running session when more than one runs; `place` when `place_state` is `unresolved`, `ambiguous` or `suggested`; `overlap` once per overlapping pair on both sessions (from `findOverlaps` over all non-deleted sessions, with the pair's overlap range); `suspect-time` with every reason that applies (elapsed > 16 h, `start_at > now`, `flags.clock_suspect`, `end_at < start_at`); `conflict` for each conflict with `entity === 'session'`, `deleted_at === null`, `resolved_at === null` whose record is a non-deleted session.
- Each list is ordered `running-long`, `two-running`, `place`, `overlap`, `suspect-time`, `conflict`, then by `other_id` / `conflict_id`.
- Callers compute it once per change of the live data or the existing 30-second clock tick, not per row. History skips it while showing search results; the editor skips it in New mode.
- Dropped: untitled, no note, long gaps. `note_prompt` and `long_gap_min` keep their other uses (GapRows still use `long_gap_min`).

## C-11 Showing and fixing problems (web)

- **Wording** lives in one module, `apps/web/src/lib/features/session/problems.ts` (with `conflictWording` moved there from `features/review/domain.ts`, which is deleted). Short labels: overlap "Overlaps {other item name, or 'an untitled session'}"; running-long "Running for {11h 20m}"; two-running "Another session is running"; place "Place not confirmed"; suspect-time "Check times"; conflict "Changed on two devices".
- **History trail rows.** `TrailRow` (session) gains `attention?: string`. `buildDay` takes the problems map as an **optional final argument** (existing callers such as `DayReference` are unchanged) and sets `attention` to the first label, plus ", and {n} more" when there are more. `TrailList` shows it as its own wrapping line under the meta line: a `TriangleAlert` icon (`--ht-icon-sm`, `caution`, `aria-hidden`) and the words in `caption`, `caution`, inside the row's button (so the row's accessible name includes the words). A cross-midnight session shows it on both days. No other screen marks rows. Show it in the gallery's TrailList.
- **Session editor (edit mode).** The live `sessionWarnings` banners and the time validation run when the editor opens (not only after an edit), so a stored overlap, over-16 h, future start or end-before-start is visible at once. Below them, the stored problems the live checks do not cover, each a caution `Banner` with its fix:
  - running-long: "Running for 11h 20m." (fix: the End field).
  - two-running: "Another session is running at the same time." with a quiet "Resolve on Home" action (navigates to Home).
  - place: "Place not confirmed." with actions "Confirm {place name}" when `place_id` is set (sets `place_state: 'set'`) and "Leave unnamed" (sets `place_state: 'dismissed'`); choosing a place in the picker also confirms it. Each with a toast and Undo.
  - suspect-time with reason `clock`: "Recorded while this device's clock was off. Check the times." with a quiet "Times are right" action that clears `flags.clock_suspect` (toast with Undo). Editing times does not clear it by itself.
  - conflict: a sentence "{Field} was set on two devices: {current} here, {other} on the other device.", where **current is the live session field** (not `kept_value`) and other is `other_value`; then two secondary small buttons. Field labels: `start_at` "Start time", `end_at` "End time", `note` "Note", `work_item_id` "Work item", `type_id` "Type", `place_id` "Place"; any other field reads "Other details were changed on two devices." with no values. Times show the device clock, plus the date ("Dec 2, 11:30 PM") when the two values fall on different days; ids resolve to names including archived records, with "a removed item" when missing; null or blank is "empty". Buttons: "Keep current value" / "Use other value"; for a `deleted_at` conflict on a live session, "Keep session" / "Delete session".
  - **Resolution** goes through one new repo method `resolveConflict(conflictId: string, useOther: boolean): Promise<UndoToken | null>` in `apps/web/src/lib/db/repo.ts`: in one Dexie transaction it re-reads the conflict and session, returns `null` (no write) if the conflict is already resolved or deleted or the session is deleted, otherwise applies the other value (a field patch, or the delete mutation for `deleted_at`) when `useOther`, and sets the conflict's `resolved_at`, all under one Undo token. The editor then shows the toast ("Kept the current value." / "Used the other value." / "Session deleted.") with Undo.
  - **Live record (v1.5, M7R-01, M7R-02):** the editor tracks which fields the user has edited; when the committed session changes (sync, Undo, an action), every untouched field reloads from it, edited drafts stay. Time saves validate the proposed interval against the session re-read inside the write transaction and write nothing if it is invalid. Place, clock and field saves go through `repo.updateIfLive(entity, id, changes | plan)`, which re-reads the record in its transaction and writes nothing (returns `null`) when it is missing, deleted, or the plan returns `null`.
  - Conflict times that would read the same add the UTC offset ("1:30 AM GMT-4"), and the year when the two years differ (v1.5, M7R-04).
  - After any problem action or its Undo, the editor reloads the affected field from the committed record (and revalidates and redraws This day); drafts in other fields are kept. Focus moves to the affected field (or the editor heading when the session was deleted and the editor closes).
- **Removed:** the `/history/review` page (replaced by a client redirect to `/history?day={day}` with `replaceState`, following C-9's day rules); `ReviewItem`, its barrel export and its gallery entry; Home's "Yesterday" row and its reads of `review_mark`, `day_review` and `note_prompt`; History's Review button and review computation.
- **Copy:** Home's clock caution becomes "This device's clock is {N} minutes {ahead|behind}. Times recorded now are flagged in History."
- **Tests.** Deleting tests of removed behavior only (review page layout, Mark reviewed, Dismiss, Finish review, the Home row, the dropped checks) is approved by D-011; list each by file. Carry over the rest: `review.spec.ts`'s conflict (both buttons), correction and gap-add assertions move to History and the editor; `scenario-h.spec.ts` keeps its two-device conflict assertions, now in the editor opened from History; `history.spec.ts` uses Today inside the picker; `sync-ui.spec.ts` asserts the new clock copy; `layout.spec.ts`'s daily review case becomes a legacy-redirect assertion. Screenshots (`e2e/shots*`) gain deterministic fixtures for the open picker, a problem row and an editor with a conflict.
- **Ownership for parallel work:** DAY owns C-7, C-8, `days.ts` and the History header and picker; PROB owns C-10, `buildDay`, `trail.ts`, `TrailList`, the editor, `repo.resolveConflict`, `problems.ts`, Home, the review route and their tests. The orchestrator owns the History route integration of problems (Review button removal, passing the map to `buildDay`), the shots harness, and conflict resolution between slices.
