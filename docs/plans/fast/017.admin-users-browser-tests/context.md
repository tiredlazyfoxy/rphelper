# Fast feature 017 — admin-users-browser-tests — context

**Stage:** — (no roadmap entry) · **Track:** fast · **Decisions:** `docs/decisions/fast-017.admin-users-browser-tests.md` (DEC-F017-1 .. -7)

## What this feature is

Playwright browser coverage for the admin area's **Users page**, plus the admin
entry gate and the app user menu's admin entry point. It is the first of three
admin fast features (one per admin page; LLM Servers and Database follow). The
behaviour under test already exists and is delivered; this feature adds **no
product behaviour and no app code**.

Requirements exercised (cite, never restate — `docs/product/`):

- FEAT-020: US-093.AC-1, US-093.AC-2 (admin entry point in the user menu)
- FEAT-003: US-008.AC-1, AC-2 · US-009.AC-1, AC-2 · UC-007 alternate flow (re-enable) · US-010.AC-1, AC-2, AC-3 · US-011.AC-1, AC-2 · US-140.AC-1, AC-2, AC-3
- FEAT-002: US-006.AC-1 (a disabled account's login is rejected — the same observation as US-009.AC-2)

Architecture realized by what is under test (read, not changed):

- `docs/architecture/admin-surfaces.md` § "How ACT-001 gets here", § "The admin gate — RPHelper deviates" (the three deny/allow outcomes), § "Users page — FEAT-003"
- `docs/architecture/deployment.md` § "Browser-test stack — a fourth, separate pair" (own ports, own test DB, never a server it did not start)

## Pipeline adaptation — why the helpers are the "source" (DEC-F017-1)

The admin UI is already built, so a spec written directly against the app would
pass at the red gate. Instead:

- **Coder's scope** = a test-support layer: new helpers in `frontend/integration_test/fixtures.ts` (API setup, session probes, the gate landing, the user menu) and a new Users-page object `frontend/integration_test/adminUsers.ts`. The skeleton stubs every new helper to throw "not implemented"; the coder fills them.
- **Test-coder's scope** = `frontend/integration_test/03-admin-users.spec.ts`, written from the ACs against the frozen helper signatures. Every test goes through at least one new helper, so the whole spec is red against the stubs (DEC-F017-4).
- **No app code changes.** Nothing under `frontend/src/` or `backend/` is touched. A spec that exposes a real app bug is a verifier Fault reported to the user, not something the coder works around.

## Suite rules that bind this feature (`frontend/integration_test/AGENTS.md` § Conventions)

- Test DB only (`integration_test/.test_db/test.sqlite`, wiped once per run); ports 8284 (API) / 8293 (UI) from `ports.ts`; never the dev pair 8184 / 8193; never a server the Playwright config did not start.
- `workers: 1`, files run in order, **one DB shared by every spec in a run**. A spec must not assume another spec ran first: it gets its state from fixtures (`ensureAdmin` bootstraps the admin when the DB is fresh). `03-admin-users.spec.ts` must pass both alone and after `01`/`02`.
- Run from `frontend/`: `npx playwright test` (whole suite) or `npx playwright test integration_test/03-admin-users.spec.ts`. Typecheck gate: `npm run typecheck` (includes `tsconfig.integration.json`). TypeScript only.

## Isolation inside the shared DB (DEC-F017-3)

- Every account a test creates has a **unique username** for the run (`uniqueUsername`).
- The shared `ADMIN` account (`fixtures.ts`) is **never** disabled, given a new password, or re-roled successfully. The only role action aimed at it is the self-change refusal (US-140.AC-2), which by construction changes nothing.
- A second browser context opened for "the other user" is closed by the test that opened it.

## How preconditions and actions are split (DEC-F017-2, DEC-F017-7)

- **Preconditions through the API** (fast, stable): ensure the admin, create a roleplayer or second admin, disable an account, create a character for a roleplayer, sign a context in.
- **The action under test through the UI**: create / disable / re-enable / set password / change role on the Users page; the user menu; sign-in on the login page where the AC is about login.
- **"Session is live"** is observed as `GET /api/me` answering 200 through that context's cookies; 401 means ended. A UI reload of the other user's page is the complementary observation (an ended session lands on the login page).

## Existing `fixtures.ts` exports (keep, do not change their behaviour)

`ADMIN` ({ username "admin", password "admin-test-password" }), `isConfigured(request)`, `ensureAdmin(request)` (bootstraps via the API when the DB is unconfigured), `submitLogin(page, username, password)`, `expectSignedInWorkspace(page, username)`.

## Backend surface the setup helpers call (as built; FEAT-003 / FEAT-002 routes)

| Call | Answer |
|---|---|
| `POST /api/auth/login` `{username, password}` | 200, sets the HttpOnly `rphelper_session` cookie. Wrong password, unknown user and disabled user all answer 400 `invalid_credentials` |
| `GET /api/me` | 200 `{id, username, role}`; no / revoked session → 401 `not_authenticated` |
| `GET /api/admin/users` | 200 `{users: [{id, username, role, is_enabled, last_login_at}]}` |
| `POST /api/admin/users` `{username, password, role}` | 201 with the user; 409 `username_taken` |
| `POST /api/admin/users/{id}/disable` · `/enable` | disable revokes all that user's sessions |
| `POST /api/admin/users/{id}/password` `{password}` | does not revoke sessions |
| `POST /api/admin/users/{id}/role` `{role}` | 409 `self_role_change_refused` on own account |
| `POST /api/characters` `{name}` | 201 (any signed-in user) |

Admin routes answer 401 signed-out and 403 `insufficient_role` for a roleplayer. Roles are `"roleplayer"` / `"admin"`; the role is read live on every request. Ids are strings on the wire.

## The UI as built — vocabulary for helpers and expectations

**Admin gate** (`/admin`, slash-less → 302 to `/admin/`). The admin document awaits `GET /api/me` before mounting:

- signed out → navigates to the login entry (`/login` → `/login/`); login page heading **"Welcome back"**;
- signed in, role roleplayer → navigates to `/` (the app workspace); no admin DOM is ever mounted;
- signed in, role admin → the admin shell mounts, carrying `data-entry="admin"`.

**Admin shell:** header title "Admin", a plain link "Back to app" (`href="/"`), nav links "Users" (`/admin/`), "LLM Servers", "Database".

**Users page** (`/admin/`): heading "Users" (h2), button "Create user", a table with headers **"Username", "Role", "Last login", "Active"** and an unlabeled fifth (actions) column. A row is identified by its username cell. Role cell: a badge reading **`admin`** or **`roleplayer`** (lowercase in the DOM). Last login: a locale date-time, or an em dash "—" when never logged in. Active cell: **"Enabled"** / **"Disabled"**. Per-row overflow button with aria-label **`Actions for <username>`**; menu items "Set Password", "Change Role", and "Disable" (enabled row) or "Re-enable" (disabled row). No success notifications; the list reloads after every action.

- **Create user** modal (title "Create user"): fields "Username", "Password", "Confirm password", Select "Role" (options `roleplayer`, `admin`; default `roleplayer`); buttons "Cancel", "Create" (disabled until valid).
- **Disable:** a confirm dialog titled `Disable <username>?` with "Cancel" / "Disable" (scope the button to the dialog — the row menu also says "Disable").
- **Re-enable:** no confirm; the list reloads.
- **Set Password** modal (title `Set password for <username>`): "New password", "Confirm new password"; buttons "Cancel", "Set password".
- **Change Role** modal (title `Change role for <username>`): Select "Role" pre-selected with the current role; buttons "Cancel", "Change role". Own account → an Alert inside the modal titled **"The role was not changed"** with text **"An administrator cannot change their own role."**; the modal stays open.

**App user menu:** trigger button aria-label "User menu"; items "Settings", "Admin area" (admin only, a real `<a href="/admin">`), "Export my data", "Import…", "Log out". A roleplayer's menu has no "Admin area" item at all (absent, not disabled).

**Login page:** heading "Welcome back"; a refused sign-in shows **"Could not sign in"** and stays on the login page.

## Open questions

None. The briefing settled the split; the remaining choices are DEC-F017-2 .. -7.
