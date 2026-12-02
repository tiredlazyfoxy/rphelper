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
