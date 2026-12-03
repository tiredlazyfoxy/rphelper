# Fast feature 018 — admin-llm-servers-browser-tests — plan

## Goal

Browser-level coverage of the admin LLM Servers page (US-012 .. US-015) against
the live LAN llama-swap, built as a test-support layer the skeleton stubs and the
coder fills plus one spec written from the ACs (DEC-F017-1); and the backend live
tests' switch from "skip when unset" to "default URL, skip when unreachable"
(DEC-arch-live-llm-server-2 / -3). No app code changes.

## Source files

```
frontend/integration_test/liveLlm.ts          — new: the live server's URL, base URL, embedding model, unreachable URL, reachability, skip-unless helpers, model discovery
frontend/integration_test/fixtures.ts         — extended: app-API LLM-server setup and reads, the roleplayer's selectable models, the character Model choices
frontend/integration_test/adminLlmServers.ts  — new: the LLM Servers page object (open, read rows / menu, register, test, select models, set / clear embedding, cancel)
backend/tests/test_live_llm.py                — default URL, lazy reachability skip, closed-port tests unconditional
backend/tests/AGENTS.md                       — § Conventions: the live-test lines follow the new rule (outside the agent-ready markers)
```

## Test files

```
frontend/integration_test/04-admin-llm-servers.spec.ts   — new: the spec, one or more tests per DoD [test] item
```

## Interface intent

Placement is DEC-F018-1. Helpers act and read and never assert an expected
outcome (DEC-F017-6). Existing exports of `fixtures.ts` are unchanged.

### `liveLlm.ts` — the live LLM server (new)

- **Live URL constant** — the URL the suite treats as the live server: `LLAMA_SWITCH_URL` or `http://india.loc:9292`, normalised per DEC-F018-2. Read by every skip reason.
- **Live base-URL constant** — the connection base URL a spec registers for the live server (DEC-F018-2).
- **Embedding-model constant** — `bge-large-en-v1.5.i1-Q6_K` (DEC-F018-4).
- **Unreachable base-URL constant** — `http://127.0.0.1:1/v1` (DEC-F018-6).
- **`liveServerReachable`** — reports whether the live server answers its models listing within the probe timeout; probes at most once per worker and never at import (DEC-F018-3).
- **`requireLiveServer`** — for use inside a test: when the live server is unreachable, marks the current test skipped with a reason naming the live URL; otherwise returns normally.
- **`requireLoadedEmbeddingModel`** — `requireLiveServer`, then ensures llama-swap has the embedding model loaded: when it is not reported loaded, makes one embedding request for it on the live server (which loads it) and checks again; skips the current test (reason naming the model and the URL) only when that load fails or the model still is not reported loaded; returns the embedding model id (DEC-F018-11, superseding DEC-F018-5 in part).
- **`requireLoadedChatModel`** — `requireLiveServer`, then returns the id of a model llama-swap reports loaded that is not the embedding model; skips the current test (reason naming the URL) when there is none (DEC-F018-5).
- **`requireListedChatModel`** — `requireLiveServer`, then returns a model id from the live models listing other than the embedding model (it is only enabled, never called); throws when the listing cannot be read or holds no such model.

### `fixtures.ts` — additions (app API and the app-side read)

- **Server kind and server row types** — the kind is `llamaswap` or `openai`; a server row carries id, name, kind, base URL, whether an API key pointer is recorded, the enabled model names, the embedding model name or none, the embedding dimension or none, and the last test's ok flag and outcome (or none when never tested). Wire fields mapped to the suite's own field names.
- **`registerServerViaApi`** — given an admin API session and `{ name, kind, baseUrl, apiKeyRef? }`, registers the connection and returns its row. Throws on any non-success answer.
- **`deleteServerViaApi`** — given an admin API session and a server id, deletes it; an already-absent server is not an error; throws on any other failure (DEC-F018-7).
- **`listServersViaApi`** — given an admin API session, returns every registered server's row in list order.
- **`setEnabledModelsViaApi`** — given an admin API session, a server id and model names, makes exactly those the server's enabled models. Throws on failure.
- **`designateEmbeddingViaApi`** — given an admin API session, a server id and a model name, designates it and returns the updated row. Throws on any non-success answer (including a refused designation).
- **`clearEmbeddingViaApi`** — given an admin API session and a server id, clears that server's designation. Throws on failure.
- **`clearAnyEmbeddingViaApi`** — given an admin API session, clears the designation on whichever server holds one; does nothing when none does.
- **`selectableModelsViaApi`** — given any signed-in API session, returns the models that user can select, as `{ serverName, modelName }` pairs.
- **`readCharacterModelOptions`** — given a page whose context is signed in as the character's owner and a character id, opens that character's Configuration tab, opens the "Model" select, returns its option labels in order, and closes the dropdown without choosing anything.

### `adminLlmServers.ts` — the LLM Servers page object (new)

