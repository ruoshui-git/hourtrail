# Project state

Updated 2026-12-03. Root keeps this current after every milestone, merge or handoff. It's the first file a replacement root reads.

## Current milestone

**Milestone 7: choosing a day and problems in place** (owner feedback, 2026-12-03). Plan approved (month grid; inline problems only). Contracts v1.4 (C-7..C-11) reviewed (M7C, D-012) and on `main` at `a371e4f`; the orchestrator (task 7.2) is building DAY and PROB on `integration/m7`.

Requirements:

- **DAY-1** History's day header keeps Previous day and Next day fixed at its two ends; Next day is disabled on today, nothing appears or moves when the day changes, and Today leaves the header (D-010, C-9).
- **DAY-2** Tapping the day title opens "Choose a day": a month calendar (DayPicker) with days that have sessions marked, future days blocked, month steps and a Today button; picking a day shows it (C-7, C-8, C-9).
- **DAY-3** The calendar works fully by keyboard and screen reader (APG date picker grid, C-8).
- **PROB-1** Daily review is removed: Home's Yesterday row, History's Review button, the review page (old links redirect), Mark reviewed, Dismiss and Finish; the No note, Untitled and gap checks are dropped; stored review records stay untouched (D-011, C-10, C-11).
- **PROB-2** History's trail rows show a session's problems as a caution line in words (C-11).
- **PROB-3** The session editor shows the session's stored problems with their fix, including Keep current value / Use other value for a sync conflict (C-11).

Exit gate: `pnpm check`, build, full E2E (Chromium and WebKit iPhone) green on the integration head; new E2E for DAY and PROB; screenshots of History (header, Choose a day, a row with a problem) and the editor with a conflict at 390×844 and 1280×800, light and dark; independent review; staging verified; then production (D-003).

## Previous milestone

**Milestone 6: pinning and past sessions.** Merged to `main` at `f1e1941`, production deployed 2026-12-03 (Worker version 124fb4c2). Requirements PIN-1..4 and HIST-1..4; contracts C-1..C-6 (v1.2, D-008, D-009).

## Baseline on `main` (Milestone 6, gate on `0d1ab22`)

Root-verified 2026-12-03: `pnpm check` green, unit tests core 447, web 342, worker 149 (938); `scripts/heavy pnpm build` green; full E2E 197 passed, 25 skipped, 0 failed (Chromium and WebKit iPhone); `location.spec.ts` WebKit 30/30 on repeat (one earlier timeout under load); screenshots 88 passed. Previous baseline 913 unit, 178 E2E.

## Open

- **Waiting on the owner:** a real-device check of pinning (the iPhone switch fix) and of adding a past session from History.
- **Unverified:** physical iPhone; VoiceOver on very narrow ribbon segments (M6R not checked).
- **Known limitations:** Codex accounts can lose their login mid-run (6.2); check `orchestrator_capabilities` before a batch.

## Next

1. Milestone 7: verify `integration/m7` when 7.2 reports, then review M7R, fix, merge, deploy.
2. Fold in owner feedback on Milestones 6 and 7.
