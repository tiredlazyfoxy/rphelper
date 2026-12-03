# Decisions — arch-browser-test-harness
**Stage:** — · **Feature:** arch-browser-test-harness (architect session, 2026-12-02: browser integration suite gets its own port pair and test database)

Decisions taken in the /architect session that recorded the browser integration
suite's stack. The architecture they sit under is `deployment.md` § "Ports — the
sibling project's minus one", § "Dev topology" → "Browser-test stack — a fourth,
separate pair", and `backend-structure.md` § Configuration ("Ports are not
settings."). These entries carry the mechanism, the reasoning and what was
weighed and rejected. The suite was already built on the branch that introduced
it, so the entries record what shipped.

### DEC-arch-browser-test-harness-1 — The browser suite's port pair: 8284/8293, literals in one module
- **Status:** accepted
- **Stage:** — · **Feature:** arch-browser-test-harness · **Step:** —
- **Date:** 2026-12-02 · **Decided by:** user
- **Question:** Which ports does the browser suite's own stack use, and where do they live?
- **Decision:** A distinct pair, uvicorn on **8284** (bound to `127.0.0.1`) and the Vite dev server on **8293** — the dev pair plus 100, with nothing else significant about the numbers. Both are hardcoded literals (`TEST_API_PORT`, `TEST_UI_PORT`) in `frontend/integration_test/ports.ts`, the single source for the Playwright config and the test Vite config.
- **Reason:** The suite must be able to run while a dev server is up, and it must never reach the dev backend, which serves the main database. Literal ports keep the "ports are not settings" rule, and one module for both numbers means the proxy target and the bind cannot disagree.
- **Rejected:** Reusing 8184/8193 — the suite could not coexist with a running dev launch path, and a reused dev server serves the main database. Ports configurable by environment variable — breaks the ports-are-not-settings rule and lets the proxy target and the uvicorn bind disagree while every file still looks correct.
- **Lands in:** `frontend/integration_test/ports.ts`; `frontend/playwright.config.ts`
- **Cites:** `deployment.md` § Ports; `backend-structure.md` § Configuration, the "Ports are not settings." bullet

### DEC-arch-browser-test-harness-2 — The test Vite config is layered on the main one
- **Status:** accepted
- **Stage:** — · **Feature:** arch-browser-test-harness · **Step:** —
- **Date:** 2026-12-02 · **Decided by:** user
- **Question:** How does the test stack's Vite server get the test port and proxy target without changing the dev configuration?
- **Decision:** `frontend/integration_test/vite.config.ts` takes the main `frontend/vite.config.ts` minus its Vitest `test` block and `mergeConfig`-overrides only `server.port` (8293, `strictPort`) and the `/api` proxy target (`http://localhost:8284`), both from `ports.ts`. The entry-routing plugin and the proxy logging are kept. The main `vite.config.ts` is unchanged (still 8193, proxy → 8184), and its guard tests in `frontend/tests/build-config.test.ts` still pin it.
- **Reason:** Dev entry routing, proxy logging and the build root stay identical to dev, so the browser suite exercises the same URL space a developer sees. The main config and its guard tests are left alone.
- **Rejected:** Parameterizing the main `vite.config.ts` — the guard tests pin 8193/8184, and it would turn ports into settings. `vite preview` over a build — needs a rebuild on every run.
- **Lands in:** `frontend/integration_test/vite.config.ts`
- **Cites:** `deployment.md` § Dev topology → "Browser-test stack — a fourth, separate pair"; `deployment.md` § "The app document at `/` — prod and dev" (the dev routing the test server keeps)

### DEC-arch-browser-test-harness-3 — Test-database isolation: a fixed test DB, wiped once per run, guarded at config load
- **Status:** accepted
- **Stage:** — · **Feature:** arch-browser-test-harness · **Step:** —
- **Date:** 2026-12-02 · **Decided by:** user
- **Question:** How is it guaranteed that a browser test never touches the main database?
- **Decision:** The uvicorn the Playwright config starts gets `RPHELPER_DATA_DIR=frontend/integration_test/.test_db` and `RPHELPER_DB_FILENAME=test.sqlite`, with its log file under the same directory (`.test_db/logs`). The directory is wiped once per run in the main Playwright process only — skipped when `TEST_WORKER_INDEX` is set, so no worker wipes it. `assertTestDb()` (`frontend/integration_test/testDb.ts`) throws at config load unless the database directory is inside `integration_test/` and the filename is not `rphelper.sqlite`. Both `webServer` entries use `reuseExistingServer: false`, so Playwright refuses to start if 8284 or 8293 is taken rather than attaching to a server not on the test database. `workers: 1`. The test database directory is git-ignored.
- **Reason:** A browser test can never read or write the main database (`backend/data/rphelper.sqlite`, the repo's `data/`, the prod `/data` volume), even by accident or because a dev server was left running. A fresh database per run makes the first-run bootstrap flow testable.
- **Rejected:** `reuseExistingServer: true` — would attach to a dev stack serving the main database. Per-worker databases with parallel workers — one backend serves one database file.
- **Lands in:** `frontend/playwright.config.ts`; `frontend/integration_test/testDb.ts`; `frontend/.gitignore`
- **Cites:** `deployment.md` § Dev topology → "Browser-test stack — a fourth, separate pair" (the test-database rule); `backend-structure.md` § Configuration (`RPHELPER_DATA_DIR`, `RPHELPER_DB_FILENAME`)

### DEC-arch-browser-test-harness-4 — Suite placement and packaging: inside the frontend package, no npm script, out of the image context
- **Status:** accepted
- **Stage:** — · **Feature:** arch-browser-test-harness · **Step:** —
- **Date:** 2026-12-02 · **Decided by:** user
- **Question:** Where does the browser suite live, how is it run, and how is it kept out of the image?
- **Decision:** The suite lives in `frontend/integration_test/` (specs `*.spec.ts`) inside the frontend package. It shares `node_modules` and the typecheck through `frontend/tsconfig.integration.json`, which `npm run typecheck` includes, and it sits outside Vitest's `tests/**` include. There is no npm script: it is run from `frontend/` with `npx playwright test`. `.dockerignore` excludes `frontend/integration_test`, `frontend/playwright.config.ts`, `frontend/tsconfig.integration.json` and `frontend/playwright-report`.
- **Reason:** One package keeps one dependency tree and one typecheck gate. The build-config guard test pins `package.json`'s scripts to `build` / `dev` / `test` / `typecheck`. The `.dockerignore` exclusion keeps the specs and any local test database out of the frontend build stage's context, although the runtime image only receives the built `dist/` anyway.
- **Rejected:** A top-level test package — a second `node_modules`. A `test:e2e` npm script — breaks the scripts guard.
- **Lands in:** `frontend/integration_test/`; `frontend/tsconfig.integration.json`; `.dockerignore`
- **Cites:** `deployment.md` § Dev topology → "Browser-test stack — a fourth, separate pair" (excluded from the image build context); root `AGENTS.md` § Build & Test Commands (`browser    npx playwright test`)
