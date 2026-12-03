# Project state

Updated 2026-12-03. Root keeps this current after every milestone, merge or handoff. It's the first file a replacement root reads.

## Current milestone

**Milestone 6: pinning and past sessions** (owner feedback, 2026-12-03). Plan drafted, waiting for owner approval. No delegates running.

Proposed requirements (final wording after approval):

- **PIN-1** Pinning a work item saves at once on every device (today the item page's Pinned switch saves only on blur, which iOS Safari does not fire for a tapped switch), with a toast and Undo.
- **PIN-2** Pin and unpin are reachable from the work item rows on Home and Items, not only from the item page.
- **PIN-3** A newly pinned item goes to the end of Pinned.
- **HIST-1** History offers Add session on every day, including days that already have sessions, prefilled to fit that day.
- **HIST-2** While adding a session, the editor shows the timeline of the day being added to, with the new session drawn on it, and updates when the date changes.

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
