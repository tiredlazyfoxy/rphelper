// The admin Database page object for the browser suite: opens the page, reads the drift report's
// rows and row menus, and drives Create, Sync (with its lossy-Sync confirm) and the vector-index
// rebuild through the real UI. Helpers act and read only — they report what happened and never
// assert an expected outcome (DEC-F017-6, DEC-F019-5).
import type {
  Locator,
  Page,
  Request as PageRequest,
  Response as PageResponse,
} from "@playwright/test";
import { ADMIN, currentEntry, ensureAdmin } from "./fixtures.ts";

/**
 * One drift-report row as observed on screen: the visible text of each cell, untouched. `status`
 * is the badge's DOM text ("In sync" / "Drifted" / "Missing", read via `textContent`, not the
 * CSS-upper-cased rendering); `columns` and `indexes` are the whole cells ("—" when nothing
 * differs). Nothing is parsed — the spec decides what is expected (DEC-F019-7).
 */
export interface DriftRow {
  table: string;
  status: string;
  columns: string;
  indexes: string;
}

/** The lossy-Sync confirm dialog as shown: its title and its body text. */
export interface SyncConfirm {
  title: string;
  body: string;
}

/**
 * What a Create or Sync produced. `applied`: the action's request answered, the report was re-read
 * and the row reflects it. `failed`: the drift-error alert is visible; `alertText` is its text.
 * `cancelled`: a confirm dialog was cancelled, it closed and nothing was sent.
 */
export type RemediationOutcome =
  | { outcome: "applied" }
  | { outcome: "failed"; alertText: string }
  | { outcome: "cancelled" };

/**
 * What a Sync produced: the remediation outcome plus the confirm dialog that was shown, or `null`
 * when Sync applied (or failed) without one.
 */
export type SyncOutcome = RemediationOutcome & { confirm: SyncConfirm | null };

/** The answer `syncTableViaUi` gives a confirm dialog if one appears: press "Sync" or "Cancel". */
export type SyncConfirmAnswer = "confirm" | "cancel";

/**
 * What a rebuild produced. `completed`: the completion line is shown; `completionText` is its text.
 * `failed`: the rebuild's failure alert is shown; `alertText` is its text.
 */
export type RebuildOutcome =
  | { outcome: "completed"; completionText: string }
  | { outcome: "failed"; alertText: string };

/** The "Rebuild index" button's observed state: whether it is visible, and whether it is enabled. */
export interface RebuildControl {
  visible: boolean;
  enabled: boolean;
}

/**
 * Upper bound for waits that involve no LLM call: the page's first load, a Create / Sync answer,
 * the report reload after it, a dialog opening or closing. Generous for the Vite dev server's first
 * compile; the same bound the other admin page objects use.
 */
const SETTLE_TIMEOUT_MS = 15_000;

/** Upper bound for the rebuild's answer, which may call the live LLM server (DEC-F019-6). */
const REBUILD_TIMEOUT_MS = 60_000;

/** Pause between re-reads of the table while it catches up with a reload. */
const SETTLE_POLL_MS = 100;

/** The drift report route the page loads on open and re-loads after a successful Create / Sync. */
const REPORT_PATH = "/api/admin/database/tables";

/** The index rebuild route. */
const REBUILD_PATH = "/api/admin/database/rebuild";

/** What the page shows in a Columns / Indexes cell with nothing to report. */
const EM_DASH = "—";

/** The status badge's label per wire status, exactly as `statusBadgeOf` renders it. */
const STATUS_LABELS: Record<string, string> = {
  in_sync: "In sync",
  drifted: "Drifted",
  missing: "Missing",
};

/**
 * The page's "Database" heading. The page's header row (heading plus page buttons) is the
 * heading's parent, and the page's inline messages are that row's following siblings — which is
 * how the drift-error alert, the rebuild alert and the completion line are told apart below.
 * @param page A page showing the Database page.
 * @returns The heading locator.
 */
function pageHeading(page: Page): Locator {
  return page.locator("main").getByRole("heading", { name: "Database", level: 2, exact: true });
}

/**
 * The drift-error alert: the Create / Sync / report failure slot. The page renders its untitled
 * red alerts in a fixed slot order — drift error, export, import, rebuild — directly after the
 * header row, so the drift error is the alert immediately following the header row, if any.
 * @param page A page showing the Database page.
 * @returns The alert's locator (matches nothing when the slot is empty).
 */
function driftErrorAlert(page: Page): Locator {
  return pageHeading(page).locator("xpath=../following-sibling::*[1][@role='alert']");
}

