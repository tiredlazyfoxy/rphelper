# Decisions — fast-017.admin-users-browser-tests
**Stage:** — · **Feature:** fast/017.admin-users-browser-tests

Playwright browser coverage of the admin Users page, the admin entry gate and
the app user menu's admin entry point. The behaviour under test is delivered
(FEAT-003, FEAT-020's admin entry point; `admin-surfaces.md` § The admin gate,
§ Users page); the suite's stack is `deployment.md` § Browser-test stack and
`DEC-arch-browser-test-harness-1` .. `-4`. These entries settle how the tests
and their support layer are built. They bind the follow-on admin browser-test
features (LLM Servers, Database) unless one of them supersedes an entry.

### DEC-F017-1 — Test-support helpers are the Source files; the spec is the Test file
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** The admin UI already exists, so a spec written straight against the app passes at the red gate. How does a browser-test feature fit the skeleton → test-coder → red gate → coder pipeline?
- **Decision:** One fast feature per admin page. The coder's Source files are a test-support layer — page-object / helper modules in `frontend/integration_test/` (here a new `adminUsers.ts` and additions to `fixtures.ts`). The skeleton stubs every new helper to throw "not implemented"; the test-coder writes the spec (`03-admin-users.spec.ts`) from the acceptance criteria against the frozen helper signatures; the coder fills the helpers. The coder never changes app code (`frontend/src/`, `backend/`): a spec that exposes a real app bug surfaces as a verifier Fault for the user.
- **Reason:** User decision ("fast features per page" with this split). It keeps the air gap meaningful — expected values come from the ACs, the helpers only say how to drive the UI — and gives the red gate something genuinely unimplemented to fail on.
- **Rejected:** One multi-step feature for the whole admin area — three independent pages with no dependency between them. Spec-only fast features — nothing is red at the red gate.
- **Lands in:** `frontend/integration_test/fixtures.ts`; `frontend/integration_test/adminUsers.ts`; `frontend/integration_test/03-admin-users.spec.ts`
- **Cites:** `docs/plans/AGENTS.md` § Pipeline and ownership

### DEC-F017-2 — Preconditions through the API, the action under test through the UI; a second browser context for the other user
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** How much of each scenario is driven through the browser?
- **Decision:** A test's preconditions — ensuring the admin, creating a roleplayer or second admin, disabling an account, creating a character, signing a context in — go through the HTTP API with helper functions. The action the AC is about goes through the UI: the Users page's create / disable / re-enable / set-password / change-role, the user menu, and the login page where the AC is about login. A scenario with two users opens a second browser context (its own cookie jar) for the other user, signed in through the API; the admin side stays on the test's default page.
- **Reason:** API setup is fast and does not fail for reasons unrelated to the AC; the UI action is what the browser suite exists to cover. Separate contexts are the only way two sessions coexist in one test.
- **Rejected:** All setup through the UI — slow, and a create-modal regression would fail every test. Signing the second user in through the login page — exercises login in every test that only needs a session.
- **Lands in:** `frontend/integration_test/fixtures.ts` (`newApiSession`, `adminApiSession`, `createUserViaApi`, `disableUserViaApi`, `createCharacterViaApi`, `newSignedInContext`)
- **Cites:** `deployment.md` § Browser-test stack

### DEC-F017-3 — Unique usernames per test; the shared `ADMIN` account is never disabled, re-passworded or re-roled
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Specs share one test DB per run and may run in any subset. How do tests stay independent?
- **Decision:** Every account a test creates gets a run-unique username from `uniqueUsername` (a prefix plus a random/time suffix). No test disables the shared `ADMIN` account, sets its password, or changes its role; the only role action aimed at it is the self-change refusal (US-140.AC-2), which changes nothing by construction. A test that opens a second browser context closes it. No test depends on rows another test created.
- **Reason:** `ADMIN` is how every spec reaches the admin area (`ensureAdmin`); mutating it would break later specs in the same run. Unique names make tests order-independent without a DB reset between them.
- **Lands in:** `frontend/integration_test/fixtures.ts` (`uniqueUsername`); `frontend/integration_test/03-admin-users.spec.ts`
- **Cites:** `frontend/integration_test/AGENTS.md` § Conventions (shared DB, state from fixtures)

