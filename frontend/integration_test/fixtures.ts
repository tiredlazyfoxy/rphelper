// Shared helpers for the browser suite. Every call goes through the stack that
// `playwright.config.ts` boots, so it reads and writes the test DB only (see AGENTS.md).
import {
  expect,
  type APIRequest,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { TEST_UI_PORT } from "./ports.ts";

/** The administrator every spec signs in as; created by the bootstrap spec or `ensureAdmin`. */
export const ADMIN = { username: "admin", password: "admin-test-password" } as const;

/** True when the instance behind the test DB already has its first administrator. */
export async function isConfigured(request: APIRequestContext): Promise<boolean> {
  const response = await request.get("/api/health");
  expect(response.ok(), "GET /api/health").toBe(true);
  const body = (await response.json()) as { configured?: unknown };
  return body.configured === true;
}

/**
 * Makes sure the test DB holds the `ADMIN` account, creating it through the bootstrap API
 * when the instance is still unconfigured. Lets a spec run on its own, in any order.
 */
export async function ensureAdmin(request: APIRequestContext): Promise<void> {
  if (await isConfigured(request)) {
    return;
  }
  const response = await request.post("/api/bootstrap/create", { data: ADMIN });
  // 409 `already_configured`: another spec got there first — the account exists either way.
  expect([201, 409], `POST /api/bootstrap/create answered ${response.status()}`).toContain(
    response.status(),
  );
}

/** Fills and submits the login form; the page must already be on `/login/`. */
export async function submitLogin(page: Page, username: string, password: string): Promise<void> {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Asserts the page is the `app` workspace, signed in as `username`. */
export async function expectSignedInWorkspace(page: Page, username: string): Promise<void> {
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("navigation", { name: "Workspace navigation" })).toBeVisible();
  await expect(page.getByRole("button", { name: "User menu" })).toContainText(username);
}

/**
 * The suite's UI origin (Vite on `TEST_UI_PORT`, proxying `/api` to the test backend). Every
 * helper that builds its own request or browser context uses it as `baseURL`, so relative URLs
 * resolve here and never to the dev pair. Same value as the Playwright config's `baseURL`.
 */
export const TEST_UI_ORIGIN = `http://localhost:${TEST_UI_PORT}`;

/** An account role as the API and the Users page name it. */
export type Role = "roleplayer" | "admin";

/** Who a session belongs to, as `GET /api/me` reports it. */
export interface Identity {
  username: string;
  role: Role;
}

/** An account created through the admin API. Ids are strings on the wire. */
export interface CreatedUser {
  id: string;
  username: string;
  role: Role;
}

/**
 * The entry a document settled in: the admin shell (`data-entry="admin"` mounted), the login
 * page (its heading shown), or the app workspace (its user menu trigger shown).
 */
export type Entry = "admin" | "login" | "app";

/** Per-process sequence number mixed into `uniqueUsername`. */
let uniqueCounter = 0;

/**
 * Returns a username no other call in this run returns: `prefix` plus a random/time suffix,
 * valid as a login username.
 * @param prefix A short prefix naming the test's role for the account (e.g. `"rp"`).
 * @returns The unique username.
 */
export function uniqueUsername(prefix: string): string {
  // Time (base 36) keeps names distinct across runs on a reused DB; the per-process counter
  // guarantees distinctness inside one run even within the same millisecond; the random tail
  // guards against two worker processes sharing a millisecond and a counter value.
  uniqueCounter += 1;
  const random = Math.floor(Math.random() * 36 ** 3).toString(36);
  return `${prefix}-${Date.now().toString(36)}${uniqueCounter.toString(36)}${random}`;
}


/**
 * Builds the error a setup helper throws when the API does not answer as required, including
 * the status and the response body so a failed precondition explains itself.
 * @param what The call that failed (method and path).
 * @param response The answer received.
 * @returns The error to throw.
 */
async function apiFailure(what: string, response: APIResponse): Promise<Error> {
  const body = await response.text().catch(() => "<unreadable body>");
  return new Error(`${what} answered ${response.status()}: ${body}`);
}

/**
 * Narrows a role string from the wire to `Role`.
 * @param value The `role` field as received.
 * @param what The call it came from, for the error message.
 * @returns The role.
 * @throws When the value is not one of the two roles.
 */
function toRole(value: unknown, what: string): Role {
  if (value === "roleplayer" || value === "admin") {
    return value;
  }
  throw new Error(`${what} returned an unknown role: ${JSON.stringify(value)}`);
}

/**
 * Signs in through `POST /api/auth/login` and returns a standalone API request context, based at
 * `TEST_UI_ORIGIN`, carrying that session's cookie. The caller disposes it.
 * @param factory Playwright's request factory (the `playwright.request` fixture).
 * @param username The account's username.
 * @param password The account's password.
 * @returns The signed-in API session.
 * @throws When the login is refused (any non-success answer); the context is disposed first.
 */
export async function newApiSession(
  factory: APIRequest,
  username: string,
  password: string,
): Promise<APIRequestContext> {
  const session = await factory.newContext({ baseURL: TEST_UI_ORIGIN });
  // The login answer's Set-Cookie lands in this context's own storage, so every later call
  // through `session` carries the session cookie.
  const response = await session.post("/api/auth/login", { data: { username, password } });
  if (!response.ok()) {
    const error = await apiFailure(`POST /api/auth/login as ${username}`, response);
    await session.dispose();
    throw error;
  }
  return session;
}

/**
 * Ensures the `ADMIN` account exists (via `ensureAdmin`) and returns `newApiSession` for it.
 * The caller disposes it.
 * @param factory Playwright's request factory (the `playwright.request` fixture).
 * @returns An API session signed in as `ADMIN`.
 * @throws When the admin cannot be ensured or the login is refused.
 */
export async function adminApiSession(factory: APIRequest): Promise<APIRequestContext> {
  // `ensureAdmin` needs a request context of its own; a short-lived anonymous one keeps the
  // bootstrap call from leaving anything behind.
  const anonymous = await factory.newContext({ baseURL: TEST_UI_ORIGIN });
  try {
    await ensureAdmin(anonymous);
  } finally {
    await anonymous.dispose();
  }
  return newApiSession(factory, ADMIN.username, ADMIN.password);
}

/**
 * Creates an account through `POST /api/admin/users`.
 * @param admin An API session signed in as an administrator.
 * @param user The account to create.
 * @returns The created account's id, username and role.
 * @throws On any non-success answer.
 */
export async function createUserViaApi(
  admin: APIRequestContext,
  user: { username: string; password: string; role: Role },
): Promise<CreatedUser> {
  const what = `POST /api/admin/users (${user.username})`;
  const response = await admin.post("/api/admin/users", { data: user });
  if (!response.ok()) {
    throw await apiFailure(what, response);
  }
  const body = (await response.json()) as { id?: unknown; username?: unknown; role?: unknown };
  return {
    // Ids are strings on the wire; `String` only guards against a numeric id slipping through.
    id: String(body.id),
    username: String(body.username),
    role: toRole(body.role, what),
  };
}

/**
 * Disables an account through `POST /api/admin/users/{id}/disable` (which revokes its sessions).
 * @param admin An API session signed in as an administrator.
 * @param userId The account's id.
 * @throws On any non-success answer.
 */
export async function disableUserViaApi(admin: APIRequestContext, userId: string): Promise<void> {
  const path = `/api/admin/users/${encodeURIComponent(userId)}/disable`;
  const response = await admin.post(path);
  if (!response.ok()) {
    throw await apiFailure(`POST ${path}`, response);
  }
}

/**
 * Creates a character owned by the session's user through `POST /api/characters`.
 * @param session An API session signed in as the owning user.
 * @param name The character's name.
 * @returns The created character's id.
 * @throws On any non-success answer.
 */
export async function createCharacterViaApi(
  session: APIRequestContext,
  name: string,
): Promise<string> {
  const response = await session.post("/api/characters", { data: { name } });
  if (!response.ok()) {
    throw await apiFailure(`POST /api/characters (${name})`, response);
  }
  const body = (await response.json()) as { id?: unknown };
  return String(body.id);
}

/**
 * Reports whether `POST /api/auth/login` accepts the credentials. Leaves no session or request
 * context behind.
 * @param factory Playwright's request factory (the `playwright.request` fixture).
 * @param username The username to try.
 * @param password The password to try.
 * @returns `true` when the login is accepted, `false` when it is refused (400).
 * @throws On an answer that is neither an acceptance nor a refusal.
 */
export async function canSignIn(
  factory: APIRequest,
  username: string,
  password: string,
): Promise<boolean> {
  // A throwaway context: any cookie an accepted login sets dies with it on dispose.
  const probe = await factory.newContext({ baseURL: TEST_UI_ORIGIN });
  try {
    const response = await probe.post("/api/auth/login", { data: { username, password } });
    if (response.ok()) {
      return true;
    }
    // Wrong password, unknown user and disabled user all answer 400 `invalid_credentials`.
    if (response.status() === 400) {
      return false;
    }
    throw await apiFailure(`POST /api/auth/login as ${username}`, response);
  } finally {
    await probe.dispose();
  }
}

/**
 * Reads who a session belongs to through `GET /api/me` (DEC-F017-7).
 * @param request Any request context: a browser context's `request` (shares its cookie jar) or
 *   an API session.
 * @returns `{ username, role }` on 200, `null` on 401.
 * @throws On any other answer.
 */
export async function currentIdentity(request: APIRequestContext): Promise<Identity | null> {
  const response = await request.get("/api/me");
  if (response.status() === 401) {
    return null;
  }
  if (response.status() !== 200) {
    throw await apiFailure("GET /api/me", response);
  }
  const body = (await response.json()) as { username?: unknown; role?: unknown };
  return { username: String(body.username), role: toRole(body.role, "GET /api/me") };
}

/**
 * Opens a new browser context, `baseURL` `TEST_UI_ORIGIN`, whose cookie jar holds a fresh
 * session for the user. The caller opens pages in it and closes it.
 * @param browser The test's browser.
 * @param username The account's username.
 * @param password The account's password.
 * @returns The signed-in browser context.
 * @throws When the login is refused; the context is closed first.
 */
export async function newSignedInContext(
  browser: Browser,
  username: string,
  password: string,
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: TEST_UI_ORIGIN });
  // `context.request` shares the context's cookie jar, so the session cookie the login sets is
  // the one every page of this context sends (DEC-F017-2: API sign-in, not the login page).
  const response = await context.request.post("/api/auth/login", {
    data: { username, password },
  });
  if (!response.ok()) {
    const error = await apiFailure(`POST /api/auth/login as ${username}`, response);
    await context.close();
    throw error;
  }
  return context;
}

