# Fast feature 019 — admin-database-browser-tests — outcome

## Product

## Architecture

## Decisions

- DEC-F019-1 — Placement: the page object in `adminDatabase.ts`, tampering in `testDbTamper.ts`, the drift API in `fixtures.ts`
- DEC-F019-2 — Drift is induced from outside the app, through `node:sqlite`, on the test DB only
- DEC-F019-3 — The scenarios: `translations` missing; `models` drifted by an extra column, an extra index, or an un-castable retype
- DEC-F019-4 — Every tampering test restores the schema in a `finally`, through the app's own Sync
- DEC-F019-5 — "Kept" and "exactly as it was" are read from the file; the action helpers report what happened
- DEC-F019-6 — The rebuild: one live completion test, one offline no-designation test; a 60-second wait
- DEC-F019-7 — Report tolerances: status by DOM text, cells by part, the ten tables by presence

## Observations

_appended by coder / fixer / reviser; each bullet tagged [product] | [architecture] | [decision]_

- [decision] `testDbTamper.ts` opens with `enableForeignKeyConstraints: false` (Node's `node:sqlite` enforces foreign keys by default, unlike the SQLite C default `context.md` assumed), so a tamper drop never cascades; it also refuses to open when the test DB file does not exist yet, rather than creating an empty one. Rejected: relying on the default (it is ON). Scope: folder frontend/integration_test
- [decision] The Database page object tells the page's untitled red alerts apart by their slot position after the header row (drift error = the alert right after the header row, rebuild failure = the last alert), because the page has no alert titles or test ids. This holds only while no Export / Import failure is shown in the same test. Rejected: matching on alert wording (DEC-F019-5). Scope: folder frontend/integration_test
