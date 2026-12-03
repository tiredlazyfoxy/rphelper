// The live LAN llama-swap the browser suite's LLM-dependent tests run against (DEC-F018-1): where
// it is, which model embeds, the offline unreachable URL, the lazy reachability probe and the
// skip-unless helpers. The only module that talks to the external LLM server, never to the app.
// Calls no model except one embedding request that loads the embedding model on demand
// (DEC-F018-11).
import { test } from "@playwright/test";

/** The default live server when `LLAMA_SWITCH_URL` is unset or empty (DEC-arch-live-llm-server-2). */
const DEFAULT_LIVE_LLM_URL = "http://india.loc:9292";

/**
 * The URL the suite treats as the live LLM server: `LLAMA_SWITCH_URL` when set and non-empty,
 * otherwise `http://india.loc:9292`, with any trailing slash removed (DEC-F018-2). It may or may
 * not end in `/v1`, exactly as given. Every skip reason names this value.
 */
export const LIVE_LLM_URL: string = (process.env.LLAMA_SWITCH_URL || DEFAULT_LIVE_LLM_URL).replace(
  /\/+$/,
  "",
);

/** The live server's root: `LIVE_LLM_URL` with a trailing `/v1` removed (DEC-F018-2). */
const LIVE_LLM_ROOT: string = LIVE_LLM_URL.replace(/\/v1$/, "");

/**
 * The connection base URL a spec registers for the live server: the server root plus `/v1`, the
 * form the Register modal's placeholder shows (DEC-F018-2).
 */
export const LIVE_LLM_BASE_URL = `${LIVE_LLM_ROOT}/v1`;

/**
 * The embedding model every test designates: a fixed constant, never discovered, the same value
 * as the backend suite's `LIVE_EMBED_MODEL` (DEC-F018-4).
 */
export const TEST_EMBEDDING_MODEL = "bge-large-en-v1.5.i1-Q6_K";

/**
 * A connection base URL that refuses at once on any machine (a closed loopback port), so the
 * app's probe reports `unreachable` without waiting on a timeout (DEC-F018-6). Offline tests
 * register it.
 */
export const UNREACHABLE_BASE_URL = "http://127.0.0.1:1/v1";

/**
 * Bound on every request this module sends to the live server — the probe and the listings
 * (DEC-F018-3). Covers DNS and connect too (the abort signal ends the whole fetch), so an off-LAN
 * run decides "unreachable" within seconds instead of inheriting the app's 600 s LLM timeout.
 */
const PROBE_TIMEOUT_MS = 5_000;

/** The models listing: the probe target and the source of `requireListedChatModel`. */
const MODELS_URL = `${LIVE_LLM_ROOT}/v1/models`;

/** llama-swap's loaded-model report — at the root, not under `/v1` (DEC-F018-2). */
const RUNNING_URL = `${LIVE_LLM_ROOT}/running`;

/** The embeddings endpoint, called only to load `TEST_EMBEDDING_MODEL` on demand (DEC-F018-11). */
const EMBEDDINGS_URL = `${LIVE_LLM_BASE_URL}/embeddings`;

/**
 * Bound on the one embedding request that loads the embedding model (DEC-F018-11: up to 120 s).
 * Kept below the calling live tests' 180 s timeout so a slow load ends in a skip, not a timeout.
 */
const EMBEDDING_LOAD_TIMEOUT_MS = 120_000;

/** The skip reason for an unreachable live server (DEC-F018-3); names the URL as resolved. */
const UNREACHABLE_REASON = `live LLM server unreachable at ${LIVE_LLM_URL}`;

/**
 * The worker's one reachability probe, started by the first `liveServerReachable` call and shared
 * by every later one. Module state, so "once" means once per Playwright worker process.
 */
let reachability: Promise<boolean> | null = null;

/**
 * Sends the one reachability probe: a `GET` of the models listing under `PROBE_TIMEOUT_MS`.
 * @returns `true` on any HTTP answer, `false` when the request fails (connection, DNS, timeout).
 */
