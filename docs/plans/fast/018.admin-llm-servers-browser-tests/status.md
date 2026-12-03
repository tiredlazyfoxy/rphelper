# Fast feature 018 — admin-llm-servers-browser-tests

| Status  | Verifier | Date |
|---------|----------|------|
| done    | PASS     | 2026-12-03 |

## Files Changed

- `frontend/integration_test/liveLlm.ts` — live server probe (lazy, once per worker, 5 s), skip-unless helpers, `/running` and models-listing reads; `requireLoadedEmbeddingModel` loads the embedding model on demand with one embeddings request (≤120 s) before skipping (DEC-F018-11)
- `frontend/integration_test/fixtures.ts` — LLM-server app-API setup / reads, selectable models, character Model choices (additions only)
- `frontend/integration_test/adminLlmServers.ts` — LLM Servers page object: open, rows, menu, register, test, select models, set / clear embedding, cancel
- `backend/tests/test_live_llm.py` — default URL, lazy `live_server` reachability fixture on the server tests, closed-port tests unconditional
- `backend/tests/AGENTS.md` — § Conventions `LLAMA_SWITCH_URL` line: default URL, skip-when-unreachable, DEC-arch-live-llm-server-2 / -3

## Skeleton

### Frozen interface (2026-12-03)

Every function below is new and async; every body rejects with `new Error("not implemented")` — the `require…` skip helpers included, so the red gate is red on and off the LAN (DEC-F018-9). Stub bodies `void` their parameters only to satisfy `noUnusedParameters`. Constants carry their real values (DEC-F018-2, -4, -6). Playwright types from `@playwright/test`; imports use the `.ts` extension. The fast/017 helpers (`ADMIN`, `ensureAdmin`, `uniqueUsername`, `adminApiSession`, `newApiSession`, `createUserViaApi`, `createCharacterViaApi`, `newSignedInContext`, `TEST_UI_ORIGIN`, …) are reused as frozen there, not duplicated.

`frontend/integration_test/liveLlm.ts` — new file (no imports):
- `export const LIVE_LLM_URL: string` — new — `(process.env.LLAMA_SWITCH_URL || "http://india.loc:9292")` with trailing slashes removed; named by every skip reason
- `export const LIVE_LLM_BASE_URL: string` — new — `LIVE_LLM_URL` minus a trailing `/v1`, plus `/v1` (the base URL a spec registers); the root itself is the private `LIVE_LLM_ROOT`
- `export const TEST_EMBEDDING_MODEL = "bge-large-en-v1.5.i1-Q6_K"` — new
- `export const UNREACHABLE_BASE_URL = "http://127.0.0.1:1/v1"` — new
- `liveServerReachable(): Promise<boolean>` — new (lazy, once per worker, 5 s, any HTTP answer = reachable)
- `requireLiveServer(): Promise<void>` — new (skips the current test, reason `live LLM server unreachable at <LIVE_LLM_URL>`)
- `requireLoadedEmbeddingModel(): Promise<string>` — new (returns `TEST_EMBEDDING_MODEL`; skips unless `/running` reports it `ready`)
- `requireLoadedChatModel(): Promise<string>` — new (a `ready` model other than the embedding model; skips when none)
- `requireListedChatModel(): Promise<string>` — new (a listed model other than the embedding model; throws when the listing is unreadable or holds none)

