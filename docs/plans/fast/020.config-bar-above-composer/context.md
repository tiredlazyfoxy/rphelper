# Fast feature 020 — config-bar-above-composer — context

## Request

The user asked (verbatim): "move the model selector ans settings bar down. Now its on page top but it works bad - i need to scroll all way up. Move it right above the input box".

The session configuration bar (the "Model" select, the tool badges and the gear) is currently in the session header. The header scrolls away inside the stream's scroll container, so in a long session the user has to scroll all the way back to the top to change the model. This feature moves the bar so it sits directly above the session composer.

**Extension (2026-12-03).** The production change was delivered and verified (PASS). The user then asked to "make and add playwright test" for this feature. The plan is extended in place with one browser spec (DoD-14..DoD-17). It makes no production source change. See "Browser spec" below.

## Requirements and architecture (cited, not restated)

- Behaviour: FEAT-013, UC-077, US-105 (AC-1, AC-2), US-107, US-139. The behaviour does not change. Only the place where the picker sits changes. UC-077 and US-105 say "header" in their wording, and `outcome.md` `## Product` records that as a delivered-with-modification item the user has settled.
- `docs/architecture/workspace-shell.md` § "The model picker" currently places the select "above the stream, in the session's header", in a header bar after the title row (017 D16, D18). This feature changes that placement on the user's decision. `outcome.md` `## Architecture` carries the doc change. The architecture docs are not edited here.
- `workspace-shell.md` § "Geometry": the session composer sits in the stream's centred column. The bar goes into that same column.
- `frontend-structure.md` component list: the bar's description says it belongs to the session header. The finalization changes this (`outcome.md`).
- Browser suite: `docs/architecture/deployment.md` § Browser-test stack; DEC-arch-browser-test-harness-*; the suite's conventions in `frontend/integration_test/AGENTS.md`; DEC-F017-3, DEC-F017-5, DEC-F017-6 (unique users, helper placement, helpers never assert). DEC-F017-1 and DEC-F017-4 are departed from for this feature only (DEC-F020-9).
- Binding earlier decisions: DEC-017-16 (the bar loads on mount; "(not enabled)" display; its placement half is superseded by DEC-F020-1), DEC-017-17 (`sendBlockedReason`: unknown never blocks), DEC-017-22 (two loads, one Retry), DEC-F011-1 (the blocked reason sits in the row below the text area).
- This feature's decisions: DEC-F020-1..12 in `docs/decisions/fast-020.config-bar-above-composer.md`. None is open.

## Code facts (from the harvest; all paths under `frontend/`)

- `src/app/SessionConfigBar.tsx`, component `SessionConfigBar`, prop `state: SessionConfigState`. It renders the "Model" Select with an inline failure line, the "Tools" badge group and the gear `IconButton` "Session configuration", and it mounts `SessionConfigModal`. Its root is `<Group role="group" aria-label="Session configuration">`. It loads its own data on mount (`useEffect` → `loadSessionConfig(state, signal)`, aborted on unmount). Retry calls `loadSessionConfig` again. None of this behaviour changes. Only the file-header comment, which describes where the bar sits, is updated.
- `src/app/SessionScreen.tsx`, ready branch (about lines 252-330): `<Container size="md" py="md"><Stack gap="md">`, then a header `<Stack gap="xs">` holding the character Anchor and a title Group (Title or `SessionNameEditor`, Rename, setup label, Archived badge, Open notes). After that comes `<SessionConfigBar state={configState}/>` (about line 310), the header's last child. After the header comes `<SessionStream sessionId sendBlockedReason={sendBlockedReason(configState)} focusEntryId firstReply storage/>`. `configState` is created once through `useState`. The file-header comment (about lines 19-20) describes the header as holding the bar.
- `src/app/SessionStream.tsx`, ready branch: `<Box maw={720} mx="auto" px={18} w="100%"><Stack gap="md">` holds, in order, the coverage Alert, `StreamRecord`, the "Current zone" Divider, `KindSwitch`, `ZoneList` and `<Composer>` (last). The loading and failed branches render no Composer. `SessionStream` does not receive `configState` today and still will not after this feature (DEC-F020-2).
- The scroll container is `.app-stream` (`src/shell.css:85`, `overflow:auto`). The composer is not pinned. It scrolls with the stream as its last child. Pinning is out of scope.
- `ComposerCore` renders nothing above its Textarea. The enormous-paste warning is a toast. The send-blocked reason sits in the row below the text area. So "right above the input box" means immediately before `<Composer>`, with no change to `Composer` or `ComposerCore` (DEC-F020-6).
- Only `SessionScreen` renders `SessionConfigBar`. `CharacterConfigSection` has its own, separate Model select and is out of scope.

## Consequence of the move: when the bar mounts

The bar now mounts only once `SessionStream` reaches ready, so its configuration and models reads start after the stream's message read. DEC-F020-3 accepts this, and the harvest checked that nothing depends on the earlier start:

- `sendBlockedReason` returns null (Send open) while the configuration is unknown.
- The first-reply flow (`composeFirstReply`, `streamState.ts` about lines 700-717) never reads the configuration state.
- `tests/app/SessionScreen.test.tsx` DoD-10 (about lines 1944/1966/1990: no configuration group and no reads while the session is loading, not found or failed) still holds.
- `tests/app/App.test.tsx` DoD-11 (about line 1484: one configuration read and one models read, group inside `main`) still holds.

