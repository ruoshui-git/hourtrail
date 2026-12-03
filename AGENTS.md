# Hourtrail agent guide

Shared guide for every agent (Claude and Codex). Hourtrail is a personal time tracker: an iPhone-first, offline-capable Svelte PWA with cloud sync through one Cloudflare Worker and D1.

## Working rules

- The PRD ([docs/PRD.md](docs/PRD.md)) is the source of truth for behaviour. Do not drop a requirement or add major scope.
- TypeScript strict everywhere. Svelte 5 **runes only** (`$props`, `$state`, `$derived`, `$effect`); `export let` and `$:` fail to compile. SvelteKit 2 as a client-only SPA.
- Format with Prettier (tabs, single quotes, width 100). Conventional Commits with a why-body.
- Keep everything that can be pure in `packages/core`: no browser or Worker APIs there. Both apps import it.
- Add focused tests for every behaviour change. Never delete, skip or weaken an existing assertion to make a check pass; report it instead.
- Do not add dependencies unless the brief lists them. Do not edit files outside the brief's `owned` globs.
- UI: pages compose components from `apps/web/src/lib/components/` and use `--ht-*` tokens only. Do not add tokens, colours, font sizes or shared components; report the need instead.
- English UI only, in **American English** spelling (color, center, meters, gray, recognize, canceled, behavior); user content is any Unicode (test with `库存管理系统开发`, `第1寺院`, `修复洗手台`).
- When a decision is missing, stop and report `blocked` with your questions instead of guessing.

## Sources of truth (read before changing anything)

1. [docs/PRD.md](docs/PRD.md) for behaviour; feature requirements added after Milestone 5 carry IDs (such as `PIN-1`) in [docs/project/PROJECT_STATE.md](docs/project/PROJECT_STATE.md).
2. [docs/SPEC.md](docs/SPEC.md), plus `docs/project/CONTRACTS.md` once it exists. **CONTRACTS.md is frozen.** Never change it without root approval. If it is wrong or missing something, stop and report a `CONTRACT ISSUE`.
3. [docs/project/DECISIONS.md](docs/project/DECISIONS.md) (D-001…). Don't contradict a decision. If one seems wrong, stop and report.
4. [docs/project/ORCHESTRATION.md](docs/project/ORCHESTRATION.md): roles, branches, briefs and reports for orchestrators and workers.

If these are ambiguous for your task, **ask in your report instead of guessing**. Two agents guessing differently produce incompatible code.

## Publication rules

- Never commit secrets, `.env` files, keys or tokens.
- Never commit real personal data or host-specific values: IPs, host names, T3 environment and project IDs, relay endpoints, or private third-party URLs.
- Delegate task and thread IDs are fine to commit; keep them in the ledger for traceability.
- Put real values in git-ignored `*.local.md` and `.env` files, with placeholders in the committed docs.

## Documentation map

| Document                                           | Holds                                                                                                                               |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [docs/PRD.md](docs/PRD.md)                         | Product requirements and acceptance scenarios A–L                                                                                   |
| [docs/SPEC.md](docs/SPEC.md)                       | Architecture, data model, time rules, sync, auth, places, reminders, review, reports, backup, PWA, platform limits, pinned versions |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)     | Blaze: tokens, type, space, components, voice, review checklist                                                                     |
| [docs/UI_UX_DECISIONS.md](docs/UI_UX_DECISIONS.md) | Screens and flows, plus a changelog                                                                                                 |
| [docs/PROGRESS.md](docs/PROGRESS.md)               | Task table, gates, scenario matrix                                                                                                  |
| [docs/RUNBOOK.md](docs/RUNBOOK.md)                 | Setup, deploy, keys, backups, restore, recovery                                                                                     |
| [docs/project/](docs/project/)                     | Delegation state: PROJECT_STATE, TASK_LEDGER, DECISIONS, REVIEW_FINDINGS, RECOVERY, ENVIRONMENT, ORCHESTRATION                      |

