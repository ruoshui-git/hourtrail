# Review Findings Register

Every finding is recorded with its severity, its disposition and the change that resolves it. "Accepted" means root checked the reasoning, not just that a reviewer said so. "Declined" must give a reason.

<!-- One section per review: "## Review <n>: <subject> (`<sha>`)", reviewer account/model and task id, verdict, then a table: ID | Sev | Finding | Disposition | Resolution. -->

## Review M6C: Milestone 6 contracts v1.0 (`88d5709`)

**Reviewer:** codex_ws4 / gpt-6.2-sol high, task `c7261cac`, 2026-12-03. **Verdict:** freeze with amendments.

| ID     | Sev    | Finding (short)                                              | Disposition      | Resolution                              |
| ------ | ------ | ------------------------------------------------------------ | ---------------- | --------------------------------------- |
| M6C-01 | High   | Ribbon tap rounding can overlap a short earlier session      | Accepted         | CONTRACTS v1.1 C-4 `slotAt`             |
| M6C-02 | High   | Header prefill can overlap or return an empty range          | Accepted         | C-4 `addSessionPrefill`, `end_at: null` |
| M6C-03 | High   | DST repeated hour and seconds shift through `datetime-local` | Accepted         | C-4 quarter rounding, exact instants    |
| M6C-04 | High   | Stale pin action can revive a deleted item                   | Accepted         | C-1 same-transaction helper             |
| M6C-05 | High   | Item page blur save overwrites pins                          | Accepted         | C-1, C-2 pin fields only via helper     |
| M6C-06 | Medium | Search changes Move neighbours                               | Accepted         | C-1 full active list                    |
| M6C-07 | Medium | Segment hit areas swallow short gaps; keyboard path          | Accepted in part | C-3 time-based hit test; D-008          |
| M6C-08 | Medium | Reference cannot tell blank end from running                 | Accepted         | C-5 props                               |
| M6C-09 | Medium | Desktop Add lifecycle unspecified                            | Accepted         | C-6                                     |
| M6C-10 | Medium | Menu focus after unpin; Switch picker layering               | Accepted         | C-2                                     |
| M6C-11 | Low    | Append rank at unsafe integers                               | Accepted         | C-1                                     |
| M6C-12 | Low    | PROJECT_STATE contradicts approval                           | Accepted         | PROJECT_STATE updated                   |

## Review M6R: Milestone 6 implementation (`62e570f`)

**Reviewer:** claudeAgent / claude-opus-5-5 high (Codex accounts without authorship had revoked logins), task `510f0310`, 2026-12-03. **Verdict:** merge with fixes. All M6C High findings confirmed closed with failing-on-v1.0 tests.

| ID     | Sev    | Finding (short)                                                                                       | Disposition | Resolution                                             |
| ------ | ------ | ----------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------ |
| M6R-01 | Medium | Keyboard Move loses focus when the keyed row moves                                                    | Accepted    | Moves go through `pinRowFocus.move` (by position); e2e |
| M6R-02 | Medium | Pinned switch disables itself mid-write and drops focus                                               | Accepted    | `pinBusy` no longer disables; keyboard e2e             |
| M6R-03 | Low    | Header prefill on a day full to midnight starts the next day                                          | Accepted    | CONTRACTS v1.2 C-4; unit test incl. a 25 h day         |
| M6R-04 | Low    | Desktop Add draft survives a day change                                                               | Accepted    | Draft cleared on day change; C-6 v1.2; e2e             |
| M6R-05 | Low    | Docs miss the empty-day ribbon exception and EmptyState change                                        | Accepted    | UI_UX_DECISIONS, DESIGN_SYSTEM, D-007 note             |
| M6R-06 | Nit    | Draft reuses focus and nav tokens                                                                     | Declined    | D-009                                                  |
| M6R-07 | Low    | Items header "Projects" wraps letter by letter on phones (pre-existing, found by root in screenshots) | Accepted    | Header actions wrap below the title                    |

## Review M7C: Milestone 7 contracts v1.3 (`855ec8c`)

Reviewer: codex_ws4 / gpt-6.2-sol high (task cba7755b). Resolved in CONTRACTS v1.4 (D-012).

| ID     | Sev    | Finding (short)                                              | Disposition      | Resolution                                     |
| ------ | ------ | ------------------------------------------------------------ | ---------------- | ---------------------------------------------- |
| M7C-01 | High   | Use other value fails for `deleted_at` conflicts             | Accepted         | `repo.resolveConflict`, Keep / Delete session  |
| M7C-02 | High   | Editor shows stale kept value; resolution can be overwritten | Accepted         | Live current value; field reload after actions |
| M7C-03 | High   | Stored problems lack working fixes; warnings not run on open | Accepted         | Checks on open; per-problem actions            |
| M7C-04 | High   | Slices share History route and `buildDay`                    | Accepted         | Ownership list; optional `buildDay` argument   |
| M7C-05 | Medium | Toast Undo unreachable inside the phone sheet                | Declined         | D-012 (existing editor pattern)                |
| M7C-06 | Medium | Conflict values unreadable or ambiguous                      | Accepted         | Field labels, dates, names, fallbacks          |
| M7C-07 | Medium | Future `?day=` breaks picker bounds                          | Accepted         | Future/invalid day shows today; re-clamp       |
| M7C-08 | Medium | Sheet focus and navigation conflict                          | Accepted         | Mount focus; return to title after render      |
| M7C-09 | Medium | Grid keyboard transitions undefined                          | Accepted         | Keys, month buttons, column headers specified  |
| M7C-10 | Medium | Calendar marks can disagree with trail rows                  | Accepted         | Marks from the same `splitByDay` slices        |
| M7C-11 | Medium | Overlap work recomputed globally                             | Declined in part | Once per data change or tick (D-012)           |
| M7C-12 | Medium | Test cleanup must keep surviving assertions                  | Accepted         | Named carry-overs in C-11                      |
| M7C-13 | Low    | Month labels can shift by zone; unbounded past               | Accepted         | UTC surrogate; `EARLIEST_DAY`                  |
| M7C-14 | Low    | Layout, gallery and export details                           | Accepted         | `minmax(0, 1fr)`, wrapping line, gallery       |

## Review M7R: Milestone 7 implementation (`45e393a`)

Reviewer: codex_ws5 / gpt-6.2-sol high (task 3b40737c). Fixes delegated as task 7.4 (`t3/m7-fixes`).

| ID     | Sev    | Finding (short)                                                      | Disposition | Resolution                               |
| ------ | ------ | -------------------------------------------------------------------- | ----------- | ---------------------------------------- |
| M7R-01 | High   | Stale editor fields can save a reversed interval after sync          | Accepted    | Reload untouched fields; validate in txn |
| M7R-02 | High   | Place and clock actions can revive a concurrently deleted session    | Accepted    | `repo.updateIfLive`                      |
| M7R-03 | Medium | Week-start change while open moves focus to the wrong date           | Accepted    | Focus by date after reflow               |
| M7R-04 | Medium | Distinct conflict times can share a label (DST fold, year)           | Accepted    | Offset or year when needed               |
| M7R-05 | Low    | Fallback zone captured in the async query                            | Accepted    | Reactive zone; refresh on resume         |
| M7R-06 | Low    | Calendar cells under 44 px at 320 px                                 | Accepted    | Grid reclaims sheet inset on narrow      |
| M7R-07 | Low    | History title truncates on phones ("Thursday, Nove…"; found by root) | Accepted    | Short title below 768 px                 |
