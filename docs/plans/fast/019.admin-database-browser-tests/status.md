# Fast feature 019 — admin-database-browser-tests

| Status | Verifier | Date |
|--------|----------|------|
| done    | PASS     | 2026-12-03 |

## Files Changed

- `frontend/integration_test/testDbTamper.ts` — filled: `node:sqlite` tampering (drop / add column / add index / rename-free retype / update) and shape / row reads on the test DB only
- `frontend/integration_test/fixtures.ts` — filled `driftReportViaApi` and `restoreSchemaViaApi` (plus private wire-mapping helpers)
- `frontend/integration_test/adminDatabase.ts` — filled the Database page object (open, rows, row menu, Create, Sync with its confirm, rebuild control, Rebuild)

## Skeleton

### Frozen interface (2026-12-03)

Every function below is new; every body throws `new Error("not implemented")` — the `testDbTamper.ts` functions are synchronous and throw, everything else is async and rejects with it. Stub bodies `void` their parameters only to satisfy `noUnusedParameters`. Playwright types from `@playwright/test`; imports use the `.ts` extension. The fast/017 and fast/018 helpers (`ADMIN`, `ensureAdmin`, `adminApiSession`, `uniqueUsername`, `TEST_UI_ORIGIN`, `registerServerViaApi`, `deleteServerViaApi`, `setEnabledModelsViaApi`, `designateEmbeddingViaApi`, `clearAnyEmbeddingViaApi`, `LIVE_LLM_BASE_URL`, `UNREACHABLE_BASE_URL`, `TEST_EMBEDDING_MODEL`, `requireLoadedEmbeddingModel`, …) are reused as frozen there, not duplicated. The stubs carry no imports beyond `Page`; the coder adds `node:sqlite`, `testDb.ts` (`testDbPath`, `assertTestDb`) and `fixtures.ts` imports as the bodies need them. `node:sqlite` (`DatabaseSync`, `timeout`, `readBigInts`) was checked to typecheck under `tsconfig.integration.json` with the installed `@types/node`.

`frontend/integration_test/testDbTamper.ts` — new file (no imports; no path parameter anywhere — opens `testDbPath` after `assertTestDb()`, one short-lived connection per call, identifiers `[A-Za-z_][A-Za-z0-9_]*` or throw):
- `export interface TestDbColumn { name: string; type: string; notNull: boolean }` — new (`type` is the declared type as SQLite reports it)
- `export type TestDbValue = string | number | null` — new
- `dropTestDbTable(table: string): void` — new
- `addTestDbColumn(table: string, column: string, declaredType: string): void` — new (nullable, no default)
- `addTestDbIndex(table: string, indexName: string, columns: readonly string[]): void` — new (non-unique)
- `retypeTestDbColumn(table: string, column: string, declaredType: string): void` — new (no rename: scratch copy, drop, re-create under its own name, copy back)
- `updateTestDbRows(table: string, set: Readonly<Record<string, TestDbValue>>, where: Readonly<Record<string, TestDbValue>>): number` — new (returns rows changed; empty `where` matches all; empty `set` throws)
- `readTestDbColumns(table: string): TestDbColumn[]` — new (declaration order; `[]` when the table is absent)
- `readTestDbIndexes(table: string): string[]` — new (explicit indexes only, sorted)
- `readTestDbTableNames(): string[]` — new (ordinary tables, sorted)
- `readTestDbRows(table: string): Array<Record<string, string | null>>` — new (rowid order; values as text, never JS numbers)

`frontend/integration_test/fixtures.ts` — additions (every existing export unchanged; no import changes):
- `export type DriftStatus = "in_sync" | "missing" | "drifted"` — new
- `export interface DriftIndex { columns: string[]; unique: boolean }` — new
- `export interface DriftReportRow { tableName: string; status: DriftStatus; missingColumns: string[]; extraColumns: string[]; changedColumns: string[]; missingIndexes: DriftIndex[]; extraIndexes: DriftIndex[] }` — new (`changedColumns` = `changed_columns[].name`)
- `driftReportViaApi(admin: APIRequestContext): Promise<DriftReportRow[]>` — new (report order; throws on non-success)
- `restoreSchemaViaApi(admin: APIRequestContext): Promise<void>` — new (Syncs every not-in-sync table one at a time; throws when any Sync fails)

