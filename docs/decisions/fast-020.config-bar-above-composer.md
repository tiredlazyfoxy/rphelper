# Decisions — fast-020.config-bar-above-composer
**Stage:** — · **Feature:** fast/020.config-bar-above-composer

The session configuration bar (model picker, tool badges, gear) moves out of the
session header and goes directly above the session composer. The user asked for
this because in a long session the header scrolls away, so changing the model
means scrolling all the way back up. The contracts are `workspace-shell.md`
"The model picker" (whose placement this changes; see `outcome.md`) and
"Geometry". The behaviour is UC-077, US-105, US-107 and US-139. The entries
below record the placement and how it is built inside the `app` entry.
DEC-F020-8..12 record the Playwright spec added afterwards, at the user's request.

### DEC-F020-1 — The whole configuration bar moves to directly above the session composer
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** Where does the session configuration bar sit, so it can be reached without scrolling to the top of a long session?
- **Decision:** The bar moves as one unit: the "Model" select with its inline failure line, the tool badges, the gear and the modal the gear opens. It goes directly above the session composer, inside the stream's centred column (the same column as the composer). "Directly above the composer" means before the whole composer block, which is the same as directly above the text area, because the composer renders nothing above its text area. It no longer appears in the header.
- **Reason:** User decision ("move it right above the input box"). The header scrolls out of view in `.app-stream`, but the composer is the last thing in the stream, which is where the roleplayer is working.
- **Rejected:** pinning the header or the composer so it stays visible. That is a bigger layout change and the user did not ask for it.
- **Supersedes:** DEC-017-16 in part. Its placement half ("the bar is the last child of the header") is replaced. Its "(not enabled)" display and load-on-mount halves still stand (load-on-mount is kept by DEC-F020-3).
- **Lands in:** `frontend/src/app/SessionScreen.tsx`, `frontend/src/app/SessionStream.tsx`
- **Cites:** `workspace-shell.md` "The model picker", "Geometry"; UC-077, US-105

