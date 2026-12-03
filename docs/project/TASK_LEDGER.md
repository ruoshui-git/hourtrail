# Task Ledger

Root adds a row when it delegates and updates it on completion. A retry gets a suffixed number (`6.2b`). "Done" means root re-verified the result, and the row records root's counts. Milestones 0–5 are recorded in [PROGRESS.md](../PROGRESS.md).

| #     | Task                                          | Env   | Provider / model             | Task / thread id (prefix) | Branch / output                           | Status                                                           |
| ----- | --------------------------------------------- | ----- | ---------------------------- | ------------------------- | ----------------------------------------- | ---------------------------------------------------------------- |
| 6.0   | Bootstrap tiered delegation; preflight        | local | root                         | —                         | `t3/tiered-delegation-bootstrap`          | Done                                                             |
| 6.1   | Contract review M6C (CONTRACTS v1.0)          | local | codex_ws4 / gpt-6.2-sol high | c7261cac                  | review only, `t3/m6-contracts@88d5709`    | Done: 12 findings, v1.1                                          |
| 6.2   | M6 orchestrator: PIN and HIST slices (C v1.1) | local | codex_ws1 / gpt-6.2-sol high | 1b0b9fb5                  | `integration/m6` (WIP saved as `03c9d6d`) | Failed: account login revoked after workers finished             |
| 6.2.1 | PIN worker (PIN-1..4)                         | local | codex_ws2 / gpt-6.2-sol high | b05e44dd                  | `t3/dd95c295@2ad81cc`                     | Worker-reported: 922 unit, scoped e2e 5+5; root verify pending   |
| 6.2.2 | HIST worker (HIST-1..4)                       | local | codex_ws3 / gpt-6.2-sol high | 18708a27                  | `t3/83797e81@8981a60`                     | Worker-reported: 929 unit, scoped e2e 12/12; root verify pending |
| 6.2b  | M6 integration and exit gate                  | local | codex_ws5 / gpt-6.2-sol high | dc9ea795                  | `integration/m6`                          | Running                                                          |
