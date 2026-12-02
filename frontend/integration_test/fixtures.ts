// Shared helpers for the browser suite. Every call goes through the stack that
// `playwright.config.ts` boots, so it reads and writes the test DB only (see AGENTS.md).
import { expect, type APIRequestContext, type Page } from "@playwright/test";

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
