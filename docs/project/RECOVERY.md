# Recovery procedure (replacement root agent)

1. **Read** `docs/project/PROJECT_STATE.md`, `TASK_LEDGER.md`, `DECISIONS.md` and `ENVIRONMENT.md`, plus `docs/PRD.md` and the milestone plan in `PROJECT_STATE.md`.
2. **Reconcile with reality:**
   - Run `git fetch --all`, then compare `main`, `integration/*` and `t3/*` with the ledger.
   - Run `git worktree list`. Real paths are in `ENVIRONMENT.local.md`.
   - In T3, run `t3_environment_links` (relink if expired) and `orchestrator_capabilities`. Run `task_status` for every ledger row marked `Running`.
3. **For an interrupted delegate,** inspect its branch for committed work. Then either re-delegate the remainder with a fresh brief or cancel it. Never assume uncommitted worktree changes are complete.
4. **Update** `PROJECT_STATE.md` and the ledger before resuming work.

Hourtrail specifics:

- A stale `/tmp/hourtrail-heavy.lock` holder blocks every build and E2E run; check the holder's PID is alive before removing it.
- Never run destructive commands against the production D1 database or the backups repo without the owner.
- Never run `wsl --shutdown` or restart WSL; it hosts the owner's other workloads.