/**
 * The rebuild failure alert: the last slot of the alert stack (see `driftErrorAlert`), so the last
 * alert after the header row whenever the rebuild slot is filled.
 * @param page A page showing the Database page.
 * @returns The alert's locator.
 */
function lastPageAlert(page: Page): Locator {
  return pageHeading(page).locator("xpath=../following-sibling::*[@role='alert'][last()]");
}

/**
 * The rebuild completion line: the first text paragraph after the header row (the page renders it
 * before the export-size line and before the table).
 * @param page A page showing the Database page.
 * @returns The line's locator.
 */
function completionLine(page: Page): Locator {
  return pageHeading(page).locator("xpath=../following-sibling::p[1]");
}

/**
 * Waits until the drift report table is rendered — the page swaps its Loader for the table only
 * once the first load has finished — and returns it.
 * @param page A page showing the Database page.
 * @returns The table locator.
 * @throws When the table does not appear within `SETTLE_TIMEOUT_MS`.
 */
async function loadedReportTable(page: Page): Promise<Locator> {
  const table = page.locator("main").getByRole("table");
  await table.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return table;
}

/**
 * Reads every body row of the report table as its four text cells. `textContent`, not
 * `innerText`: the status Badge upper-cases its label with CSS, and the row must report the DOM
 * text ("In sync") (DEC-F019-7).
 * Runs in the browser: self-contained, it may reference nothing outside itself.
 * @param rows The table's `tbody tr` elements.
 * @returns Per row, the trimmed texts of the Table, Status, Columns and Indexes cells.
 */
function rowTexts(rows: Element[]): DriftRow[] {
  return rows.map((row) => {
    const cell = (index: number): string =>
      ((row as HTMLTableRowElement).cells[index]?.textContent ?? "").trim();
    return { table: cell(0), status: cell(1), columns: cell(2), indexes: cell(3) };
  });
}

/**
 * Reads every row currently on screen.
 * @param page A page showing the Database page.
 * @returns The observed rows, in table order.
 */
async function readAllRows(page: Page): Promise<DriftRow[]> {
  const table = await loadedReportTable(page);
  return table.locator("tbody tr").evaluateAll(rowTexts);
}

/**
 * A regular expression matching exactly `text` (after Playwright's whitespace normalisation).
 * @param text The literal text.
 * @returns The anchored, escaped pattern.
 */