`frontend/integration_test/adminDatabase.ts` — new file (imports only `type Page` from `@playwright/test`):
- `export interface DriftRow { table: string; status: string; columns: string; indexes: string }` — new (raw cell texts; `status` via `textContent`)
- `export interface SyncConfirm { title: string; body: string }` — new
- `export type RemediationOutcome = { outcome: "applied" } | { outcome: "failed"; alertText: string } | { outcome: "cancelled" }` — new
- `export type SyncOutcome = RemediationOutcome & { confirm: SyncConfirm | null }` — new
- `export type SyncConfirmAnswer = "confirm" | "cancel"` — new
- `export type RebuildOutcome = { outcome: "completed"; completionText: string } | { outcome: "failed"; alertText: string }` — new
- `export interface RebuildControl { visible: boolean; enabled: boolean }` — new
- `openDatabasePage(page: Page): Promise<void>` — new
- `openDatabasePageAsAdmin(page: Page): Promise<void>` — new
- `readDriftRows(page: Page): Promise<DriftRow[]>` — new (page order)
- `readDriftRow(page: Page, table: string): Promise<DriftRow | null>` — new
- `driftRowActionLabels(page: Page, table: string): Promise<string[] | null>` — new (`null` = no action trigger; menu closed again)
- `createTableViaUi(page: Page, table: string): Promise<Exclude<RemediationOutcome, { outcome: "cancelled" }>>` — new
- `syncTableViaUi(page: Page, table: string, answer: SyncConfirmAnswer): Promise<SyncOutcome>` — new
- `readRebuildControl(page: Page): Promise<RebuildControl>` — new
- `rebuildIndexViaUi(page: Page): Promise<RebuildOutcome>` — new (60 s wait, DEC-F019-6)

- Caller-compile edits (out of Source-files scope): None.
- Gate: `npm run typecheck` (from `frontend/`) passes with the stubs.

## Tests

### Tests (2026-12-03)
- `frontend/integration_test/05-admin-database.spec.ts` — covers DoD-1 .. DoD-13 — 9 Playwright tests, DoD ids in each title: report with `translations` dropped and an extra `models` column lists the ten tables, Missing / Drifted / In sync, "Extra:" names the column, in-sync cells "—" (DoD-1, DoD-2); row actions Create / Sync / none (DoD-3); Create restores `translations` with identical column shapes, no dialog, In sync with no trigger also after reopening (DoD-4, DoD-5); Sync of an extra index applies with no confirm, index gone, In sync after reopening (DoD-6); lossy Sync confirm "Sync models?" naming the column, Cancel leaves column, rows and Drifted row (DoD-7, DoD-8); confirmed lossy Sync drops the column and keeps every declared value (DoD-9); un-castable `embedding_dim` Sync fails with no confirm, `models` columns / indexes / rows identical, no `_alembic_tmp_*`, non-empty alert, row Drifted (DoD-10, DoD-11); live rebuild completes with "Index rebuild complete." (DoD-12); no designation → control visible + enabled, failed with "No embedding model is designated.", no completion line (DoD-13). Every tampering test restores in a `finally` (undo value → `restoreSchemaViaApi` → delete own servers, each step running even if the prior threw); API sessions disposed by fixture. DoD-12 opens the page (a 019 helper) before `requireLoadedEmbeddingModel` so it stays red against the stubs off the LAN (DoD-20); it is the only test calling a `require…` helper.
- Coverage: DoD-1 ✓, DoD-2 ✓, DoD-3 ✓, DoD-4 ✓, DoD-5 ✓, DoD-6 ✓, DoD-7 ✓, DoD-8 ✓, DoD-9 ✓, DoD-10 ✓, DoD-11 ✓, DoD-12 ✓, DoD-13 ✓, DoD-14 .. DoD-20 [manual/live, no test]

## Notes & Issues

- `context.md` says an external connection has foreign keys off by default; `node:sqlite`'s `DatabaseSync` enforces them by default. The tamper module opens with `enableForeignKeyConstraints: false` explicitly.
- `testDbTamper.ts` was exercised against a scratch DB copy (with a `vec0` and an FTS5 table; no `sqlite-vec` loaded on the tamper side): drop, add column, add index, retype (rows, indexes and constraints kept; `integrity_check` ok), update, and every read. Not run against the real test DB or the app.
