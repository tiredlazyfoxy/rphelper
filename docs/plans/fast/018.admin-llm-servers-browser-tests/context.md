# Fast feature 018 — admin-llm-servers-browser-tests — context

**Stage:** — (no roadmap entry) · **Track:** fast · **Decisions:** `docs/decisions/fast-018.admin-llm-servers-browser-tests.md` (DEC-F018-1 .. -11); binding from the sibling feature: DEC-F017-1 .. -7; implemented here: DEC-arch-live-llm-server-1 .. -4

## What this feature is

Two parts, independent of each other, in one coder pass:

1. **Browser coverage of the admin LLM Servers page** (`/admin/llm-servers`): the second of three per-page admin fast features (Users was `fast/017`, Database follows). Same split as fast/017 (DEC-F017-1, decided by the user): the coder fills a test-support layer, the test-coder writes the spec from the ACs. The LLM-dependent tests run against the **live LAN llama-swap** (DEC-arch-live-llm-server-1) and skip when it is unreachable.
2. **The backend half of the live-server rules**: `backend/tests/test_live_llm.py` gets the default URL and the "skip when unreachable" behaviour instead of "skip when unset" (DEC-arch-live-llm-server-2 / -3, DEC-F018-10), and `backend/tests/AGENTS.md`'s conventions follow.

No app code changes: nothing under `frontend/src/` or `backend/app/`. A spec that exposes a real app bug is a verifier Fault for the user.

Requirements exercised (cite, never restate — `docs/product/stories/FEAT-004.llm-server-connections.md`):

- US-012.AC-1, AC-2 (register a connection) — offline
- US-013.AC-1 (live), AC-2 (offline) (test reports reachable or not)
- US-014.AC-1, AC-2 (enabled models become selectable / stop being selectable) — live
- US-015.AC-1 .. AC-4 (designate / clear / refuse the embedding model) — live
- US-016 is **out of scope** (needs RP sessions using a model).

Architecture realized by what is under test (read, not changed): `admin-surfaces.md` § "LLM Servers page — FEAT-004"; `deployment.md` § "Browser-test stack — a fourth, separate pair" and § "Live LLM server for tests".

## Binding rules (cite; do not restate)

- Pipeline split, preconditions via API / action via UI, isolation, red gate, placement pattern, helpers never assert, session probe: DEC-F017-1 .. -7.
- `frontend/integration_test/AGENTS.md` § Conventions: test DB only; ports 8284 / 8293 only; `reuseExistingServer: false`; shared DB, `workers: 1`, file order, no spec assumes another ran; "the list has reloaded" = the list GET answered after the action's request, then the rows match that answer (never wait on the Loader — it shows only on first load); gate navigations `waitUntil: "commit"` + `currentEntry`.
- The live server reaches the backend under test **only** as a connection a spec registers through the admin UI / API; the Playwright config passes nothing about it to the app (DEC-arch-live-llm-server-4). The config is not touched.

## The live server (ground truth, checked 2026-12-03)

- `GET http://india.loc:9292/v1/models` lists 8 models, among them the embedding model **`bge-large-en-v1.5.i1-Q6_K`** (DEC-F018-4 — the fixed test embedding model, user decision) and chat models such as `Qwen3.8-27B-Uncensored-FP8.i1-Q5_K_M`.
- llama-swap's `GET /running` (at the root, not under `/v1`) reports loaded models with state `ready` (at the check: both of the above).
- `POST /v1/embeddings` with the embedding model → 200 with a vector. With a loaded chat model → HTTP 501 "This server does not support embeddings…", which the app turns into a refused designation.
- **Calling a model that is not loaded makes llama-swap load it** (large, slow, evicts others). The chat model and the embedding model share one swap group: calling the chat model evicts the embedding model, while loading the embedding model evicts nothing. Only models `/running` reports `ready` may be called, except the embedding model, which may be loaded on demand (DEC-F018-5 as superseded in part by DEC-F018-11); a chat model is never loaded; enabling a model never calls it.
- `http://127.0.0.1:1/v1` refuses immediately — the offline unreachable connection (DEC-F018-6).
- The app's LLM request timeout is 600 s, so a black-holed host would hang a test; the suites' own reachability probe has a 5 s timeout (DEC-F018-3).

## Backend API the setup helpers call (admin-only, as built — FEAT-004)

| Call | Answer |
|---|---|
| `GET /api/admin/llm-servers` | 200 `{servers: [{id, name, kind, base_url, has_api_key, enabled_model_names, embedding_model_name, embedding_dim, last_test_at, last_test_ok, last_test_error, …}]}` |
| `POST /api/admin/llm-servers` `{name, kind, base_url, api_key_ref?}` | 201 with the server; **names are not unique**; `kind` is `"llamaswap"` / `"openai"`; `api_key_ref` must start with `$` |
| `DELETE /api/admin/llm-servers/{id}` | 204 |
| `POST /api/admin/llm-servers/{id}/test` | 200 `{outcome, ok, tested_at}` (outcome one of `reachable`, `unreachable`, `auth_failed`, `model_list_empty`) |
| `GET /api/admin/llm-servers/{id}/available-models` | the server's offered models (a live listing) |
| `POST /api/admin/llm-servers/{id}/models` `{model_names}` | replaces the enabled set |
| `POST /api/admin/llm-servers/{id}/embedding-model` `{model_name}` | 200 server row; 502 `llm_unreachable` (`detail.reason`) with nothing written. One designation instance-wide — designating anywhere clears all others |
| `DELETE /api/admin/llm-servers/{id}/embedding-model` | 204 |
| `GET /api/models` (any signed-in user) | `{models: [{server_id, server_name, model_name}]}` — every enabled model on any server |

