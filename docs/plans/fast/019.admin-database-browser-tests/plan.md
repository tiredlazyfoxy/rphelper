# Fast feature 019 — admin-database-browser-tests — plan

## Goal

Browser-level coverage of the admin Database page — the drift report (US-017),
per-row remediation (US-018) and the vector-index rebuild (US-019) — built as a
test-support layer the skeleton stubs and the coder fills (a page object, an
out-of-process test-DB tampering module, two drift API helpers) plus one spec
written from the ACs (DEC-F017-1). No app code changes.

## Source files

```
frontend/integration_test/adminDatabase.ts   — new: the Database page object (open, read rows / row menu, Create, Sync with its confirm, the rebuild control and Rebuild)
frontend/integration_test/testDbTamper.ts    — new: schema tampering and shape / row reads on the test DB file only (DEC-F019-2)
frontend/integration_test/fixtures.ts        — extended: the drift report through the API, and the schema restore through the app's own Sync
```

## Test files

```
frontend/integration_test/05-admin-database.spec.ts   — new: the spec, one or more tests per DoD [test] item
```

## Interface intent

Placement is DEC-F019-1. Helpers act and read and never assert an expected
outcome (DEC-F017-6). Existing exports of `fixtures.ts`, `liveLlm.ts` and
`testDb.ts` are reused as frozen by fast/017 and fast/018 and stay unchanged.

### `testDbTamper.ts` — the test DB from outside the app (new)

Every function opens the suite's test DB at the location `testDb.ts` defines —
never a caller-supplied path — re-checks it with the test-DB guard, does its work
on one short-lived connection, and closes it (DEC-F019-2). Identifier arguments
that are not plain SQL identifiers are refused with a throw.

- **Column shape type** — one column's name, its declared type as SQLite reports it, and whether it is NOT NULL.
- **`dropTestDbTable`** — given a table name, drops that table.
- **`addTestDbColumn`** — given a table, a column name and a declared type, adds that nullable column to the table.
- **`addTestDbIndex`** — given a table, an index name and column names, creates that explicit (non-unique) index.
- **`retypeTestDbColumn`** — given a table, a column and a declared type, re-declares that one column with the given type, keeping every other column's declaration, the table's constraints and every row as they were (no rename-based rebuild, DEC-F019-2).
- **`updateTestDbRows`** — given a table, a set of column → value assignments and a set of column → value equality conditions, updates the matching rows and returns how many changed. Values are text, number or null.
- **`readTestDbColumns`** — given a table, returns its columns' shapes in declaration order; an empty list when the table does not exist.
- **`readTestDbIndexes`** — given a table, returns the names of its explicit indexes (not the implicit ones SQLite makes for PRIMARY KEY / UNIQUE), sorted.
- **`readTestDbTableNames`** — returns the names of every ordinary table in the test DB, sorted.
- **`readTestDbRows`** — given a table, returns every row in storage (rowid) order as a record of column name → the value's text form, or null (DEC-F019-5).

### `fixtures.ts` — additions (the app's drift API)

- **Drift report row type** — table name, status (`in_sync` | `missing` | `drifted`), missing and extra column names, changed column names, and the missing and extra indexes as reported. Wire fields mapped to the suite's own names.
- **`driftReportViaApi`** — given an admin API session, returns the drift report's rows in report order. Throws on any non-success answer.
- **`restoreSchemaViaApi`** — given an admin API session, Syncs through the app every table the report lists as not in sync, one at a time, so the whole report reads in sync afterwards. Throws when any Sync fails (DEC-F019-4).

### `adminDatabase.ts` — the Database page object (new)

