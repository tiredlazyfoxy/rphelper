// Admin LLM Servers page: register, test, enable / disable models, designate / clear / refuse
// the embedding model (fast feature 018, DoD-1 .. DoD-10; US-012 .. US-015). Written from the
// acceptance criteria against the frozen helper signatures in `fixtures.ts`, `liveLlm.ts` and
// `adminLlmServers.ts` (DEC-F017-1).
//
// Offline tests (DoD-1, DoD-2, DoD-4) use the unreachable loopback URL, never touch the live
// server and never skip (DEC-F018-6). Live tests (DoD-3, DoD-5 .. DoD-10) start with the matching
// `require…` helper, which skips the test when the live server or a needed loaded model is
// unavailable (DEC-F018-3, -5).
//
// Isolation (DEC-F018-7, DEC-F017-3): every server a test uses is registered by that test under a
// run-unique name and deleted through the API when the test ends, pass or fail (the `servers`
// fixture below); a test needing "no designation" clears it first; designation observations read
// every server in the list. Preconditions go through the API, the action under test through the
// UI (DEC-F017-2). The shared `ADMIN` is only used to sign in. The spec assumes no earlier spec ran.
import { expect, test as base, type APIRequestContext } from "@playwright/test";
import {
  adminApiSession,
  clearAnyEmbeddingViaApi,
  createCharacterViaApi,
  createUserViaApi,
  deleteServerViaApi,
  designateEmbeddingViaApi,
  ensureAdmin,
  listServersViaApi,
  newApiSession,
  newSignedInContext,
  readCharacterModelOptions,
  registerServerViaApi,
  selectableModelsViaApi,
  setEnabledModelsViaApi,
  uniqueUsername,
  type LlmServer,
  type LlmServerKind,
} from "./fixtures.ts";
import {
  LIVE_LLM_BASE_URL,
  UNREACHABLE_BASE_URL,
  requireListedChatModel,
  requireLiveServer,
  requireLoadedChatModel,
  requireLoadedEmbeddingModel,
} from "./liveLlm.ts";
import {
  cancelLlmServersModal,
  clearEmbeddingViaUi,
  openLlmServersPageAsAdmin,
  readServerRow,
  registerServerViaUi,
  selectModelsViaUi,
  serverActionLabels,
  setEmbeddingViaUi,
  testConnectionViaUi,
} from "./adminLlmServers.ts";

const PASSWORD = "llm-test-password";

/** The in-modal alert title the Set Embedding modal shows on a refused designation (context.md § UI). */
const REFUSED_TITLE = "The embedding model was not designated";

/** Per-test server bookkeeping: what to delete when the test ends (DEC-F018-7). */
interface ServerCleanup {
  /** Registers a server through the API under a run-unique name and records it for deletion. */
  register(kind: LlmServerKind, baseUrl: string, prefix: string): Promise<LlmServer>;
  /** Records a name a test registers through the UI; every server listed under it is deleted. */
  trackName(name: string): void;
}

/**
 * `adminApi`: an admin API session for preconditions and API reads, disposed after the test.
 * `servers`: deletes every server the test registered, pass or fail (DEC-F018-7) — as a fixture
 * teardown so a cleanup failure is reported without masking the test's own failure. Deleting the
 * servers also drops any designation they held, so no later spec inherits one.
 */
const test = base.extend<{ adminApi: APIRequestContext; servers: ServerCleanup }>({
  adminApi: async ({ playwright }, use) => {
    const admin = await adminApiSession(playwright.request);
    try {
      await use(admin);
    } finally {
      await admin.dispose();
    }
  },
  servers: async ({ adminApi }, use) => {
    const ids = new Set<string>();
    const names = new Set<string>();
    await use({
      register: async (kind, baseUrl, prefix) => {
        const name = uniqueUsername(prefix);
        // Tracked by name before the call, so a registration that landed but threw is still cleaned.
        names.add(name);
        const server = await registerServerViaApi(adminApi, { name, kind, baseUrl });
        ids.add(server.id);
        return server;
      },
      trackName: (name) => {
        names.add(name);
      },
    });
    if (ids.size === 0 && names.size === 0) return;
    if (names.size > 0) {
      for (const server of await listServersViaApi(adminApi)) {
        if (names.has(server.name)) ids.add(server.id);
      }
    }
    for (const id of ids) await deleteServerViaApi(adminApi, id);
  },
});

