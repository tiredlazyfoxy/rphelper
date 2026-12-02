// Admin Users page, the admin entry gate and the app user menu's admin entry point
// (fast feature 017, DoD-1 .. DoD-19). Written from the acceptance criteria against the
// frozen helper signatures in `fixtures.ts` / `adminUsers.ts` (DEC-F017-1).
//
// Isolation (DEC-F017-3): every account a test creates gets a run-unique username; the shared
// `ADMIN` is never disabled, re-passworded or successfully re-roled; every second browser
// context and API session a test opens is closed by that test. Preconditions go through the
// API, the action under test through the UI (DEC-F017-2). The spec assumes no earlier spec ran.
import { expect, test, type APIRequest, type Browser, type BrowserContext } from "@playwright/test";
import {
  ADMIN,
  TEST_UI_ORIGIN,
  adminApiSession,
  canSignIn,
  chooseUserMenuItem,
  createCharacterViaApi,
  createUserViaApi,
  currentEntry,
  currentIdentity,
  disableUserViaApi,
  ensureAdmin,
  expectSignedInWorkspace,
  gotoAdmin,
  newApiSession,
  newSignedInContext,
  openUserMenu,
  submitLogin,
  uniqueUsername,
  type CreatedUser,
  type Role,
} from "./fixtures.ts";
import {
  cancelOpenModal,
  changeRoleViaUi,
  createUserViaUi,
  disableUserViaUi,
  openUsersPageAsAdmin,
  readUserRow,
  readUsersTableHeaders,
  reenableUserViaUi,
  rowActionLabels,
  setPasswordViaUi,
  usersPageText,
} from "./adminUsers.ts";

const PASSWORD = "user-test-password";
const NEW_PASSWORD = "user-new-test-password";

/** The admin shell's root marker; its absence proves no admin DOM was mounted. */
const ADMIN_SHELL = '[data-entry="admin"]';

// The gate sends an unconfigured instance to bootstrap; make the DB configured on its own so the
// spec passes alone on a fresh test DB (integration_test/AGENTS.md § Conventions).
test.beforeAll(async ({ request }) => {
  await ensureAdmin(request);
});

/**
 * Precondition through the API (DEC-F017-2): creates a fresh, uniquely named account with the
 * given role and disposes the admin API session it used.
 */
async function setupUser(factory: APIRequest, prefix: string, role: Role): Promise<CreatedUser & { password: string }> {
  const admin = await adminApiSession(factory);
  try {
    const username = uniqueUsername(prefix);
    const created = await createUserViaApi(admin, { username, password: PASSWORD, role });
    return { ...created, password: PASSWORD };
  } finally {
    await admin.dispose();
  }
}

/** A signed-out browser context on the suite's UI origin, for sign-ins through the login page. */
async function signedOutContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: TEST_UI_ORIGIN });
}

// ---------------------------------------------------------------------------------------------
// Admin gate and the entry point
// ---------------------------------------------------------------------------------------------

