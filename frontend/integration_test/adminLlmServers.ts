// The admin LLM Servers page object for the browser suite: opens the page, reads its rows and row
// menus, and drives register / test connection / select models / set and clear the embedding
// model through the real UI. Helpers act and read only — they never assert an expected outcome
// (DEC-F017-6).
import type { Locator, Page, Response as PageResponse } from "@playwright/test";
import { ADMIN, currentEntry, ensureAdmin, type LlmServerKind } from "./fixtures.ts";

/**
 * One LLM Servers table row as observed on screen: the visible text of each cell, untouched.
 * `kind` is the Kind badge's text; `apiKey` reads `Yes` / `No`; `enabledModels` the bare count;
 * `embeddingModel` the whole cell (the model name and its `<N> dimensions` line, or `—`);
 * `lastTest` the Last test badge's text. Nothing is parsed — the spec decides what is expected.
 */
export interface LlmServerRow {
  name: string;
  kind: string;
  baseUrl: string;
  apiKey: string;
  enabledModels: string;
  embeddingModel: string;
  lastTest: string;
}

/**
 * What a Set Embedding submission produced. `applied`: the modal closed and the list reloaded.
 * `refused`: the modal is still open and shows an alert; `alertTitle` is that alert's title.
 * On `refused` the modal is left open.
 */
export type SetEmbeddingOutcome =
  | { outcome: "applied" }
  | { outcome: "refused"; alertTitle: string };

/**
 * Upper bound for waits on the backend and on the list re-render that involve no LLM call (the
 * page's first load, a local mutation's answer, the reload after it). Generous for the Vite dev
 * server's first compile; the same bound the Users page object uses.
 */
const SETTLE_TIMEOUT_MS = 15_000;

/**
 * Upper bound for an action whose answer depends on the live LLM server: test connection, the
 * Select Models / Set Embedding probe, the designation's measuring call (DEC-F018-8).
 */
const LIVE_ACTION_TIMEOUT_MS = 60_000;

/** The admin list route the page loads and re-loads after every action. */
const LIST_PATH = "/api/admin/llm-servers";

/** The em dash the page shows for an empty Embedding model cell (and a never-tested time). */
const EM_DASH = "—";

/** The Last test badge labels, by outcome, exactly as `LlmServersPage` renders them. */
const LAST_TEST_LABELS: Record<string, string> = {
  reachable: "Reachable",
  unreachable: "Unreachable",
  auth_failed: "Auth failed",
  model_list_empty: "No models listed",
};

/**
 * Reads every body row of the page's table as text parts per cell. A cell holding one element
 * (a Badge, or a Group of Badge/Text) yields that element's children's texts, so the Embedding
 * model cell gives `[model, "<N> dimensions"]` and the Last test cell `[badge, time]`; a plain
 * cell yields its own text. `textContent`, not `innerText`: Mantine's Badge upper-cases its label
 * with CSS, and the row must report the DOM text ("llamaswap", "Never tested").
 * Runs in the browser: self-contained, it may reference nothing outside itself.
 * @param rows The table's `tbody tr` elements.
 * @returns Per row, per cell, the trimmed text parts.
 */
function rowCellParts(rows: Element[]): string[][][] {
  return rows.map((row) =>
    Array.from((row as HTMLTableRowElement).cells, (cell) => {
      const text = (node: Element | ChildNode): string => (node.textContent ?? "").trim();
      const only = cell.children.length === 1 ? cell.children[0] : null;
      if (only === null) {
        return [text(cell)];
      }
      if (only.children.length === 0) {
        return [text(only)];
      }
      return Array.from(only.children, text).filter((part) => part !== "");
    }),
  );
}

/**
 * The observed row for one row's cell parts (see `LlmServerRow`).
 * @param cells One row's parts from `rowCellParts`.
 * @returns The row; the Embedding model parts joined by a space, the Last test as the badge only.
 */
function toRow(cells: string[][]): LlmServerRow {
  const joined = (index: number): string => (cells[index] ?? []).join(" ");
  return {
    name: joined(0),
    kind: joined(1),
    baseUrl: joined(2),
    apiKey: joined(3),
    enabledModels: joined(4),
    embeddingModel: joined(5),
    lastTest: cells[6]?.[0] ?? "",
  };
}

/**
 * Waits until the LLM Servers table is rendered — the page swaps its Loader for the table only
 * once the first load has finished — and returns it.
 * @param page A page showing the LLM Servers page.
 * @returns The table locator.
 * @throws When the table does not appear within `SETTLE_TIMEOUT_MS`.
 */
async function loadedServersTable(page: Page): Promise<Locator> {
  const table = page.locator("main").getByRole("table");
  await table.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return table;
}