// The admin page and the admin API need a configured instance with `ADMIN`; make it so on our own
// so the spec passes alone on a fresh test DB (integration_test/AGENTS.md § Conventions).
test.beforeAll(async ({ request }) => {
  await ensureAdmin(request);
});

/** The row for `id` in an API server list (throws if absent, so callers read a definite row). */
function serverById(servers: LlmServer[], id: string): LlmServer {
  const found = servers.find((s) => s.id === id);
  if (!found) throw new Error(`server ${id} is not in the server list`);
  return found;
}

/** The `<model> (<server>)` label the character Model select uses for an enabled model (context.md § App side). */
function modelOptionLabel(model: string, serverName: string): string {
  return `${model} (${serverName})`;
}

// ---------------------------------------------------------------------------------------------
// Register a connection (offline)
// ---------------------------------------------------------------------------------------------

test.describe("register a connection (offline)", () => {
  /** DoD-1 + DoD-2 (US-012.AC-1, AC-2): a llamaswap connection without a key pointer is saved and listed. */
  test("DoD-1 DoD-2 registering a llamaswap connection without an API key pointer saves and lists it", async ({
    page,
    adminApi,
    servers,
  }) => {
    const name = uniqueUsername("srv-ls");
    servers.trackName(name);
    await openLlmServersPageAsAdmin(page);

    await registerServerViaUi(page, { name, kind: "llamaswap", baseUrl: UNREACHABLE_BASE_URL });

    // DoD-2: the page lists the row.
    expect(await readServerRow(page, name)).toEqual({
      name,
      kind: "llamaswap",
      baseUrl: UNREACHABLE_BASE_URL,
      apiKey: "No",
      enabledModels: "0",
      embeddingModel: "—",
      lastTest: "Never tested",
    });
    // DoD-1: the server list holds it as entered, with no key recorded.
    const saved = (await listServersViaApi(adminApi)).filter((s) => s.name === name);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name, kind: "llamaswap", baseUrl: UNREACHABLE_BASE_URL, hasApiKey: false });
  });

  /** DoD-1 + DoD-2 (US-012.AC-1, AC-2): an OpenAI connection with a `$` key pointer is saved and listed. */
  test("DoD-1 DoD-2 registering an OpenAI connection with a $ key pointer saves and lists it", async ({
    page,
    adminApi,
    servers,
  }) => {
    const name = uniqueUsername("srv-oa");
    servers.trackName(name);
    await openLlmServersPageAsAdmin(page);

    await registerServerViaUi(page, {
      name,
      kind: "openai",
      baseUrl: UNREACHABLE_BASE_URL,
      apiKeyRef: "$RPHELPER_TEST_LLM_API_KEY",
    });

    // DoD-2: the page lists the row.
    expect(await readServerRow(page, name)).toEqual({
      name,
      kind: "openai",
      baseUrl: UNREACHABLE_BASE_URL,
      apiKey: "Yes",
      enabledModels: "0",
      embeddingModel: "—",
      lastTest: "Never tested",
    });
    // DoD-1: the server list holds it as entered, with a key pointer recorded.
    const saved = (await listServersViaApi(adminApi)).filter((s) => s.name === name);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name, kind: "openai", baseUrl: UNREACHABLE_BASE_URL, hasApiKey: true });
  });
});

// ---------------------------------------------------------------------------------------------
// Test a connection
// ---------------------------------------------------------------------------------------------