function exactly(text: string): RegExp {
  return new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

/**
 * The report row whose Table cell is exactly `table` — matched on the first cell only, so
 * `sessions` never matches `auth_sessions`.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @returns The row's locator.
 * @throws When no row has that name.
 */
async function rowOf(page: Page, table: string): Promise<Locator> {
  const report = await loadedReportTable(page);
  const row = report
    .locator("tbody tr")
    .filter({ has: page.locator("td:first-child", { hasText: exactly(table) }) });
  if ((await row.count()) === 0) {
    throw new Error(`The drift report has no row for table ${table}`);
  }
  return row.first();
}

/**
 * A row's action trigger (`Actions for <table>`); absent on an in-sync row.
 * @param row The row's locator.
 * @param table The table's name.
 * @returns The trigger's locator.
 */
function actionTrigger(row: Locator, table: string): Locator {
  return row.getByRole("button", { name: `Actions for ${table}`, exact: true });
}

/**
 * Opens a row's action menu and waits until its items are shown. Mantine portals the dropdown as
 * `role="menu"`; only one row menu is open at a time.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @returns The open menu's locator.
 * @throws When the row, its trigger or its menu cannot be found.
 */
async function openRowMenu(page: Page, table: string): Promise<Locator> {
  const row = await rowOf(page, table);
  await actionTrigger(row, table).click({ timeout: SETTLE_TIMEOUT_MS });
  const menu = page.getByRole("menu");
  await menu
    .getByRole("menuitem")
    .first()
    .waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return menu;
}

/**
 * Chooses `item` in a row's action menu.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @param item The menu item's label ("Create" or "Sync").
 * @throws When the row, its menu or the item cannot be found.
 */
async function chooseRowAction(page: Page, table: string, item: string): Promise<void> {
  const menu = await openRowMenu(page, table);
  await menu
    .getByRole("menuitem", { name: item, exact: true })
    .click({ timeout: SETTLE_TIMEOUT_MS });
}

/**
 * The predicate for one table's Create / Sync request.
 * @param table The table's name.
 * @param operation `"create"` or `"sync"`.
 * @returns True for `POST /api/admin/database/tables/<table>/<operation>`.
 */
function isApply(table: string, operation: "create" | "sync"): (request: PageRequest) => boolean {
  const path = `${REPORT_PATH}/${encodeURIComponent(table)}/${operation}`;
  return (request) => request.method() === "POST" && new URL(request.url()).pathname === path;
}

/** True for the page's report (re)load: `GET /api/admin/database/tables`. */
function isReportLoad(request: PageRequest): boolean {
  return request.method() === "GET" && new URL(request.url()).pathname === REPORT_PATH;
}

/**
 * Starts waiting for the report reload a successful Create / Sync sends. Registered before the
 * action, so the reload cannot be missed; swallowed, because a failed action never reloads and an
 * abandoned waiter must not surface later as an unhandled rejection.
 * @param page The Database page.
 * @returns The pending reload request, or `null` if none came in time.
 */
function awaitReload(page: Page): Promise<PageRequest | null> {
  // The reload goes out only after the action has answered, so its window is the action's plus
  // the settle bound.
  return page
    .waitForRequest(isReportLoad, { timeout: SETTLE_TIMEOUT_MS * 2 })
    .catch(() => null);
}

/** One report row as the API sends it — only the fields the table renders. */
interface ReportedRow {
  table_name: string;
  status: string;
  missing_columns: string[];
  extra_columns: string[];
  changed_columns: {
    name: string;
    expected: { type_text: string; not_null: boolean };
    actual: { type_text: string; not_null: boolean };
  }[];
  missing_indexes: { columns: string[]; unique: boolean }[];
  extra_indexes: { columns: string[]; unique: boolean }[];
}

/**
 * The cells `DatabasePage` renders for a reported row (`statusBadgeOf`, `differencesSummaryOf`),
 * so the DOM can be compared with a reload's own data — never with any expected outcome.
 * @param row One row from the reload's answer.
 * @returns The row the page shows for it.
 */
function renderedRow(row: ReportedRow): DriftRow {
  const shape = (column: { type_text: string; not_null: boolean }): string =>
    `${column.type_text} ${column.not_null ? "NOT NULL" : "NULL"}`;
  const index = (entry: { columns: string[]; unique: boolean }): string =>
    `${entry.unique ? "unique " : ""}(${entry.columns.join(", ")})`;
  const columns: string[] = [];
  if (row.missing_columns.length > 0) {
    columns.push(`Missing: ${row.missing_columns.join(", ")}`);
  }
  if (row.extra_columns.length > 0) {
    columns.push(`Extra: ${row.extra_columns.join(", ")}`);
  }
  if (row.changed_columns.length > 0) {
    const changed = row.changed_columns.map(
      (change) =>
        `${change.name} (expected ${shape(change.expected)}, actual ${shape(change.actual)})`,
    );
    columns.push(`Changed: ${changed.join(", ")}`);
  }
  const indexes: string[] = [];
  if (row.missing_indexes.length > 0) {
    indexes.push(`Missing: ${row.missing_indexes.map(index).join(", ")}`);
  }
  if (row.extra_indexes.length > 0) {
    indexes.push(`Extra: ${row.extra_indexes.map(index).join(", ")}`);
  }
  return {
    table: row.table_name,
    status: STATUS_LABELS[row.status] ?? row.status,
    columns: columns.length > 0 ? columns.join("; ") : EM_DASH,
    indexes: indexes.length > 0 ? indexes.join("; ") : EM_DASH,
  };
}

/**
 * Waits until the table shows what the report reload returned. The page keeps the old rows on
 * screen during a reload (no Loader once ready), so the answer alone does not mean the DOM has
 * caught up; the rows are compared to the answer's own data (folder convention: wait on data).
 * @param page The Database page.
 * @param reload The reload's answer.
 * @throws When the table does not catch up within `SETTLE_TIMEOUT_MS`.
 */
async function settleRows(page: Page, reload: PageResponse): Promise<void> {
  const body = (await reload.json()) as { tables?: ReportedRow[] };
  const wanted = JSON.stringify((body.tables ?? []).map(renderedRow));
  // Polled from here rather than with `waitForFunction`: the comparison reuses the same row
  // reading as `readDriftRow`, so the settle condition and what a spec reads cannot drift.
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  for (;;) {
    if (JSON.stringify(await readAllRows(page)) === wanted) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `The drift report table did not show the reloaded report within ${SETTLE_TIMEOUT_MS} ms`,
      );
    }
    await page.waitForTimeout(SETTLE_POLL_MS);
  }
}

