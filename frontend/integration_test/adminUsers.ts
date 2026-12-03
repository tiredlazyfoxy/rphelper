// The admin Users page object for the browser suite: opens the page, reads its rows and headers,
// and drives create / disable / re-enable / set password / change role through the real UI.
// Helpers act and read only — they never assert an expected outcome (DEC-F017-6).
import type { Locator, Page, Response as PageResponse } from "@playwright/test";
import { ADMIN, ensureAdmin, gotoAdmin, type Role } from "./fixtures.ts";

/**
 * One Users-table row as observed on screen: the visible text of each cell, untouched.
 * `role` is the role badge's text, `lastLogin` the Last login cell's text, `active` the
 * Active cell's text. Nothing is parsed or normalized — the spec decides what is expected.
 */
export interface UserRow {
  username: string;
  role: string;
  lastLogin: string;
  active: string;
}

/**
 * What a Change Role submission produced. `applied`: the modal closed and the list reloaded.
 * `refused`: the modal is still open and shows an in-modal alert; `alertText` is that alert's
 * full visible text (title and message). On `refused` the modal is left open.
 */
export type ChangeRoleOutcome = { outcome: "applied" } | { outcome: "refused"; alertText: string };

/**
 * Upper bound for waits on the backend and on the list re-render (the page's first load, a
 * mutation's answer, the reload after it). Generous for the Vite dev server's first compile,
 * short enough that a missing answer fails with this module's message, not the test timeout.
 */
const SETTLE_TIMEOUT_MS = 15_000;

/** The admin list route the Users page loads and re-loads after every action. */
const USERS_PATH = "/api/admin/users";

/**
 * Waits until the Users table is rendered — the page swaps its Loader for the table only once
 * the first load has finished — and returns it.
 * @param page A page showing the Users page.
 * @returns The table locator.
 * @throws When the table does not appear within `SETTLE_TIMEOUT_MS`.
 */
async function loadedUsersTable(page: Page): Promise<Locator> {
  const table = page.locator("main").getByRole("table");
  await table.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return table;
}

/**
 * Navigates `page` to the admin Users page and waits until its list has loaded.
 * @param page A page whose browser context is signed in as an administrator.
 * @throws When the page lands anywhere other than the Users page, or the list never loads.
 */
export async function openUsersPage(page: Page): Promise<void> {
  const entry = await gotoAdmin(page);
  if (entry !== "admin") {
    throw new Error(`Opening the Users page landed on the "${entry}" entry, not the admin shell`);
  }
  await page
    .getByRole("heading", { name: "Users", level: 2, exact: true })
    .waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  await loadedUsersTable(page);
}

/**
 * Ensures the `ADMIN` account exists, signs `page`'s browser context in as `ADMIN` through the
 * context's own `request` (so the session cookie lands in that context's jar), then
 * `openUsersPage`.
 * Side effect: the page's context now holds an `ADMIN` session.
 * @param page Any page; its context need not be signed in.
 * @throws When the sign-in is refused or `openUsersPage` throws.
 */
export async function openUsersPageAsAdmin(page: Page): Promise<void> {
  await ensureAdmin(page.request);
  const response = await page.request.post("/api/auth/login", {
    data: { username: ADMIN.username, password: ADMIN.password },
  });
  if (!response.ok()) {
    throw new Error(`POST /api/auth/login as ${ADMIN.username} answered ${response.status()}`);
  }
  await openUsersPage(page);
}

/**
 * Reads the row whose username cell is `username`.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @returns The row's observed cell texts, or `null` when no row has that username.
 */
export async function readUserRow(page: Page, username: string): Promise<UserRow | null> {
  const table = await loadedUsersTable(page);
  // `textContent`, not `innerText`: Mantine's Badge upper-cases its label with CSS, and the
  // row must report the DOM text ("admin", "Enabled"), not the rendered capitals.
  const rows = await table.locator("tbody tr").evaluateAll((elements) =>
    elements.map((element) =>
      Array.from((element as HTMLTableRowElement).cells, (cell) => (cell.textContent ?? "").trim()),
    ),
  );
  // Matched on the first (Username) cell only: another row's role badge can read "admin" too.
  const cells = rows.find((row) => row[0] === username);
  if (cells === undefined) {
    return null;
  }
  return {
    username: cells[0] ?? "",
    role: cells[1] ?? "",
    lastLogin: cells[2] ?? "",
    active: cells[3] ?? "",
  };
}