/**
 * How long `currentEntry` waits for a document to settle. Covers the admin gate's `/api/me`
 * round-trip plus a cross-document redirect and the target entry's first render on the Vite dev
 * server, which compiles modules on first request.
 */
const ENTRY_SETTLE_TIMEOUT_MS = 15_000;

/**
 * Waits until the page's document has settled into one of the three entries and reports which
 * (see `Entry`).
 * @param page A page that has navigated.
 * @returns `"admin"`, `"login"` or `"app"`.
 * @throws When none settles within the timeout.
 */
export async function currentEntry(page: Page): Promise<Entry> {
  const markers: [Entry, Locator][] = [
    ["admin", page.locator('[data-entry="admin"]')],
    ["login", page.getByRole("heading", { name: "Welcome back" })],
    ["app", page.getByRole("button", { name: "User menu" })],
  ];
  const anyMarker = markers[0][1].or(markers[1][1]).or(markers[2][1]).first();
  const deadline = Date.now() + ENTRY_SETTLE_TIMEOUT_MS;
  // A loop, not a single wait: a marker can be seen just as its document is navigated away
  // (e.g. a gate redirect committing between the wait and the check), in which case no marker
  // is visible at the check and the wait is repeated on the next document.
  while (Date.now() < deadline) {
    try {
      await anyMarker.waitFor({ state: "visible", timeout: Math.max(1, deadline - Date.now()) });
    } catch {
      break;
    }
    for (const [entry, marker] of markers) {
      if (await marker.first().isVisible()) {
        return entry;
      }
    }
  }
  throw new Error(
    `The page (${page.url()}) settled into no entry (admin shell, login page or app workspace) ` +
      `within ${ENTRY_SETTLE_TIMEOUT_MS} ms`,
  );
}