`frontend/integration_test/fixtures.ts` — additions (every existing export unchanged; no import changes):
- `export type LlmServerKind = "llamaswap" | "openai"` — new
- `export type LlmProbeOutcome = "reachable" | "unreachable" | "auth_failed" | "model_list_empty"` — new
- `export interface LlmServer { id: string; name: string; kind: LlmServerKind; baseUrl: string; hasApiKey: boolean; enabledModelNames: string[]; embeddingModelName: string | null; embeddingDim: number | null; lastTest: { ok: boolean; outcome: LlmProbeOutcome } | null }` — new (`lastTest` `null` when never tested; outcome `"reachable"` when ok, else the wire's `last_test_error`)
- `export interface SelectableModel { serverName: string; modelName: string }` — new
- `registerServerViaApi(admin: APIRequestContext, server: { name: string; kind: LlmServerKind; baseUrl: string; apiKeyRef?: string }): Promise<LlmServer>` — new
- `deleteServerViaApi(admin: APIRequestContext, serverId: string): Promise<void>` — new (absent server is not an error)
- `listServersViaApi(admin: APIRequestContext): Promise<LlmServer[]>` — new
- `setEnabledModelsViaApi(admin: APIRequestContext, serverId: string, modelNames: string[]): Promise<void>` — new
- `designateEmbeddingViaApi(admin: APIRequestContext, serverId: string, modelName: string): Promise<LlmServer>` — new (throws on refusal)
- `clearEmbeddingViaApi(admin: APIRequestContext, serverId: string): Promise<void>` — new
- `clearAnyEmbeddingViaApi(admin: APIRequestContext): Promise<void>` — new
- `selectableModelsViaApi(session: APIRequestContext): Promise<SelectableModel[]>` — new
- `readCharacterModelOptions(page: Page, characterId: string): Promise<string[]>` — new (opens, reads, closes; never chooses)

`frontend/integration_test/adminLlmServers.ts` — new file (imports `Page` from `@playwright/test`, `LlmServerKind` from `./fixtures.ts`):
- `export interface LlmServerRow { name: string; kind: string; baseUrl: string; apiKey: string; enabledModels: string; embeddingModel: string; lastTest: string }` — new (raw observed cell texts)
- `export type SetEmbeddingOutcome = { outcome: "applied" } | { outcome: "refused"; alertTitle: string }` — new
- `openLlmServersPage(page: Page): Promise<void>` — new
- `openLlmServersPageAsAdmin(page: Page): Promise<void>` — new
- `readServerRow(page: Page, name: string): Promise<LlmServerRow | null>` — new
- `serverActionLabels(page: Page, name: string): Promise<string[]>` — new
- `registerServerViaUi(page: Page, server: { name: string; kind: LlmServerKind; baseUrl: string; apiKeyRef?: string }): Promise<void>` — new
- `testConnectionViaUi(page: Page, name: string): Promise<void>` — new (60 s wait, DEC-F018-8)
- `selectModelsViaUi(page: Page, name: string, modelIds: string[]): Promise<void>` — new (60 s probe wait)
- `setEmbeddingViaUi(page: Page, name: string, modelId: string): Promise<SetEmbeddingOutcome>` — new (60 s waits; modal left open on refusal)
- `clearEmbeddingViaUi(page: Page, name: string): Promise<void>` — new
- `cancelLlmServersModal(page: Page): Promise<void>` — new

`backend/tests/test_live_llm.py`, `backend/tests/AGENTS.md` — untouched: the plan's Interface intent names no module-level symbol to freeze there (the shared reachability check is unnamed and nothing binds to it); the coder makes the whole DEC-F018-10 change.

- Caller-compile edits (out of Source-files scope): None.
- Gate: `npm run typecheck` (from `frontend/`) passes with the stubs. No Python touched, so no ruff run was needed.

## Tests

### Tests (2026-12-03)
- `frontend/integration_test/04-admin-llm-servers.spec.ts` — covers DoD-1 .. DoD-10 — 10 Playwright tests, DoD ids in each title: register llamaswap (no key) and OpenAI (`$` pointer) through the UI, row cells and API row as entered (DoD-1, DoD-2, offline); test connection Unreachable on `UNREACHABLE_BASE_URL` (DoD-4, offline) and Reachable on the live server (DoD-3); enable / disable a listed model and its effect on a roleplayer's selectable models and character Model options (DoD-5, DoD-6); designate the embedding model with positive dimension and sole designation (DoD-7), clear it (DoD-8), refused non-embedding designation with the alert title and open modal (DoD-9), previous designation and dimension unchanged after refusal + Cancel (DoD-10). Live tests start with their `require…` helper and run at a 180 s timeout; offline tests never touch the live server. Every server is registered under a `uniqueUsername` name and deleted in a fixture teardown (DEC-F018-7); every test calls a new 018 helper before any assertion (DEC-F017-4).
- Coverage: DoD-1 ✓, DoD-2 ✓, DoD-3 ✓, DoD-4 ✓, DoD-5 ✓, DoD-6 ✓, DoD-7 ✓, DoD-8 ✓, DoD-9 ✓, DoD-10 ✓, DoD-11 .. DoD-20 [manual/live, no test]

## Notes & Issues

_populated by the coder when worth saying_
