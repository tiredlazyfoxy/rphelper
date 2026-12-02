# Fast feature 018 — admin-llm-servers-browser-tests — outcome

## Product

## Architecture

## Decisions

- DEC-F018-1 — Placement: the live server in `liveLlm.ts`, app-API setup in `fixtures.ts`, the page object in `adminLlmServers.ts`
- DEC-F018-2 — The live URL, and the base URL a spec registers
- DEC-F018-3 — Reachability: one models-listing request, 5-second timeout, checked lazily and once
- DEC-F018-4 — The test embedding model is the fixed constant `bge-large-en-v1.5.i1-Q6_K`
- DEC-F018-5 — No test ever makes llama-swap load a model
- DEC-F018-6 — The offline tests: an unreachable connection at `http://127.0.0.1:1/v1`
- DEC-F018-7 — Own servers per test, cleaned up; the instance-wide designation is set by each test that needs it
- DEC-F018-8 — Helpers wait up to 60 seconds on an action that calls the live server
- DEC-F018-9 — The red gate holds off the LAN; the verify run counts only on it
- DEC-F018-10 — The backend live module: a default URL, a lazy reachability skip, closed-port tests unconditional

## Observations

_appended by coder / fixer / reviser; each bullet tagged [product] | [architecture] | [decision]_

- [decision] `readServerRow` reports the Embedding model cell as its parts joined by one space (`<model> <N> dimensions`, or `—`) and Last test as the badge text only; the page object's "list has reloaded" wait re-reads the table until every row's seven cells match the reload answer. Rejected: raw `textContent` (runs model and dimension together). Scope: folder frontend/integration_test. Possible impact: `frontend/integration_test/AGENTS.md` § Conventions / glossary at finalization.
- [decision] The backend live module's shared reachability check is the function-scoped fixture `live_server` over a process-cached probe run in a daemon thread (a true 5 s total, since httpx timeouts exclude DNS); server tests opt in with `@pytest.mark.usefixtures("live_server")`, closed-port tests do not. Scope: folder backend/tests. Possible impact: already stated in `backend/tests/AGENTS.md` § Conventions.