/**
 * Navigates the page to `/admin` and reports where the admin gate left it (`currentEntry`).
 * @param page Any page.
 * @returns The entry the document settled in.
 * @throws When none settles within the timeout.
 */
export async function gotoAdmin(page: Page): Promise<Entry> {
  // `commit`, not `load`: the gate may redirect (to `/login` or `/`) before the admin document's
  // load event, and `goto` would then fail as "interrupted by another navigation". After commit
  // the old document is gone, so `currentEntry` only ever sees the gate's outcome.
  await page.goto("/admin", { waitUntil: "commit" });
  return currentEntry(page);
}

/**
 * The open user menu's item locator. Mantine renders the dropdown (portalled) as `role="menu"`
 * with `role="menuitem"` items; only one menu is open at a time on the workspace.
 */
function userMenuItems(page: Page): Locator {
  return page.getByRole("menu").getByRole("menuitem");
}

/**
 * Opens the user menu unless it is already open, and waits until its items are shown.
 * Clicking the trigger of an open Mantine menu would close it, hence the check.
 * @param page A page showing the app workspace.
 * @throws When the trigger cannot be found or the menu never opens.
 */
async function ensureUserMenuOpen(page: Page): Promise<void> {
  if (!(await page.getByRole("menu").isVisible())) {
    await page.getByRole("button", { name: "User menu" }).click();
  }
  await userMenuItems(page).first().waitFor({ state: "visible" });
}

