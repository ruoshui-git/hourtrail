# Environment and orchestration preflight

Recorded 2026-12-03 by root. Host-specific values are placeholders such as `<T3_WIN_ENV_ID>`; the real values are in the git-ignored `ENVIRONMENT.local.md`.

## Host

| Item                               | Value                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| OS, CPU, RAM, free disk            | Linux (WSL2 on a Windows host), 8 vCPU, 6.8 GiB RAM, ~830 GB free                                              |
| Toolchains                         | Node 26.13, pnpm 12.18, Playwright (Chromium and WebKit), Wrangler via `pnpm exec wrangler`                    |
| Other workloads (must not disturb) | Other projects in the same WSL distro (one shares the Codex accounts); never restart WSL                       |
| Reserved ports                     | 3774, 8000, 8080 and an ephemeral high port were listening at preflight; workers use `8300 + 10 × n` per block |

RAM is tight: at most two heavy workers at once, and one browser suite at a time (`scripts/heavy` serializes builds, E2E and screenshots across worktrees).

## T3 orchestration

- **Environments:** this WSL checkout is the local environment; one linked Windows environment `<T3_WIN_ENV_ID>` (link expiry: 2026-12-31). Hourtrail work runs locally.
- **Accounts and models:** confirmed with `orchestrator_capabilities` on 2026-12-03: `codex`, `codex_ws1`..`codex_ws5`, each with `gpt-6.2-sol` and `gpt-6-luna` (`serviceTier: priority` available).
- **Topology smoke:** not run separately; the first milestone delegation serves as the smoke.

## Gates

| Gate          | Command                                                       | Where                         |
| ------------- | ------------------------------------------------------------- | ----------------------------- |
| Full check    | `pnpm check`                                                  | any worktree                  |
| Build         | `scripts/heavy pnpm build`                                    | any worktree                  |
| Browser tests | `scripts/heavy pnpm e2e` (Chromium, WebKit iPhone)            | one at a time, `HT_PORT_BASE` |
| Screenshots   | `scripts/heavy pnpm shots`                                    | UI changes                    |
| CI            | `.github/workflows/ci.yml` on push; deploys `main` to staging | GitHub Actions                |
