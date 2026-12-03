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