/**
 * Reads the Users table's header cells.
 * @param page A page showing the Users page.
 * @returns The header cell texts in column order; the unlabeled actions column is included as
 *   an empty string.
 */
export async function readUsersTableHeaders(page: Page): Promise<string[]> {
  const table = await loadedUsersTable(page);
  return table
    .locator("thead th")
    .evaluateAll((elements) => elements.map((element) => (element.textContent ?? "").trim()));
}

/**
 * Reads the full visible text of the Users page's main content region (for absence checks).
 * Waits for the table first, so the text is the loaded list, not the Loader.
 * @param page A page showing the Users page.
 * @returns That region's visible text.
 */
export async function usersPageText(page: Page): Promise<string> {
  await loadedUsersTable(page);
  return page.locator("main").innerText();
}

/**
 * Opens the actions menu of the row for `username` and waits until its items are shown.
 * Mantine portals the dropdown as `role="menu"`; only one row menu is open at a time.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @returns The open menu's locator.
 * @throws When the row's actions button or its menu cannot be found.
 */
async function openRowMenu(page: Page, username: string): Promise<Locator> {
  const table = await loadedUsersTable(page);
  await table.getByRole("button", { name: `Actions for ${username}`, exact: true }).click();
  const menu = page.getByRole("menu");
  await menu.getByRole("menuitem").first().waitFor({ state: "visible" });
  return menu;
}

/**
 * Opens the actions menu of the row for `username`, reads its items, and closes it again.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @returns The menu's item labels in order.
 * @throws When the row or its actions menu cannot be found.
 */
export async function rowActionLabels(page: Page, username: string): Promise<string[]> {
  const menu = await openRowMenu(page, username);
  const labels = await menu.getByRole("menuitem").allInnerTexts();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  return labels.map((label) => label.trim());
}

/** True for the Users page's list (re)load: `GET /api/admin/users`. */
function isListLoad(response: PageResponse): boolean {
  return (
    response.request().method() === "GET" && new URL(response.url()).pathname === USERS_PATH
  );
}

/**
 * Performs `act` and waits for the mutation it triggers. Both waiters are registered before
 * `act` so neither answer can be missed; the reload waiter is returned unawaited because a
 * failed mutation never reloads the list.
 * @param page The Users page.
 * @param mutationPath Matches the pathname of the `POST` the action sends.
 * @param act The UI action that sends it.
 * @returns The mutation's answer, and the pending list reload (`null` if it never comes).
 * @throws When `act` throws or the mutation is not answered within `SETTLE_TIMEOUT_MS`.
 */
async function actAndAwaitMutation(
  page: Page,
  mutationPath: RegExp,
  act: () => Promise<void>,
): Promise<{ mutation: PageResponse; reload: Promise<PageResponse | null> }> {
  const mutation = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      mutationPath.test(new URL(response.url()).pathname),
    { timeout: SETTLE_TIMEOUT_MS },
  );
  // Swallowed here: an abandoned reload waiter (failed mutation) must not surface later as an
  // unhandled rejection; `settleList` turns a missing reload into its own error.
  const reload = page.waitForResponse(isListLoad, { timeout: SETTLE_TIMEOUT_MS }).catch(() => null);
  try {
    await act();
  } catch (error) {
    mutation.catch(() => undefined);
    throw error;
  }
  return { mutation: await mutation, reload };
}

/**
 * Throws when a mutation the helper needed did not succeed — the action could not be performed
 * at all (DEC-F017-6), and the modal it came from would never close.
 * @param response The mutation's answer.
 * @param what The action, for the message.
 * @throws When the answer is not a success.
 */
async function requireSuccess(response: PageResponse, what: string): Promise<void> {
  if (response.ok()) {
    return;
  }
  const body = await response.text().catch(() => "<unreadable body>");
  throw new Error(`${what}: ${response.request().method()} ${response.url()} answered ` +
    `${response.status()}: ${body}`);
}