async function probeModelsListing(): Promise<boolean> {
  try {
    const response = await fetch(MODELS_URL, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    // Any status counts: a server that answers with an error is a real failure for the test to
    // report, not a reason to skip it (DEC-F018-3). The body is drained so the socket is freed.
    await response.arrayBuffer().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reports whether the live server answers its models listing (`<root>/v1/models`) within the
 * 5-second probe timeout. Any HTTP answer counts as reachable; a connection failure, DNS failure
 * or timeout as unreachable (DEC-F018-3).
 * Side effect: the first call in a Playwright worker sends the one probe; later calls reuse its
 * result. Nothing is probed at import.
 * @returns `true` when the live server answered, `false` otherwise.
 */
export async function liveServerReachable(): Promise<boolean> {
  reachability ??= probeModelsListing();
  return reachability;
}

/**
 * For use inside a test: when the live server is unreachable (`liveServerReachable`), marks the
 * current test skipped with the reason `live LLM server unreachable at <LIVE_LLM_URL>`
 * (DEC-F018-3); otherwise returns normally.
 * @throws Playwright's skip signal when unreachable (the test ends there, reported skipped).
 */
export async function requireLiveServer(): Promise<void> {
  if (!(await liveServerReachable())) {
    test.skip(true, UNREACHABLE_REASON);
  }
}

/**
 * Reads a JSON document from the live server under `PROBE_TIMEOUT_MS`.
 * @param url The live-server URL to `GET`.
 * @returns The parsed body.
 * @throws When the request fails, the answer is not a success, or the body is not JSON — the
 *   server was reachable, so this is a real failure, never a skip.
 */
async function readLiveJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
  if (!response.ok) {
    const body = await response.text().catch(() => "<unreadable body>");
    throw new Error(`GET ${url} answered ${response.status}: ${body}`);
  }
  return response.json();
}

/**
 * Reads the ids of the models llama-swap reports loaded (`<root>/running`, state `ready`).
 * Never calls a model.
 * @returns The loaded models' ids, in the order reported.
 * @throws When the report cannot be read or is not shaped `{ running: [{ model, state }] }`.
 */
async function loadedModelIds(): Promise<string[]> {
  const body = (await readLiveJson(RUNNING_URL)) as { running?: unknown };
  if (!Array.isArray(body.running)) {
    throw new Error(`GET ${RUNNING_URL} returned no "running" list: ${JSON.stringify(body)}`);
  }
  const entries = body.running as { model?: unknown; state?: unknown }[];
  // Only `ready` is loaded: a model still `starting` would answer only after its load, and a
  // `stopping` one may be gone by the time the app calls it (DEC-F018-5).
  return entries
    .filter((entry) => entry.state === "ready" && typeof entry.model === "string")
    .map((entry) => entry.model as string);
}

/**
 * Asks the live server to embed one short input with `TEST_EMBEDDING_MODEL` (`POST
 * <base>/embeddings`, under `EMBEDDING_LOAD_TIMEOUT_MS`), which makes llama-swap load the model
 * (DEC-F018-11). The embedding itself is discarded.
 * Side effect: llama-swap loads the embedding model, which evicts no other model.
 * @returns `true` when the server answered with a success status, `false` on a failure status,
 *   a connection failure or the timeout — never throws.
 */
async function loadEmbeddingModel(): Promise<boolean> {
  try {
    const response = await fetch(EMBEDDINGS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: TEST_EMBEDDING_MODEL, input: "load" }),
      signal: AbortSignal.timeout(EMBEDDING_LOAD_TIMEOUT_MS),
    });
    // Drain the body so the socket is freed; only the status matters here.
    await response.arrayBuffer().catch(() => undefined);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * For use inside a test: `requireLiveServer`, then ensures llama-swap's `<root>/running` reports
 * `TEST_EMBEDDING_MODEL` loaded (state `ready`). When it does not, makes one embedding request for
 * that model (`loadEmbeddingModel`, up to 120 s), which loads it, and reads `/running` again.
 * Skips the current test — reason naming `TEST_EMBEDDING_MODEL` and `LIVE_LLM_URL` — when that
 * load request fails or times out, or the model still is not reported `ready`. Never calls or
 * loads any other model (DEC-F018-11, superseding DEC-F018-5 in part).
 * Side effect: may make llama-swap load the embedding model, which evicts nothing.
 * @returns `TEST_EMBEDDING_MODEL`.
 * @throws Playwright's skip signal when the server is unreachable or the model cannot be loaded;
 *   an `Error` when `/running` cannot be read.
 */
export async function requireLoadedEmbeddingModel(): Promise<string> {
  await requireLiveServer();
  if ((await loadedModelIds()).includes(TEST_EMBEDDING_MODEL)) {
    return TEST_EMBEDDING_MODEL;
  }
  if (!(await loadEmbeddingModel())) {
    const reason = `embedding model ${TEST_EMBEDDING_MODEL} could not be loaded at ${LIVE_LLM_URL}`;
    test.skip(true, reason);
  }
  // Re-read rather than trust the 200: only a `ready` report counts as loaded (DEC-F018-11).
  if (!(await loadedModelIds()).includes(TEST_EMBEDDING_MODEL)) {
    test.skip(true, `embedding model ${TEST_EMBEDDING_MODEL} is not loaded at ${LIVE_LLM_URL}`);
  }
  return TEST_EMBEDDING_MODEL;
}

/**
 * For use inside a test: `requireLiveServer`, then returns the id of a model llama-swap's
 * `<root>/running` reports loaded (state `ready`) other than `TEST_EMBEDDING_MODEL`. Skips the
 * current test, reason naming `LIVE_LLM_URL`, when there is none. Never calls the model and
 * never makes llama-swap load one (DEC-F018-5).
 * @returns The loaded non-embedding model's id (the first one `/running` reports).
 * @throws Playwright's skip signal when the server is unreachable or no such model is loaded; an
 *   `Error` when `/running` cannot be read.
 */
export async function requireLoadedChatModel(): Promise<string> {
  await requireLiveServer();
  const loaded = await loadedModelIds();
  const chatModel = loaded.find((id) => id !== TEST_EMBEDDING_MODEL);
  if (chatModel === undefined) {
    const reason = `no loaded model other than ${TEST_EMBEDDING_MODEL} at ${LIVE_LLM_URL}`;
    test.skip(true, reason);
    // `test.skip(true, …)` ends the test by throwing; this only tells the type checker so.
    throw new Error(reason);
  }
  return chatModel;
}

/**
 * For use inside a test: `requireLiveServer`, then returns a model id from the live models
 * listing (`<root>/v1/models`) other than `TEST_EMBEDDING_MODEL`. The model need not be loaded:
 * it is only enabled, never called (DEC-F018-5).
 * @returns A listed non-embedding model's id (the first one listed).
 * @throws Playwright's skip signal when the server is unreachable; an `Error` when the listing
 *   cannot be read or holds no model other than the embedding model.
 */
export async function requireListedChatModel(): Promise<string> {
  await requireLiveServer();
  const body = (await readLiveJson(MODELS_URL)) as { data?: unknown };
  if (!Array.isArray(body.data)) {
    throw new Error(`GET ${MODELS_URL} returned no "data" list: ${JSON.stringify(body)}`);
  }
  const ids = (body.data as { id?: unknown }[])
    .map((entry) => entry.id)
    .filter((id): id is string => typeof id === "string");
  const chatModel = ids.find((id) => id !== TEST_EMBEDDING_MODEL);
  if (chatModel === undefined) {
    throw new Error(`GET ${MODELS_URL} lists no model other than ${TEST_EMBEDDING_MODEL}`);
  }
  return chatModel;
}