/**
 * Reads every row currently on screen.
 * @param page A page showing the LLM Servers page.
 * @returns The observed rows, in table order.
 */
async function readAllRows(page: Page): Promise<LlmServerRow[]> {
  const table = await loadedServersTable(page);
  const parts = await table.locator("tbody tr").evaluateAll(rowCellParts);
  return parts.map(toRow);
}

/**
 * Navigates `page` to the LLM Servers page (`/admin/llm-servers`) and waits until its list has
 * loaded.
 * @param page A page whose browser context is signed in as an administrator.
 * @throws When the page lands anywhere other than the LLM Servers page, or the list never loads.
 */
export async function openLlmServersPage(page: Page): Promise<void> {
  // `commit` + `currentEntry`: the admin gate may redirect before `load` (suite convention).
  await page.goto("/admin/llm-servers", { waitUntil: "commit" });
  const entry = await currentEntry(page);
  if (entry !== "admin") {
    throw new Error(
      `Opening the LLM Servers page landed on the "${entry}" entry, not the admin shell`,
    );
  }
  await page
    .getByRole("heading", { name: "LLM Servers", level: 2, exact: true })
    .waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  await loadedServersTable(page);
}

/**
 * Ensures the `ADMIN` account exists, signs `page`'s browser context in as `ADMIN` through the
 * context's own `request`, then `openLlmServersPage`.
 * Side effect: the page's context now holds an `ADMIN` session.
 * @param page Any page; its context need not be signed in.
 * @throws When the sign-in is refused or `openLlmServersPage` throws.
 */
export async function openLlmServersPageAsAdmin(page: Page): Promise<void> {
  await ensureAdmin(page.request);
  // `page.request` shares the context's cookie jar, so the page's navigations carry the session.
  const response = await page.request.post("/api/auth/login", {
    data: { username: ADMIN.username, password: ADMIN.password },
  });
  if (!response.ok()) {
    throw new Error(`POST /api/auth/login as ${ADMIN.username} answered ${response.status()}`);
  }
  await openLlmServersPage(page);
}

/**
 * Reads the row whose Name cell is `name`.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @returns The row's observed cell texts, or `null` when no row has that name.
 */
export async function readServerRow(page: Page, name: string): Promise<LlmServerRow | null> {
  const rows = await readAllRows(page);
  // Matched on the Name cell only. Names are not unique on the server; specs use run-unique ones
  // (DEC-F018-7), so the first match is the one.
  return rows.find((row) => row.name === name) ?? null;
}

/**
 * Opens the actions menu of the server's row and waits until its items are shown. Mantine
 * portals the dropdown as `role="menu"`; only one row menu is open at a time.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @returns The open menu's locator.
 * @throws When the row's actions button or its menu cannot be found.
 */
async function openRowMenu(page: Page, name: string): Promise<Locator> {
  const table = await loadedServersTable(page);
  await table.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  const menu = page.getByRole("menu");
  await menu.getByRole("menuitem").first().waitFor({ state: "visible" });
  return menu;
}

/**
 * Opens the row menu (`Actions for <name>`) of the server, reads its items, and closes it again.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @returns The menu's item labels in order.
 * @throws When the row or its menu cannot be found.
 */
export async function serverActionLabels(page: Page, name: string): Promise<string[]> {
  const menu = await openRowMenu(page, name);
  const labels = await menu.getByRole("menuitem").allTextContents();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  return labels.map((label) => label.trim());
}

/** True for the page's list (re)load: `GET /api/admin/llm-servers`. */
function isListLoad(response: PageResponse): boolean {
  return response.request().method() === "GET" && new URL(response.url()).pathname === LIST_PATH;
}

/**
 * Performs `act` and waits for the mutation it triggers. Both waiters are registered before `act`
 * so neither answer can be missed; the reload waiter is returned unawaited because a failed
 * mutation never reloads the list.
 * @param page The LLM Servers page.
 * @param method The mutation's HTTP method.
 * @param mutationPath Matches the pathname of the request the action sends.
 * @param act The UI action that sends it.
 * @param timeoutMs How long the mutation may take to answer.
 * @returns The mutation's answer, and the pending list reload (`null` if it never comes).
 * @throws When `act` throws or the mutation is not answered within `timeoutMs`.
 */