/**
 * Waits until the table shows what the list reload returned. The page keeps the old rows on
 * screen during a reload (no Loader once ready), so the answer alone does not mean the DOM has
 * caught up; the rows are compared to the answer's own data — not to any expected outcome.
 * A failed reload keeps the old rows by design, so there is nothing further to wait for.
 * @param page The Users page.
 * @param reload The pending reload from `actAndAwaitMutation`.
 * @throws When the reload never comes, or the table does not catch up within the timeout.
 */
async function settleList(page: Page, reload: Promise<PageResponse | null>): Promise<void> {
  const response = await reload;
  if (response === null) {
    throw new Error(`The user list was not reloaded within ${SETTLE_TIMEOUT_MS} ms`);
  }
  if (!response.ok()) {
    return;
  }
  const body = (await response.json()) as {
    users?: { username: string; role: string; is_enabled: boolean }[];
  };
  // Cell texts as `UsersPage.tsx` renders them: username, role badge, Active badge.
  const rendered = (body.users ?? []).map((user) => [
    user.username,
    user.role,
    user.is_enabled ? "Enabled" : "Disabled",
  ]);
  await page.waitForFunction(
    (wanted) => {
      const rows = Array.from(document.querySelectorAll<HTMLTableRowElement>("main table tbody tr"));
      if (rows.length !== wanted.length) {
        return false;
      }
      return rows.every((row, index) => {
        const cells = Array.from(row.cells, (cell) => (cell.textContent ?? "").trim());
        const [username, role, active] = wanted[index];
        return cells[0] === username && cells[1] === role && cells[3] === active;
      });
    },
    rendered,
    { timeout: SETTLE_TIMEOUT_MS },
  );
}

/**
 * Picks `role` in a modal's "Role" Select. Mantine's Select clears its value when the
 * already-selected option is clicked again (`allowDeselect`), so a role that is already shown
 * is left alone instead of re-picked.
 * @param page The Users page (the options dropdown is portalled outside the modal).
 * @param dialog The open modal.
 * @param role The role to select.
 * @throws When the Select or the option cannot be found.
 */
async function selectRole(page: Page, dialog: Locator, role: Role): Promise<void> {
  const input = dialog.getByLabel("Role", { exact: true });
  if ((await input.inputValue()) === role) {
    return;
  }
  await input.click();
  const option = page.getByRole("option", { name: role, exact: true });
  await option.click();
  await option.waitFor({ state: "hidden" });
}

/**
 * Creates an account through the "Create user" modal: fills username, password and the matching
 * confirmation, selects `role` when given (otherwise leaves the modal's default), presses
 * "Create", and waits until the modal has closed and the list has reloaded.
 * @param page A page showing the Users page.
 * @param user The account to create; `role` omitted keeps the default.
 * @throws When the modal cannot be driven, the create is not accepted, or the modal never
 *   closes.
 */
