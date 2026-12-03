# Task Ledger

Root adds a row when it delegates and updates it on completion. A retry gets a suffixed number (`6.2b`). "Done" means root re-verified the result, and the row records root's counts. Milestones 0–5 are recorded in [PROGRESS.md](../PROGRESS.md).

| #   | Task                                          | Env   | Provider / model             | Task / thread id (prefix) | Branch / output                        | Status                  |
| --- | --------------------------------------------- | ----- | ---------------------------- | ------------------------- | -------------------------------------- | ----------------------- |
| 6.0 | Bootstrap tiered delegation; preflight        | local | root                         | —                         | `t3/tiered-delegation-bootstrap`       | Done                    |
| 6.1 | Contract review M6C (CONTRACTS v1.0)          | local | codex_ws4 / gpt-6.2-sol high | c7261cac                  | review only, `t3/m6-contracts@88d5709` | Done: 12 findings, v1.1 |
| 6.2 | M6 orchestrator: PIN and HIST slices (C v1.1) | local | codex_ws1 / gpt-6.2-sol high | 1b0b9fb5                  | `integration/m6` from `fd8f546`        | Running                 |
