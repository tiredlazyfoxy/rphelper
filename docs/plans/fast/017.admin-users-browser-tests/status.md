# Fast feature 017 — admin-users-browser-tests

| Status  | Verifier | Date |
|---------|----------|------|
| done    | PASS     | 2026-12-03 |

## Files Changed

- `frontend/integration_test/fixtures.ts` — filled the new helpers: unique usernames, API sessions and setup calls, `canSignIn` / `currentIdentity` probes, signed-in second contexts, entry detection / `gotoAdmin`, app user menu
- `frontend/integration_test/adminUsers.ts` — filled the Users-page object: open (as admin), row / header / page-text reads, row menu labels, create / disable / re-enable / set password / change role through the UI, cancel

## Skeleton

### Frozen interface (2026-12-03)

Every function below is new; every body throws `new Error("not implemented")` (async ones reject with it; `uniqueUsername` throws synchronously). Playwright types come from `@playwright/test`; `APIRequest` is the type of the `playwright.request` fixture. Import paths use the `.ts` extension (`./fixtures.ts`, `./adminUsers.ts`), as the existing specs do.

`frontend/integration_test/fixtures.ts` — additions (existing exports `ADMIN`, `isConfigured`, `ensureAdmin`, `submitLogin`, `expectSignedInWorkspace` unchanged; the import line now also pulls `APIRequest`, `Browser`, `BrowserContext` types and `TEST_UI_PORT` from `./ports.ts`):
- `export const TEST_UI_ORIGIN = \`http://localhost:${TEST_UI_PORT}\`` — new (the `baseURL` for every request/browser context a helper builds; equals the Playwright config's `baseURL`)
- `export type Role = "roleplayer" | "admin"` — new
- `export interface Identity { username: string; role: Role }` — new
- `export interface CreatedUser { id: string; username: string; role: Role }` — new
- `export type Entry = "admin" | "login" | "app"` — new
- `uniqueUsername(prefix: string): string` — new
- `newApiSession(factory: APIRequest, username: string, password: string): Promise<APIRequestContext>` — new
- `adminApiSession(factory: APIRequest): Promise<APIRequestContext>` — new
- `createUserViaApi(admin: APIRequestContext, user: { username: string; password: string; role: Role }): Promise<CreatedUser>` — new
- `disableUserViaApi(admin: APIRequestContext, userId: string): Promise<void>` — new
- `createCharacterViaApi(session: APIRequestContext, name: string): Promise<string>` — new (returns the character id)
- `canSignIn(factory: APIRequest, username: string, password: string): Promise<boolean>` — new
- `currentIdentity(request: APIRequestContext): Promise<Identity | null>` — new
- `newSignedInContext(browser: Browser, username: string, password: string): Promise<BrowserContext>` — new (context created with `baseURL: TEST_UI_ORIGIN`)
- `currentEntry(page: Page): Promise<Entry>` — new
- `gotoAdmin(page: Page): Promise<Entry>` — new
- `openUserMenu(page: Page): Promise<string[]>` — new
- `chooseUserMenuItem(page: Page, label: string): Promise<void>` — new

`frontend/integration_test/adminUsers.ts` — new file (imports `Page` from `@playwright/test`, `Role` from `./fixtures.ts`):
- `export interface UserRow { username: string; role: string; lastLogin: string; active: string }` — new (raw observed cell texts)
- `export type ChangeRoleOutcome = { outcome: "applied" } | { outcome: "refused"; alertText: string }` — new
- `openUsersPage(page: Page): Promise<void>` — new
- `openUsersPageAsAdmin(page: Page): Promise<void>` — new
- `readUserRow(page: Page, username: string): Promise<UserRow | null>` — new
- `readUsersTableHeaders(page: Page): Promise<string[]>` — new
- `usersPageText(page: Page): Promise<string>` — new
- `rowActionLabels(page: Page, username: string): Promise<string[]>` — new
- `createUserViaUi(page: Page, user: { username: string; password: string; role?: Role }): Promise<void>` — new
- `disableUserViaUi(page: Page, username: string): Promise<void>` — new
- `reenableUserViaUi(page: Page, username: string): Promise<void>` — new
- `setPasswordViaUi(page: Page, username: string, newPassword: string): Promise<void>` — new
- `changeRoleViaUi(page: Page, username: string, role: Role): Promise<ChangeRoleOutcome>` — new
- `cancelOpenModal(page: Page): Promise<void>` — new

- Caller-compile edits (out of Source-files scope): None.
- Gate: `npm run typecheck` (from `frontend/`) passes with the stubs.

## Tests

### Tests (2026-12-03)
- `frontend/integration_test/03-admin-users.spec.ts` — covers DoD-1 .. DoD-19 — 18 Playwright tests, one or more per DoD id (named in each test title): gate landings for signed-out / roleplayer / admin (DoD-1..3), user-menu "Admin area" presence/absence and navigation (DoD-4, DoD-5), create default + admin (DoD-6, DoD-7), disable ends a live session / refused login / Disable–Re-enable menu and re-enable (DoD-8..10), password reset old/new/pre-existing session (DoD-11..13), list rows incl. `ADMIN`, no character sentinel, exact headers (DoD-14, DoD-15), role change applied both ways / self-change refused / promotion and demotion reaching an existing session (DoD-16..19). Every test calls at least one new helper (DEC-F017-4); unique usernames; `ADMIN` only targeted by the refused self-change.
- Coverage: DoD-1 ✓, DoD-2 ✓, DoD-3 ✓, DoD-4 ✓, DoD-5 ✓, DoD-6 ✓, DoD-7 ✓, DoD-8 ✓, DoD-9 ✓, DoD-10 ✓, DoD-11 ✓, DoD-12 ✓, DoD-13 ✓, DoD-14 ✓, DoD-15 ✓, DoD-16 ✓, DoD-17 ✓, DoD-18 ✓, DoD-19 ✓, DoD-20 [manual/live, no test], DoD-21 [manual/live, no test], DoD-22 [manual/live, no test]

## Notes & Issues

- Action helpers in `adminUsers.ts` throw when the action's `POST` answers non-success (create / disable / re-enable / set password), since the modal would never close; `changeRoleViaUi` instead reports any non-success as `refused` once the in-modal alert shows.
- `selectRole` skips re-picking a role the Select already shows: Mantine's Select clears its value when the selected option is clicked again (`allowDeselect`).