async function actAndAwaitMutation(
  page: Page,
  method: "POST" | "DELETE",
  mutationPath: RegExp,
  act: () => Promise<void>,
  timeoutMs: number = SETTLE_TIMEOUT_MS,
): Promise<{ mutation: PageResponse; reload: Promise<PageResponse | null> }> {
  const mutation = page.waitForResponse(
    (response) =>
      response.request().method() === method &&
      mutationPath.test(new URL(response.url()).pathname),
    { timeout: timeoutMs },
  );
  // The reload is only sent once the mutation has answered, so its window is the mutation's plus
  // the settle bound. Swallowed here: an abandoned reload waiter (failed mutation) must not
  // surface later as an unhandled rejection; `settleList` turns a missing reload into its error.
  const reload = page
    .waitForResponse(isListLoad, { timeout: timeoutMs + SETTLE_TIMEOUT_MS })
    .catch(() => null);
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
  throw new Error(
    `${what}: ${response.request().method()} ${response.url()} answered ` +
      `${response.status()}: ${body}`,
  );
}

/** One server as the list route sends it — only the fields the table renders. */
interface ListedServer {
  name: string;
  kind: string;
  base_url: string;
  has_api_key: boolean;
  enabled_model_names: string[];
  embedding_model_name: string | null;
  embedding_dim: number | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_error: string | null;
}

/**
 * The cells `LlmServersPage` renders for a listed server, in the shape `toRow` reads them, so the
 * DOM can be compared with a reload's own data (not with any expected outcome).
 * @param server One server from the reload's answer.
 * @returns The row the page shows for it.
 */
function renderedRow(server: ListedServer): LlmServerRow {
  let embeddingModel = EM_DASH;
  if (server.embedding_model_name !== null) {
    embeddingModel =
      server.embedding_dim !== null
        ? `${server.embedding_model_name} ${server.embedding_dim} dimensions`
        : server.embedding_model_name;
  }
  // The page's `lastTestBadgeOf`: never tested by `last_test_at`, then the error outcome, then
  // "reachable" from the ok flag, anything else "Test failed".
  let lastTest = "Never tested";
  if (server.last_test_at !== null) {
    const outcome = server.last_test_error ?? (server.last_test_ok === true ? "reachable" : "");
    lastTest = LAST_TEST_LABELS[outcome] ?? "Test failed";
  }
  return {
    name: server.name,
    kind: server.kind,
    baseUrl: server.base_url,
    apiKey: server.has_api_key ? "Yes" : "No",
    enabledModels: String(server.enabled_model_names.length),
    embeddingModel,
    lastTest,
  };
}

/** Pause between re-reads of the table while it catches up with a reload. */
const SETTLE_POLL_MS = 100;

/**
 * Waits until the table shows what the list reload returned. The page keeps the old rows on
 * screen during a reload (no Loader once ready), so the answer alone does not mean the DOM has
 * caught up; the rows are compared to the answer's own data — not to any expected outcome. A
 * failed reload keeps the old rows by design, so there is nothing further to wait for.
 * @param page The LLM Servers page.
 * @param reload The pending reload from `actAndAwaitMutation`.
 * @throws When the reload never comes, or the table does not catch up within `SETTLE_TIMEOUT_MS`.
 */
async function settleList(page: Page, reload: Promise<PageResponse | null>): Promise<void> {
  const response = await reload;
  if (response === null) {
    throw new Error("The LLM server list was not reloaded in time");
  }
  if (!response.ok()) {
    return;
  }
  const body = (await response.json()) as { servers?: ListedServer[] };
  const wanted = JSON.stringify((body.servers ?? []).map(renderedRow));
  // Polled from here rather than with `waitForFunction`: the comparison reuses the same row
  // reading as `readServerRow`, so the settle condition and what a spec reads cannot drift.
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  for (;;) {
    if (JSON.stringify(await readAllRows(page)) === wanted) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `The LLM Servers table did not show the reloaded list within ${SETTLE_TIMEOUT_MS} ms`,
      );
    }
    await page.waitForTimeout(SETTLE_POLL_MS);
  }
}

/**
 * Chooses `item` in the server's row menu.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @param item The menu item's label.
 * @throws When the row, its menu or the item cannot be found.
 */
async function chooseRowAction(page: Page, name: string, item: string): Promise<void> {
  const menu = await openRowMenu(page, name);
  await menu.getByRole("menuitem", { name: item, exact: true }).click();
}

/**
 * Opens "Register server", fills Name, Kind (the option matching `kind`: "llamaswap" or
 * "OpenAI"), Base URL and, when given, API key pointer; presses "Register"; and waits until the
 * modal has closed and the list has reloaded.
 * @param page A page showing the LLM Servers page.
 * @param server The connection to register; `apiKeyRef` is a `$`-pointer, omitted for none.
 * @throws When the registration is not saved (the modal does not close) or the list never
 *   reloads.
 */
