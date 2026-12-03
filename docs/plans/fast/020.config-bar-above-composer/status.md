# Fast feature 020 — config-bar-above-composer

| Status  | Verifier | Date |
|---------|----------|------|
| done    | PASS     | 2026-12-03 |

## Files Changed

- `frontend/src/app/SessionStream.tsx` — renders the `aboveComposer` slot in the ready column immediately before `Composer`; header/component docs updated
- `frontend/src/app/SessionScreen.tsx` — bar removed from the header and passed as `aboveComposer`; file-header and inline comments updated
- `frontend/src/app/SessionConfigBar.tsx` — file-header comment now places the bar above the session composer

## Skeleton

### Frozen interface (2026-12-03)
- `frontend/src/app/SessionStream.tsx` — `SessionStreamProps.aboveComposer?: React.ReactNode` — new (optional prop on the changed `SessionStream` component; `SessionStream(props: SessionStreamProps): React.JSX.Element` otherwise unchanged). Doc comment added. Not yet rendered: the coder places it in the ready branch's `<Stack gap="md">` immediately before `<Composer>`, and `SessionScreen` passes `<SessionConfigBar state={configState}/>` through it.
- `frontend/src/app/SessionScreen.tsx` — no signature change (component props unchanged).
- `frontend/src/app/SessionConfigBar.tsx` — no signature change (`state: SessionConfigState` unchanged).
- Caller-compile edits (out of Source-files scope): None.
- Note for the test-coder: the prop is a type-only addition. It does not throw, and today it is silently ignored. Slot-render tests (DoD-1, DoD-6, DoD-7, DoD-10) go red because the content never appears, not because of an exception.

## Tests

### Tests (2026-12-03)
- `frontend/tests/app/SessionScreen.test.tsx` — covers DoD-1..DoD-9 (new last block "fast 020 — …") — bar after the "Current zone" divider and kind switch and before the composer; outside the header (common ancestor with the composer lacks the title); exactly one, in `main`; header pieces precede it; no bar and no reads while the session loads / is not found / failed; no bar while the stream read is pending or failed, then one configuration + one models read; archived session shows it above the composer; picker choice PATCHes the session's configuration; no-model reason follows the composer, outside the bar. Also amended in place: 011 DoD-4 header residue test (no bar subtraction; asserts the header holds no bar), 017 step 011 DoD-8 placement (bar now outside the header block), 017 step 011 DoD-10 loading case (waits for the bar with `findByRole`).
- `frontend/tests/app/SessionStreamComposerSlot.test.tsx` (new) — covers DoD-10 — `aboveComposer` content rendered once between the kind switch and the composer when ready; nothing extra without it; absent while the stream read is pending or failed.
- Coverage: DoD-1 ✓, DoD-2 ✓, DoD-3 ✓, DoD-4 ✓, DoD-5 ✓, DoD-6 ✓, DoD-7 ✓, DoD-8 ✓, DoD-9 ✓, DoD-10 ✓, DoD-11 [manual/live, no test], DoD-12 [manual/live, no test], DoD-13 [manual/live, no test]

### Tests — browser extension (2026-12-03)
- `frontend/integration_test/06-session-config-bar.spec.ts` (new) — covers DoD-14, DoD-15, DoD-16 — at 1280x720: exactly one "Session configuration" group holding the Model field and the gear, its box above the composer text area's top and within its left/right edges (1 px); a named session with 45 multi-line partner entries overflows `.app-stream`, and after scrolling to the bottom the Model field, gear and composer lie inside `.app-stream`'s box, the bar is still above the composer, and the level-2 title heading's bottom is at or above `.app-stream`'s top; clicking the gear inside the group makes a dialog visible.
- `frontend/integration_test/fixtures.ts` — act/read helpers only (no assertions): `startSessionViaApi`, `nameSessionViaApi`, `filePartnerEntryViaApi`, `openSessionScreen`, `StreamScrollMetrics`, `readStreamScrollMetrics`, `scrollStreamToBottom`.
- Coverage: DoD-14 ✓, DoD-15 ✓, DoD-16 ✓, DoD-17 [manual/live, no test]

## Notes & Issues

- 2026-12-03 — extended with a Playwright spec at the user's request; re-verify
