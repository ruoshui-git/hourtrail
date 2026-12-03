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
