# Fast feature 017 — admin-users-browser-tests — outcome

## Product

## Architecture

## Decisions

- DEC-F017-1 — Test-support helpers are the Source files; the spec is the Test file
- DEC-F017-2 — Preconditions through the API, the action under test through the UI; a second browser context for the other user
- DEC-F017-3 — Unique usernames per test; the shared `ADMIN` account is never disabled, re-passworded or re-roled
- DEC-F017-4 — Every test goes through at least one new helper, so the spec is red against the stubs
- DEC-F017-5 — Placement: session, API, gate and user-menu helpers in `fixtures.ts`; the Users-page object in `adminUsers.ts`
- DEC-F017-6 — Helpers act and read; they never assert an expected outcome
- DEC-F017-7 — A session is live when `GET /api/me` answers 200 through that context's cookies

## Observations

_appended by coder / fixer / reviser; each bullet tagged [product] | [architecture] | [decision]_

- [decision] Admin page objects in the browser suite treat "the list has reloaded" as: the list `GET` answered after the action's `POST`, then the table's rows match that answer's data (`page.waitForFunction`). Watching the Loader was rejected because `loadUsers` shows it only on the first load (status stays `ready` on reloads). Gate navigations use `page.goto(..., { waitUntil: "commit" })` followed by `currentEntry`, because the admin gate may redirect before the `load` event and a `load` wait would fail as an interrupted navigation. Scope: folder frontend/integration_test. Possible impact: a `## Conventions` line in `frontend/integration_test/AGENTS.md` for the LLM Servers / Database page objects.
