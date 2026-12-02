# Fast feature 019 — admin-database-browser-tests — context

Browser-level coverage of the admin Database page's drift report, its per-row
remediation and the vector-index rebuild — the third of the three per-page admin
browser-test features. Export and Import are out of scope (user decision).

## Requirements covered

- `docs/product/stories/FEAT-005.database-consistency.md`: US-017.AC-1;
  US-018.AC-1 .. AC-7; US-019.AC-1.
- `docs/architecture/admin-surfaces.md` § Database page — FEAT-005 (what a row
  compares, Create / Sync by postcondition, the lossy-Sync confirm, all-or-nothing
  rebuild, "Rebuild is always available", DEC-F002-4).

## Binding decisions (cite, do not restate)

- Pipeline split and helper rules: DEC-F017-1 .. -7 (helpers are Source, the spec
  is the Test file; API preconditions + UI action; every test reaches a new stub
  first; helpers act and read, never assert).
- Live server: DEC-arch-live-llm-server-1 .. -4; DEC-F018-1 .. -9 (constants and
  skip helpers in `liveLlm.ts`, LLM-server API setup in `fixtures.ts`, the test
  embedding model, "no test makes llama-swap load a model", own servers per test,
  the 60 s live wait, the red gate off the LAN).
- Test DB isolation: DEC-arch-browser-test-harness-3; `frontend/integration_test/AGENTS.md` § Conventions.
- This feature's own: DEC-F019-1 .. -7 (`docs/decisions/fast-019.admin-database-browser-tests.md`).

## Files involved