/**
 * Opens the app workspace's user menu and reads its items; the menu is left open.
 * @param page A page showing the app workspace.
 * @returns The visible item labels in order.
 * @throws When the user menu trigger cannot be found or the menu never opens.
 */
export async function openUserMenu(page: Page): Promise<string[]> {
  await ensureUserMenuOpen(page);
  const labels = await userMenuItems(page).allInnerTexts();
  return labels.map((label) => label.trim());
}

/**
 * Opens the user menu if it is closed and activates the item labelled `label` (for
 * "Admin area" this performs the real cross-document navigation). For a link item, returns once
 * the navigation has committed, so the next read sees the new document, not the workspace.
 * @param page A page showing the app workspace.
 * @param label The item's visible label.
 * @throws When the menu or the item cannot be found.
 */
export async function chooseUserMenuItem(page: Page, label: string): Promise<void> {
  await ensureUserMenuOpen(page);
  const item = page.getByRole("menu").getByRole("menuitem", { name: label, exact: true });
  await item.waitFor({ state: "visible" });
  const isLink = await item.evaluate(
    (element) => element.tagName === "A" && element.hasAttribute("href"),
  );
  if (!isLink) {
    await item.click();
    return;
  }
  // Registered before the click so the commit cannot be missed; without this wait a following
  // `currentEntry` could still see the old workspace's user menu and report "app".
  const committed = page.waitForEvent("framenavigated", {
    predicate: (frame) => frame === page.mainFrame(),
  });
  await item.click();
  await committed;
}

/** An LLM server connection's provider kind, as the admin API and the Kind badge name it. */
export type LlmServerKind = "llamaswap" | "openai";

/** A connection test's outcome, as the admin API reports it (the closed four-value taxonomy). */
export type LlmProbeOutcome = "reachable" | "unreachable" | "auth_failed" | "model_list_empty";

/**
 * One registered LLM server as `GET /api/admin/llm-servers` reports it, wire fields mapped to the
 * suite's names. Ids are strings on the wire. `embeddingModelName` / `embeddingDim` are set only
 * on the server holding the instance-wide embedding designation. `lastTest` is `null` when the
 * connection was never tested; otherwise its `ok` flag and outcome (`"reachable"` when ok).
 */
export interface LlmServer {
  id: string;
  name: string;
  kind: LlmServerKind;
  baseUrl: string;
  hasApiKey: boolean;
  enabledModelNames: string[];
  embeddingModelName: string | null;
  embeddingDim: number | null;
  lastTest: { ok: boolean; outcome: LlmProbeOutcome } | null;
}

/** One model a signed-in user can select (`GET /api/models`), keyed by server name and model name. */
export interface SelectableModel {
  serverName: string;
  modelName: string;
}

/** The admin LLM-server list route; every server route hangs off it. */
const LLM_SERVERS_PATH = "/api/admin/llm-servers";

/**
 * A path under one server's route, with the id URL-encoded.
 * @param serverId The server's id.
 * @param suffix The sub-route (e.g. `"/models"`), or `""` for the server itself.
 * @returns The path.
 */
function llmServerPath(serverId: string, suffix = ""): string {
  return `${LLM_SERVERS_PATH}/${encodeURIComponent(serverId)}${suffix}`;
}

/** One server exactly as the admin API sends it (only the fields the suite reads). */
interface LlmServerWire {
  id?: unknown;
  name?: unknown;
  kind?: unknown;
  base_url?: unknown;
  has_api_key?: unknown;
  enabled_model_names?: unknown;
  embedding_model_name?: unknown;
  embedding_dim?: unknown;
  last_test_at?: unknown;
  last_test_ok?: unknown;
  last_test_error?: unknown;
}

/**
 * Narrows a probe outcome from the wire to `LlmProbeOutcome`.
 * @param value The outcome as received.
 * @param what The call it came from, for the error message.
 * @returns The outcome.
 * @throws When the value is not one of the four outcomes.
 */
function toProbeOutcome(value: unknown, what: string): LlmProbeOutcome {
  if (
    value === "reachable" ||
    value === "unreachable" ||
    value === "auth_failed" ||
    value === "model_list_empty"
  ) {
    return value;
  }
  throw new Error(`${what} returned an unknown test outcome: ${JSON.stringify(value)}`);
}

/**
 * Maps one wire server onto `LlmServer`.
 * @param wire The server as received.
 * @param what The call it came from, for error messages.
 * @returns The suite's row.
 * @throws When the kind or the last test's outcome is not one the suite knows.
 */