export async function registerServerViaUi(
  page: Page,
  server: { name: string; kind: LlmServerKind; baseUrl: string; apiKeyRef?: string },
): Promise<void> {
  await loadedServersTable(page);
  await page.getByRole("button", { name: "Register server", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Register LLM server", exact: true });
  await dialog.waitFor({ state: "visible" });
  await dialog.getByLabel("Name", { exact: true }).fill(server.name);
  // The Kind option labels differ from the wire values ("OpenAI" for `openai`). The Select shows
  // the label of its value; the current one is left alone rather than re-picked.
  const kindLabel = server.kind === "openai" ? "OpenAI" : "llamaswap";
  const kind = dialog.getByLabel("Kind", { exact: true });
  if ((await kind.inputValue()) !== kindLabel) {
    await kind.click();
    const option = page.getByRole("option", { name: kindLabel, exact: true });
    await option.click();
    await option.waitFor({ state: "hidden" });
  }
  await dialog.getByLabel("Base URL", { exact: true }).fill(server.baseUrl);
  if (server.apiKeyRef !== undefined) {
    await dialog.getByLabel("API key pointer", { exact: true }).fill(server.apiKeyRef);
  }
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    "POST",
    /^\/api\/admin\/llm-servers$/,
    () => dialog.getByRole("button", { name: "Register", exact: true }).click(),
  );
  await requireSuccess(mutation, `Register ${server.name}`);
  await dialog.waitFor({ state: "hidden" });
  await settleList(page, reload);
}

/**
 * Chooses "Test connection" in the server's row menu and waits — up to 60 s (DEC-F018-8) — until
 * the test has answered and the list has reloaded. Reports nothing: the outcome is the row's
 * Last test badge.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @throws When the row or the menu item cannot be found, the test is not run (a non-success
 *   answer), or the test or the reload never answers.
 */
export async function testConnectionViaUi(page: Page, name: string): Promise<void> {
  const menu = await openRowMenu(page, name);
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    "POST",
    /^\/api\/admin\/llm-servers\/[^/]+\/test$/,
    () => menu.getByRole("menuitem", { name: "Test connection", exact: true }).click(),
    LIVE_ACTION_TIMEOUT_MS,
  );
  // An unreachable server is still a 200 with outcome `unreachable`; only a test that could not
  // be run at all answers non-success (and the page then skips the reload).
  await requireSuccess(mutation, `Test connection of ${name}`);
  await settleList(page, reload);
}

/**
 * Chooses a model-picking item ("Select Models" / "Set Embedding") in the server's row menu and
 * waits — up to 60 s (DEC-F018-8) — for the modal's models probe to answer.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @param item The menu item's label.
 * @param title The modal's title.
 * @returns The open modal.
 * @throws When the menu item or the modal cannot be found, or the probe never answers.
 */
async function openProbingModal(
  page: Page,
  name: string,
  item: string,
  title: string,
): Promise<Locator> {
  // Registered before the click: the modal starts its probe on mount.
  const probe = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      /^\/api\/admin\/llm-servers\/[^/]+\/available-models$/.test(new URL(response.url()).pathname),
    { timeout: LIVE_ACTION_TIMEOUT_MS },
  );
  try {
    await chooseRowAction(page, name, item);
  } catch (error) {
    probe.catch(() => undefined);
    throw error;
  }
  const dialog = page.getByRole("dialog", { name: title, exact: true });
  await dialog.waitFor({ state: "visible" });
  await probe;
  return dialog;
}

/**
 * Opens "Select Models" for the server, waits — up to 60 s (DEC-F018-8) — for the models probe to
 * settle, sets the checkboxes so exactly `modelIds` are checked, presses "Save", and waits until
 * the modal has closed and the list has reloaded.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @param modelIds The model ids to leave checked; every other checkbox is unchecked.
 * @throws When a model id has no checkbox, the save is not applied, or the list never reloads.
 */
export async function selectModelsViaUi(
  page: Page,
  name: string,
  modelIds: string[],
): Promise<void> {
  const dialog = await openProbingModal(page, name, "Select Models", `Select models — ${name}`);
  // Each wanted id must have its checkbox: the options render right after the probe's answer.
  for (const id of modelIds) {
    await dialog
      .getByRole("checkbox", { name: id, exact: true })
      .waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS })
      .catch(() => {
        throw new Error(`Select models — ${name} offers no checkbox for model "${id}"`);
      });
  }
  const wanted = new Set(modelIds);
  const boxes = dialog.getByRole("checkbox");
  const count = await boxes.count();
  for (let index = 0; index < count; index += 1) {
    const box = boxes.nth(index);
    // The checkbox's label is the model id (the description, if any, is not part of the label).
    const id = await box.evaluate(
      (input) => ((input as HTMLInputElement).labels?.[0]?.textContent ?? "").trim(),
    );
    await box.setChecked(wanted.has(id));
  }
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    "POST",
    /^\/api\/admin\/llm-servers\/[^/]+\/models$/,
    () => dialog.getByRole("button", { name: "Save", exact: true }).click(),
  );
  await requireSuccess(mutation, `Select models for ${name}`);
  await dialog.waitFor({ state: "hidden" });
  await settleList(page, reload);
}