- `frontend/integration_test/adminDatabase.ts` — new, the Database page object (Source).
- `frontend/integration_test/testDbTamper.ts` — new, out-of-process schema tampering and reads on the test DB (Source).
- `frontend/integration_test/fixtures.ts` — extended with two drift-report API helpers (Source).
- `frontend/integration_test/05-admin-database.spec.ts` — new spec (Test).
- Read-only, reused: `testDb.ts` (the test DB location and its guard — the tamper module's only path source), `liveLlm.ts` and `fixtures.ts` as frozen in the `## Skeleton` sections of `fast/017.admin-users-browser-tests` and `fast/018.admin-llm-servers-browser-tests` status files (`ADMIN`, `ensureAdmin`, `adminApiSession`, `uniqueUsername`, `TEST_UI_ORIGIN`, `registerServerViaApi`, `deleteServerViaApi`, `setEnabledModelsViaApi`, `designateEmbeddingViaApi`, `clearAnyEmbeddingViaApi`, `LIVE_LLM_BASE_URL`, `UNREACHABLE_BASE_URL`, `TEST_EMBEDDING_MODEL`, `requireLoadedEmbeddingModel`). Reuse, never redefine.
- App under test (not touched): `frontend/src/admin/DatabasePage.tsx`, `databasePageState.ts`; backend `/api/admin/database`.

## The page as built (ground truth from the harvest)

- Route `/admin/database`; heading "Database". Page buttons "Export", "Import", "Rebuild index" (disabled only while a rebuild runs). No `data-testid`s anywhere.
- The Loader replaces the table on first load only. Create / Sync reloads keep the page ready and swap rows in place (the row trigger is disabled while applying) — wait on data, never the Loader (folder convention).
- Table headers "Table", "Status", "Columns", "Indexes", then an unlabeled action column. A row is found by its first cell (the table name).
- Status badge DOM text is "In sync" / "Drifted" / "Missing", upper-cased by CSS: read **`textContent`**, not `innerText` (which applies the transform).
- Columns cell: parts joined by "; " — "Missing: a, b", "Extra: c", "Changed: name (expected TEXT NOT NULL, actual INTEGER NULL)"; "—" when none. Indexes cell in the same style ("(a, b)", "unique (c)").
- Row actions: an icon button labelled `Actions for <table>` opening a menu (rendered in a portal) with one item — "Create" on a missing row, "Sync" on a drifted row. An in-sync row has **no** trigger.
- Create: no confirm; POST, then the report reloads. Failure → an untitled red Alert (the drift-error slot), report not reloaded.
- Sync: lossy iff the row has extra columns → a confirm dialog titled `Sync <table>?`, body "Syncing <t> drops the column <c> and the data in it; the data in every other column is preserved." (plural form "drops the columns c1, c2 and the data in them; …"), buttons "Cancel" / "Sync" (scope the click to the dialog — the row menu also says "Sync"). Cancel sends nothing. A non-lossy Sync applies directly.
- Sync failure: `schema_apply_failed` (500, message null) → untitled red Alert above the table with the client's generic fallback text; the report is not reloaded. The DoD asserts that a failure is shown, not its wording.
- Rebuild: confirm "Rebuild the search index?" with buttons "Cancel" / "Rebuild"; while running, the confirm's Rebuild button loads and Cancel is disabled; the dialog closes when the request answers. Success → dimmed text "Index rebuild complete."; failure → the rebuild's own untitled red Alert (no designation → "No embedding model is designated."; `llm_unreachable` → "The LLM server could not produce embeddings.").

## Backend facts

- `/api/admin/database` (admin only): `GET /tables` → `{tables: [...]}` rows `{table_name, status: in_sync|missing|drifted, missing_columns, extra_columns, changed_columns: [{name, expected, actual}], missing_indexes, extra_indexes}` in registry order: users, auth_sessions, llm_servers, models, characters, setups, sessions, messages, memos, translations. `POST /tables/{t}/create` → 200 row; `POST /tables/{t}/sync` → 200 row (no body; the lossy confirm is client-side only); 500 `schema_apply_failed`. `POST /rebuild` → 200 `{tables_rebuilt: [...]}`; 409 `no_embedding_model` (also on an empty DB); 502 `llm_unreachable`.
- Drift compares column set, declared type (SQLite dialect, upper-cased), NOT NULL, and explicit `CREATE INDEX`es keyed on (columns, unique). Defaults, PK, UNIQUE constraints and FKs are not compared; implicit indexes are not counted. Missing = table absent. No caching — every report re-reads `PRAGMA`.
- Sync's post-copy type probe refuses a value that will not cast when a column changes to an INTEGER / REAL / NUMERIC / DECIMAL / BOOLEAN declaration; the whole rebuild rolls back and no `_alembic_tmp_*` table remains.
- Rebuild with zero memos and sessions makes no LLM call but still needs a designation with a measured dimension (the designation itself makes one embedding call to the loaded model).

## Tampering the test DB from outside (DEC-F019-2, -3)

- Only `frontend/integration_test/.test_db/test.sqlite`, via `testDb.ts`'s location and guard. Never `backend/data/`, the repo `data/`, or any path a caller supplies.
- `node:sqlite` (`DatabaseSync`) is available on the project's Node 22 and typed by the installed `@types/node`; it prints an ExperimentalWarning — acceptable. If the typecheck cannot see its types, that is an escape-valve hand-back, not a reason to add a dependency.
- The app's connections run `foreign_keys=ON` and WAL; an external connection has foreign keys off by default. Open one short-lived connection per call with a busy timeout, close it before returning.
- The tamper connection does not load `sqlite-vec`. The test DB may hold `vec0` tables (the rebuild creates them), so use only DDL that does not re-validate the whole schema — `DROP TABLE`, `CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX`, `INSERT … SELECT`, `UPDATE`. Never `ALTER TABLE … RENAME`.
- Snowflake ids exceed 2^53: read every value as text (or bigint converted to text), never as a JS number.
- Identifiers the helpers accept are plain `[A-Za-z_][A-Za-z0-9_]*`; anything else throws.
- Scenario tables (DEC-F019-3): `translations` (leaf, nothing references it, no FTS triggers, empty on a fresh instance) for missing; `models` (leaf) for the drifted cases. Their declared DDL, for reference:
  - `CREATE TABLE translations (id INTEGER NOT NULL, user_id INTEGER NOT NULL, message_id INTEGER NOT NULL, target_language TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (id), CONSTRAINT uq_translations_message_id_target_language UNIQUE (message_id, target_language), FOREIGN KEY(user_id) REFERENCES users (id), FOREIGN KEY(message_id) REFERENCES messages (id))`
  - `CREATE TABLE models (id INTEGER NOT NULL, server_id INTEGER NOT NULL, model_name TEXT NOT NULL, is_enabled BOOLEAN DEFAULT 0 NOT NULL, is_embedding_designated BOOLEAN DEFAULT 0 NOT NULL, embedding_dim INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (id), CONSTRAINT uq_models_server_id_model_name UNIQUE (server_id, model_name), FOREIGN KEY(server_id) REFERENCES llm_servers (id) ON DELETE CASCADE)`
- A `models` row for the data checks comes from the app API: register a server at `UNREACHABLE_BASE_URL` and enable a uniquely named model with `setEnabledModelsViaApi` — no LLM call.

## Restore rule (DEC-F019-4)

Every tampering test restores in a `finally`, pass or fail: undo any un-castable value it wrote, then `restoreSchemaViaApi`, then delete its servers. The report opens only after the tamper — it loads once on page open.

## Live rebuild (DEC-F019-6)

`requireLoadedEmbeddingModel` first, then register the live server (`LIVE_LLM_BASE_URL`) and designate `TEST_EMBEDDING_MODEL` through the API, rebuild through the UI, delete the server. fast/018 is **blocked** on a pending user decision about DEC-F018-5: on india.loc the refused-designation call in spec 04 evicts the embedding model, so in a full-suite run this test may skip. It inherits whatever that decision becomes.