function toLlmServer(wire: LlmServerWire, what: string): LlmServer {
  if (wire.kind !== "llamaswap" && wire.kind !== "openai") {
    throw new Error(`${what} returned an unknown server kind: ${JSON.stringify(wire.kind)}`);
  }
  let lastTest: LlmServer["lastTest"] = null;
  // Never tested = no `last_test_at`. Once tested, `last_test_error` carries the outcome when not
  // ok and is null when ok, so "reachable" is implied by the ok flag.
  if (wire.last_test_at !== null && wire.last_test_at !== undefined) {
    const ok = wire.last_test_ok === true;
    lastTest = { ok, outcome: ok ? "reachable" : toProbeOutcome(wire.last_test_error, what) };
  }
  return {
    // Ids are strings on the wire; `String` only guards against a numeric id slipping through.
    id: String(wire.id),
    name: String(wire.name),
    kind: wire.kind,
    baseUrl: String(wire.base_url),
    hasApiKey: wire.has_api_key === true,
    enabledModelNames: Array.isArray(wire.enabled_model_names)
      ? wire.enabled_model_names.map(String)
      : [],
    embeddingModelName:
      typeof wire.embedding_model_name === "string" ? wire.embedding_model_name : null,
    embeddingDim: typeof wire.embedding_dim === "number" ? wire.embedding_dim : null,
    lastTest,
  };
}

/**
 * Registers an LLM server connection through `POST /api/admin/llm-servers`. Names are not unique
 * on the server; callers pass a run-unique one (DEC-F018-7).
 * @param admin An API session signed in as an administrator.
 * @param server The connection: name, kind, base URL and an optional `$`-pointer to the API key.
 * @returns The registered server's row.
 * @throws On any non-success answer.
 */
export async function registerServerViaApi(
  admin: APIRequestContext,
  server: { name: string; kind: LlmServerKind; baseUrl: string; apiKeyRef?: string },
): Promise<LlmServer> {
  const what = `POST ${LLM_SERVERS_PATH} (${server.name})`;
  const data: Record<string, string> = {
    name: server.name,
    kind: server.kind,
    base_url: server.baseUrl,
  };
  // Omitted, not sent as null/empty: an absent pointer means "no API key".
  if (server.apiKeyRef !== undefined) {
    data.api_key_ref = server.apiKeyRef;
  }
  const response = await admin.post(LLM_SERVERS_PATH, { data });
  if (!response.ok()) {
    throw await apiFailure(what, response);
  }
  return toLlmServer((await response.json()) as LlmServerWire, what);
}

/**
 * Deletes an LLM server through `DELETE /api/admin/llm-servers/{id}` (which also removes any
 * embedding designation it held). A server that is already gone is not an error (DEC-F018-7).
 * @param admin An API session signed in as an administrator.
 * @param serverId The server's id.
 * @throws On any failure other than the server being absent.
 */
export async function deleteServerViaApi(admin: APIRequestContext, serverId: string): Promise<void> {
  const path = llmServerPath(serverId);
  const response = await admin.delete(path);
  // 404: already deleted (e.g. by the test itself) — cleanup is idempotent (DEC-F018-7).
  if (response.ok() || response.status() === 404) {
    return;
  }
  throw await apiFailure(`DELETE ${path}`, response);
}

/**
 * Reads every registered LLM server through `GET /api/admin/llm-servers`.
 * @param admin An API session signed in as an administrator.
 * @returns Every server's row, in list order.
 * @throws On any non-success answer.
 */
export async function listServersViaApi(admin: APIRequestContext): Promise<LlmServer[]> {
  const what = `GET ${LLM_SERVERS_PATH}`;
  const response = await admin.get(LLM_SERVERS_PATH);
  if (!response.ok()) {
    throw await apiFailure(what, response);
  }
  const body = (await response.json()) as { servers?: LlmServerWire[] };
  return (body.servers ?? []).map((wire) => toLlmServer(wire, what));
}

/**
 * Makes exactly `modelNames` the server's enabled models through
 * `POST /api/admin/llm-servers/{id}/models` (replaces the set; `[]` enables none). Never calls a
 * model.
 * @param admin An API session signed in as an administrator.
 * @param serverId The server's id.
 * @param modelNames The complete set of model names to enable.
 * @throws On any non-success answer.
 */
export async function setEnabledModelsViaApi(
  admin: APIRequestContext,
  serverId: string,
  modelNames: string[],
): Promise<void> {
  const path = llmServerPath(serverId, "/models");
  const response = await admin.post(path, { data: { model_names: modelNames } });
  if (!response.ok()) {
    throw await apiFailure(`POST ${path}`, response);
  }
}

/**
 * Designates `modelName` on the server as the instance-wide embedding model through
 * `POST /api/admin/llm-servers/{id}/embedding-model` (clearing any designation elsewhere).
 * Side effect: the app calls the model on the server to measure its dimension.
 * @param admin An API session signed in as an administrator.
 * @param serverId The server's id.
 * @param modelName The model to designate.
 * @returns The updated server row.
 * @throws On any non-success answer, a refused designation (502 `llm_unreachable`) included.
 */