Existing `fixtures.ts` helpers reused: `ADMIN`, `ensureAdmin`, `uniqueUsername` (also the unique server-name source, DEC-F018-7), `adminApiSession`, `newApiSession`, `createUserViaApi`, `createCharacterViaApi`, `newSignedInContext`, `TEST_UI_ORIGIN`. Their behaviour is unchanged.

## The UI as built — vocabulary for helpers and expectations

**LLM Servers page** (`/admin/llm-servers`; nav link "LLM Servers"): heading **"LLM Servers"** (h2), button **"Register server"**. Table headers **"Name", "Kind", "Base URL", "API key", "Enabled models", "Embedding model", "Last test"** and an unlabeled actions column. No test ids; a row is identified by its Name cell. Cells: Kind badge `llamaswap` / `openai`; API key `Yes` / `No`; Enabled models a bare count; Embedding model = the model name plus a dimmed `{N} dimensions`, or `—`; Last test badge `Never tested` / `Reachable` / `Unreachable` / `Auth failed` / `No models listed` / `Test failed`, plus a timestamp once tested. Page-level red Alert for load / delete / test transport failures. No success notifications; every mutation reloads the list. Loader only on the first load.

**Row menu:** overflow button aria-label **`Actions for <name>`**; items "Edit", "Select Models", "Set Embedding", "Clear Embedding" (only on the row holding the designation), "Test connection" (reads "Testing…" while running), "Delete".

- **Register modal** — title "Register LLM server"; TextInput "Name"; Select "Kind" (options "llamaswap", "OpenAI"); TextInput "Base URL" (placeholder `http://host:port/v1`); PasswordInput "API key pointer" (optional, a `$VAR` pointer). Buttons "Cancel", "Register". Server refusal → Alert "The connection was not saved". Success closes and reloads.
- **Test connection** — no modal, no notification; the outcome shows only in the Last test badge after the reload.
- **Select Models modal** — title `Select models — <server>` (em dash); one Checkbox per model id (label = the id), over offered ∪ already-enabled; Loader while probing; "This server offers no models."; probe failure Alert "The server's models could not be listed". Buttons "Cancel", "Save"; success closes, reloads, the count updates.
- **Set Embedding modal** — title `Set embedding model — <server>`; Radio.Group "Embedding model", one Radio per model id, the current designation preselected. Buttons "Cancel", "Save". A failed designation → Alert titled **"The embedding model was not designated"** (body from the backend — assert the title only); the modal stays open.
- **Clear Embedding** — confirm titled "Clear the embedding model?", buttons "Cancel", "Clear".
- **Delete** — confirm titled `Delete <name>?`, "Cancel", "Delete" (scope to the dialog). Not exercised by the spec; cleanup goes through the API.

**App side (US-014's observation):** the character screen `/characters/<id>`, tab **"Configuration"**, Select **"Model"** lists `<model_name> (<server_name>)` for every enabled model plus "First enabled model". Choosing an option saves immediately — the helper only opens the dropdown, reads, and closes it (DEC-F018-7).

## Backend live module today (`backend/tests/test_live_llm.py`)

`LIVE_URL` = `LLAMA_SWITCH_URL` or `""`; module `pytestmark` = `live` plus `skipif(not LIVE_URL)`; `LIVE_EMBED_MODEL` hard-coded to the embedding model above; `LLAMA_SWITCH_CHAT_MODEL` gates three chat tests (unchanged); the closed-port tests use `http://127.0.0.1:9/`. `pyproject.toml` `addopts` carries `-m 'not live'`; `conftest.py`'s autouse `no_external_network` guard is bypassed by the `live` marker. Neither `pyproject.toml` nor `conftest.py` changes. `backend/tests/AGENTS.md` § Conventions line 146 states the old "without it the live tests skip (DEC-035-12)" rule and is updated. The root `AGENTS.md` already documents the default URL.

## Commands

- Browser (from `frontend/`): `npx playwright test` · `npx playwright test integration_test/04-admin-llm-servers.spec.ts` · `npm run typecheck`.
- Backend (from `backend/`): `.venv/bin/python -m pytest` (default, deselects live) · `.venv/bin/python -m pytest -m live` · `.venv/bin/python -m ruff check .`.

## Open questions

None. The embedding model is the user's (DEC-F018-4); every other choice is DEC-F018-1 .. -11.
