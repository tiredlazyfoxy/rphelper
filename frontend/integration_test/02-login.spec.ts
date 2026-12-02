// Signing in and out against a configured test DB. `ensureAdmin` makes it independent of
// the bootstrap spec, so `npx playwright test login` works on its own.
import { expect, test } from "@playwright/test";
import { ADMIN, ensureAdmin, expectSignedInWorkspace, submitLogin } from "./fixtures.ts";

const SESSION_COOKIE = "rphelper_session";

test.beforeAll(async ({ request }) => {
  await ensureAdmin(request);
});

test("a signed-out visitor is sent to the login form", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/login/");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("wrong credentials show an error and start no session", async ({ page, context }) => {
  await page.goto("/login/");
  await submitLogin(page, ADMIN.username, "not-the-password");

  await expect(page.getByText("Could not sign in")).toBeVisible();
  await expect(page).toHaveURL("/login/");
  expect((await context.cookies()).map((c) => c.name)).not.toContain(SESSION_COOKIE);
});

test("an unknown user cannot sign in", async ({ page }) => {
  await page.goto("/login/");
  await submitLogin(page, "nobody", ADMIN.password);

  await expect(page.getByText("Could not sign in")).toBeVisible();
  await expect(page).toHaveURL("/login/");
});

test("valid credentials sign in to the workspace with an HttpOnly session", async ({ page, context }) => {
  await page.goto("/login/");
  await submitLogin(page, ADMIN.username, ADMIN.password);

  await expectSignedInWorkspace(page, ADMIN.username);
  const session = (await context.cookies()).find((c) => c.name === SESSION_COOKIE);
  expect(session, "session cookie").toBeDefined();
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Lax");
});

test("the session survives a reload", async ({ page }) => {
  await page.goto("/login/");
  await submitLogin(page, ADMIN.username, ADMIN.password);
  await expectSignedInWorkspace(page, ADMIN.username);

  await page.reload();
  await expectSignedInWorkspace(page, ADMIN.username);
});