### DEC-F017-4 — Every test goes through at least one new helper, so the spec is red against the stubs
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** A test built only from existing fixtures (`submitLogin`, `expectSignedInWorkspace`) and raw Playwright calls would pass at the red gate. How is the gate kept honest?
- **Decision:** Every test in the spec reaches its state or performs its action through at least one helper this feature adds (in practice `openUsersPageAsAdmin`, `newSignedInContext`, `gotoAdmin` or a `*ViaApi` setup), so against the throwing stubs every test fails with "not implemented". Raw locators in a test are allowed only for what no helper covers.
- **Reason:** The red gate must show every new test failing for the right reason before the coder runs.
- **Lands in:** `frontend/integration_test/03-admin-users.spec.ts`

### DEC-F017-5 — Placement: session, API, gate and user-menu helpers in `fixtures.ts`; the Users-page object in `adminUsers.ts`
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Where do the helpers live, given two more admin pages will get their own browser-test features?
- **Decision:** Helpers any admin spec needs — API sessions and setup, `canSignIn`, `currentIdentity`, `newSignedInContext`, `currentEntry` / `gotoAdmin`, the app user menu — go in `fixtures.ts`, beside the existing shared helpers. Everything specific to the Users page goes in a new `adminUsers.ts`. Later admin pages add their own `admin<Page>.ts` module and reuse `fixtures.ts`.
- **Reason:** `fixtures.ts` is already the suite's shared-helper module; one page object per page keeps each module small and scoped to the feature that owns it.
- **Rejected:** Everything in `adminUsers.ts` — the LLM Servers and Database features would import user-menu and gate helpers from a Users module.
- **Lands in:** `frontend/integration_test/fixtures.ts`; `frontend/integration_test/adminUsers.ts`

### DEC-F017-6 — Helpers act and read; they never assert an expected outcome
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Page objects could embed `expect` calls on outcomes ("row now reads Disabled"). Should they?
- **Decision:** No. An action helper performs the UI action and waits until the UI has settled (modal or dialog closed, list reloaded, or — for `changeRoleViaUi` — either outcome visible); a read helper returns observed values (`readUserRow`, `readUsersTableHeaders`, `usersPageText`, `rowActionLabels`, `openUserMenu`, `currentIdentity`, `canSignIn`); `currentEntry` reports which entry the document settled in. No helper asserts what the outcome should be — the spec does, from the ACs. A helper throws only when it cannot perform its action at all (element never appears, setup call answers an error).
- **Reason:** Expected values come from the spec, never from the implementation (`docs/plans/AGENTS.md`); a helper that asserted outcomes would let the coder decide what passes.
- **Lands in:** `frontend/integration_test/fixtures.ts`; `frontend/integration_test/adminUsers.ts`
- **Cites:** `docs/plans/AGENTS.md` § Pipeline and ownership (the invariant)

### DEC-F017-7 — A session is live when `GET /api/me` answers 200 through that context's cookies
- **Status:** accepted
- **Stage:** — · **Feature:** fast/017.admin-users-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** How does a test observe that another user's session ended (US-009.AC-1), survived (US-010.AC-3), or now carries a new role (US-140.AC-3)?
- **Decision:** `currentIdentity` calls `GET /api/me` with the given request context — a browser context's `request` shares that context's cookie jar — and returns `{ username, role }` on 200, `null` on 401, and throws on anything else. Tests pair it with the UI observation where one exists: reloading the user's page (ended → login page) or `gotoAdmin` (role → which entry).
- **Reason:** `/api/me` is the identity the app's own gates read, so it observes exactly what the AC means by "session" and "role" without inspecting the HttpOnly cookie.
- **Rejected:** Reading the cookie from the jar — the cookie survives server-side revocation, so its presence proves nothing.
- **Lands in:** `frontend/integration_test/fixtures.ts` (`currentIdentity`)
- **Cites:** `admin-surfaces.md` § The admin gate (the server round-trip, revocation); US-009.AC-1, US-010.AC-3, US-140.AC-3