export async function designateEmbeddingViaApi(
  admin: APIRequestContext,
  serverId: string,
  modelName: string,
): Promise<LlmServer> {
  const path = llmServerPath(serverId, "/embedding-model");
  const what = `POST ${path} (${modelName})`;
  const response = await admin.post(path, { data: { model_name: modelName } });
  if (!response.ok()) {
    throw await apiFailure(what, response);
  }
  return toLlmServer((await response.json()) as LlmServerWire, what);
}

/**
 * Clears the server's embedding designation through
 * `DELETE /api/admin/llm-servers/{id}/embedding-model`.
 * @param admin An API session signed in as an administrator.
 * @param serverId The server's id.
 * @throws On any non-success answer.
 */
export async function clearEmbeddingViaApi(admin: APIRequestContext, serverId: string): Promise<void> {
  const path = llmServerPath(serverId, "/embedding-model");
  const response = await admin.delete(path);
  if (!response.ok()) {
    throw await apiFailure(`DELETE ${path}`, response);
  }
}

/**
 * Clears the embedding designation on whichever server holds one (read from
 * `listServersViaApi`); does nothing when no server does.
 * @param admin An API session signed in as an administrator.
 * @throws When the list cannot be read or the clear fails.
 */
export async function clearAnyEmbeddingViaApi(admin: APIRequestContext): Promise<void> {
  const servers = await listServersViaApi(admin);
  // A loop, not `find`: the designation is instance-wide and single, but clearing every holder
  // costs nothing and leaves no designation behind even if that invariant were ever broken.
  for (const server of servers) {
    if (server.embeddingModelName !== null) {
      await clearEmbeddingViaApi(admin, server.id);
    }
  }
}

/**
 * Reads the models the session's user can select through `GET /api/models` (every enabled model
 * on any server).
 * @param session Any signed-in API session.
 * @returns The selectable models as `{ serverName, modelName }` pairs, in the order received.
 * @throws On any non-success answer.
 */
export async function selectableModelsViaApi(session: APIRequestContext): Promise<SelectableModel[]> {
  const response = await session.get("/api/models");
  if (!response.ok()) {
    throw await apiFailure("GET /api/models", response);
  }
  const body = (await response.json()) as {
    models?: { server_name?: unknown; model_name?: unknown }[];
  };
  return (body.models ?? []).map((model) => ({
    serverName: String(model.server_name),
    modelName: String(model.model_name),
  }));
}

/**
 * Opens the character screen `/characters/<characterId>`, its "Configuration" tab, and the
 * "Model" select; reads the option labels (`<model> (<server>)` per enabled model, plus
 * "First enabled model"); then closes the dropdown without choosing anything — choosing saves
 * (DEC-F018-7).
 * Side effect: the page navigates to the character screen and is left there, on the
 * Configuration tab.
 * @param page A page whose browser context is signed in as the character's owner.
 * @param characterId The character's id.
 * @returns The Model select's option labels, in order.
 * @throws When the screen, the tab or the select cannot be found, or the dropdown never opens.
 */
export async function readCharacterModelOptions(page: Page, characterId: string): Promise<string[]> {
  // `commit` + `currentEntry`, the suite's navigation rule: the app entry redirects a signed-out
  // visitor to the login page before `load`.
  await page.goto(`/characters/${encodeURIComponent(characterId)}`, { waitUntil: "commit" });
  const entry = await currentEntry(page);
  if (entry !== "app") {
    throw new Error(`Opening character ${characterId} landed on the "${entry}" entry, not the app`);
  }
  await page.getByRole("tab", { name: "Configuration", exact: true }).click();
  // Scoped to the panel: every tab panel stays mounted, and other panels may carry their own
  // labelled controls. The Select only renders once the configuration and `GET /api/models` have
  // both loaded (a Loader before), so waiting for it waits for the model list.
  const panel = page.getByRole("tabpanel", { name: "Configuration", exact: true });
  const select = panel.getByLabel("Model", { exact: true });
  await select.waitFor({ state: "visible" });
  await select.click();
  // Mantine portals the dropdown as a `listbox`; only this Select is open.
  const options = page.getByRole("listbox").getByRole("option");
  await options.first().waitFor({ state: "visible" });
  const labels = await options.allTextContents();
  // Escape closes the dropdown without choosing: choosing an option saves at once.
  await page.keyboard.press("Escape");
  await page.getByRole("listbox").waitFor({ state: "hidden" });
  return labels.map((label) => label.trim());
}