- **Row type** — the observed cell texts of one row: name, kind, base URL, API key, enabled models, embedding model (the whole cell text, model and dimension line), last test (the badge text).
- **Embedding outcome type** — applied, or refused with the in-modal alert's title.
- **`openLlmServersPage`** — given a page signed in as an admin, navigates to the LLM Servers page and waits until its list has loaded. Throws if it lands anywhere else.
- **`openLlmServersPageAsAdmin`** — ensures `ADMIN`, signs the page's browser context in as `ADMIN` through the context's own request, then `openLlmServersPage`.
- **`readServerRow`** — given a server name, returns that row's observed cells, or `null` when no row has that name.
- **`serverActionLabels`** — given a server name, opens its row menu, returns the item labels in order, and closes the menu.
- **`registerServerViaUi`** — given `{ name, kind, baseUrl, apiKeyRef? }`, opens "Register server", fills the fields (choosing the Kind option that matches the kind), presses "Register", and waits until the modal has closed and the list has reloaded.
- **`testConnectionViaUi`** — given a server name, chooses "Test connection" and waits until the test has answered and the list has reloaded (DEC-F018-8 wait).
- **`selectModelsViaUi`** — given a server name and model ids, opens "Select Models", waits for the probe to settle, sets the checkboxes so exactly the given ids are checked, presses "Save", and waits until the modal has closed and the list has reloaded.
- **`setEmbeddingViaUi`** — given a server name and a model id, opens "Set Embedding", waits for the probe to settle, chooses that model's radio, presses "Save", then waits for either outcome and reports it: applied (modal closed, list reloaded) or refused (modal still open showing an alert), with the alert's title. On refusal the modal is left open (DEC-F018-8 wait).
- **`clearEmbeddingViaUi`** — given a server name, chooses "Clear Embedding", confirms with "Clear", and waits until the dialog has closed and the list has reloaded.
- **`cancelLlmServersModal`** — presses "Cancel" in whichever LLM Servers modal or dialog is open and waits until it has closed.

### `backend/tests/test_live_llm.py` — changes (DEC-F018-10)

- The live URL defaults to `http://india.loc:9292` when `LLAMA_SWITCH_URL` is unset or empty.
- The module-level skip on an unset variable is removed; the module stays marked `live`.
- A shared reachability check (DEC-F018-3) that the server-dependent tests depend on, skipping them with a reason naming the URL; the closed-port tests do not depend on it.
- `LIVE_EMBED_MODEL`, the `LLAMA_SWITCH_CHAT_MODEL` gating and every test body otherwise unchanged.

### `backend/tests/AGENTS.md` — § Conventions

- The `LLAMA_SWITCH_URL` line states: defaults to `http://india.loc:9292`; a set value overrides; the server tests skip, naming the URL, when it is unreachable; the closed-port tests always run (cite DEC-arch-live-llm-server-2 / -3 instead of DEC-035-12). Other lines and the agent-ready block untouched.

## Definition of done

Each `[test]` item is covered by at least one test in `04-admin-llm-servers.spec.ts` that names the DoD id. Preconditions through the API, the action under test through the UI (DEC-F017-2). Every test registers its own uniquely named servers and deletes them when it ends (DEC-F018-7). Items marked **live** start with the matching `require…` helper and skip when it says so (DEC-F018-3, -5); the others never touch the live server and never skip.

**Register a connection (offline)**

- **DoD-1** `[test]` — The administrator registers, through the Register modal, one `llamaswap` connection with no API key pointer and one `OpenAI` connection with a `$`-pointer (base URL: the unreachable URL for both). Each is saved: the server list (API) holds a server with that name, kind `llamaswap` / `openai`, the base URL as entered, and an API key recorded false / true respectively. (US-012.AC-1)
- **DoD-2** `[test]` — After each registration the page lists the row: Name as entered, Kind `llamaswap` / `openai`, Base URL as entered, API key `No` / `Yes`, Enabled models `0`, Embedding model `—`, Last test `Never tested`. (US-012.AC-2)

**Test a connection**

- **DoD-3** `[test]` **live** — A connection to the live server (registered through the API) is tested through "Test connection": its Last test badge reads `Reachable`, and the server list reports its last test ok. (US-013.AC-1)
- **DoD-4** `[test]` — A connection to the unreachable URL (registered through the API) is tested through "Test connection": its Last test badge reads `Unreachable`, the server list reports its last test not ok, and the row is still listed on the page and in the server list. (US-013.AC-2)

**Enable and disable models (live)**

- **DoD-5** `[test]` **live** — A roleplayer owns a character; a live-server connection with no enabled models is registered. Before: the roleplayer's selectable models hold no pair for that server, and the character's Model choices offer no `<model> (<server>)` option for it. The administrator checks a listed model (`requireListedChatModel`) in Select Models and saves: the row's Enabled models reads `1`; the roleplayer's selectable models now include (server, model); the character's Model choices offer `<model> (<server>)`. (US-014.AC-1)
- **DoD-6** `[test]` **live** — The same set-up with that model enabled through the API (the roleplayer sees it, as in DoD-5). The administrator unchecks it in Select Models and saves: the row's Enabled models reads `0`; the roleplayer's selectable models no longer include (server, model); the character's Model choices no longer offer `<model> (<server>)`. (US-014.AC-2)

