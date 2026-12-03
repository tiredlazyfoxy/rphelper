# Decisions — fast-018.admin-llm-servers-browser-tests
**Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests

Playwright browser coverage of the admin LLM Servers page (FEAT-004: US-012,
US-013, US-014, US-015), against the live LAN llama-swap, plus the backend half
of the live-server rules (`backend/tests/test_live_llm.py`). The behaviour under
test is delivered (`admin-surfaces.md` § LLM Servers page — FEAT-004); the
live-server rules are `deployment.md` § "Live LLM server for tests" and
`DEC-arch-live-llm-server-1` .. `-4`, which this feature implements. The
pipeline split and the test-support rules are `DEC-F017-1` .. `-7`, which bind
here unchanged. These entries settle what those leave open.

### DEC-F018-1 — Placement: the live server in `liveLlm.ts`, app-API setup in `fixtures.ts`, the page object in `adminLlmServers.ts`
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** `DEC-arch-live-llm-server-2` asks for "one shared constant or fixture" in `frontend/integration_test/`; the Database feature will also need the live server and LLM-server setup. Where does each helper live?
- **Decision:** A new module `frontend/integration_test/liveLlm.ts` holds everything about the external LLM server itself: the live URL, the connection base URL to register, the test embedding model (`DEC-F018-4`), the offline unreachable URL, the reachability check, the skip-unless helpers and loaded-model discovery. Helpers that call the **application's** API to set up LLM-server state (register, delete, list, enable models, designate / clear the embedding model, the roleplayer's selectable-models list) and the app-side read of the character Configuration tab's model choices go in `fixtures.ts`, beside `createUserViaApi` (`DEC-F017-5`). Everything specific to the LLM Servers page goes in a new `adminLlmServers.ts`.
- **Reason:** One module is the single place the suite learns where the live server is and which model embeds, so the Database spec imports the same constants and cannot drift. Keeping it apart from `fixtures.ts` separates "talks to the LAN server" from "talks to the app under test", which matters because only the former may skip.
- **Rejected:** The constants in `fixtures.ts` — mixes the one external dependency into the app helpers. The LLM API setup helpers in `adminLlmServers.ts` — the Database spec would import page-object code from another page's module (the reason `DEC-F017-5` rejected the same shape).
- **Lands in:** `frontend/integration_test/liveLlm.ts`; `frontend/integration_test/fixtures.ts`; `frontend/integration_test/adminLlmServers.ts`
- **Cites:** `DEC-arch-live-llm-server-2`; `DEC-F017-5`

