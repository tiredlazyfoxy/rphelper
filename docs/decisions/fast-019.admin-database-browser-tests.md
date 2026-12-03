# Decisions — fast-019.admin-database-browser-tests
**Stage:** — · **Feature:** fast/019.admin-database-browser-tests

Playwright browser coverage of the admin Database page (FEAT-005: US-017.AC-1,
US-018.AC-1 .. AC-7, US-019.AC-1). The behaviour under test is delivered
(`admin-surfaces.md` § Database page — FEAT-005, DEC-007-*, DEC-F002-*). The
pipeline split and the test-support rules are `DEC-F017-1` .. `-7`; the live
server rules are `DEC-arch-live-llm-server-1` .. `-4` and `DEC-F018-1` .. `-11`;
all bind here unchanged. These entries settle what those leave open — chiefly how
a test puts the test database into a state the app cannot reach through its own
API (a missing or drifted table) and gets it back.

### DEC-F019-1 — Placement: the page object in `adminDatabase.ts`, tampering in `testDbTamper.ts`, the drift API in `fixtures.ts`
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Where do the Database page object, the schema-tampering code and the drift-report API helpers live?
- **Decision:** Everything specific to the Database page goes in a new `frontend/integration_test/adminDatabase.ts`. Everything that opens the test database file directly — tampering and the shape / row reads — goes in a new `frontend/integration_test/testDbTamper.ts`. The two helpers that call the application's drift API (read the report, restore the schema through Sync) go in `fixtures.ts`, beside the other app-API setup helpers. The live-server constants and skip helpers are reused from `liveLlm.ts`, the LLM-server setup from `fixtures.ts`, as frozen by fast/018.
- **Reason:** It keeps fast/018's three-way split — "talks to the app" (`fixtures.ts`), "talks to something outside the app" (`liveLlm.ts`, now `testDbTamper.ts`), "drives one page" (`admin<Page>.ts`). The file-level module is the only code in the suite that bypasses the app, so isolating it makes the test-DB-only rule checkable by reading one file.
- **Rejected:** Tampering inside `adminDatabase.ts` — mixes the one place that writes the DB file into a page object. Tampering inside `fixtures.ts` — puts a direct file writer next to helpers whose whole premise is going through the app. The drift API helpers in `adminDatabase.ts` — page-object modules hold UI code only (`DEC-F018-1`'s reason).
- **Lands in:** `frontend/integration_test/adminDatabase.ts`; `frontend/integration_test/testDbTamper.ts`; `frontend/integration_test/fixtures.ts`
- **Cites:** `DEC-F017-5`; `DEC-F018-1`

### DEC-F019-2 — Drift is induced from outside the app, through `node:sqlite`, on the test DB only
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** The app only ever moves the schema towards the declared shape, so a missing or drifted table cannot be produced through its API. How does a test make one, without touching app code or the main database?
- **Decision:** The test process writes the test database file itself with Node's built-in `node:sqlite` (`DatabaseSync`). The module takes no path argument: every call opens the location `testDb.ts` defines, re-runs the test-DB guard, works on one short-lived connection with a busy timeout, and closes it before returning. It uses only `DROP TABLE`, `CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX`, `INSERT … SELECT` and `UPDATE` — never `ALTER TABLE … RENAME`, because the tamper connection has no `sqlite-vec` loaded and a rename re-validates every schema entry, `vec0` tables included. Re-declaring a column's type therefore copies the rows to a scratch table, drops and re-creates the table under its own name, and copies them back. Values are read as text, never as JS numbers (snowflake ids exceed 2^53). Identifiers outside `[A-Za-z_][A-Za-z0-9_]*` are refused.
- **Reason:** No new dependency and no app change; the app re-reads `PRAGMA` on every report, so an external change is visible on the next page load. The single fixed path keeps `DEC-arch-browser-test-harness-3`'s isolation true by construction.
- **Rejected:** `better-sqlite3` — a native npm dependency and a `package.json` change for test setup. Spawning the backend venv's Python — the interpreter path is OS-specific and a second language enters the suite. The `sqlite3` CLI — not guaranteed installed. A test-only backend route that tampers — app code and a new contract, which is an architecture question, not a test helper.
- **Lands in:** `frontend/integration_test/testDbTamper.ts`
- **Cites:** `DEC-arch-browser-test-harness-3`; `frontend/integration_test/AGENTS.md` § Conventions (test DB only); `admin-surfaces.md` § Database page (no caching of the report)

### DEC-F019-3 — The scenarios: `translations` missing; `models` drifted by an extra column, an extra index, or an un-castable retype
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Which tables, and which changes, produce each state the ACs need — missing, drifted-lossy, drifted-not-lossy, and a Sync that cannot apply?
- **Decision:** Missing: drop `translations` (nothing references it, it carries no FTS triggers, and it is empty on a fresh instance); Create restores it. Lossy drift: add an undeclared nullable `TEXT` column to `models`. Non-lossy drift: add an undeclared explicit index on one `models` column (extra indexes are not lossy; only extra columns are). Failing Sync: re-declare `models.embedding_dim` as `TEXT` and set a row's value to a non-numeric string; Sync's post-copy type probe refuses the cast back to `INTEGER`, so the rebuild rolls back. Rows for the data checks are created through the app API — a server at `UNREACHABLE_BASE_URL` with one uniquely named enabled model — never inserted by the tamper module.
- **Reason:** Both tables are leaves, so a drop or rebuild cannot cascade; neither is `users` (the shared `ADMIN`) nor `memos` / `messages`, whose Sync drops their FTS triggers (`admin-surfaces.md`'s derived-tables gap). One mechanism per state keeps each test about one AC.
- **Rejected:** A NOT NULL tightening over a NULL `model_name` for the failing case — needs a NULL written into a unique key by the tamper module; the type probe already gives a deterministic refusal. Inserting rows directly — the rows would not be the app's own shape and would bypass the FK the app enforces.
- **Lands in:** `frontend/integration_test/05-admin-database.spec.ts`; `frontend/integration_test/testDbTamper.ts`
- **Cites:** US-017.AC-1; US-018.AC-1, AC-3, AC-5, AC-6; `admin-surfaces.md` § Database page (the lossy rule, the type probe)

### DEC-F019-4 — Every tampering test restores the schema in a `finally`, through the app's own Sync
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Specs share one test DB per run, and a failed test would leave a missing or drifted table for every later test and re-run. How is the schema guaranteed back?
- **Decision:** A test that tampers restores in a `finally`, pass or fail, in this order: first undo any value the app could not cast (set it back to null through the tamper module), then `restoreSchemaViaApi` — read the report and Sync every table not in sync through the app — then delete its own servers (`DEC-F018-7`). The restore goes through the app so the restored shape is the registry's, not the test's idea of it. A restore that fails throws, so it is never silent.
- **Reason:** Sync is total and idempotent (`DEC-007-4`), so one "sync whatever is off" pass repairs every scenario, including a test that failed half-way through its tamper.
- **Rejected:** Reversing each tamper with inverse DDL — duplicates the declared shape in the suite and can drift from `db/schema.py`. Relying on the per-run wipe — a failure would poison every later test in the same run.
- **Lands in:** `frontend/integration_test/fixtures.ts` (`restoreSchemaViaApi`); `frontend/integration_test/05-admin-database.spec.ts`
- **Cites:** `DEC-F017-3`; `DEC-F018-7`; `DEC-007-4`

### DEC-F019-5 — "Kept" and "exactly as it was" are read from the file; the action helpers report what happened
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** How does a test observe that data survived a lossy Sync (US-018.AC-5), that a failed Sync left the table untouched (US-018.AC-6), that Cancel changed nothing (US-018.AC-4), and which way a Create / Sync / Rebuild went?
- **Decision:** Table state is read from the test DB file: the columns (name, declared type, NOT NULL) in declaration order, the explicit index names, every row's values as text in rowid order, and the list of table names (for leftover `_alembic_tmp_*` tables). A test compares a before and an after read; for AC-5 it compares only the columns read before the tamper. The page helpers wait on data, not the Loader — the action's POST answered, then the report re-read and the row reflects it (folder convention) — and report `applied`, `failed` with the drift-error alert's text, or `cancelled`; Sync also reports the confirm dialog's title and body, or none. A failure is recognised by the alert appearing, never by matching its wording.
- **Reason:** The page shows a summary, not data; only the file can show that a value survived or a table is byte-for-byte unchanged. Outcome-reporting helpers let one test observe the dialog and the result without racing the UI, and keep every expectation in the spec (`DEC-F017-6`).
- **Rejected:** Reading the data back through the app API — the API exposes no raw rows of `models` (`embedding_dim` as text, timestamps) and would itself fail on the tampered type.
- **Lands in:** `frontend/integration_test/testDbTamper.ts`; `frontend/integration_test/adminDatabase.ts`
- **Cites:** US-018.AC-4, AC-5, AC-6, AC-7; `DEC-F017-6`; `frontend/integration_test/AGENTS.md` § Conventions (list reload)

### DEC-F019-6 — The rebuild: one live completion test, one offline no-designation test; a 60-second wait
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** US-019.AC-1 needs a designation with a measured dimension, which needs the live server. What covers the rebuild, and what runs offline?
- **Decision:** The completion test is live: `requireLoadedEmbeddingModel` first (so it never makes llama-swap load a model, `DEC-F018-5`), then register the live server and designate `TEST_EMBEDDING_MODEL` through the API, rebuild through the UI, delete the server. It does not seed memos or sessions — the AC is about completion being reported. A second test runs offline and never skips: with every designation cleared, the button is offered and enabled, and the rebuild fails with the no-designation alert — the architecture's "always available; availability and outcome are different things". `rebuildIndexViaUi` waits up to 60 seconds for the answer, `DEC-F018-8`'s bound for an action that calls the live server.
- **Reason:** The live test is the only way to see a real completion; the offline one keeps the rebuild control covered on any machine. The live test inherits `DEC-F018-5` as it stands — fast/018 is blocked on a user decision about that entry, and if spec 04 leaves the embedding model unloaded in a full run, this test skips there.
- **Rejected:** Seeding memos and sessions so the rebuild embeds — more live calls for no AC. Covering `llm_unreachable` — needs a designation that then becomes unreachable; no AC asks for it.
- **Lands in:** `frontend/integration_test/adminDatabase.ts` (`rebuildIndexViaUi`); `frontend/integration_test/05-admin-database.spec.ts`
- **Cites:** US-019.AC-1; `admin-surfaces.md` § Database page (Rebuild is always available); `DEC-F002-4`; `DEC-F018-4`, `DEC-F018-5`, `DEC-F018-8`, `DEC-F018-9`, `DEC-F018-11`
- **Amended 2026-12-03:** per `DEC-F018-11` (user decision) `requireLoadedEmbeddingModel` loads the embedding model on demand, so this test no longer skips when an earlier spec evicted it; it runs in whole-suite runs too, and the fast/018 block it mentions is resolved.

### DEC-F019-7 — Report tolerances: status by DOM text, cells by part, the ten tables by presence
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** The status badge is upper-cased by CSS and the cells join several parts with "; ". What exactly does a test compare?
- **Decision:** The status is the badge's DOM text ("In sync", "Drifted", "Missing") — read through `textContent`, never `innerText`, which applies the CSS transform. Columns and Indexes cells are matched by the part that matters (a column name after "Extra:" or "Changed:", an index's column), not as a whole string. US-017.AC-1 is checked as: each of the ten registry tables has a row, with no assertion on order or on rows beyond those ten.
- **Reason:** Exact whole-cell matches would pin formatting the ACs do not specify; presence keeps the test valid if a later feature adds a table.
- **Lands in:** `frontend/integration_test/adminDatabase.ts` (`readDriftRow`, `readDriftRows`); `frontend/integration_test/05-admin-database.spec.ts`
- **Cites:** US-017.AC-1; `admin-surfaces.md` § Database page (the badge renders the status word as text)

### DEC-F019-8 — Export and Import on the Database page are not browser-covered
- **Status:** accepted
- **Stage:** — · **Feature:** fast/019.admin-database-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user (at fast/019 planning)
- **Question:** Which Database-page actions does the browser suite cover?
- **Decision:** The spec covers the drift report, Create / Sync and the index rebuild (US-017 .. US-019); the page's Export and Import controls get no browser test.
- **Reason:** Scope set by the user for the per-page admin browser-test features; export and import are covered by their own backend and unit tests.
- **Rejected:** Covering Export and Import in fast/019.
- **Lands in:** `frontend/integration_test/05-admin-database.spec.ts`
- **Cites:** `admin-surfaces.md` § Database page; `DEC-030-9`; `DEC-031-12`
