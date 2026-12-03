# Fast feature 020 — config-bar-above-composer

## Goal

Move the session configuration bar (model picker, tool badges, gear) out of the session header and put it directly above the session composer, inside the stream's column. The roleplayer can then change the model without scrolling to the top of a long session (UC-077, US-105; DEC-F020-1).

**Extension (2026-12-03, at the user's request):** a Playwright browser spec shows the delivered placement in a real browser. The bar sits directly above the composer, and it can still be reached after the stream is scrolled to the bottom of a long session. No production source changes (DEC-F020-8, DEC-F020-9).

## Source files

- `frontend/src/app/SessionStream.tsx`: gains one optional host-supplied slot, rendered only in the ready branch, immediately before the composer (DEC-F020-2, DEC-F020-5). Add a doc comment on the new prop. *(Delivered; untouched by the extension.)*
- `frontend/src/app/SessionScreen.tsx`: removes the bar from the header and passes it to the stream through the new slot. The title row is unchanged (DEC-F020-4). Update the file-header comment. *(Delivered; untouched by the extension.)*
- `frontend/src/app/SessionConfigBar.tsx`: file-header comment only. It now describes the bar as sitting above the session composer. No behaviour change (DEC-F020-3). *(Delivered; untouched by the extension.)*

The extension adds no Source files. The coder has nothing to do for it (DEC-F020-9).

## Test files

- `frontend/tests/app/SessionScreen.test.tsx`: placement on the full session screen, plus the existing header-block test and its comment, which this change makes wrong (see `context.md`).
- `frontend/tests/app/SessionStreamComposerSlot.test.tsx` (new): the stream's slot on its own.
- `frontend/integration_test/06-session-config-bar.spec.ts` (new): the browser spec for DoD-14..DoD-16 (DEC-F020-8).
- `frontend/integration_test/fixtures.ts`: gains act/read helpers only (session setup over the API, opening the session screen, reading and scrolling the stream). It gains no assertions, and no existing helper changes (DEC-F020-9, DEC-F017-6).

## Interface intent

- **`SessionStream` (component, changed).** Gains one optional prop: content supplied by the host (a renderable node) that the stream places in its ready branch, inside its centred column, immediately before the composer. Nothing may sit between that content and the composer. The content is rendered once. It is not rendered while the stream is loading or after its read failed. If the prop is absent, the stream renders exactly as it does today. The stream does not inspect the content and gains no knowledge of session configuration. The skeleton freezes the prop's name and type.
- **`SessionScreen` (component, changed).** The ready branch no longer renders the configuration bar inside the header stack. It passes the same bar, built from the same `configState` that `useState` creates once, to `SessionStream` through the new prop. The `sendBlockedReason` it passes is unchanged. The header keeps the character link, title or name editor, Rename, setup label, Archived badge and Open notes.
- **`SessionConfigBar` (component, unchanged interface).** Same prop and same behaviour: it loads its own data on mount, aborts on unmount, and keeps Retry, the "(not enabled)" option and the inline failure line. Only its file-header comment changes.

Browser-suite helpers, added to `fixtures.ts`. The test-coder writes them and settles their exact signatures, following the existing helpers' style. Each helper acts or reads and never asserts (DEC-F017-6):

- **Start a session over the API.** Given a signed-in API session and a character id, it starts a session for that character with an empty body and returns the new session's id (a decimal string).
- **Name a session over the API.** Given an API session, a session id and a name, it sets the session's name.
- **File a partner entry over the API.** Given an API session, a session id and a text, it files one partner entry. The entry is born settled.
- **Open the session screen.** Given a page and a session id, it navigates to the session's route with the `commit` wait and reports which entry the page is on, through the existing `currentEntry`.
- **Read the stream's scroll metrics.** Given a page, it returns the `.app-stream` scroll container's scroll top, scroll height and client height.
- **Scroll the stream to the bottom.** Given a page, it scrolls `.app-stream` to its end and returns the metrics read afterwards.

The spec may also add a small read helper for bounding boxes. The helpers named above are the minimum.

## Definition of done

- **DoD-1 [test]** — On a ready session, the group named "Session configuration" comes after the stream's "Current zone" divider and after the kind switch, and before the composer's text area, in document order (DEC-F020-1, DEC-F020-7; US-105).
- **DoD-2 [test]** — On a ready session, the bar is no longer in the session header: the nearest common ancestor of the "Session configuration" group and the composer text area does not contain the session title heading, and the group comes after the title heading in document order (DEC-F020-1, DEC-F020-7).
- **DoD-3 [test]** — On a ready session there is exactly one "Session configuration" group, and it is inside the `main` landmark (DEC-F020-1).
- **DoD-4 [test]** — The header still shows the character link, the session title, the "Rename session" control and "Open notes". Each comes before the "Session configuration" group in document order (DEC-F020-4).
- **DoD-5 [test]** — While the session read is loading, or the session is not found, or the read failed, no "Session configuration" group is shown and no session-configuration read and no models read is made (regression of the existing DoD-10 posture; DEC-F020-3).
- **DoD-6 [test]** — While the session is ready but the stream's own message read is still pending, or has failed, no "Session configuration" group is shown. Once the stream is ready, the group appears and exactly one session-configuration read and one models read are made (DEC-F020-3, DEC-F020-5).
- **DoD-7 [test]** — An archived session that shows the composer also shows the "Session configuration" group above the composer text area (DEC-F020-5).
- **DoD-8 [test]** — Choosing a model from the moved picker sends the session-configuration write for that session with the chosen model (US-105.AC-1).
- **DoD-9 [test]** — With no enabled model, the composer's send-blocked reason ("no model is enabled") comes after the composer text area in document order, not inside the "Session configuration" group (DEC-F020-6; US-107.AC-2).
- **DoD-10 [test]** — `SessionStream` on its own, given slot content: once ready, the content is rendered exactly once, after the kind switch and before the composer text area. Given no slot content, nothing extra is rendered and the composer still follows the kind switch. While the stream's read is pending or has failed, the slot content is not rendered (DEC-F020-2, DEC-F020-5).
- **DoD-11 [manual/live]** — In a long session scrolled to the bottom, the Model select, tool badges and gear are visible directly above the text box without scrolling up. The bar lines up with the composer's column. The gear opens the session configuration modal. *(Since the extension, DoD-14..DoD-16 cover this in the browser for the Model field, the gear, the column and the modal. This item remains a manual check only for the tool badges.)*
- **DoD-12 [manual/live]** — `npm run typecheck` and `npm run build` (from `frontend/`) are clean. The full `npm test` suite passes, including the unchanged `tests/app/SessionConfigBar.test.tsx` and `tests/app/App.test.tsx` DoD-11.
- **DoD-13 [manual/live]** — The new `SessionStream` prop has a doc comment saying what it is for and where it renders. The file-header comments of `SessionScreen.tsx` and `SessionConfigBar.tsx` no longer place the bar in the header.
- **DoD-14 [test] (browser)** — A roleplayer opens a ready session in a 1280x720 viewport. Exactly one group named exactly "Session configuration" is shown. The Model field (label "Model", exact) and the gear button ("Session configuration") are inside that group. The group sits directly above the composer text area (label "Composer"): its bounding box's bottom edge is at or above the text area's top edge. Horizontally, the group lies within the text area's left and right edges, so it is in the composer's column. Both comparisons allow 1 px for rounding (DEC-F020-1, DEC-F020-11, DEC-F020-12; US-105).
- **DoD-15 [test] (browser)** — A session has a distinctive name, set over the API, and enough multi-line partner entries that the stream overflows at 1280x720. The spec asserts the overflow: `.app-stream`'s scroll height is greater than its client height. After `.app-stream` is scrolled to the bottom, its scroll top is greater than 0. Then three things hold, each comparing bounding boxes with `.app-stream`'s own box and allowing 1 px (not using `toBeInViewport`). First, the Model field, the gear and the composer text area each lie wholly inside `.app-stream`'s visible box. Second, the "Session configuration" group still sits above the text area, as in DoD-14. Third, the session title heading (level 2, the distinctive name) has scrolled out: its bottom edge is at or above `.app-stream`'s top edge (DEC-F020-1, DEC-F020-11, DEC-F020-12; UC-077, US-105).
- **DoD-16 [test] (browser)** — On a ready session, clicking the gear inside the "Session configuration" group makes a dialog visible. This is the real-browser smoke for the moved control (DEC-F020-1, DEC-F020-12; US-105).
- **DoD-17 [manual/live]** — From `frontend/`, `npx playwright test integration_test/06-session-config-bar.spec.ts` passes with no live LLM server reachable, and a full `npx playwright test` run passes or skips exactly as before apart from the new spec. The new and changed files under `integration_test/` type-check: `npm run typecheck`, plus `tsconfig.integration.json` if that script does not cover it (DEC-F020-8, DEC-F020-10).

## Out of scope

- Pinning or making sticky the composer, the header or the bar. The composer still scrolls as the stream's last child.
- Any change to `Composer`, `ComposerCore` or the position of the send-blocked reason (DEC-F020-6).
- Moving the bar's loading into `SessionScreen`, or passing `configState` into `SessionStream` (both rejected in DEC-F020-2 and DEC-F020-3).
- Moving any other part of the title row (DEC-F020-4).
- `CharacterConfigSection`'s own Model select and the character page composer.
- Any production source change in the extension. A defect the spec reveals is a CODE fault, handled later (DEC-F020-10).
- The narrow (<820px) layout in the browser spec.
- Live-LLM browser specs (choosing an enabled model, composing), and the tool badges in the browser (DoD-11 stays manual for them).
- A session-screen page-object module (DEC-F020-9), and the `docs/plans/backlog/workspace-browser-tests.md` sequence and its numbering (DEC-F020-8).
- Edits to `docs/architecture/`, `docs/product/`, the fenced glossary in `frontend/src/app/AGENTS.md`, or the fenced glossary in `frontend/integration_test/AGENTS.md`.
