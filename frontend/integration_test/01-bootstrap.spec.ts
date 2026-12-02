// First run of a fresh instance: the test DB starts empty, and the bootstrap entry
// creates the first administrator. Runs first (file order) — it needs an unconfigured DB.
import { expect, test } from "@playwright/test";
import { ADMIN, expectSignedInWorkspace, isConfigured } from "./fixtures.ts";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  expect(
    await isConfigured(request),
    "the bootstrap spec needs a fresh, unconfigured test DB — it is wiped at the start of each run",
  ).toBe(false);
});

test("an unconfigured instance sends every entry to the setup offer", async ({ page }) => {
  for (const entry of ["/", "/login/"]) {
    await page.goto(entry);
    await expect(page).toHaveURL("/bootstrap/");
    await expect(page.getByRole("heading", { name: "This instance is not configured yet" })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Create administrator" })).toBeDisabled();
});

test("mismatched passwords keep the create form from submitting", async ({ page }) => {
  await page.goto("/bootstrap/");
  await page.getByLabel("Username").fill(ADMIN.username);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByLabel("Confirm password").fill(`${ADMIN.password}-typo`);
  await page.getByLabel("Confirm password").blur();

  await expect(page.getByText("The passwords do not match.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create administrator" })).toBeDisabled();
});

test("creating the first administrator initializes the DB and signs them in", async ({ page }) => {
  await page.goto("/bootstrap/");
  await page.getByLabel("Username").fill(ADMIN.username);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByLabel("Confirm password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Create administrator" }).click();

  await expectSignedInWorkspace(page, ADMIN.username);
  const me = await page.request.get("/api/me");
  expect(me.ok()).toBe(true);
  expect(await me.json()).toMatchObject({ username: ADMIN.username, role: "admin" });
  expect(await isConfigured(page.request)).toBe(true);
});

test("a configured instance refuses to be set up again", async ({ page, request }) => {
  await page.goto("/bootstrap/");
  await expect(page.getByRole("heading", { name: "This instance is already configured" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create administrator" })).toHaveCount(0);

  const again = await request.post("/api/bootstrap/create", {
    data: { username: "intruder", password: "whatever" },
  });
  expect(again.status()).toBe(409);
});
