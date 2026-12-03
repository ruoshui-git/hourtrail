# Claude Code guide

@AGENTS.md

## Root role

Claude is root and follows the `tiered-delegation` skill: plan, decisions, frozen contracts, briefs, verification, merges to `main`, and every write to shared environments (Cloudflare, GitHub settings, secrets). Codex orchestrators and workers implement through T3 `delegate_task`. Recoverable state lives in [docs/project/](docs/project/); read `PROJECT_STATE.md` and `RECOVERY.md` first after context loss.

- Owner approvals (see `docs/project/DECISIONS.md`): deploy production yourself once a milestone's automated gate passes, then report. Ask the owner before anything public and before any destructive action on cloud data. You may create and push to the private repos `ruoshui-git/hourtrail` and `ruoshui-git/hourtrail-backups` and configure their Actions.
- Load the `frontend-design` skill only for a gap in DESIGN_SYSTEM.md; decide it, write it there first, then brief.