/**
 * Starts a session for the character through `POST /api/characters/{id}/sessions` with an empty
 * body (fast/020, DEC-F020-9).
 * @param session An API session signed in as the character's owner.
 * @param characterId The character's id.
 * @returns The new session's id (a decimal string).
 * @throws On any non-success answer.
 */
export async function startSessionViaApi(
  session: APIRequestContext,
  characterId: string,
): Promise<string> {
  const path = `/api/characters/${encodeURIComponent(characterId)}/sessions`;
  const response = await session.post(path, { data: {} });
  if (!response.ok()) {
    throw await apiFailure(`POST ${path}`, response);
  }
  const body = (await response.json()) as { id?: unknown };
  // Ids are strings on the wire; `String` only guards against a numeric id slipping through.
  return String(body.id);
}

/**
 * Sets a session's name through `PATCH /api/sessions/{id}`. Without a name the session's title
 * heading shows a date, so a spec that finds the heading by name sets one first (DEC-F020-12).
 * @param session An API session signed in as the session's owner.
 * @param sessionId The session's id.
 * @param name The name to set.
 * @throws On any non-success answer.
 */
export async function nameSessionViaApi(
  session: APIRequestContext,
  sessionId: string,
  name: string,
): Promise<void> {
  const path = `/api/sessions/${encodeURIComponent(sessionId)}`;
  const response = await session.patch(path, { data: { name } });
  if (!response.ok()) {
    throw await apiFailure(`PATCH ${path}`, response);
  }
}

/**
 * Files one partner entry through `POST /api/sessions/{id}/entries`. The entry is born settled and
 * needs no LLM or embedding model (with none, the call degrades rather than fails).
 * @param session An API session signed in as the session's owner.
 * @param sessionId The session's id.
 * @param text The entry's text.
 * @throws On any non-success answer.
 */
export async function filePartnerEntryViaApi(
  session: APIRequestContext,
  sessionId: string,
  text: string,
): Promise<void> {
  const path = `/api/sessions/${encodeURIComponent(sessionId)}/entries`;
  const response = await session.post(path, { data: { kind: "partner", text } });
  if (!response.ok()) {
    throw await apiFailure(`POST ${path}`, response);
  }
}

/**
 * Navigates the page to the session screen `/sessions/<sessionId>` and reports which entry the
 * document settled in (`currentEntry`). Uses the `commit` wait: the app entry may redirect a
 * signed-out visitor to the login page before `load`.
 * @param page A page, normally in a browser context signed in as the session's owner.
 * @param sessionId The session's id.
 * @returns The entry the document settled in.
 * @throws When none settles within the timeout.
 */
export async function openSessionScreen(page: Page, sessionId: string): Promise<Entry> {
  await page.goto(`/sessions/${encodeURIComponent(sessionId)}`, { waitUntil: "commit" });
  return currentEntry(page);
}

/** The `app` workspace's scroll container's scroll position and sizes, in CSS pixels. */
export interface StreamScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * The `app` workspace's scroll container. The page itself does not scroll; `.app-stream` does,
 * and it has no role or label, hence the one class selector (DEC-F020-11, DEC-F020-12).
 */
function appStream(page: Page): Locator {
  return page.locator(".app-stream");
}

/**
 * Reads `.app-stream`'s scroll top, scroll height and client height.
 * @param page A page showing the app workspace.
 * @returns The metrics as read now.
 * @throws When `.app-stream` cannot be found.
 */