**Timing to watch:** the DoD-10 loading case in `SessionScreen.test.tsx` expects `configBar()` to appear after `gate.resolve` + `flush()` while the stream is stubbed. The bar now waits for the stream's ready state, so this case may need the stream's read to settle first. If it goes red, that is a test-timing problem (Fault: TEST), not a code defect. The behaviour it guards (no reads before ready) is unchanged.

## Existing tests that touch the bar

- `tests/app/SessionConfigBar.test.tsx`: renders the bar on its own. Not affected; do not change it.
- `tests/app/SessionScreen.test.tsx`: `configBar()` is queried within `mainRegion()`. `headerBlock()` (about line 583) climbs from the title heading to the last ancestor that does not contain the composer. The test at about lines 640-660 subtracts the bar's text from the header text, and its comment "the header's last child is now the bar" is now wrong. The test-coder refreshes that test and comment so they match the new placement.
- `tests/app/App.test.tsx` DoD-11: should pass unchanged. It is not in the Test files list.
- Several test files stub `/configuration` and `/api/models` only so the bar can mount. Those stubs stay harmless.
- No existing Playwright spec touches the session header or the bar. The extension adds the first one (`06-session-config-bar.spec.ts`).

## Browser spec (extension; all offline, no LLM needed)

**Pipeline shape (DEC-F020-9, DEC-F020-10).** The spec and the new `fixtures.ts` helpers are both Test files, written by the test-coder. There are no Source files and no coder pass. The production change has already landed, so the spec is expected to pass at once: there is no meaningful red gate. If the spec fails on a DoD after it is confirmed sound, that is a CODE fault, handled later as a separate repair.

**Command** (root `AGENTS.md`): from `frontend/`, `npx playwright test integration_test/06-session-config-bar.spec.ts`.

**Suite conventions that bind the spec** (`frontend/integration_test/AGENTS.md`):
- The file is named `NN-kebab.spec.ts`, and 06 is the next free number (DEC-F020-8).
- Each spec has `test.beforeAll(async ({ request }) => ensureAdmin(request))`.
- Users come from `uniqueUsername(prefix)`. The shared `ADMIN` is never altered.
- Helpers act and read, and specs assert (DEC-F017-6).
- Relative imports carry the `.ts` extension.
- Navigation is `page.goto(url, { waitUntil: "commit" })`, followed by checking that `currentEntry(page)` is `"app"`.
- Elements are located by role or label. `.app-stream` is the one class selector, by DEC-F020-12.
- Tests are independent: each creates its own user, character and session.
- Test titles start with `DoD-N`.
- The test DB only, never `backend/data/` or `data/`.

**Existing `fixtures.ts` helpers to reuse:**
- API sessions: `adminApiSession(playwright.request)`, `createUserViaApi(admin, { username, password, role: "roleplayer" })` and `newApiSession(factory, username, password)` (cookie auth, no CSRF).
- `createCharacterViaApi(session, name)` returns the character id as a string.
- `newSignedInContext(browser, username, password)`.
- API contexts are disposed and browser contexts are closed in `finally`.
- Specs 03–05 use a `base.extend` fixture that owns `adminApi`, and 06 may do the same.

**Backend facts for the new helpers:**
- Start a session: `POST /api/characters/{characterId}/sessions` with no body or `{}` answers 201 with JSON whose `id` is a decimal string.
- Name it: `PATCH /api/sessions/{id}` with `{"name": "..."}`. Without a name, the title heading shows a date, so DoD-15 names the session to get a distinctive heading.
- File a partner entry: `POST /api/sessions/{id}/entries` with `{"kind": "partner", "text": "..."}` answers 201. The entry is born settled. With no embedding model or LLM, the call degrades rather than fails.
- Roughly 40 or more long, multi-line entries should overflow `.app-stream` at 1280x720. The spec asserts the overflow and does not assume it (DEC-F020-11).

**Screen facts:**
- The route is `/sessions/:id` in the `app` entry.
- The scroll container is `.app-stream` (`overflow:auto`). The header, the stream and the composer all live inside it, so the page itself does not scroll. That is why geometry is compared with `.app-stream`'s box and not the viewport (DEC-F020-11).
- The bar renders with no enabled model. The Model select is then disabled, with the placeholder "No model is enabled". The gear is enabled once the configuration has loaded. Enabled models left over from specs 04/05 do no harm. Either way the Model field is present.
- Locator ambiguity: the group and the gear both have the accessible name "Session configuration". Locate the group by role `group` with the exact name. Then use `group.getByRole("button", …)` for the gear and `group.getByLabel("Model", { exact: true })` for the Model field (DEC-F020-12).
- The composer text area has the accessible label "Composer".
- The title heading is level 2.
- The gear opens `SessionConfigModal`. DoD-16 asks only that a dialog becomes visible. It does not pin the dialog's name.

## Not touched here

- `frontend/src/app/AGENTS.md`: its fenced glossary still describes `SessionConfigBar.tsx` as "the session header's configuration bar" and `SessionScreen.tsx` as "header … plus the session stream". After the move those lines are out of date, but the glossary is inside the `agent-ready` markers and this pipeline does not edit it. Its owner refreshes it at finalization. No `## Conventions` line is added there.
- `frontend/integration_test/AGENTS.md`: its fenced glossary does not yet list `06-session-config-bar.spec.ts` or the new `fixtures.ts` helpers. The owner refreshes it at finalization. The planner added one `## Conventions` line outside the markers (DEC-F020-11).
- `docs/architecture/`, `docs/product/`: changed only at finalization, through `outcome.md`.
