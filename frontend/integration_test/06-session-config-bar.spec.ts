// Session screen: the session configuration bar sits directly above the composer, in the
// composer's column, and stays reachable at the bottom of a long session (fast feature 020,
// extension DoD-14 .. DoD-16; UC-077, US-105). Written from the plan and DEC-F020-8 .. -12.
//
// Offline: no live LLM server, embedding model or enabled chat model is needed (DEC-F020-8). With
// no enabled model the Model select is disabled but present, which is all these tests read.
//
// Geometry (DEC-F020-11): the page itself does not scroll; `.app-stream` is the scroll container,
// so "visible" means inside `.app-stream`'s bounding box. Every comparison is between bounding
// boxes with a 1 px tolerance; `toBeInViewport` is not used; overflow is asserted, never assumed.
//
// Isolation (DEC-F017-3, DEC-F020-12): every test creates its own roleplayer (`uniqueUsername`),
// character and session over the API, signs in through a second browser context, and closes every
// context and API session it opened. The shared `ADMIN` is only used to create the roleplayer.
import { expect, test as base, type APIRequest, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import {
  adminApiSession,
  createCharacterViaApi,
  createUserViaApi,
  ensureAdmin,
  filePartnerEntryViaApi,
  nameSessionViaApi,
  newApiSession,
  newSignedInContext,
  openSessionScreen,
  readStreamScrollMetrics,
  scrollStreamToBottom,
  startSessionViaApi,
  uniqueUsername,
} from "./fixtures.ts";

const PASSWORD = "session-bar-test-password";

/** The viewport every test runs at (DEC-F020-12: the Desktop Chrome default, set explicitly). */
const VIEWPORT = { width: 1280, height: 720 } as const;

/** Sub-pixel rounding allowance for every bounding-box comparison (DEC-F020-11). */
const TOLERANCE_PX = 1;

/** How many partner entries the long session gets: "40 or more" (DEC-F020-12). */
const LONG_SESSION_ENTRIES = 45;

/** A roleplayer and one of their sessions, ready to open in a signed-in browser context. */
interface SessionSetup {
  username: string;
  password: string;
  sessionId: string;
}

/** A bounding box with its right and bottom edges spelled out, for readable comparisons. */
interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** `adminApi`: an admin API session used to create each test's roleplayer, disposed after the test. */
const test = base.extend<{ adminApi: APIRequestContext }>({
  adminApi: async ({ playwright }, use) => {
    const admin = await adminApiSession(playwright.request);
    try {
      await use(admin);
    } finally {
      await admin.dispose();
    }
  },
});

// Creating the roleplayer needs a configured instance with `ADMIN`; make it so on our own so the
// spec passes alone on a fresh test DB (integration_test/AGENTS.md § Conventions).
test.beforeAll(async ({ request }) => {
  await ensureAdmin(request);
});

/**
 * Precondition through the API (DEC-F017-2): a fresh roleplayer, a character and a started
 * session; `prepare` runs extra setup on that session as the roleplayer. The roleplayer's API
 * session is disposed before returning, pass or fail.
 */
async function setupSession(
  adminApi: APIRequestContext,
  factory: APIRequest,
  prefix: string,
  prepare?: (api: APIRequestContext, sessionId: string) => Promise<void>,
): Promise<SessionSetup> {
  const username = uniqueUsername(prefix);
  await createUserViaApi(adminApi, { username, password: PASSWORD, role: "roleplayer" });
  const api = await newApiSession(factory, username, PASSWORD);
  try {
    const characterId = await createCharacterViaApi(api, `Character ${username}`);
    const sessionId = await startSessionViaApi(api, characterId);
    if (prepare) {
      await prepare(api, sessionId);
    }
    return { username, password: PASSWORD, sessionId };
  } finally {
    await api.dispose();
  }
}

/**
 * A long, multi-line partner entry: paragraphs separated by blank lines so they render as
 * separate lines however the stream formats text, making 40+ of them overflow the stream.
 */
function longPartnerEntry(index: number): string {
  const paragraphs: string[] = [];
  for (let line = 1; line <= 6; line += 1) {
    paragraphs.push(
      `Partner entry ${index}, paragraph ${line}: the rain kept falling on the old harbour ` +
        `while the lanterns swayed, and nobody on the pier was willing to speak first.`,
    );
  }
  return paragraphs.join("\n\n");
}

/** The group named exactly "Session configuration" (DEC-F020-12: the anchor for the bar's controls). */
function configGroup(page: Page): Locator {
  return page.getByRole("group", { name: "Session configuration", exact: true });
}

/** The composer's text area, by its accessible label "Composer". */
function composerTextArea(page: Page): Locator {
  return page.getByRole("textbox", { name: "Composer", exact: true });
}

/** Reads an element's bounding box as edges; throws when it has none (not rendered). */
async function edgesOf(locator: Locator, what: string): Promise<Edges> {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error(`${what} has no bounding box`);
  }
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

/** Asserts `inner` lies wholly inside `outer`, each edge allowing `TOLERANCE_PX`. */
function expectWithin(inner: Edges, outer: Edges, what: string): void {
  expect(inner.left, `${what}: left edge`).toBeGreaterThanOrEqual(outer.left - TOLERANCE_PX);
  expect(inner.top, `${what}: top edge`).toBeGreaterThanOrEqual(outer.top - TOLERANCE_PX);
  expect(inner.right, `${what}: right edge`).toBeLessThanOrEqual(outer.right + TOLERANCE_PX);
  expect(inner.bottom, `${what}: bottom edge`).toBeLessThanOrEqual(outer.bottom + TOLERANCE_PX);
}

/**
 * Asserts the bar sits directly above the composer text area and in its column: the group's bottom
 * is at or above the text area's top, and its left and right edges lie within the text area's.
 */
function expectBarAboveComposer(group: Edges, composer: Edges): void {
  expect(group.bottom, "group bottom vs composer top").toBeLessThanOrEqual(
    composer.top + TOLERANCE_PX,
  );
  expect(group.left, "group left vs composer left").toBeGreaterThanOrEqual(
    composer.left - TOLERANCE_PX,
  );
  expect(group.right, "group right vs composer right").toBeLessThanOrEqual(
    composer.right + TOLERANCE_PX,
  );
}

/** DoD-14 (US-105): one bar, holding the Model field and the gear, directly above the composer in its column. */
test("DoD-14 the session configuration bar sits directly above the composer, in its column", async ({
  adminApi,
  browser,
  playwright,
}) => {
  const setup = await setupSession(adminApi, playwright.request, "bar-place");
  const ctx = await newSignedInContext(browser, setup.username, setup.password);
  try {
    const page = await ctx.newPage();
    await page.setViewportSize(VIEWPORT);
    expect(await openSessionScreen(page, setup.sessionId)).toBe("app");

    const group = configGroup(page);
    await expect(group).toHaveCount(1);
    await expect(group).toBeVisible();
    const model = group.getByLabel("Model", { exact: true });
    const gear = group.getByRole("button", { name: "Session configuration", exact: true });
    await expect(model).toBeVisible();
    await expect(gear).toBeVisible();
    // The gear is enabled once the configuration has loaded, so the bar's layout is final below.
    await expect(gear).toBeEnabled();

    const composer = composerTextArea(page);
    await expect(composer).toBeVisible();

    expectBarAboveComposer(
      await edgesOf(group, "the Session configuration group"),
      await edgesOf(composer, "the composer text area"),
    );
  } finally {
    await ctx.close();
  }
});

/**
 * DoD-15 (UC-077, US-105): at the bottom of an overflowing session, the Model field, the gear and
 * the composer are inside `.app-stream`'s visible box, the bar is still above the composer, and the
 * title heading has scrolled out.
 */
test("DoD-15 at the bottom of a long session the bar is reachable without scrolling up", async ({
  adminApi,
  browser,
  playwright,
}) => {
  // Filing 40+ entries over the API, one at a time, takes longer than the default test budget.
  test.slow();
  const sessionName = `Long session ${uniqueUsername("title")}`;
  const setup = await setupSession(adminApi, playwright.request, "bar-long", async (api, sessionId) => {
    await nameSessionViaApi(api, sessionId, sessionName);
    for (let index = 1; index <= LONG_SESSION_ENTRIES; index += 1) {
      await filePartnerEntryViaApi(api, sessionId, longPartnerEntry(index));
    }
  });
  const ctx = await newSignedInContext(browser, setup.username, setup.password);
  try {
    const page = await ctx.newPage();
    await page.setViewportSize(VIEWPORT);
    expect(await openSessionScreen(page, setup.sessionId)).toBe("app");

    const group = configGroup(page);
    const model = group.getByLabel("Model", { exact: true });
    const gear = group.getByRole("button", { name: "Session configuration", exact: true });
    const composer = composerTextArea(page);
    const title = page.getByRole("heading", { level: 2, name: sessionName, exact: true });
    // Wait until the stream and the bar have settled (the gear is enabled once the configuration
    // has loaded) so the layout measured below is final.
    await expect(title).toBeVisible();
    await expect(model).toBeVisible();
    await expect(gear).toBeEnabled();
    await expect(composer).toBeVisible();

    const before = await readStreamScrollMetrics(page);
    expect(before.scrollHeight, "the long session overflows .app-stream").toBeGreaterThan(
      before.clientHeight,
    );

    const after = await scrollStreamToBottom(page);
    expect(after.scrollTop, ".app-stream scrolled away from the top").toBeGreaterThan(0);

    const stream = await edgesOf(page.locator(".app-stream"), ".app-stream");
    expectWithin(await edgesOf(model, "the Model field"), stream, "the Model field");
    expectWithin(await edgesOf(gear, "the gear"), stream, "the gear");
    expectWithin(await edgesOf(composer, "the composer text area"), stream, "the composer text area");

    expectBarAboveComposer(
      await edgesOf(group, "the Session configuration group"),
      await edgesOf(composer, "the composer text area"),
    );

    const heading = await edgesOf(title, "the session title heading");
    expect(heading.bottom, "the title heading has scrolled out above .app-stream").toBeLessThanOrEqual(
      stream.top + TOLERANCE_PX,
    );
  } finally {
    await ctx.close();
  }
});

/** DoD-16 (US-105): clicking the gear inside the "Session configuration" group opens a dialog. */
test("DoD-16 the gear in the moved bar opens a dialog", async ({ adminApi, browser, playwright }) => {
  const setup = await setupSession(adminApi, playwright.request, "bar-gear");
  const ctx = await newSignedInContext(browser, setup.username, setup.password);
  try {
    const page = await ctx.newPage();
    await page.setViewportSize(VIEWPORT);
    expect(await openSessionScreen(page, setup.sessionId)).toBe("app");

    const gear = configGroup(page).getByRole("button", { name: "Session configuration", exact: true });
    // The gear is enabled once the configuration has loaded (context.md § Screen facts).
    await expect(gear).toBeEnabled();
    // No dialog before the click, so the one seen after it is the gear's.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await gear.click();
    await expect(page.getByRole("dialog").first()).toBeVisible();
  } finally {
    await ctx.close();
  }
});