- **Drift row type** — the observed texts of one report row: table, status (the badge's DOM text), columns cell, indexes cell.
- **Sync confirm type** — the confirm dialog's title and body texts.
- **Remediation outcome type** — applied; failed, with the failure alert's text; or cancelled (DEC-F019-5).
- **Sync outcome type** — the remediation outcome plus the confirm dialog that was shown (title and body), or none when Sync applied without one.
- **Rebuild outcome type** — completed, with the completion line's text; or failed, with the rebuild failure alert's text.
- **Rebuild control type** — whether the "Rebuild index" button is visible, and whether it is enabled.
- **`openDatabasePage`** — given a page signed in as an admin, navigates to the Database page and waits until the drift report has loaded. Throws if it lands anywhere else.
- **`openDatabasePageAsAdmin`** — ensures `ADMIN`, signs the page's browser context in as `ADMIN` through the context's own request, then `openDatabasePage`.
- **`readDriftRows`** — returns every report row's observed texts in page order.
- **`readDriftRow`** — given a table name, returns that row's observed texts, or `null` when no row has that name.
- **`driftRowActionLabels`** — given a table name, returns `null` when the row has no action trigger; otherwise opens its menu, returns the item labels in order, and closes the menu.
- **`createTableViaUi`** — given a table name, chooses "Create" from its row menu, then waits for either outcome and reports it: applied (the action answered, the report was re-read and the row reflects it) or failed (the drift-error alert is visible), with the alert's text.
- **`syncTableViaUi`** — given a table name and the answer to give a confirm dialog (confirm or cancel), chooses "Sync" from its row menu, then: if a confirm dialog appears, records its title and body and presses "Sync" or "Cancel" inside the dialog; reports cancelled (dialog closed, nothing sent), applied (as for Create) or failed (the drift-error alert is visible, with its text), together with the dialog it saw or none.
- **`readRebuildControl`** — returns the "Rebuild index" button's visibility and enabled state.
- **`rebuildIndexViaUi`** — presses "Rebuild index", presses "Rebuild" in the confirm dialog, waits until the request has answered and the dialog has closed, and reports completed (with the completion line's text) or failed (with the rebuild alert's text). Waits up to 60 seconds for the answer (DEC-F019-6).

## Definition of done

Each `[test]` item is covered by at least one test in `05-admin-database.spec.ts`
that names the DoD id. Preconditions go through the API and the tamper module,
the action under test through the UI (DEC-F017-2); every test reaches a new
helper before any assertion (DEC-F017-4). The page is opened after the tamper
(the report loads once on open). Every tampering test restores the schema in a
`finally` and deletes its own servers (DEC-F019-4). Scenarios are DEC-F019-3's.
The item marked **live** starts with `requireLoadedEmbeddingModel` and skips when
it says so; every other item never touches the live server and never skips.

**The drift report**

- **DoD-1** `[test]` — With `translations` dropped and an undeclared column added to `models`, the opened Database page lists a row for each of the ten registry tables (`users`, `auth_sessions`, `llm_servers`, `models`, `characters`, `setups`, `sessions`, `messages`, `memos`, `translations`); `translations` reads "Missing", `models` reads "Drifted", and untouched tables (at least `users` and `characters`) read "In sync". (US-017.AC-1)
- **DoD-2** `[test]` — In that report the `models` row's Columns cell names the undeclared column under "Extra:", and the in-sync rows' Columns and Indexes cells read "—". (US-017.AC-1; `admin-surfaces.md` § Database page, what a row compares)

**Remediation**

- **DoD-3** `[test]` — Row actions follow the state: the missing row's menu offers exactly "Create", the drifted row's exactly "Sync", and an in-sync row has no action trigger. (`admin-surfaces.md` § Database page, Create and Sync by postcondition)
- **DoD-4** `[test]` — With `translations` dropped (its columns read beforehand), the administrator chooses Create: the outcome is applied with no confirm, and the test DB holds `translations` again with the same columns (names, declared types, NOT NULL) as before the drop. (US-018.AC-1)
- **DoD-5** `[test]` — After that Create the report shows `translations` as "In sync" with no action trigger, and after reloading the page it still does. (US-018.AC-2)
- **DoD-6** `[test]` — With an undeclared explicit index on `models`, the row reads "Drifted" and its Indexes cell reports an extra index on that index's column; the administrator chooses Sync: no confirm dialog is shown, the outcome is applied, the index is gone from the test DB, and the row reads "In sync" (also after a reload). (US-018.AC-1, US-018.AC-2)
- **DoD-7** `[test]` — With an undeclared column on `models`, choosing Sync shows a confirm dialog titled "Sync models?" whose body names that column. (US-018.AC-3)
- **DoD-8** `[test]` — The administrator cancels that dialog: the outcome is cancelled; the test DB still has the undeclared column and `models`' rows are unchanged; the page row still reads "Drifted" with the column under "Extra:". (US-018.AC-4)
- **DoD-9** `[test]` — With a `models` row created through the API (offline server, enabled model) and an undeclared column added, the administrator confirms the Sync: the outcome is applied; the undeclared column is gone; `models` holds the same rows as before, with every value in every declared column (the columns read before the tamper) unchanged; the page row reads "In sync". (US-018.AC-5, US-018.AC-2)
- **DoD-10** `[test]` — With a `models` row created through the API, `models.embedding_dim` re-declared `TEXT` and that row's `embedding_dim` set to a non-numeric value, the page row reads "Drifted" and names `embedding_dim` under "Changed:"; the administrator chooses Sync (no confirm shown) and the outcome is failed. Afterwards `models`' columns, its explicit indexes and every row's values are identical to before the attempt, and no table whose name starts with `_alembic_tmp_` exists. (US-018.AC-6)
- **DoD-11** `[test]` — In that same failure the page shows a failure alert with non-empty text, and the `models` row still reads "Drifted". (US-018.AC-7)

**The rebuild**

- **DoD-12** `[test]` **live** — With the live server registered and the embedding model designated through the API, the administrator presses "Rebuild index" and confirms: the outcome is completed and the page shows "Index rebuild complete.". (US-019.AC-1)
- **DoD-13** `[test]` — With no embedding designation anywhere (cleared through the API first), "Rebuild index" is visible and enabled; pressing it and confirming yields failed with the alert "No embedding model is designated.", and no completion line is shown. (`admin-surfaces.md` § Database page, Rebuild is always available; DEC-F002-4)

**Runs, isolation and scope**

- **DoD-14** `[manual/live]` — `npx playwright test integration_test/05-admin-database.spec.ts` (from `frontend/`) on a fresh test DB alone, and `npx playwright test` as a whole, pass; every test but DoD-12's runs whether or not the live server is reachable.
- **DoD-15** `[manual/live]` — After a run (including one with a failing test), `GET /api/admin/database/tables` reports every table `in_sync`, and the server list holds none of the spec's servers (DEC-F019-4, DEC-F018-7).
- **DoD-16** `[manual/live]` — On the dev LAN with the embedding model loaded, DoD-12's test executes (not skipped) and passes; only such a run counts DoD-12 as PASS (DEC-F018-9). With `LLAMA_SWITCH_URL=http://127.0.0.1:1` it skips with a reason naming that URL and every other test passes.
- **DoD-17** `[manual/live]` — No model is loaded by the run: llama-swap's `/running` lists no model after the DoD-16 LAN run that it did not list before it (DEC-F018-5).
- **DoD-18** `[manual/live]` — By inspection: `testDbTamper.ts` takes no path argument, opens only the test DB location from `testDb.ts` after the guard, and nothing in the change set names `backend/data`, the repo `data/` or a dev port.
- **DoD-19** `[manual/live]` — `npm run typecheck` passes; the change set touches only the Source and Test files above (nothing under `frontend/src/`, `backend/`, `package.json`, `package-lock.json`, `playwright.config.ts`, `ports.ts`, `testDb.ts`, `liveLlm.ts`, `adminUsers.ts`, `adminLlmServers.ts` or specs `01`–`04`); existing `fixtures.ts` exports behave as before.
- **DoD-20** `[manual/live]` — Red gate: against the skeleton's throwing stubs every test in the spec fails with the stubs' "not implemented" error, DoD-12's included, on and off the LAN (DEC-F017-4, DEC-F018-9).

## Out of scope

- Export and Import on the Database page (user decision), and the rebuild's `llm_unreachable` failure.
- Any app code (`frontend/src/`, `backend/`), the Playwright config, `ports.ts`, `testDb.ts`, `liveLlm.ts`, specs `01`–`04`, `package.json` (no new dependency).
- The derived tables (`memo_vec`, `session_vec`, `memo_fts`, `message_fts`) — not in the drift report; the rebuild's effect on search; `/api/health`'s schema roll-up.
- Drift on any table other than `translations` and `models`; the plural confirm wording; a Create failure.
- `frontend/integration_test/AGENTS.md` (glossary and conventions for the new files) — finalization's.
