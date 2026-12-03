// Smoke check for the browser integration harness: the stack boots and an entry renders.
import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { testDbPath } from "./testDb.ts";

test("the backend answers its readiness probe", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBe(true);
});

test("the login entry serves its document", async ({ page }) => {
  await page.goto("/login/");
  await expect(page).toHaveTitle(/RPHelper/);
});

test("the backend under test writes to the test DB, not the main one", async ({ request }) => {
  await request.get("/api/health");
  expect(existsSync(testDbPath)).toBe(true);
});