**Designate and clear the embedding model (live)**

- **DoD-7** `[test]` **live** — With no designation anywhere (cleared first), the administrator designates the embedding model (`requireLoadedEmbeddingModel`) on a live-server connection through Set Embedding: the outcome is applied; the row's Embedding model cell shows the model id and `<N> dimensions` with N a positive integer; the server list reports that server's embedding model as that id with dimension N, and no other server holds a designation. (US-015.AC-1)
- **DoD-8** `[test]` **live** — With the embedding model designated through the API on a live-server connection, that row's menu offers "Clear Embedding"; the administrator clears it and confirms: the row's Embedding model reads `—`, its menu no longer offers "Clear Embedding", and no server in the server list holds a designation. (US-015.AC-2)
- **DoD-9** `[test]` **live** — With the embedding model designated through the API on a live-server connection, the administrator chooses a loaded non-embedding model (`requireLoadedChatModel`) in Set Embedding and saves: the outcome is refused, the alert's title is "The embedding model was not designated", and the modal is still open. (US-015.AC-3)
- **DoD-10** `[test]` **live** — Same precondition as DoD-9, the designation's dimension D read from the API. After the refused attempt and Cancel: the row still shows the embedding model with `<D> dimensions`; the server list still reports that server's embedding model as the embedding model with dimension D, and no server reports the refused model as its embedding model. (US-015.AC-4)

**Skips, isolation and runs**

- **DoD-11** `[manual/live]` — On the dev LAN with the live server up: `npx playwright test integration_test/04-admin-llm-servers.spec.ts` (from `frontend/`) runs every test with **none skipped** and passes, on a fresh test DB alone and as part of `npx playwright test`. Only such a run counts a live item as PASS (DEC-F018-9). Note: DoD-10 now runs in every LAN run — an embedding model evicted by DoD-9's refused call is loaded again on demand (DEC-F018-11).
- **DoD-12** `[manual/live]` — With `LLAMA_SWITCH_URL=http://127.0.0.1:1` (unreachable): the live tests are reported skipped, each reason naming `http://127.0.0.1:1`; DoD-1, DoD-2 and DoD-4's tests run and pass; the run does not stall on the probe (DEC-F018-3).
- **DoD-13** `[manual/live]` — No model other than the embedding model is loaded by the run: llama-swap's `/running` after the DoD-11 run lists no model it did not list before it, except the embedding model; the chat model any test calls is one `/running` listed before the run (DEC-F018-5, DEC-F018-11).
- **DoD-14** `[manual/live]` — After the DoD-11 run, the server list holds none of the spec's servers and no designation the spec created (DEC-F018-7).
- **DoD-15** `[manual/live]` — Red gate: against the skeleton's throwing stubs every test in the spec fails with the stubs' "not implemented" error, live tests included, whether or not the live server is reachable (DEC-F017-4, DEC-F018-9).
- **DoD-16** `[manual/live]` — `npm run typecheck` passes; the change set touches only the Source and Test files above (nothing under `frontend/src/`, `backend/app/`, `playwright.config.ts`, `ports.ts`, `testDb.ts`, the existing specs, `backend/tests/conftest.py` or `pyproject.toml`); existing `fixtures.ts` exports behave as before; the Playwright config still passes nothing about the live server to the app (DEC-arch-live-llm-server-4).

**Backend live tests**

- **DoD-17** `[manual/live]` — From `backend/` with `LLAMA_SWITCH_URL` unset, on the LAN: `.venv/bin/python -m pytest -m live` runs the server-dependent live tests against `http://india.loc:9292` (not skipped) and they pass; the chat checks still skip without `LLAMA_SWITCH_CHAT_MODEL`.
- **DoD-18** `[manual/live]` — With `LLAMA_SWITCH_URL=http://127.0.0.1:1`: `.venv/bin/python -m pytest -m live` skips the server-dependent tests with a reason naming that URL, while the closed-port tests run and pass; the run finishes promptly.
- **DoD-19** `[manual/live]` — `.venv/bin/python -m pytest` (default) still deselects every live test and makes no network call, and passes; `.venv/bin/python -m ruff check .` passes.
- **DoD-20** `[manual/live]` — `backend/tests/AGENTS.md` § Conventions states the default URL and the skip-when-unreachable rule with the DEC-arch-live-llm-server citations, and no longer says the live tests skip without the variable; nothing inside its agent-ready markers changed.

## Out of scope

- Any app code (`frontend/src/`, `backend/app/`), the Playwright config, `ports.ts`, `testDb.ts`, specs `01`–`03`, `backend/tests/conftest.py`, `pyproject.toml`, the root `AGENTS.md`.
- US-016 (disabling a model a session uses), Edit, Delete through the UI, the API-key round-trip on edit, `auth_failed` / `model_list_empty` / `secret_ref_missing` outcomes, the Select Models probe-failure state.
- Any new backend live test, and any change to the chat-model gating in `test_live_llm.py`.
- A fake LLM server (DEC-arch-live-llm-server-1).
- `frontend/integration_test/AGENTS.md` (glossary and conventions for the new files) — finalization's.