### DEC-F020-2 — An optional slot on the session stream, rendered just before the composer
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (default under the user's request)
- **Question:** The bar belongs to the session screen, but the composer is rendered inside the session stream. How does the bar get above the composer?
- **Decision:** `SessionStream` takes one new optional prop: host-supplied content (a React node) that it renders only in its ready branch, immediately before `<Composer>`, inside the stream's centred column. If the prop is absent, nothing is rendered there and the stream is unchanged. The skeleton freezes the prop's exact name. `SessionScreen` passes its existing `<SessionConfigBar state={configState}/>` through this prop and removes the bar from the header. `SessionStream` never sees `SessionConfigState`.
- **Reason:** It is the smallest change that keeps the stream unaware of configuration. It changes only one line in the session screen.
- **Rejected:** passing `configState` into `SessionStream`. That would tie the stream to the MobX configuration store, and every standalone `SessionStream` test would then have to stub the configuration and models reads.
- **Lands in:** `frontend/src/app/SessionStream.tsx`, `frontend/src/app/SessionScreen.tsx`
- **Cites:** `workspace-shell.md` "The model picker"

### DEC-F020-3 — The bar keeps loading its own data; its reads start once the stream is ready
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (default under the user's request)
- **Question:** The bar now mounts only when the stream reaches ready, so its configuration and models reads start after the stream's own read. Should the loading move up to the session screen to avoid that wait?
- **Decision:** No. `SessionConfigBar` keeps its own load on mount (and abort on unmount), and its Retry stays as it is. The later start of its reads is accepted.
- **Reason:** No user would notice a difference. While the configuration is unknown, `sendBlockedReason` returns null, so Send stays open (DEC-017-17: "unknown never blocks"). The first-reply flow never reads the configuration state. Existing expectations still hold: no configuration reads while the session is loading, not found or failed; one configuration read and one models read for a ready session.
- **Rejected:** moving the load into `SessionScreen`. That would break the whole `SessionConfigBar.test.tsx` harness (which relies on the bar loading itself), and it would need an `onRetry` prop and an effect that waits for ready. None of that buys anything the user could see.
- **Lands in:** `frontend/src/app/SessionConfigBar.tsx` (unchanged behaviour; only its file-header comment changes)
- **Cites:** DEC-017-16 (load on mount), DEC-017-17, DEC-017-22

### DEC-F020-4 — The title row stays at the top; only the bar moves
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (default under the user's request)
- **Question:** Does anything else in the session header move with the bar?
- **Decision:** No. The character link, the title or the in-place name editor, Rename, the setup label, the Archived badge and "Open notes" stay in the header at the top of the screen, in their current order.
- **Reason:** The user asked about the model selector and settings bar only. The title row identifies the session and works fine where it is.
- **Lands in:** `frontend/src/app/SessionScreen.tsx`

### DEC-F020-5 — The bar is shown exactly where the composer is shown
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (default under the user's request)
- **Question:** Which sessions and which stream states show the bar?
- **Decision:** The bar is shown whenever the session stream shows its composer, archived sessions included. Which sessions get the bar does not change. It is not shown while the stream's own read is loading or has failed, because the composer is not shown then either.
- **Reason:** The bar now sits with the composer, so it follows the composer's visibility. A stream with no composer has nothing to configure.
- **Lands in:** `frontend/src/app/SessionStream.tsx`

### DEC-F020-6 — The "no enabled model" sentence stays below the text area; the composer is untouched
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (default under the user's request)
- **Question:** Now that the picker sits right above the composer, should the send-blocked reason (US-107, US-144) move up to join it?
- **Decision:** No. The reason stays in the row below the text area, where DEC-F011-1 placed it. `Composer` and `ComposerCore` are not changed.
- **Reason:** It is a statement about Send and belongs next to Send. The picker that fixes it is now just above, close enough to read together.
- **Lands in:** `frontend/src/app/ComposerCore.tsx` (by not touching it)
- **Cites:** DEC-017-17, DEC-F011-1; US-107, US-144

### DEC-F020-7 — Tests check placement by document order, with no new test hook
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** How do tests show that the bar is above the composer and no longer in the header, without depending on layout jsdom cannot compute?
- **Decision:** Tests find the bar by its existing role and name (the group "Session configuration") and the composer by its text area. They check two things with document-position comparisons: the bar comes after the stream content (the "Current zone" divider and the kind switch) and before the composer text area; and the nearest common ancestor of the bar and the composer text area does not contain the session title heading. No `data-*` attribute is added.
- **Reason:** The group already has a stable accessible name. jsdom does no layout, so DOM order and containment are the facts a test can check reliably.
- **Lands in:** `frontend/tests/app/SessionScreen.test.tsx`, `frontend/tests/app/SessionStreamComposerSlot.test.tsx`

### DEC-F020-8 — A Playwright spec extends this feature, numbered 06
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (from the user's request)
- **Question:** The user asked for a Playwright test for the moved bar after the feature was delivered. Where does that work live, and what is the spec file called?
- **Decision:** It extends this same fast plan (DoD-14..DoD-17) and does not open a new feature. The spec is `frontend/integration_test/06-session-config-bar.spec.ts`, using 06, the next free number in the suite's `NN-kebab.spec.ts` order. The idea `06-workspace-shell` in `docs/plans/backlog/workspace-browser-tests.md` is only an idea seed and does not reserve the number. Renumbering that backlog's proposed files is the backlog's concern. The spec is offline: it needs no live LLM server, embedding model or enabled chat model.
- **Reason:** The spec checks this feature's own placement claim in a real browser (layout, which jsdom cannot compute; DEC-F020-7). The work is small and belongs to the delivered contract.
- **Rejected:** a new fast feature for the spec, because the test belongs to this feature's DoD. Leaving a gap at 06 for the backlog, because a backlog idea has no committed numbering.
- **Lands in:** `frontend/integration_test/06-session-config-bar.spec.ts`
- **Cites:** `deployment.md` § Browser-test stack; DEC-arch-live-llm-server-3

### DEC-F020-9 — The new helpers are Test files written by the test-coder; there are no Source files
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (from the user's request)
- **Question:** The browser suite's earlier features put new helpers under Source files, so the skeleton stubs them and the coder fills them (DEC-F017-1, DEC-F017-4). This extension has no production change. Who writes the helpers the spec needs?
- **Decision:** Both `06-session-config-bar.spec.ts` and `fixtures.ts` are Test files, and the test-coder writes both. `fixtures.ts` gains act/read helpers only. They start a session, name it and file partner entries over the API, open the session screen, and read and scroll `.app-stream`. They never assert (DEC-F017-6), and no existing helper changes. The extension has no Source files and no skeleton or coder pass. The helpers stay in `fixtures.ts`: no session-screen page-object module is created, because one is the workspace backlog's design call (DEC-F017-5 creates a page object per admin page only).
- **Reason:** There is no production code to stub or fill. Routing a test-support module through the coder would add a pass that changes nothing in production.
- **Rejected:** listing `fixtures.ts` under Source files as in 017–019. With no production change, the red gate that arrangement serves cannot apply (DEC-F020-10).
- **Supersedes:** DEC-F017-1 and DEC-F017-4 for this feature only. Their general standing is unchanged.
- **Lands in:** `frontend/integration_test/fixtures.ts`, `frontend/integration_test/06-session-config-bar.spec.ts`

### DEC-F020-10 — No red gate for the spec; a failure after the spec is confirmed sound is a CODE fault
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (from the user's request)
- **Question:** The production change has already landed and passed verification. What does the red-gate run mean for the new spec?
- **Decision:** No red gate. The spec is expected to pass against the delivered code from its first run. The verifier checks that the spec covers DoD-14..DoD-16, runs it offline with the command in `context.md`, and records DoD-17. A spec failure that, once examined, shows the delivered placement does not meet a DoD is a CODE fault, repaired later as a separate fix. A spec that is wrong about the screen is a TEST fault.
- **Reason:** Red against stubs is impossible here: there are no stubs and nothing to un-implement.
- **Lands in:** `docs/plans/fast/020.config-bar-above-composer/status.md` (the re-verification)

### DEC-F020-11 — Browser geometry is compared with bounding boxes against `.app-stream`'s box, with a 1 px tolerance
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (from the user's request); the 1 px tolerance: planner
- **Question:** How does the spec show "directly above the composer" and "usable without scrolling to the top" in a real browser?
- **Decision:** It reads bounding boxes. For "above", the group's bottom is at or above the composer text area's top. For "in the column", the group's left and right edges are within the text area's. For "visible", each of the Model field, the gear and the text area lies wholly inside `.app-stream`'s bounding box. For "scrolled out", the title heading's bottom is at or above `.app-stream`'s top. Every comparison allows 1 px for sub-pixel rounding. `toBeInViewport` is not used. Overflow is asserted, never assumed: scroll height greater than client height before scrolling, and scroll top greater than 0 after.
- **Reason:** `.app-stream` is the scroll container, and the page itself does not scroll, so what the user can see is `.app-stream`'s visible box. Viewport intersection would also count content clipped by the container. A spec that assumes overflow could pass on a short page without testing anything.
- **Rejected:** `toBeInViewport`, for the clipping reason above. Exact pixel equality, because layouts round fractional sizes.
- **Lands in:** `frontend/integration_test/06-session-config-bar.spec.ts`; one `## Conventions` line in `frontend/integration_test/AGENTS.md`
- **Cites:** `workspace-shell.md` "Geometry"; UC-077, US-105

### DEC-F020-12 — Spec setup and locators: 1280x720, a named session with 40+ long partner entries, the group as the anchor
- **Status:** accepted
- **Stage:** — · **Feature:** fast/020.config-bar-above-composer · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** orchestrator (from the user's request); the details: planner
- **Question:** What does each browser test set up, and how does it find the controls when the group and the gear share an accessible name?
- **Decision:**
  - **Setup.** Each test creates its own roleplayer (`uniqueUsername`), character and session over the API, and signs in through a second browser context. Tests run at 1280x720 (the Desktop Chrome default), set explicitly or confirmed by the spec.
  - **The long session (DoD-15).** The test names the session with a distinctive unique name over the API, so the level-2 title heading can be found by that name instead of a date. It then files at least 40 long, multi-line partner entries over the API. The spec asserts the resulting overflow (DEC-F020-11).
  - **Locators.** The group is located by role `group` with the exact name "Session configuration". The gear is `group.getByRole("button", { name: "Session configuration" })` and the Model field is `group.getByLabel("Model", { exact: true })`, both scoped to the group. The composer text area is located by its label "Composer". `.app-stream` is the one class selector, because it is the scroll container and has no role or label.
  - **DoD-16.** It asserts only that a dialog becomes visible after the gear is clicked. It does not pin the dialog's name.
- **Reason:** Unscoped, the name "Session configuration" matches both the group and the gear. Partner entries are born settled and are filed without any LLM or embedding model. Specs stay independent, per the suite's conventions.
- **Lands in:** `frontend/integration_test/06-session-config-bar.spec.ts`, `frontend/integration_test/fixtures.ts`
- **Cites:** DEC-F017-2, DEC-F017-3