/** DoD-1: a signed-out visitor at /admin ends on the login page and no admin shell mounts. */
test("DoD-1 a signed-out visitor at /admin is sent to the login page", async ({ page }) => {
  expect(await gotoAdmin(page)).toBe("login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.locator(ADMIN_SHELL)).toHaveCount(0);
});

/** DoD-2: a signed-in roleplayer at /admin ends in the app workspace and no admin shell mounts. */
test("DoD-2 a signed-in roleplayer at /admin is sent to the app workspace", async ({ browser, playwright }) => {
  const user = await setupUser(playwright.request, "gate-rp", "roleplayer");
  const ctx = await newSignedInContext(browser, user.username, user.password);
  try {
    const userPage = await ctx.newPage();
    expect(await gotoAdmin(userPage)).toBe("app");
    await expect(userPage.locator(ADMIN_SHELL)).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

/** DoD-3: a signed-in administrator at /admin ends in the admin shell on the Users page. */
test("DoD-3 a signed-in administrator at /admin reaches the admin shell on the Users page", async ({ browser }) => {
  const ctx = await newSignedInContext(browser, ADMIN.username, ADMIN.password);
  try {
    const adminPage = await ctx.newPage();
    expect(await gotoAdmin(adminPage)).toBe("admin");
    await expect(adminPage.getByRole("heading", { name: "Users", level: 2 })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

/** DoD-4 (US-093.AC-1): an admin's user menu offers "Admin area", which lands on the Users page. */
test("DoD-4 an administrator's user menu offers Admin area and it lands on the Users page", async ({ browser }) => {
  const ctx = await newSignedInContext(browser, ADMIN.username, ADMIN.password);
  try {
    const adminPage = await ctx.newPage();
    await adminPage.goto("/");
    expect(await currentEntry(adminPage)).toBe("app");

    expect(await openUserMenu(adminPage)).toContain("Admin area");

    await chooseUserMenuItem(adminPage, "Admin area");
    expect(await currentEntry(adminPage)).toBe("admin");
    await expect(adminPage.getByRole("heading", { name: "Users", level: 2 })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

/** DoD-5 (US-093.AC-2): a roleplayer's open user menu ("Log out" shown) has no "Admin area" item. */
test("DoD-5 a roleplayer's user menu offers no Admin area item", async ({ browser, playwright }) => {
  const user = await setupUser(playwright.request, "menu-rp", "roleplayer");
  const ctx = await newSignedInContext(browser, user.username, user.password);
  try {
    const userPage = await ctx.newPage();
    await userPage.goto("/");
    expect(await currentEntry(userPage)).toBe("app");

    const items = await openUserMenu(userPage);
    expect(items).toContain("Log out");
    expect(items).not.toContain("Admin area");
  } finally {
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------------------------
// Create an account
// ---------------------------------------------------------------------------------------------

/** DoD-6 (US-008.AC-1) + DoD-7 (US-008.AC-2): a default create yields an enabled roleplayer that can sign in. */
test("DoD-6 DoD-7 a default create adds an enabled roleplayer whose credentials sign in", async ({ page, playwright }) => {
  const username = uniqueUsername("create-rp");
  await openUsersPageAsAdmin(page);

  await createUserViaUi(page, { username, password: PASSWORD });

  // DoD-7: listed with its username and the default role; DoD-6: enabled.
  expect(await readUserRow(page, username)).toMatchObject({ username, role: "roleplayer", active: "Enabled" });
  // DoD-6: its credentials sign in.
  expect(await canSignIn(playwright.request, username, PASSWORD)).toBe(true);
});

/** DoD-7 (US-008.AC-2): an account created with admin selected is listed with role admin. */
test("DoD-7 a create with admin selected lists the account with role admin", async ({ page }) => {
  const username = uniqueUsername("create-adm");
  await openUsersPageAsAdmin(page);

  await createUserViaUi(page, { username, password: PASSWORD, role: "admin" });

  expect(await readUserRow(page, username)).toMatchObject({ username, role: "admin", active: "Enabled" });
});

// ---------------------------------------------------------------------------------------------
// Disable, and re-enable
// ---------------------------------------------------------------------------------------------

/** DoD-8 (US-009.AC-1): disabling through the Users page ends the user's live session. */
test("DoD-8 disabling an account ends its live session in another context", async ({ page, browser, playwright }) => {
  const user = await setupUser(playwright.request, "disable-rp", "roleplayer");
  const ctx = await newSignedInContext(browser, user.username, user.password);
  try {
    const userPage = await ctx.newPage();
    await userPage.goto("/");
    expect(await currentEntry(userPage)).toBe("app");
    // Precondition: the second context holds a live session.
    expect(await currentIdentity(ctx.request)).toMatchObject({ username: user.username, role: "roleplayer" });

    await openUsersPageAsAdmin(page);
    await disableUserViaUi(page, user.username);

    expect(await currentIdentity(ctx.request)).toBeNull();
    await userPage.reload();
    expect(await currentEntry(userPage)).toBe("login");
    expect(await readUserRow(page, user.username)).toMatchObject({ username: user.username, active: "Disabled" });
  } finally {
    await ctx.close();
  }
});

/** DoD-9 (US-009.AC-2, US-006.AC-1): a disabled account's correct credentials are refused at login. */
test("DoD-9 a disabled account's correct credentials are refused on the login page", async ({ page, playwright }) => {
  const user = await setupUser(playwright.request, "refused-rp", "roleplayer");
  const admin = await adminApiSession(playwright.request);
  try {
    await disableUserViaApi(admin, user.id);
  } finally {
    await admin.dispose();
  }

  await page.goto("/login/");
  await submitLogin(page, user.username, user.password);

  await expect(page.getByText("Could not sign in")).toBeVisible();
  await expect(page).toHaveURL("/login/");
  expect(await currentEntry(page)).toBe("login");
  expect(await canSignIn(playwright.request, user.username, user.password)).toBe(false);
});

/** DoD-10 (UC-007 alternate flow): Disable / Re-enable menu items, and re-enabling restores sign-in. */
test("DoD-10 a disabled account offers Re-enable and re-enabling restores sign-in", async ({ page, browser, playwright }) => {
  const user = await setupUser(playwright.request, "reenable-rp", "roleplayer");
  await openUsersPageAsAdmin(page);

  // An enabled row offers "Disable" (and not "Re-enable").
  const enabledItems = await rowActionLabels(page, user.username);
  expect(enabledItems).toContain("Disable");
  expect(enabledItems).not.toContain("Re-enable");

  await disableUserViaUi(page, user.username);

  // A disabled row offers "Re-enable" (and not "Disable").
  const disabledItems = await rowActionLabels(page, user.username);
  expect(disabledItems).toContain("Re-enable");
  expect(disabledItems).not.toContain("Disable");

  await reenableUserViaUi(page, user.username);
  expect(await readUserRow(page, user.username)).toMatchObject({ username: user.username, active: "Enabled" });

  // The user signs in again through the login page, in their own signed-out context.
  const ctx = await signedOutContext(browser);
  try {
    const userPage = await ctx.newPage();
    await userPage.goto("/login/");
    await submitLogin(userPage, user.username, user.password);
    await expectSignedInWorkspace(userPage, user.username);
    expect(await currentEntry(userPage)).toBe("app");
  } finally {
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------------------------
// Reset a password
// ---------------------------------------------------------------------------------------------

/** DoD-11 (US-010.AC-1): after a reset through Set Password, the old password no longer signs in. */
test("DoD-11 after a password reset the old password no longer signs in", async ({ page, playwright }) => {
  const user = await setupUser(playwright.request, "oldpw-rp", "roleplayer");
  await openUsersPageAsAdmin(page);

  await setPasswordViaUi(page, user.username, NEW_PASSWORD);

  expect(await canSignIn(playwright.request, user.username, user.password)).toBe(false);
});

/** DoD-12 (US-010.AC-2): the new password signs in through the login page into the workspace. */
test("DoD-12 after a password reset the new password signs in through the login page", async ({ page, browser, playwright }) => {
  const user = await setupUser(playwright.request, "newpw-rp", "roleplayer");
  await openUsersPageAsAdmin(page);

  await setPasswordViaUi(page, user.username, NEW_PASSWORD);

  const ctx = await signedOutContext(browser);
  try {
    const userPage = await ctx.newPage();
    await userPage.goto("/login/");
    await submitLogin(userPage, user.username, NEW_PASSWORD);
    await expectSignedInWorkspace(userPage, user.username);
    expect(await currentEntry(userPage)).toBe("app");
  } finally {
    await ctx.close();
  }
});

/** DoD-13 (US-010.AC-3): a session opened before the reset stays live after it. */
test("DoD-13 a session opened before a password reset stays live", async ({ page, browser, playwright }) => {
  const user = await setupUser(playwright.request, "keep-rp", "roleplayer");
  const ctx = await newSignedInContext(browser, user.username, user.password);
  try {
    const userPage = await ctx.newPage();
    await userPage.goto("/");
    expect(await currentEntry(userPage)).toBe("app");

    await openUsersPageAsAdmin(page);
    await setPasswordViaUi(page, user.username, NEW_PASSWORD);

    expect(await currentIdentity(ctx.request)).toMatchObject({ username: user.username, role: "roleplayer" });
    await userPage.reload();
    expect(await currentEntry(userPage)).toBe("app");
  } finally {
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------------------------
// The account list
// ---------------------------------------------------------------------------------------------

/** DoD-14 (US-011.AC-1): the list shows username, role and status for every account. */
test("DoD-14 the list shows each account's username, role and enabled status", async ({ page, playwright }) => {
  const enabled = await setupUser(playwright.request, "list-on", "roleplayer");
  const disabled = await setupUser(playwright.request, "list-off", "roleplayer");
  const admin = await adminApiSession(playwright.request);
  try {
    await disableUserViaApi(admin, disabled.id);
  } finally {
    await admin.dispose();
  }

  // Opened after the setup so the loaded list includes both accounts.
  await openUsersPageAsAdmin(page);

  expect(await readUserRow(page, enabled.username)).toMatchObject({
    username: enabled.username,
    role: "roleplayer",
    active: "Enabled",
  });
  expect(await readUserRow(page, disabled.username)).toMatchObject({
    username: disabled.username,
    role: "roleplayer",
    active: "Disabled",
  });
  expect(await readUserRow(page, ADMIN.username)).toMatchObject({
    username: ADMIN.username,
    role: "admin",
    active: "Enabled",
  });
});

/** DoD-15 (US-011.AC-2): no roleplay content reaches the Users page; the columns are exactly the four plus actions. */
test("DoD-15 the Users page shows no roleplay content and only the account columns", async ({ page, playwright }) => {
  const user = await setupUser(playwright.request, "content-rp", "roleplayer");
  // A run-unique character name: any appearance on the Users page can only come from that character.
  const sentinel = `Sentinel ${uniqueUsername("char")}`;
  const session = await newApiSession(playwright.request, user.username, user.password);
  try {
    await createCharacterViaApi(session, sentinel);
  } finally {
    await session.dispose();
  }

  await openUsersPageAsAdmin(page);

  const text = await usersPageText(page);
  // The region read is the one holding the list (the owner is listed), and the sentinel is absent.
  expect(text).toContain(user.username);
  expect(text).not.toContain(sentinel);
  expect(await readUsersTableHeaders(page)).toEqual(["Username", "Role", "Last login", "Active", ""]);
});

// ---------------------------------------------------------------------------------------------
// Change a role
// ---------------------------------------------------------------------------------------------

/** DoD-16 (US-140.AC-1): promoting and demoting a roleplayer through Change Role is applied. */
test("DoD-16 an administrator promotes a roleplayer to admin and back", async ({ page, playwright }) => {
  const user = await setupUser(playwright.request, "promote-rp", "roleplayer");
  const session = await newApiSession(playwright.request, user.username, user.password);
  try {
    await openUsersPageAsAdmin(page);

    expect(await changeRoleViaUi(page, user.username, "admin")).toEqual({ outcome: "applied" });
    expect(await readUserRow(page, user.username)).toMatchObject({ username: user.username, role: "admin" });
    expect(await currentIdentity(session)).toMatchObject({ username: user.username, role: "admin" });

    expect(await changeRoleViaUi(page, user.username, "roleplayer")).toEqual({ outcome: "applied" });
    expect(await readUserRow(page, user.username)).toMatchObject({ username: user.username, role: "roleplayer" });
  } finally {
    await session.dispose();
  }
});

/** DoD-17 (US-140.AC-2): an administrator's change of their own role is refused in the modal. */
test("DoD-17 an administrator cannot change their own role", async ({ page, playwright }) => {
  await openUsersPageAsAdmin(page);

  const result = await changeRoleViaUi(page, ADMIN.username, "roleplayer");
  expect(result.outcome).toBe("refused");
  const alertText = result.outcome === "refused" ? result.alertText : "";
  expect(alertText).toContain("The role was not changed");
  expect(alertText).toContain("An administrator cannot change their own role.");
  // The modal stays open on refusal.
  await expect(page.getByRole("dialog", { name: `Change role for ${ADMIN.username}` })).toBeVisible();

  await cancelOpenModal(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  expect(await readUserRow(page, ADMIN.username)).toMatchObject({ username: ADMIN.username, role: "admin" });
  const admin = await adminApiSession(playwright.request);
  try {
    expect(await currentIdentity(admin)).toMatchObject({ username: ADMIN.username, role: "admin" });
  } finally {
    await admin.dispose();
  }
});

/** DoD-18 (US-140.AC-3): a promotion reaches an already-signed-in session without a new sign-in. */
test("DoD-18 a promoted roleplayer's existing session reaches the admin area", async ({ page, browser, playwright }) => {
  const user = await setupUser(playwright.request, "live-up", "roleplayer");
  const ctx = await newSignedInContext(browser, user.username, user.password);
  try {
    const userPage = await ctx.newPage();
    expect(await gotoAdmin(userPage)).toBe("app");

    await openUsersPageAsAdmin(page);
    expect(await changeRoleViaUi(page, user.username, "admin")).toEqual({ outcome: "applied" });

    // Same context, no new sign-in.
    expect(await gotoAdmin(userPage)).toBe("admin");
    await userPage.goto("/");
    expect(await currentEntry(userPage)).toBe("app");
    expect(await openUserMenu(userPage)).toContain("Admin area");
  } finally {
    await ctx.close();
  }
});

/** DoD-19 (US-140.AC-3): a demotion reaches an already-signed-in admin session without a new sign-in. */
test("DoD-19 a demoted administrator's existing session is sent to the app", async ({ page, browser, playwright }) => {
  const user = await setupUser(playwright.request, "live-down", "admin");
  const ctx = await newSignedInContext(browser, user.username, user.password);
  try {
    const userPage = await ctx.newPage();
    expect(await gotoAdmin(userPage)).toBe("admin");

    await openUsersPageAsAdmin(page);
    expect(await changeRoleViaUi(page, user.username, "roleplayer")).toEqual({ outcome: "applied" });

    // Same context, no new sign-in.
    expect(await gotoAdmin(userPage)).toBe("app");
  } finally {
    await ctx.close();
  }
});