/**
 * Reads an alert's title: Mantine labels the `role="alert"` element by its title element.
 * @param alert The alert.
 * @returns The title text, or `""` when the alert has none.
 */
async function alertTitle(alert: Locator): Promise<string> {
  return alert.evaluate((element) => {
    const titleId = element.getAttribute("aria-labelledby");
    const title = titleId === null ? null : document.getElementById(titleId);
    return (title?.textContent ?? "").trim();
  });
}

/**
 * Opens "Set Embedding" for the server, waits — up to 60 s (DEC-F018-8) — for the models probe to
 * settle, chooses `modelId`'s radio, presses "Save", then waits (up to 60 s) for either outcome:
 * applied (the modal closed and the list reloaded) or refused (the modal still open, showing an
 * alert). On refusal the modal is left open.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name.
 * @param modelId The model to designate.
 * @returns The outcome, with the alert's title when refused.
 * @throws When the model id has no radio, or neither outcome shows within the wait.
 */
export async function setEmbeddingViaUi(
  page: Page,
  name: string,
  modelId: string,
): Promise<SetEmbeddingOutcome> {
  const dialog = await openProbingModal(
    page,
    name,
    "Set Embedding",
    `Set embedding model — ${name}`,
  );
  const radio = dialog.getByRole("radio", { name: modelId, exact: true });
  await radio.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS }).catch(() => {
    throw new Error(`Set embedding model — ${name} offers no radio for model "${modelId}"`);
  });
  // `check` is a no-op on the preselected current designation.
  await radio.check();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    "POST",
    /^\/api\/admin\/llm-servers\/[^/]+\/embedding-model$/,
    () => save.click(),
    LIVE_ACTION_TIMEOUT_MS,
  );
  if (mutation.ok()) {
    await dialog.waitFor({ state: "hidden" });
    await settleList(page, reload);
    return { outcome: "applied" };
  }
  // Save is disabled (loading) from the click until the refusal is written, and the refusal's
  // alert renders in that same update — so once Save is enabled again the alert is on screen.
  // The refusal alert renders above the probe-failure alert, hence `first()`.
  await dialog
    .locator('button[type="submit"]:not([disabled])')
    .waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  const alert = dialog.getByRole("alert").first();
  await alert.waitFor({ state: "visible", timeout: SETTLE_TIMEOUT_MS });
  return { outcome: "refused", alertTitle: await alertTitle(alert) };
}

/**
 * Chooses "Clear Embedding" in the server's row menu, confirms with "Clear" in the
 * "Clear the embedding model?" dialog, and waits until the dialog has closed and the list has
 * reloaded.
 * @param page A page showing the LLM Servers page.
 * @param name The server's name (the row holding the designation).
 * @throws When the menu item or the dialog cannot be found, the clear is not accepted, or the
 *   list never reloads.
 */
export async function clearEmbeddingViaUi(page: Page, name: string): Promise<void> {
  await chooseRowAction(page, name, "Clear Embedding");
  const dialog = page.getByRole("dialog", { name: "Clear the embedding model?", exact: true });
  await dialog.waitFor({ state: "visible" });
  const { mutation, reload } = await actAndAwaitMutation(
    page,
    "DELETE",
    /^\/api\/admin\/llm-servers\/[^/]+\/embedding-model$/,
    () => dialog.getByRole("button", { name: "Clear", exact: true }).click(),
  );
  await requireSuccess(mutation, `Clear the embedding model of ${name}`);
  await dialog.waitFor({ state: "hidden" });
  await settleList(page, reload);
}

/**
 * Presses "Cancel" in whichever LLM Servers modal or confirm dialog is open and waits until it
 * has closed.
 * @param page A page showing the LLM Servers page with a modal or dialog open.
 * @throws When no modal or dialog is open, or it does not close.
 */
export async function cancelLlmServersModal(page: Page): Promise<void> {
  // Hidden dialogs are excluded by `getByRole`, and the page opens one at a time.
  const dialog = page.getByRole("dialog").first();
  await dialog.waitFor({ state: "visible" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
}