Before a user-facing change, read the relevant UI_UX_DECISIONS section; after it, update it and add one changelog line.

## Repository map

```
apps/web/        SvelteKit SPA: src/routes, src/lib/{features,components,styles}, src/service-worker.ts
apps/worker/     Cloudflare Worker: src/index.ts, routes/, migrations/, wrangler.jsonc (envs: staging, production)
packages/core/   pure domain logic, zod schemas, tests
e2e/             Playwright specs, one file per acceptance scenario
scripts/         heavy (shared build/E2E lock), setup and backup scripts, crop-shot.mjs
docs/            see above
```

## Invariants

- **Records**: every synced record has a client UUIDv7 `id`, `rev`, `created_at`, `updated_at`, `deleted_at` (epoch ms UTC). Deletion is a tombstone. Defaults (Work, Overhead, Volunteer, Personal) have fixed ids.
- **Meaning by id, never by name**: reporting reads `counts_as_work` through the type id. A session's `type_id` is copied from its work item at creation and is then independent.
- **Time**: durations are always `end_at − start_at`; elapsed is `now − start_at`, recomputed, never accumulated. Days are bucketed in the synced `reporting_tz`; midnight-crossing sessions are split into slices whose allocated minutes sum exactly. Date/zone arithmetic only in `packages/core/src/time` with `temporal-polyfill`.
- **Local writes**: every change to a synced entity is one Dexie transaction that updates the stores and appends to `outbox` (through `$lib/db/app`'s `repo`). Device-only state in the `local` table never syncs and is written directly. Start, Stop and Switch are single transactions; GPS and sync run after and can never delay or fail them. The UI reads only from Dexie.
- **Sync**: `core/applyMutation` is the single merge function (server and client). Per-field patches with before/after images; same-field conflicts go to the later edit and the loser is written to a `conflict` record. Batches are idempotent by `batch_id`. Nothing is dropped silently.
- **Security**: no third-party requests of any kind; no secrets in the repo or bundle; every `/api/*` route except enrol/link requires a device session; `/api/*` is never cached.
- **Design**: colour means activity type and nothing else; chrome is ink on paper.

## Validation

Run from the repo root (or the task worktree). Builds, E2E and screenshots go through `scripts/heavy` (one lock for all Hourtrail worktrees, `/tmp/hourtrail-heavy.lock`); unit tests run directly.

| Check           | Command                                                        | When                  |
| --------------- | -------------------------------------------------------------- | --------------------- |
| Everything fast | `pnpm check` (format, lint incl. Stylelint, types, unit tests) | Every change          |
| Format fix      | `pnpm format`                                                  | Before `pnpm check`   |
| Build           | `scripts/heavy pnpm build`                                     | Web or Worker changes |
| E2E             | `scripts/heavy pnpm e2e`                                       | UI or sync changes    |
| Screenshots     | `scripts/heavy pnpm shots`                                     | UI changes            |

Use `HT_PORT_BASE` for every port so parallel tasks do not collide: worker `n` uses `HT_PORT_BASE=$((8300 + 10 * n))` (ports bound to 127.0.0.1). Run at most one browser suite at a time (`scripts/heavy` enforces it) and stop every server you start. Use `pnpm exec wrangler`, never a global `wrangler`.

## Git and deploy

- `main` is trunk; only root fast-forwards it. Workers work on `t3/<slice>` branches in their own worktrees; a milestone orchestrator integrates on `integration/<milestone>`.
- Commit coherent, tested changes with Conventional Commits (with a why-body), ending each with your agent attribution line. No force pushes or history rewrites.
- **Before reporting done:** `pnpm check` passes, plus build and E2E for what you touched; your work is committed and your branch pushed.
- CI deploys `main` to staging. Production is deployed only by root (standing owner approval once a milestone's gate passes; see D-003).
- Report honestly: what you ran, its pass/fail counts, what you did not verify, and open questions.