/**
 * Waits until no Create / Sync is being applied to the table: its trigger is enabled again, or the
 * row has none (in sync). The page disables the trigger while applying and re-enables it in the
 * same update that records a failure, and only after the reload on success — so an idle row means
 * the page has finished reacting to the answer.
 * @param page The Database page.
 * @param table The table's name.
 * @throws When the row stays busy past `SETTLE_TIMEOUT_MS`.
 */
async function waitRowIdle(page: Page, table: string): Promise<void> {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  for (;;) {
    const trigger = actionTrigger(await rowOf(page, table), table);
    if ((await trigger.count()) === 0 || (await trigger.isEnabled())) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error(`The ${table} row was still being applied after ${SETTLE_TIMEOUT_MS} ms`);
    }
    await page.waitForTimeout(SETTLE_POLL_MS);
  }
}

/**
 * Reads the drift-error alert's text once it is visible.
 * @param page The Database page.
 * @returns The alert's visible text, trimmed.
 * @throws When the alert does not appear within `SETTLE_TIMEOUT_MS`.
 */
async function readDriftError(page: Page): Promise<string> {
  const alert = driftErrorAlert(page);
  await alert.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return (await alert.innerText()).trim();
}

/**
 * Follows a Create / Sync request that has gone out to the outcome the page shows. A success is
 * `applied` once the report was re-read and the table shows it; a non-success answer (or a
 * failed reload) is `failed` once the drift-error alert shows, with its text. Recognised by the
 * answer and the alert appearing, never by the alert's wording (DEC-F019-5).
 * @param page The Database page.
 * @param table The table's name.
 * @param request The Create / Sync request.
 * @param reload The pending reload waiter (`awaitReload`), registered before the action.
 * @returns `applied` or `failed` with the alert's text.
 * @throws When the request gets no answer, the reload never comes, or the page never settles.
 */
async function settleRemediation(
  page: Page,
  table: string,
  request: PageRequest,
  reload: Promise<PageRequest | null>,
): Promise<Exclude<RemediationOutcome, { outcome: "cancelled" }>> {
  const response = await request.response();
  if (response === null) {
    throw new Error(
      `${request.method()} ${request.url()} got no answer: ${request.failure()?.errorText}`,
    );
  }
  if (response.ok()) {
    const reloadRequest = await reload;
    const reloadResponse = reloadRequest === null ? null : await reloadRequest.response();
    if (reloadResponse === null) {
      throw new Error(`The drift report was not reloaded after ${table} was applied`);
    }
    // A failed reload keeps the old rows and fills the drift-error slot instead.
    if (!reloadResponse.ok()) {
      await waitRowIdle(page, table);
      return { outcome: "failed", alertText: await readDriftError(page) };
    }
    await settleRows(page, reloadResponse);
    await waitRowIdle(page, table);
    return { outcome: "applied" };
  }
  // The failure and the trigger's re-enable land in one update, so once the row is idle the alert
  // holds this failure's message, not an earlier one's.
  await waitRowIdle(page, table);
  return { outcome: "failed", alertText: await readDriftError(page) };
}

/**
 * Reads an open confirm dialog's title (its heading) and body (its consequence sentence).
 * @param dialog The open dialog.
 * @returns The texts, trimmed.
 */
async function readConfirm(dialog: Locator): Promise<SyncConfirm> {
  const title = (await dialog.getByRole("heading").first().textContent()) ?? "";
  // `ConfirmModal` renders its consequence as the dialog's one paragraph (the title is a heading,
  // the rest are buttons).
  const body = (await dialog.locator("p").first().textContent()) ?? "";
  return { title: title.trim(), body: body.trim() };
}

/**
 * Navigates to the Database page (`/admin/database`) and waits until the drift report has loaded.
 * The report loads once, on open — open the page after any tampering.
 * @param page A page whose browser context is signed in as an administrator.
 * @throws When the navigation lands anywhere other than the Database page, or the report never
 *   loads.
 */
export async function openDatabasePage(page: Page): Promise<void> {
  // `commit` + `currentEntry`: the admin gate may redirect before `load` (suite convention).
  await page.goto("/admin/database", { waitUntil: "commit" });
  const entry = await currentEntry(page);
  if (entry !== "admin") {
    throw new Error(
      `Opening the Database page landed on the "${entry}" entry, not the admin shell`,
    );
  }
  await pageHeading(page).waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  // The table replaces the Loader in the same update that stores the report's rows.
  await loadedReportTable(page);
}

