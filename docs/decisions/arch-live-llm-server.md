# Decisions — arch-live-llm-server
**Stage:** — · **Feature:** arch-live-llm-server (architect session, 2026-12-03: tests use the LAN llama-swap at india.loc:9292)

Decisions taken in the /architect session that settled which live LLM server the
project's tests use. The architecture they sit under is `deployment.md` § "Dev
topology" → "Browser-test stack — a fourth, separate pair" and → "Live LLM server
for tests". These entries carry the mechanism, the reasoning and what was weighed
and rejected. The implementing fast features have not been built yet; the
entries record what they implement.

### DEC-arch-live-llm-server-1 — A real LAN llama-swap, not a fake LLM server
- **Status:** accepted
- **Stage:** — · **Feature:** arch-live-llm-server · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** What LLM server do the tests that need one run against — the backend's opt-in live tests and the browser suite's LLM-dependent specs?
- **Decision:** The user's llama-swap on the dev LAN at `http://india.loc:9292` (verified reachable 2026-12-03; it serves chat models and the embedding model `bge-large-en-v1.5`). It is the project's one live LLM server for tests, shared by both suites. No fake or stub LLM server is built.
- **Reason:** The user's own server is always available on the dev LAN and exercises the real protocol — model listing, embeddings and chat — end to end. A stub would need its own fidelity to the llama-swap / OpenAI shape and would drift from it.
- **Rejected:** A fake LLM server booted by the Playwright configuration — a new component with a fidelity burden; rejected by the user. Covering only the no-network parts of the browser suite — it would leave the admin connection test, model enabling, embedding-model designation and the vector-index rebuild without a browser test.
- **Lands in:** `backend/tests/test_live_llm.py`; `frontend/integration_test/` (the LLM-dependent specs)
- **Cites:** `deployment.md` § "Live LLM server for tests"; `DEC-arch-llm-client-library-11` (the live tests are where the real library meets a real server)

### DEC-arch-live-llm-server-2 — Location and default: `LLAMA_SWITCH_URL`, defaulting to the LAN server
- **Status:** accepted
- **Stage:** — · **Feature:** arch-live-llm-server · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** How do the two suites find the live LLM server, and what happens when nothing is configured?
- **Decision:** Both suites read `LLAMA_SWITCH_URL`. When it is unset they use `http://india.loc:9292`; a set value overrides it. The browser suite reads the same variable through one shared constant or fixture in `frontend/integration_test/`, not a variable of its own. The backend live tests stay opt-in (`-m live`); only their "skip when the variable is not set" behaviour goes.
- **Reason:** The live tests then run without per-shell setup on the dev LAN, and one variable keeps the two suites on the same server.
- **Rejected:** No default (today's behaviour) — the live tests silently never run. A separate variable for the browser suite — the two suites could point at different servers without anything noticing.
- **Supersedes:** `DEC-035-12` in part — its "the tests are still skipped without the variable" clause. The rest of `DEC-035-12` (the live tests build the gateway with `kind` `llamaswap`; the probe, embed, closed-port, compose and complete checks) stands.
- **Lands in:** `backend/tests/test_live_llm.py`; `frontend/integration_test/` (a shared constant or fixture); root `AGENTS.md` § Build & Test Commands
- **Cites:** `deployment.md` § "Live LLM server for tests"; `deployment.md` § Configuration conventions (`LLAMA_SWITCH_URL` is a test variable, not an application setting)

### DEC-arch-live-llm-server-3 — An unreachable server skips the LLM-dependent tests; everything else stays offline
- **Status:** accepted
- **Stage:** — · **Feature:** arch-live-llm-server · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** What does an LLM-dependent test do when the live server cannot be reached?
- **Decision:** It skips, with a reason that names the URL it tried. It never fails for that cause. All other tests stay offline. The backend's default run is unchanged: it deselects the live tests (`-m 'not live'`) and keeps the conftest no-network socket guard.
- **Reason:** An offline machine or a down server must not turn the suites red for reasons unrelated to the code.
- **Rejected:** Failing — every run off the LAN would be red. A separate opt-in flag for the browser specs — they would rarely run.
- **Lands in:** `backend/tests/test_live_llm.py`; `frontend/integration_test/` (fixtures); `backend/tests/conftest.py` unchanged
- **Cites:** `deployment.md` § "Live LLM server for tests"; `deployment.md` § "Browser-test stack — a fourth, separate pair"

### DEC-arch-live-llm-server-4 — The browser suite's backend reaches the live server only through an admin-registered connection
- **Status:** accepted
- **Stage:** — · **Feature:** arch-live-llm-server · **Step:** —
- **Date:** 2026-12-03 · **Decided by:** user
- **Question:** How does the backend the browser suite boots come to talk to the live LLM server?
- **Decision:** Only because an LLM-dependent spec registers the server as a connection through the admin LLM Servers page, using the URL from `DEC-arch-live-llm-server-2`. Nothing about the server is injected into the application's environment by the Playwright configuration, and the test backend's configuration is otherwise untouched.
- **Reason:** It tests the production path, and it keeps the application's configuration identical to a fresh instance's.
- **Lands in:** `frontend/integration_test/` (the LLM-dependent specs)
- **Cites:** `deployment.md` § "Browser-test stack — a fourth, separate pair"; `DEC-arch-browser-test-harness-3` (what the Playwright configuration does set in the test backend's environment: the test-database location and its log directory)
