# Project state

Updated 2026-12-03. Root keeps this current after every milestone, merge or handoff. It's the first file a replacement root reads.

## Current milestone

**Milestone 6: pinning and past sessions** (owner feedback, 2026-12-03). Plan approved (D-004 to D-007); contracts v1.0 in `CONTRACTS.md`, under independent review before delegation.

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

## Baseline on `main` (3546c92)

Milestone 5 plus fix-editor-zone deployed to production. Last recorded full E2E: 178 passed (2026-11-22). Unit counts to be recorded at the first verification.

## Open

- **Waiting on the owner:** approval of the Milestone 6 plan and its open choices.
- **Unverified:** owner device checks listed in PROGRESS.md (Milestone 5).
- **Known limitations:** PROGRESS.md notes.

## Next

1. Record the owner's answers as decisions; freeze the small UI contract (DayRibbon draft segment, editor props) in `CONTRACTS.md`.
2. Delegate Milestone 6 to a Codex Sol orchestrator with two slices (PIN, HIST).
3. Verify, review, merge, deploy.