export async function createUserViaUi(
  page: Page,
  user: { username: string; password: string; role?: Role },
): Promise<void> {
  await loadedUsersTable(page);
  await page.getByRole("button", { name: "Create user", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create user", exact: true });
  await dialog.waitFor({ state: "visible" });
  // Exact labels: "Password" would otherwise also match "Confirm password".
  await dialog.getByLabel("Username", { exact: true }).fill(user.username);
  await dialog.getByLabel("Password", { exact: true }).fill(user.password);
  await dialog.getByLabel("Confirm password", { exact: true }).fill(user.password);
  if (user.role !== undefined) {
    await selectRole(page, dialog, user.role);
  }
  const { mutation, reload } = await actAndAwaitMutation(page, /^\/api\/admin\/users$/, () =>
    dialog.getByRole("button", { name: "Create", exact: true }).click(),
  );
  await requireSuccess(mutation, `Create user ${user.username}`);
  await dialog.waitFor({ state: "hidden" });
  await settleList(page, reload);
}

/**
 * Disables an account: chooses "Disable" from the row's actions menu, confirms in the
 * `Disable <username>?` dialog, and waits until the dialog has closed and the list has reloaded.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @throws When the row, menu item or dialog cannot be driven, the disable is not accepted, or
 *   the dialog never closes.
 */
export async function disableUserViaUi(page: Page, username: string): Promise<void> {
  const menu = await openRowMenu(page, username);
  await menu.getByRole("menuitem", { name: "Disable", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Disable ${username}?`, exact: true });
  await dialog.waitFor({ state: "visible" });
  // Scoped to the dialog: the row menu's item is also labelled "Disable".
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    /^\/api\/admin\/users\/[^/]+\/disable$/,
    () => dialog.getByRole("button", { name: "Disable", exact: true }).click(),
  );
  await requireSuccess(mutation, `Disable ${username}`);
  await dialog.waitFor({ state: "hidden" });
  await settleList(page, reload);
}

/**
 * Re-enables an account: chooses "Re-enable" from the row's actions menu and waits until the
 * list has reloaded.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @throws When the row or the menu item cannot be found, the re-enable is not accepted, or the
 *   list never reloads.
 */
export async function reenableUserViaUi(page: Page, username: string): Promise<void> {
  const menu = await openRowMenu(page, username);
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    /^\/api\/admin\/users\/[^/]+\/enable$/,
    () => menu.getByRole("menuitem", { name: "Re-enable", exact: true }).click(),
  );
  await requireSuccess(mutation, `Re-enable ${username}`);
  await settleList(page, reload);
}

/**
 * Sets an account's password: opens "Set Password" for the row, fills both fields with
 * `newPassword`, presses "Set password", and waits until the modal has closed and the list has
 * reloaded.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @param newPassword The password typed into both fields.
 * @throws When the modal cannot be driven, the new password is not accepted, or the modal never
 *   closes.
 */
export async function setPasswordViaUi(
  page: Page,
  username: string,
  newPassword: string,
): Promise<void> {
  const menu = await openRowMenu(page, username);
  await menu.getByRole("menuitem", { name: "Set Password", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Set password for ${username}`, exact: true });
  await dialog.waitFor({ state: "visible" });
  await dialog.getByLabel("New password", { exact: true }).fill(newPassword);
  await dialog.getByLabel("Confirm new password", { exact: true }).fill(newPassword);
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    /^\/api\/admin\/users\/[^/]+\/password$/,
    () => dialog.getByRole("button", { name: "Set password", exact: true }).click(),
  );
  await requireSuccess(mutation, `Set password for ${username}`);
  await dialog.waitFor({ state: "hidden" });
  await settleList(page, reload);
}

/**
 * Changes an account's role: opens "Change Role" for the row, selects `role`, presses
 * "Change role", then waits for either outcome and reports it (see `ChangeRoleOutcome`).
 * A non-success answer is reported as `refused` once the modal shows its alert. On refusal the
 * modal is left open.
 * @param page A page showing the Users page.
 * @param username The row's username.
 * @param role The target role.
 * @returns `applied` or `refused` with the in-modal alert's visible text.
 * @throws When the modal cannot be driven, or neither outcome appears.
 */
export async function changeRoleViaUi(
  page: Page,
  username: string,
  role: Role,
): Promise<ChangeRoleOutcome> {
  const menu = await openRowMenu(page, username);
  await menu.getByRole("menuitem", { name: "Change Role", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Change role for ${username}`, exact: true });
  await dialog.waitFor({ state: "visible" });
  await selectRole(page, dialog, role);
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    /^\/api\/admin\/users\/[^/]+\/role$/,
    () => dialog.getByRole("button", { name: "Change role", exact: true }).click(),
  );
  if (mutation.ok()) {
    await dialog.waitFor({ state: "hidden" });
    await settleList(page, reload);
    return { outcome: "applied" };
  }
  // A refusal (e.g. 409 on the own account) keeps the modal open with a Mantine Alert
  // (`role="alert"`) holding the title and the server's message.
  const alert = dialog.getByRole("alert");
  await alert.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return { outcome: "refused", alertText: (await alert.innerText()).trim() };
}

/**
 * Presses "Cancel" in whichever Users-page modal or dialog is open and waits until it has
 * closed.
 * @param page A page showing the Users page with a modal or dialog open.
 * @throws When no open modal or dialog is found, or it never closes.
 */
export async function cancelOpenModal(page: Page): Promise<void> {
  // Hidden dialogs are excluded by `getByRole`, and the page opens one at a time.
  const dialog = page.getByRole("dialog").first();
  await dialog.waitFor({ state: "visible" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
}
