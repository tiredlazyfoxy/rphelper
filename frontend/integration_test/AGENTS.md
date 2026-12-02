# integration_test

<!-- agent-ready:start -->

The Playwright browser integration suite: `*.spec.ts` files driving a real Chromium against its own stack that `playwright.config.ts` boots on the test port pair — uvicorn on 8284 against the test DB (`.test_db/test.sqlite`, wiped each run) and the Vite dev server on 8293 (`vite.config.ts` here, proxying `/api` to 8284). Run with `npx playwright test` from `frontend/`; the dev servers on 8184 / 8193 may keep running. Kept apart from the Vitest suite in `tests/` (Vitest only picks up `tests/**/*.test.ts(x)`).

## Glossary

**Files:**
- `01-bootstrap.spec.ts` — first run on the empty test DB: every entry goes to the setup offer, form validation, creating the first administrator (signed in, `configured`), and the refusal once configured. Runs first; needs the fresh DB.
- `02-login.spec.ts` — signed-out redirect to login, wrong password / unknown user rejected with no session, valid sign-in to the workspace with an HttpOnly `SameSite=Lax` cookie, session surviving a reload.
- `03-admin-users.spec.ts` — the admin area: the `/admin` entry gate per visitor kind, the app user menu's Admin area entry point, and the Users page flows (create, disable / re-enable, password reset, role change) with their effect on sign-in and live sessions.
- `adminUsers.ts` — Users-page object for the admin area: opens the page (`openUsersPage`, `openUsersPageAsAdmin`), reads rows, headers and row actions (`readUserRow`, `UserRow`, …), and drives create / disable / re-enable / set password / change role through the real UI (`createUserViaUi`, …, `changeRoleViaUi` → `ChangeRoleOutcome`).
- `fixtures.ts` — shared helpers: the `ADMIN` account, `isConfigured`, `ensureAdmin` (creates it via the bootstrap API when missing), `submitLogin`, `expectSignedInWorkspace`; `uniqueUsername`; API sessions and setup (`newApiSession`, `adminApiSession`, `createUserViaApi`, `disableUserViaApi`, `createCharacterViaApi`); session probes (`canSignIn`, `currentIdentity`); signed-in second browser contexts (`newSignedInContext`); entry detection (`currentEntry`, `gotoAdmin`, `Entry`); the user menu (`openUserMenu`, `chooseUserMenuItem`).
- `ports.ts` — the suite's port pair, `TEST_API_PORT` 8284 and `TEST_UI_PORT` 8293.
- `smoke.spec.ts` — harness smoke check: the backend answers `/api/health`, the login entry serves its document, and the test DB file is the one written.
- `testDb.ts` — the test DB location (`.test_db/test.sqlite`) and the `assertTestDb()` guard the config calls.
- `vite.config.ts` — the project Vite config with only the ports swapped for the test pair; started by the Playwright config.

See also: `docs/architecture/deployment.md` § Browser-test stack; `docs/architecture/admin-surfaces.md`; DEC-arch-browser-test-harness-*; DEC-F017-1..7 (`docs/decisions/fast-017.admin-users-browser-tests.md`).

<!-- agent-ready:end -->

## Conventions

- **Test DB only, never the main one.** Every browser test runs against the test database `integration_test/.test_db/test.sqlite` (paths in `testDb.ts`), which `playwright.config.ts` points its own backend at and wipes at the start of each run. Never point a test, a config or a helper at the main DB (`backend/data/rphelper.sqlite`, the repo `data/` folder, or the prod `/data` volume), and never run the suite against a server you did not start from this config.
- The suite runs on its own ports only — 8284 (API) and 8293 (UI) from `ports.ts`. Never point `baseURL`, a `request` call or the test Vite proxy at the dev pair 8184 / 8193: that backend serves the main DB.
- Keep both `webServer` entries at `reuseExistingServer: false`: a server this config did not start was not started on the test DB. If the run refuses to start because 8284 / 8293 is taken, stop whatever holds it — do not flip the flag.
- Do not change `RPHELPER_DATA_DIR` / `RPHELPER_DB_FILENAME` in the config to anything outside `integration_test/`, and keep `assertTestDb()` called at config load.
- Tests share one backend and one DB file (`workers: 1`) and run in file order; a spec that needs a state (e.g. an initialized DB with an admin) gets it from the shared fixtures in `fixtures.ts`, not by assuming another spec ran first.
- Admin page objects treat "the list has reloaded" as: the list GET answered after the action's POST, then the table rows match that answer's data — never wait on the Loader (it shows only on first load).
- Gate navigations use `page.goto(..., { waitUntil: "commit" })` then `currentEntry`, because the admin gate may redirect before `load`.
- Helpers act and read; they never assert expected outcomes — assertions live in specs (DEC-F017-6).
- Shared helpers go in `fixtures.ts`; each admin page gets its own page-object module (`adminUsers.ts`, …) (DEC-F017-5).
- Every spec uses unique usernames (`uniqueUsername`) and never disables, re-passwords or re-roles the shared `ADMIN` (DEC-F017-3).