/**
 * Ensures the `ADMIN` account exists, signs the page's browser context in as `ADMIN` through the
 * context's own request (sharing its cookie jar), then opens the Database page
 * (`openDatabasePage`).
 * Side effect: the page's browser context holds an `ADMIN` session.
 * @param page Any page; its context need not be signed in.
 * @throws When the sign-in answers non-success, or as `openDatabasePage` throws.
 */
export async function openDatabasePageAsAdmin(page: Page): Promise<void> {
  await ensureAdmin(page.request);
  // `page.request` shares the context's cookie jar, so the page's navigations carry the session.
  const response = await page.request.post("/api/auth/login", {
    data: { username: ADMIN.username, password: ADMIN.password },
  });
  if (!response.ok()) {
    throw new Error(`POST /api/auth/login as ${ADMIN.username} answered ${response.status()}`);
  }
  await openDatabasePage(page);
}

/**
 * Reads every drift-report row's observed texts.
 * @param page A page showing the loaded Database page.
 * @returns The rows, in page order.
 */
export async function readDriftRows(page: Page): Promise<DriftRow[]> {
  return readAllRows(page);
}

/**
 * Reads the report row whose Table cell is `table`.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @returns The row's observed texts, or `null` when no row has that name.
 */
export async function readDriftRow(page: Page, table: string): Promise<DriftRow | null> {
  const rows = await readAllRows(page);
  return rows.find((row) => row.table === table) ?? null;
}

/**
 * Reads a row's action menu. When the row has an action trigger (`Actions for <table>`), opens its
 * menu, reads the item labels and closes the menu again without choosing anything.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @returns The menu's item labels in order, or `null` when the row has no action trigger.
 * @throws When no row has that name, or the menu never opens or closes.
 */
export async function driftRowActionLabels(page: Page, table: string): Promise<string[] | null> {
  const row = await rowOf(page, table);
  if ((await actionTrigger(row, table).count()) === 0) {
    return null;
  }
  const menu = await openRowMenu(page, table);
  const labels = await menu.getByRole("menuitem").allTextContents();
  // Escape closes the menu without choosing: choosing Create or Sync acts at once.
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden", timeout: SETTLE_TIMEOUT_MS });
  return labels.map((label) => label.trim());
}

/**
 * Chooses "Create" from a row's action menu, then waits for either outcome and reports it:
 * `applied` (the Create request answered, the report was re-read and the row reflects it) or
 * `failed` (the drift-error alert is visible), with the alert's text. Create shows no confirm, so
 * it never reports `cancelled`.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @returns The outcome.
 * @throws When the row, its trigger or its "Create" item cannot be found, or neither outcome
 *   appears.
 */
export async function createTableViaUi(
  page: Page,
  table: string,
): Promise<Exclude<RemediationOutcome, { outcome: "cancelled" }>> {
  // Both waiters before the click, so neither the request nor the reload can be missed.
  const sent = page.waitForRequest(isApply(table, "create"), { timeout: SETTLE_TIMEOUT_MS });
  const reload = awaitReload(page);
  try {
    await chooseRowAction(page, table, "Create");
  } catch (error) {
    sent.catch(() => undefined);
    throw error;
  }
  return settleRemediation(page, table, await sent, reload);
}

/**
 * Chooses "Sync" from a row's action menu. If a confirm dialog appears, records its title and body
 * and presses "Sync" (`answer` `"confirm"`) or "Cancel" (`"cancel"`) inside the dialog. Reports
 * `cancelled` (the dialog closed, nothing sent), `applied` (as for Create) or `failed` (the
 * drift-error alert is visible, with its text), together with the dialog it saw, or `null` when
 * none appeared.
 * @param page A page showing the loaded Database page.
 * @param table The table's name.
 * @param answer What to press in the confirm dialog, if one appears.
 * @returns The outcome and the confirm dialog seen.
 * @throws When the row, its trigger or its "Sync" item cannot be found, or no outcome appears.
 */
