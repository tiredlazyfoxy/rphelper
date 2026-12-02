# Fast feature 017 — admin-users-browser-tests — plan

## Goal

Browser-level coverage of the admin Users page, the admin entry gate and the
app user menu's admin entry point, built as a reusable test-support layer
(helpers the skeleton stubs and the coder fills) plus one spec written from the
acceptance criteria (DEC-F017-1). No app code changes.

## Source files

```
frontend/integration_test/fixtures.ts      — extended: API setup, session probes, second-context sign-in, gate landing, app user menu
frontend/integration_test/adminUsers.ts    — new: the Users-page object (open, read rows, create / disable / re-enable / set password / change role)
```

## Test files

```
frontend/integration_test/03-admin-users.spec.ts   — new: the spec, one or more tests per DoD [test] item
```

## Interface intent

Placement is DEC-F017-5; helpers act and read, and never assert an expected
outcome (DEC-F017-6). All helpers resolve relative URLs against the suite's UI
origin (8293) only. Existing `fixtures.ts` exports are unchanged.

### `fixtures.ts` — additions

- **`uniqueUsername`** — given a short prefix, returns a username that no other call in this run returns (prefix plus a random/time suffix), valid as a login username.
- **`newApiSession`** — given Playwright's request factory, a username and a password, signs in through the login route and returns a standalone API request context carrying that session's cookie. Throws when the login is refused. The caller disposes it.
- **`adminApiSession`** — given Playwright's request factory, ensures the `ADMIN` account exists (via `ensureAdmin`) and returns `newApiSession` for it.
- **`createUserViaApi`** — given an admin API session and `{ username, password, role }`, creates the account and returns its id, username and role. Throws on any non-success answer.
- **`disableUserViaApi`** — given an admin API session and a user id, disables that account. Throws on failure.
- **`createCharacterViaApi`** — given a signed-in user's API session and a character name, creates a character owned by that user and returns its id. Throws on failure.
- **`canSignIn`** — given Playwright's request factory, a username and a password, reports whether the login route accepts the credentials (true) or refuses them (false). Leaves no session or context behind. Throws on an answer that is neither.
- **`currentIdentity`** — given any request context (a browser context's `request`, which shares its cookies, or an API session), returns `{ username, role }` when `GET /api/me` answers 200, `null` when it answers 401; throws on anything else (DEC-F017-7).
- **`newSignedInContext`** — given the browser, a username and a password, opens a new browser context whose cookie jar holds a fresh session for that user, with relative navigation resolving to the suite's UI origin. Returns the context (the caller opens pages and closes it). Throws when the login is refused.
- **`currentEntry`** — given a page that has navigated, waits until the document has settled into one of the three entries and returns which: `"admin"` (the admin shell, `data-entry="admin"`, is mounted), `"login"` (the login page heading is shown), or `"app"` (the app workspace's user menu trigger is shown). Throws if none settles within the timeout.
- **`gotoAdmin`** — given a page, navigates to `/admin` and returns `currentEntry` for where the gate left it.
- **`openUserMenu`** — given a page showing the app workspace, opens the user menu and returns the visible item labels in order; the menu is left open.
- **`chooseUserMenuItem`** — given a page and an item label, opens the user menu if it is closed and activates that item (for "Admin area", this performs the real cross-document navigation).

### `adminUsers.ts` — the Users-page object (new)

- **`openUsersPage`** — given a page whose context is signed in as an admin, navigates to the Users page and waits until its list has loaded. Throws if the page lands anywhere else.
- **`openUsersPageAsAdmin`** — given a page, ensures `ADMIN` exists, signs the page's browser context in as `ADMIN` (through the context's own request, so the cookie lands in its jar), then `openUsersPage`.
- **`readUserRow`** — given a page on the Users page and a username, returns that row's observed `{ username, role, lastLogin, active }` cell texts, or `null` when no row has that username.
- **`readUsersTableHeaders`** — returns the table's header cell texts in column order, the unlabeled actions column included as an empty string.
- **`usersPageText`** — returns the full visible text of the Users page's main content region (for absence checks).
- **`rowActionLabels`** — given a username, opens that row's actions menu, returns its item labels in order, and closes the menu again.
- **`createUserViaUi`** — given `{ username, password, role? }`, opens "Create user", fills username, password and the matching confirmation, selects the role when given (otherwise leaves the default), presses "Create", and waits until the modal has closed and the list has reloaded.
- **`disableUserViaUi`** — given a username, chooses "Disable" from that row's menu, confirms in the dialog, and waits until the dialog has closed and the list has reloaded.
- **`reenableUserViaUi`** — given a username, chooses "Re-enable" from that row's menu and waits until the list has reloaded.
- **`setPasswordViaUi`** — given a username and a new password, opens "Set Password" for that row, fills both fields with it, presses "Set password", and waits until the modal has closed and the list has reloaded.
- **`changeRoleViaUi`** — given a username and a target role, opens "Change Role" for that row, selects the role, presses "Change role", then waits for either outcome and reports it: applied (the modal closed and the list reloaded) or refused (the modal is still open and shows an in-modal alert), with the alert's visible text when refused. On refusal the modal is left open.
- **`cancelOpenModal`** — presses "Cancel" in whichever Users-page modal or dialog is open and waits until it has closed.

## Definition of done

Each `[test]` item is covered by at least one test in `03-admin-users.spec.ts` that names the DoD id. Preconditions may be set up through the API helpers; the action under test goes through the UI (DEC-F017-2). Every test uses fresh unique usernames and leaves `ADMIN` as it found it (DEC-F017-3).

**Admin gate and the entry point**

- **DoD-1** `[test]` — A signed-out visitor who navigates to `/admin` ends on the login page (`currentEntry` is `"login"`), and no admin shell is mounted. (`admin-surfaces.md` § The admin gate)
- **DoD-2** `[test]` — A signed-in roleplayer who navigates to `/admin` ends in the app workspace (`"app"`), and no admin shell is mounted. (`admin-surfaces.md` § The admin gate; US-093.AC-2's frontend posture)
- **DoD-3** `[test]` — A signed-in administrator who navigates to `/admin` ends in the admin shell (`"admin"`) on the Users page. (`admin-surfaces.md` § The admin gate)
- **DoD-4** `[test]` — An administrator in the app workspace opens the user menu and it offers "Admin area"; choosing it lands in the admin area on the Users page. (US-093.AC-1)
- **DoD-5** `[test]` — A roleplayer in the app workspace opens the user menu (it shows "Log out", proving it is open) and it offers no "Admin area" item. (US-093.AC-2)

**Create an account**

- **DoD-6** `[test]` — After the administrator creates a roleplayer through the Create user modal, that account is enabled: its row reads "Enabled" and its credentials sign in. (US-008.AC-1)
- **DoD-7** `[test]` — After creation the new account appears in the list with its username and the role chosen at creation — `roleplayer` for a default create, `admin` when admin was selected. (US-008.AC-2)

**Disable, and re-enable**

- **DoD-8** `[test]` — A roleplayer signed in in a second browser context holds a live session; after the administrator disables the account through the Users page, that session is ended: `currentIdentity` for that context is `null`, and reloading that user's page ends on the login page. The row reads "Disabled". (US-009.AC-1)
- **DoD-9** `[test]` — A disabled account's correct credentials are refused on the login page: "Could not sign in" is shown and the page stays on login; `canSignIn` is false. (US-009.AC-2, US-006.AC-1)
- **DoD-10** `[test]` — A disabled row's menu offers "Re-enable" (and an enabled row's offers "Disable"); after the administrator re-enables the account, its row reads "Enabled" and the user can sign in again through the login page into the workspace. (UC-007 alternate flow)

**Reset a password**

- **DoD-11** `[test]` — After the administrator sets a new password through the Set Password modal, the old password no longer signs in. (US-010.AC-1)
- **DoD-12** `[test]` — The new password signs in through the login page into the workspace. (US-010.AC-2)
- **DoD-13** `[test]` — A session the user opened before the reset is still live afterwards: `currentIdentity` for that context still returns the user, and reloading their page stays in the workspace. (US-010.AC-3)

**The account list**

- **DoD-14** `[test]` — With an enabled roleplayer and a disabled roleplayer set up through the API, the list shows each one's username with role `roleplayer` and "Enabled" / "Disabled" respectively, and shows the `ADMIN` account with role `admin` and "Enabled". (US-011.AC-1)
- **DoD-15** `[test]` — A roleplayer owns a character whose name is a unique sentinel (created through the API); the Users page's visible text contains no sentinel, and the table's headers are exactly "Username", "Role", "Last login", "Active" and the unlabeled actions column — no content-derived column. (US-011.AC-2)

**Change a role**

- **DoD-16** `[test]` — The administrator changes a roleplayer's role to admin through the Change Role modal: the change is applied, the row shows `admin`, and the account's own session reports role `admin`; changing it back to roleplayer is applied the same way and the row shows `roleplayer`. (US-140.AC-1)
- **DoD-17** `[test]` — The administrator targets their own row: the change is refused inside the modal with "The role was not changed" / "An administrator cannot change their own role.", the modal stays open; after cancelling, the `ADMIN` row still shows `admin` and `ADMIN`'s session still reports role `admin`. (US-140.AC-2)
- **DoD-18** `[test]` — A roleplayer signed in in a second context is sent to the app by the gate; after the administrator promotes them through the Users page, the same context — without signing in again — reaches the admin shell at `/admin`, and its user menu (after a reload of the workspace) offers "Admin area". (US-140.AC-3)
- **DoD-19** `[test]` — A second administrator (created as admin through the API) signed in in a second context reaches the admin shell; after the administrator demotes them through the Users page, the same context — without signing in again — is sent to the app at `/admin`. (US-140.AC-3)

**Run and scope**

- **DoD-20** `[manual/live]` — `npx playwright test` (whole suite, from `frontend/`) passes, and `npx playwright test integration_test/03-admin-users.spec.ts` alone on a fresh test DB passes too — the spec assumes no earlier spec.
- **DoD-21** `[manual/live]` — `npm run typecheck` passes; the change set touches only the Source and Test files above (nothing under `frontend/src/`, `backend/`, the Playwright config or the existing specs), and the existing `fixtures.ts` exports behave as before.
- **DoD-22** `[manual/live]` — Red gate: against the skeleton's throwing stubs every test in the spec fails with the stubs' "not implemented" error (DEC-F017-4).

## Out of scope

- Any change to app code (`frontend/src/`, `backend/`), the Playwright config, `ports.ts`, `testDb.ts`, or specs `01` / `02`. A real app bug the spec exposes is a verifier Fault for the user.
- The LLM Servers and Database pages (their own fast features), and anything needing the live LLM server.
- Create-user form validation, `username_taken`, the Last login column's values, and the admin nav / "Back to app" link beyond what DoD-3 / DoD-4 touch.
- Other user-menu items: Settings, Export my data, Import…, Log out (beyond seeing it to prove the menu is open).
- Updating `frontend/integration_test/AGENTS.md`'s fenced glossary for the new files.
