# Project state

Updated 2026-12-03. Root keeps this current after every milestone, merge or handoff. It's the first file a replacement root reads.

## Current milestone

**Milestone 6: pinning and past sessions** (owner feedback, 2026-12-03). Built, reviewed (M6C on the contracts, M6R on the code), fixed and gated; merged to `main` at `f1e1941`. CI green and staging deployed; production deployed 2026-12-03 from `f1e1941` (Worker version 124fb4c2, no migrations; `/api/health` 200, unauthenticated `/api/sync/pull` 401, new UI strings present in the production bundles). Contracts v1.2 (D-008, D-009).

Requirements:

- **PIN-1** The item page's Pinned switch saves at once on every device (it used to save only on blur, which iOS Safari does not fire for a tapped switch), with a toast and Undo.
- **PIN-2** Pin and unpin from the row menu on Home and Items (D-004).
- **PIN-3** A new pin goes to the end of Pinned; Home and Items share one order (C-1).
- **PIN-4** Move up and Move down reorder pinned items, one transaction, one Undo (D-005).
- **HIST-1** History's day header always has Add session, prefilled per C-4.
- **HIST-2** The session editor shows the This day reference in Add and Edit (D-006, C-5).
- **HIST-3** Tapping History's empty ribbon opens Add session fitted to the free space (C-3, C-4).
- **HIST-4** On desktop, Add session opens in History's right-hand pane.

Exit gate: `pnpm check`, build, full E2E (Chromium and WebKit iPhone) green on the integration head; new E2E for PIN and HIST; screenshots of the changed screens at 390×844 and 1280×800, light and dark; independent review; staging verified; then production (D-003).

## Baseline on `main` (Milestone 6, gate on `0d1ab22`)

Root-verified 2026-12-03: `pnpm check` green, unit tests core 447, web 342, worker 149 (938); `scripts/heavy pnpm build` green; full E2E 197 passed, 25 skipped, 0 failed (Chromium and WebKit iPhone); `location.spec.ts` WebKit 30/30 on repeat (one earlier timeout under load); screenshots 88 passed. Previous baseline 913 unit, 178 E2E.

## Open

- **Waiting on the owner:** a real-device check of pinning (the iPhone switch fix) and of adding a past session from History.
- **Unverified:** physical iPhone; VoiceOver on very narrow ribbon segments (M6R not checked).
- **Known limitations:** Codex accounts can lose their login mid-run (6.2); check `orchestrator_capabilities` before a batch.

## Next

1. Fold in owner feedback on Milestone 6.