export async function syncTableViaUi(
  page: Page,
  table: string,
  answer: SyncConfirmAnswer,
): Promise<SyncOutcome> {
  // Registered before the menu click: a non-lossy Sync posts at once, a lossy one only after the
  // dialog's "Sync". Swallowed into `null` so a cancelled Sync's expired waiter stays silent;
  // `observed` lets the cancel path check, without waiting, whether anything was sent.
  const observed: { request: PageRequest | null } = { request: null };
  const sent = page
    .waitForRequest(isApply(table, "sync"), { timeout: SETTLE_TIMEOUT_MS })
    .then((request) => {
      observed.request = request;
      return request;
    })
    .catch(() => null);
  const reload = awaitReload(page);
  await chooseRowAction(page, table, "Sync");

  // The menu item either opens the lossy confirm or sends the request straight away; whichever
  // shows first tells which. The loser's rejection is swallowed.
  const dialog = page.getByRole("dialog");
  const dialogShown = dialog
    .waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS })
    .then(() => "dialog" as const)
    .catch(() => null);
  const requestSent = sent.then((request) => (request === null ? null : ("request" as const)));
  const first = await Promise.race([dialogShown, requestSent]);
  if (first === null) {
    throw new Error(`Choosing Sync for ${table} neither opened a confirm nor sent a request`);
  }
  if (first === "request") {
    const request = await sent;
    if (request === null) {
      throw new Error(`The Sync request for ${table} was lost`);
    }
    return { ...(await settleRemediation(page, table, request, reload)), confirm: null };
  }

  const confirm = await readConfirm(dialog);
  // Scoped to the dialog: the row menu's item is also labelled "Sync".
  const button = answer === "confirm" ? "Sync" : "Cancel";
  await dialog
    .getByRole("button", { name: button, exact: true })
    .click({ timeout: SETTLE_TIMEOUT_MS });
  if (answer === "confirm") {
    const request = await sent;
    if (request === null) {
      throw new Error(`Confirming the Sync of ${table} sent no request`);
    }
    return { ...(await settleRemediation(page, table, request, reload)), confirm };
  }
  await dialog.waitFor({ state: "hidden", timeout: SETTLE_TIMEOUT_MS });
  // Cancel sends nothing; a request would have gone out on the click, before the dialog's close
  // transition ended. Should one have been sent anyway, report what it did rather than "cancelled".
  if (observed.request !== null) {
    return { ...(await settleRemediation(page, table, observed.request, reload)), confirm };
  }
  return { outcome: "cancelled", confirm };
}

/**
 * Reads the "Rebuild index" button's state.
 * @param page A page showing the loaded Database page.
 * @returns Whether the button is visible, and whether it is enabled.
 */
export async function readRebuildControl(page: Page): Promise<RebuildControl> {
  const button = page.locator("main").getByRole("button", { name: "Rebuild index", exact: true });
  if ((await button.count()) === 0) {
    return { visible: false, enabled: false };
  }
  return { visible: await button.isVisible(), enabled: await button.isEnabled() };
}

/**
 * Presses "Rebuild index", presses "Rebuild" in the confirm dialog, waits until the rebuild
 * request has answered and the dialog has closed, and reports `completed` with the completion
 * line's text or `failed` with the rebuild failure alert's text. Waits up to 60 seconds for the
 * answer (DEC-F019-6).
 * @param page A page showing the loaded Database page.
 * @returns The outcome.
 * @throws When the button or the dialog cannot be found, the request does not answer within
 *   60 seconds, or neither outcome appears.
 */
export async function rebuildIndexViaUi(page: Page): Promise<RebuildOutcome> {
  await page
    .locator("main")
    .getByRole("button", { name: "Rebuild index", exact: true })
    .click({ timeout: SETTLE_TIMEOUT_MS });
  const dialog = page.getByRole("dialog", { name: "Rebuild the search index?", exact: true });
  await dialog.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  // Registered before the click so the answer cannot be missed; 60 s because a designated model
  // may be called for every memo and session (DEC-F019-6).
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === REBUILD_PATH,
    { timeout: REBUILD_TIMEOUT_MS },
  );
  try {
    await dialog
      .getByRole("button", { name: "Rebuild", exact: true })
      .click({ timeout: SETTLE_TIMEOUT_MS });
  } catch (error) {
    answered.catch(() => undefined);
    throw error;
  }
  const response = await answered;
  // The page closes the dialog only after it has stored the outcome, so once it is hidden the
  // completion line or the rebuild alert is already rendered.
  await dialog.waitFor({ state: "hidden", timeout: SETTLE_TIMEOUT_MS });
  if (response.ok()) {
    const line = completionLine(page);
    await line.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
    return { outcome: "completed", completionText: ((await line.textContent()) ?? "").trim() };
  }
  // The rebuild slot is the last of the alert stack, so its alert is the last one shown.
  const alert = lastPageAlert(page);
  await alert.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return { outcome: "failed", alertText: (await alert.innerText()).trim() };
}