export async function readStreamScrollMetrics(page: Page): Promise<StreamScrollMetrics> {
  return appStream(page).evaluate((element) => ({
    scrollTop: element.scrollTop,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
}

/**
 * Scrolls `.app-stream` to its end and reads its metrics afterwards.
 * @param page A page showing the app workspace.
 * @returns The metrics read after the scroll has been laid out.
 * @throws When `.app-stream` cannot be found.
 */
export async function scrollStreamToBottom(page: Page): Promise<StreamScrollMetrics> {
  await appStream(page).evaluate(async (element) => {
    // `instant`, so a CSS `scroll-behavior: smooth` cannot leave the scroll mid-animation; then two
    // animation frames, so the boxes read next reflect the scrolled layout.
    element.scrollTo({ top: element.scrollHeight, behavior: "instant" });
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  });
  return readStreamScrollMetrics(page);
}

/** A drift-report row's status, as the admin database API reports it. */
export type DriftStatus = "in_sync" | "missing" | "drifted";

/** One index as the drift report sends it: its columns in index order and its unique flag. */
export interface DriftIndex {
  columns: string[];
  unique: boolean;
}

/**
 * One table's row of `GET /api/admin/database/tables`, wire fields mapped to the suite's names:
 * the table name, its status, the missing / extra column names, the names of the columns whose
 * declared type or nullability differ (`changed_columns[].name`), and the missing / extra explicit
 * indexes as reported.
 */
export interface DriftReportRow {
  tableName: string;
  status: DriftStatus;
  missingColumns: string[];
  extraColumns: string[];
  changedColumns: string[];
  missingIndexes: DriftIndex[];
  extraIndexes: DriftIndex[];
}

/** The admin drift-report route; each table's Create / Sync hangs off it. */
const DRIFT_TABLES_PATH = "/api/admin/database/tables";

/** One drift-report row exactly as the admin API sends it (only the fields the suite reads). */
interface DriftRowWire {
  table_name?: unknown;
  status?: unknown;
  missing_columns?: unknown;
  extra_columns?: unknown;
  changed_columns?: unknown;
  missing_indexes?: unknown;
  extra_indexes?: unknown;
}

/**
 * A wire list of names as strings; anything that is not an array reads as empty.
 * @param value The list as received.
 * @returns The names.
 */
function toNames(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

/**
 * A wire list of indexes (`{columns, unique}`) as `DriftIndex`es; a non-array reads as empty.
 * @param value The list as received.
 * @returns The indexes, in the order received.
 */
function toDriftIndexes(value: unknown): DriftIndex[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((index: { columns?: unknown; unique?: unknown }) => ({
    columns: toNames(index.columns),
    unique: index.unique === true,
  }));
}

/**
 * Maps one wire row onto `DriftReportRow`.
 * @param wire The row as received.
 * @param what The call it came from, for the error message.
 * @returns The suite's row; `changedColumns` holds the changed columns' names only.
 * @throws When the status is not one of the three the suite knows.
 */
function toDriftReportRow(wire: DriftRowWire, what: string): DriftReportRow {
  if (wire.status !== "in_sync" && wire.status !== "missing" && wire.status !== "drifted") {
    throw new Error(`${what} returned an unknown table status: ${JSON.stringify(wire.status)}`);
  }
  const changed: unknown[] = Array.isArray(wire.changed_columns) ? wire.changed_columns : [];
  return {
    tableName: String(wire.table_name),
    status: wire.status,
    missingColumns: toNames(wire.missing_columns),
    extraColumns: toNames(wire.extra_columns),
    changedColumns: changed.map((column) => String((column as { name?: unknown }).name)),
    missingIndexes: toDriftIndexes(wire.missing_indexes),
    extraIndexes: toDriftIndexes(wire.extra_indexes),
  };
}

/**
 * Reads the drift report through `GET /api/admin/database/tables`.
 * @param admin An API session signed in as an administrator.
 * @returns The report's rows, in report (registry) order.
 * @throws On any non-success answer, or a status the suite does not know.
 */
export async function driftReportViaApi(admin: APIRequestContext): Promise<DriftReportRow[]> {
  const what = `GET ${DRIFT_TABLES_PATH}`;
  const response = await admin.get(DRIFT_TABLES_PATH);
  if (!response.ok()) {
    throw await apiFailure(what, response);
  }
  const body = (await response.json()) as { tables?: DriftRowWire[] };
  return (body.tables ?? []).map((wire) => toDriftReportRow(wire, what));
}

/**
 * Puts the test DB's schema back to the declared shape through the app's own Sync
 * (DEC-F019-4): reads the drift report and calls `POST /api/admin/database/tables/<t>/sync` for
 * every table it lists as not in sync, one at a time, so the whole report reads in sync afterwards.
 * Side effect: the app rebuilds every out-of-sync table (an extra column and its data are dropped).
 * @param admin An API session signed in as an administrator.
 * @throws When reading the report or any Sync answers non-success, or a Sync answers with the
 *   table still not in sync.
 */
export async function restoreSchemaViaApi(admin: APIRequestContext): Promise<void> {
  const report = await driftReportViaApi(admin);
  // One at a time, in report order: each Sync is its own transaction on the shared file, and a
  // failure stops the restore at the table that could not be repaired (DEC-F019-4: never silent).
  // Sync, not Create, for a missing table too: Sync creates a missing table (DEC-007-4).
  for (const row of report) {
    if (row.status === "in_sync") {
      continue;
    }
    const path = `${DRIFT_TABLES_PATH}/${encodeURIComponent(row.tableName)}/sync`;
    const response = await admin.post(path);
    if (!response.ok()) {
      throw await apiFailure(`POST ${path}`, response);
    }
    // Sync answers the table's re-derived row; one that is still not in sync is a failed restore
    // even though the call itself succeeded.
    const synced = toDriftReportRow((await response.json()) as DriftRowWire, `POST ${path}`);
    if (synced.status !== "in_sync") {
      throw new Error(`POST ${path} left ${row.tableName} ${synced.status}`);
    }
  }
}