### DEC-F018-2 — The live URL, and the base URL a spec registers
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** `LLAMA_SWITCH_URL` may be given with or without `/v1` (the backend suite's existing convention). What does the browser suite probe, and what base URL does it register as the connection?
- **Decision:** The live URL is `LLAMA_SWITCH_URL` when set and non-empty, otherwise `http://india.loc:9292`, with any trailing slash removed. The server root is that URL with a trailing `/v1` removed; the connection base URL a spec registers is the root plus `/v1` (the form the Register modal's placeholder shows). The models listing is read at `<root>/v1/models`; llama-swap's loaded-model report at `<root>/running`. Skip reasons name the live URL as resolved.
- **Reason:** Accepting both forms keeps the one variable usable by both suites unchanged; registering the `/v1` form matches what an administrator types.
- **Lands in:** `frontend/integration_test/liveLlm.ts`
- **Cites:** `DEC-arch-live-llm-server-2`; `deployment.md` § "Live LLM server for tests"

### DEC-F018-3 — Reachability: one models-listing request, 5-second timeout, checked lazily and once
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** How does each suite decide "unreachable" (`DEC-arch-live-llm-server-3`) without hanging — the app's own LLM timeout is 600 s, and a black-holed host never refuses?
- **Decision:** Both suites probe with one `GET` of the models listing under a **5-second** total timeout. A connection failure, DNS failure or timeout is **unreachable**; any HTTP answer is **reachable** (a server that answers with an error is a real failure and must not be skipped away). The result is computed **lazily, at most once** per Playwright worker / per pytest process, and never at import or collection — so the backend's default run (`-m 'not live'`) and an offline browser run make no probe until a live test asks. Unreachable skips the test with the reason `live LLM server unreachable at <url>`.
- **Reason:** A short bounded probe makes an off-LAN run finish quickly instead of waiting 600 s per test; one probe per process avoids repeating a 5-second wait for every test.
- **Rejected:** A TCP-connect check only — passes against a port that answers with something other than HTTP. Treating non-2xx as unreachable — would hide a broken server behind a skip.
- **Lands in:** `frontend/integration_test/liveLlm.ts`; `backend/tests/test_live_llm.py`
- **Cites:** `DEC-arch-live-llm-server-3`; `DEC-arch-llm-client-library-2` (the 600 s request timeout the probe must not inherit)

### DEC-F018-4 — The test embedding model is the fixed constant `bge-large-en-v1.5.i1-Q6_K`
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** Which model does the browser suite designate as the embedding model, and is it discovered at run time?
- **Decision:** `bge-large-en-v1.5.i1-Q6_K` is **the** embedding model for tests in both suites. It is a fixed constant beside the live URL in `liveLlm.ts` — the same value as `backend/tests/test_live_llm.py`'s `LIVE_EMBED_MODEL` — and is never discovered at run time. US-015.AC-1 designates exactly this model; US-015.AC-2 clears a designation of it; US-015.AC-3 and AC-4 use it as the previous designation that must stand when the non-embedding model is refused.
- **Reason:** User decision. The live server's embedding model is known and stable; one named constant per suite, with the same value, keeps both suites on the same model without a discovery step that could pick the wrong one.
- **Rejected:** Discovering an embedding-capable model at run time — it would have to call candidates, which can load them (`DEC-F018-5`).
- **Lands in:** `frontend/integration_test/liveLlm.ts`; `backend/tests/test_live_llm.py` (`LIVE_EMBED_MODEL`, unchanged)
- **Cites:** `DEC-arch-live-llm-server-1` (the live server serves this embedding model); US-015.AC-1 .. AC-4

### DEC-F018-5 — No test ever makes llama-swap load a model
- **Status:** superseded in part by DEC-F018-11
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Calling a model llama-swap has not loaded makes it load that model (large, slow, and it evicts others). US-015.AC-1 needs a real embedding, and US-015.AC-3 / AC-4 need a model that cannot embed. Which models may the browser suite cause a call to?
- **Decision:** Only models llama-swap reports as loaded (`/running`, state `ready`). A test that makes the app call the embedding model (`DEC-F018-4`) skips — reason naming the model and the URL — unless that model is loaded. The "model that cannot embed" is a loaded model other than the embedding model; when none is loaded the test skips with a reason naming the URL. Loaded-model discovery reads only `/running`. Enabling a model (US-014) never calls it, so those tests may use any listed model other than the embedding model, read from the models listing. Test connection and the Select Models / Set Embedding modals' probes only list models.
- **Reason:** The live server is the user's working machine; a test run must not reshuffle what it has loaded. The extra skip cases are live-environment prerequisites of the same kind as reachability.
- **Rejected:** Picking the first listed chat model — loading a 27B model to prove it cannot embed. Letting the designation load the embedding model on demand — the same rule, applied to a smaller model; kept uniform.
- **Lands in:** `frontend/integration_test/liveLlm.ts`
- **Cites:** `DEC-arch-live-llm-server-1`; US-015.AC-1, US-015.AC-3, US-015.AC-4

### DEC-F018-6 — The offline tests: an unreachable connection at `http://127.0.0.1:1/v1`
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Which tests must run off the LAN, and what is the unreachable connection for US-013.AC-2?
- **Decision:** US-012 (registration makes no outbound call) and US-013.AC-2 run offline and never skip. The unreachable connection's base URL is `http://127.0.0.1:1/v1`: a closed loopback port refuses at once, so the app's probe reports `unreachable` without waiting on a timeout, on any machine. Offline registrations may use the same URL as their base URL.
- **Reason:** These ACs do not need the live server, so `DEC-arch-live-llm-server-3`'s "everything else stays offline" applies to them; a refused port is fast and deterministic where an unroutable address would hang until the 600 s timeout.
- **Lands in:** `frontend/integration_test/liveLlm.ts` (the constant); `frontend/integration_test/04-admin-llm-servers.spec.ts`
- **Cites:** US-012.AC-1, US-012.AC-2, US-013.AC-2

### DEC-F018-7 — Own servers per test, cleaned up; the instance-wide designation is set by each test that needs it
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Server names are not unique and exactly one embedding designation exists instance-wide, shared with every other spec in the run (the Database spec will designate too). How do tests stay independent?
- **Decision:** Every server a test uses is registered by that test under a run-unique name (`uniqueUsername` serves as the unique-name source) and is deleted through the API when the test ends, pass or fail; deleting an already-deleted server is not an error. A test whose precondition is "no designation" clears whatever designation exists first; a test that needs a designation creates it. No test relies on another test's servers, models or designation. Observations of the designation read every server in the list, not only the test's own. US-014's "selectable when configuring" is observed through a roleplayer — the roleplayer's selectable-models list (`GET /api/models`) and the model choices the character Configuration tab offers — by pair (server name, model name), and the test never chooses an option (choosing saves).
- **Reason:** Deleting the servers also removes any designation they held, so a failed test cannot leave the next spec with a designation pointing at a server it does not know. Pairs keyed on the unique server name stay unambiguous although every test registers the same live server.
- **Lands in:** `frontend/integration_test/fixtures.ts`; `frontend/integration_test/04-admin-llm-servers.spec.ts`
- **Cites:** `DEC-F017-3`; `admin-surfaces.md` § LLM Servers page (single designation); US-014.AC-1, US-014.AC-2

### DEC-F018-8 — Helpers wait up to 60 seconds on an action that calls the live server
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** Test connection, the models probe and the designation's measuring call reach the live server and may be slower than a local action. How long do page-object waits allow?
- **Decision:** A helper waiting for the outcome of an action that calls the live server (test connection, the Select Models / Set Embedding probe, the designation save) waits up to **60 seconds** for it; every other wait keeps Playwright's default. The spec's per-test timeout for live tests is the test-coder's to raise if the sum needs it.
- **Reason:** The loaded models answer in well under a second, so 60 s only matters when the server is degraded — long enough not to flake, short enough that a hang fails visibly.
- **Lands in:** `frontend/integration_test/adminLlmServers.ts`

### DEC-F018-9 — The red gate holds off the LAN; the verify run counts only on it
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** A live test skipped for an unreachable server is neither red nor a pass. How are the red gate and the verify run read?
- **Decision:** The skip-unless helpers are new and therefore stubbed, so every test — live ones included — fails with "not implemented" at the red gate whether or not the live server is reachable (`DEC-F017-4` applies unchanged). At the verify run a live DoD item counts as PASS only from a run in which its test executed; a run where it skipped records that item as requires-live-run, never as PASS. The verify run is expected on the dev LAN with the server up.
- **Reason:** A skipped test proves nothing about the AC it covers; the gate must not turn an off-LAN run into a silent pass.
- **Lands in:** `frontend/integration_test/04-admin-llm-servers.spec.ts`
- **Cites:** `DEC-F017-4`; `DEC-arch-live-llm-server-3`

### DEC-F018-10 — The backend live module: a default URL, a lazy reachability skip, closed-port tests unconditional
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** planner
- **Question:** How does `backend/tests/test_live_llm.py` implement `DEC-arch-live-llm-server-2` / `-3`?
- **Decision:** The live URL is `LLAMA_SWITCH_URL` or `http://india.loc:9292`. The module stays marked `live` (so `-m live` remains the opt-in and `addopts` keeps deselecting it); its "skip when the variable is not set" condition is removed. Every test that needs the server depends on one shared reachability check (`DEC-F018-3`) that skips it with a reason naming the URL; the closed-port tests (`http://127.0.0.1:9/`) do not depend on it and always run. `LLAMA_SWITCH_CHAT_MODEL` keeps gating the chat checks exactly as today, and `LIVE_EMBED_MODEL` is unchanged (`DEC-F018-4`). `backend/tests/conftest.py` is unchanged.
- **Reason:** The closed-port tests prove the failure mapping with no LAN at all, so they must not be skipped with the server tests; a lazy check keeps the default run network-free.
- **Lands in:** `backend/tests/test_live_llm.py`; `backend/tests/AGENTS.md` § Conventions
- **Cites:** `DEC-arch-live-llm-server-2`, `DEC-arch-live-llm-server-3`; `DEC-035-12` (already superseded in part by `DEC-arch-live-llm-server-2`; nothing further superseded here)

### DEC-F018-11 — The embedding model may be loaded on demand
- **Status:** accepted
- **Stage:** — · **Feature:** fast/018.admin-llm-servers-browser-tests · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** The fast/018 verify run found `DEC-F018-5` unsatisfiable: the live llama-swap keeps the chat model and the embedding model (`DEC-F018-4`) in one swap group, so the refused designation on a loaded chat model (US-015.AC-3) evicts the embedding model, and every later test that needs it skipped — US-015.AC-4's test always skipped and a run with none skipped could never happen. Loading the embedding model, by contrast, evicts nothing. May a test make llama-swap load the embedding model?
- **Decision:** Yes, the embedding model only. `requireLoadedEmbeddingModel`, after `requireLiveServer`, reads `/running`; when it does not report the embedding model `ready`, it makes **one** embedding request for that model on the live server (`<root>/v1/embeddings`, which makes llama-swap load it) under a generous timeout of up to **120 seconds**, then reads `/running` again. It skips the current test — reason naming the model and the live URL — only when that load request fails or the model still is not reported `ready`; otherwise it returns the embedding model id as before. The chat-model half of `DEC-F018-5` is unchanged: only a chat model `/running` already reports `ready` is ever called, and no test ever loads a chat model. The live tests run at a **180-second** per-test timeout; the on-demand load's 120-second limit stays below it, so a slow load ends in a skip rather than a test timeout.
- **Reason:** User decision ("load the model and do llm test"). The embedding model is small and loading it evicts nothing, so the run still does not reshuffle the user's working models; without it, US-015.AC-4's test and every later embedding-dependent test can never run in a full suite.
- **Rejected:** Separate llama-swap swap groups for the chat and embedding models — changes the user's server configuration. Merging the US-015.AC-3 and AC-4 tests into one — the refused call still evicts the embedding model and still breaks every later embedding test in the run.
- **Supersedes:** `DEC-F018-5` in part — its "skips unless that model is loaded" rule for the embedding model, and its rejection of loading the embedding model on demand. Its chat-model rule, its `/running`-only discovery and its "enabling never calls" rule stand.
- **Lands in:** `frontend/integration_test/liveLlm.ts`; `frontend/integration_test/04-admin-llm-servers.spec.ts`
- **Cites:** `DEC-arch-live-llm-server-1`; `DEC-F018-4`; US-015.AC-1, US-015.AC-3, US-015.AC-4