test.describe("test a connection", () => {
  /** DoD-4 (US-013.AC-2): testing an unreachable connection reports Unreachable and keeps the row (offline). */
  test("DoD-4 testing an unreachable connection reports Unreachable and keeps the server", async ({
    page,
    adminApi,
    servers,
  }) => {
    const server = await servers.register("llamaswap", UNREACHABLE_BASE_URL, "srv-down");
    await openLlmServersPageAsAdmin(page);

    await testConnectionViaUi(page, server.name);

    const row = await readServerRow(page, server.name);
    expect(row).not.toBeNull();
    expect(row?.lastTest).toBe("Unreachable");
    const listed = (await listServersViaApi(adminApi)).find((s) => s.id === server.id);
    expect(listed).toBeDefined();
    expect(listed?.lastTest?.ok).toBe(false);
  });

  /** DoD-3 (US-013.AC-1): testing a live-server connection reports Reachable (live). */
  test("DoD-3 testing a connection to the live server reports Reachable", async ({ page, adminApi, servers }) => {
    test.setTimeout(180_000);
    await requireLiveServer();
    const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-live");
    await openLlmServersPageAsAdmin(page);

    await testConnectionViaUi(page, server.name);

    expect((await readServerRow(page, server.name))?.lastTest).toBe("Reachable");
    expect(serverById(await listServersViaApi(adminApi), server.id).lastTest?.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Enable and disable models (live)
// ---------------------------------------------------------------------------------------------

test.describe("enable and disable models (live)", () => {
  test.describe.configure({ timeout: 180_000 });

  /** DoD-5 (US-014.AC-1): enabling a model makes it selectable for a roleplayer and their character. */
  test("DoD-5 enabling a model makes it selectable for a roleplayer's character", async ({
    page,
    browser,
    playwright,
    adminApi,
    servers,
  }) => {
    const model = await requireListedChatModel();
    const username = uniqueUsername("llm-rp-on");
    await createUserViaApi(adminApi, { username, password: PASSWORD, role: "roleplayer" });
    const rp = await newApiSession(playwright.request, username, PASSWORD);
    const ctx = await newSignedInContext(browser, username, PASSWORD);
    try {
      const characterId = await createCharacterViaApi(rp, `Char ${uniqueUsername("llm-on")}`);
      const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-enable");
      const label = modelOptionLabel(model, server.name);
      const rpPage = await ctx.newPage();

      // Before: nothing on this server is selectable.
      expect((await selectableModelsViaApi(rp)).filter((m) => m.serverName === server.name)).toEqual([]);
      const before = await readCharacterModelOptions(rpPage, characterId);
      expect(before.filter((o) => o.endsWith(`(${server.name})`))).toEqual([]);

      await openLlmServersPageAsAdmin(page);
      await selectModelsViaUi(page, server.name, [model]);

      expect((await readServerRow(page, server.name))?.enabledModels).toBe("1");
      expect(await selectableModelsViaApi(rp)).toContainEqual({ serverName: server.name, modelName: model });
      expect(await readCharacterModelOptions(rpPage, characterId)).toContain(label);
    } finally {
      await ctx.close();
      await rp.dispose();
    }
  });

  /** DoD-6 (US-014.AC-2): disabling an enabled model stops it being selectable for the roleplayer. */
  test("DoD-6 disabling a model stops it being selectable for a roleplayer's character", async ({
    page,
    browser,
    playwright,
    adminApi,
    servers,
  }) => {
    const model = await requireListedChatModel();
    const username = uniqueUsername("llm-rp-off");
    await createUserViaApi(adminApi, { username, password: PASSWORD, role: "roleplayer" });
    const rp = await newApiSession(playwright.request, username, PASSWORD);
    const ctx = await newSignedInContext(browser, username, PASSWORD);
    try {
      const characterId = await createCharacterViaApi(rp, `Char ${uniqueUsername("llm-off")}`);
      const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-disable");
      await setEnabledModelsViaApi(adminApi, server.id, [model]);
      const label = modelOptionLabel(model, server.name);
      const rpPage = await ctx.newPage();

      // Before: the roleplayer sees the enabled model (as in DoD-5).
      expect(await selectableModelsViaApi(rp)).toContainEqual({ serverName: server.name, modelName: model });
      expect(await readCharacterModelOptions(rpPage, characterId)).toContain(label);

      await openLlmServersPageAsAdmin(page);
      await selectModelsViaUi(page, server.name, []);

      expect((await readServerRow(page, server.name))?.enabledModels).toBe("0");
      expect(await selectableModelsViaApi(rp)).not.toContainEqual({ serverName: server.name, modelName: model });
      expect(await readCharacterModelOptions(rpPage, characterId)).not.toContain(label);
    } finally {
      await ctx.close();
      await rp.dispose();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Designate and clear the embedding model (live)
// ---------------------------------------------------------------------------------------------

test.describe("designate and clear the embedding model (live)", () => {
  test.describe.configure({ timeout: 180_000 });

  /** DoD-7 (US-015.AC-1): designating the embedding model records it with a positive dimension, alone. */
  test("DoD-7 designating the embedding model records its dimension and it is the only designation", async ({
    page,
    adminApi,
    servers,
  }) => {
    const embed = await requireLoadedEmbeddingModel();
    // Precondition "no designation anywhere" (DEC-F018-7).
    await clearAnyEmbeddingViaApi(adminApi);
    const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-embed");
    await openLlmServersPageAsAdmin(page);

    expect(await setEmbeddingViaUi(page, server.name, embed)).toEqual({ outcome: "applied" });

    const cell = (await readServerRow(page, server.name))?.embeddingModel ?? "";
    expect(cell).toContain(embed);
    const match = /(\d+) dimensions/.exec(cell);
    expect(match).not.toBeNull();
    const n = Number(match?.[1]);
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThan(0);

    const all = await listServersViaApi(adminApi);
    expect(serverById(all, server.id)).toMatchObject({ embeddingModelName: embed, embeddingDim: n });
    expect(all.filter((s) => s.id !== server.id && s.embeddingModelName !== null)).toEqual([]);
  });

  /** DoD-8 (US-015.AC-2): Clear Embedding removes the designation; the row stops offering it. */
  test("DoD-8 clearing the embedding model leaves no designation anywhere", async ({ page, adminApi, servers }) => {
    const embed = await requireLoadedEmbeddingModel();
    const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-clear");
    await designateEmbeddingViaApi(adminApi, server.id, embed);
    await openLlmServersPageAsAdmin(page);

    expect(await serverActionLabels(page, server.name)).toContain("Clear Embedding");

    await clearEmbeddingViaUi(page, server.name);

    expect((await readServerRow(page, server.name))?.embeddingModel).toBe("—");
    expect(await serverActionLabels(page, server.name)).not.toContain("Clear Embedding");
    expect((await listServersViaApi(adminApi)).filter((s) => s.embeddingModelName !== null)).toEqual([]);
  });

  /** DoD-9 (US-015.AC-3): designating a model that cannot embed is refused and the modal stays open. */
  test("DoD-9 designating a non-embedding model is refused and the modal stays open", async ({
    page,
    adminApi,
    servers,
  }) => {
    const embed = await requireLoadedEmbeddingModel();
    const chat = await requireLoadedChatModel();
    const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-refuse");
    await designateEmbeddingViaApi(adminApi, server.id, embed);
    await openLlmServersPageAsAdmin(page);

    expect(await setEmbeddingViaUi(page, server.name, chat)).toEqual({
      outcome: "refused",
      alertTitle: REFUSED_TITLE,
    });
    await expect(page.getByRole("dialog", { name: `Set embedding model — ${server.name}` })).toBeVisible();

    await cancelLlmServersModal(page);
  });

  /** DoD-10 (US-015.AC-4): after a refused designation and Cancel, the previous designation stands unchanged. */
  test("DoD-10 a refused designation leaves the previous embedding model and dimension in place", async ({
    page,
    adminApi,
    servers,
  }) => {
    const embed = await requireLoadedEmbeddingModel();
    const chat = await requireLoadedChatModel();
    const server = await servers.register("llamaswap", LIVE_LLM_BASE_URL, "srv-keep");
    const designated = await designateEmbeddingViaApi(adminApi, server.id, embed);
    const d = designated.embeddingDim;
    expect(d).not.toBeNull();
    await openLlmServersPageAsAdmin(page);

    const outcome = await setEmbeddingViaUi(page, server.name, chat);
    expect(outcome.outcome).toBe("refused");
    await cancelLlmServersModal(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const cell = (await readServerRow(page, server.name))?.embeddingModel ?? "";
    expect(cell).toContain(embed);
    expect(cell).toContain(`${d} dimensions`);

    const all = await listServersViaApi(adminApi);
    expect(serverById(all, server.id)).toMatchObject({ embeddingModelName: embed, embeddingDim: d });
    expect(all.filter((s) => s.embeddingModelName === chat)).toEqual([]);
  });
});
