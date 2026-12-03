// Admin Database page: the drift report, per-row remediation (Create / Sync) and the vector-index
// rebuild (fast feature 019, DoD-1 .. DoD-13; US-017.AC-1, US-018.AC-1 .. AC-7, US-019.AC-1).
// Written from the acceptance criteria and DEC-F019-1 .. -7 against the frozen helper signatures in
// `adminDatabase.ts`, `testDbTamper.ts`, `fixtures.ts` and `liveLlm.ts` (DEC-F017-1).
//
// States the app cannot reach through its own API (a missing or drifted table) are made by the
// tamper module on the test DB only (DEC-F019-2), with the scenarios of DEC-F019-3: `translations`
// dropped for "missing"; `models` drifted by an undeclared column (lossy), an undeclared index
// (not lossy) or an un-castable re-type (a Sync that fails). The page is opened after the tamper,
// because the report loads once on open. "Kept" / "unchanged" is read from the DB file, comparing a
// before and an after read (DEC-F019-5).
//
// Restore (DEC-F019-4): every tampering test, pass or fail, in a `finally` undoes any un-castable
// value it wrote, then Syncs the schema back through the app (`restoreSchemaViaApi`), then deletes
// its own servers (DEC-F018-7). The spec assumes no earlier spec ran and no state from one.
//
// Only the DoD-12 rebuild test touches the live server; it gates on `requireLoadedEmbeddingModel`
// (DEC-F019-6, DEC-F018-5) and skips when that says so. Every other test is offline and never skips.
// The tampering tests come before the rebuild tests in this file.
import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";
import {
  adminApiSession,
  clearAnyEmbeddingViaApi,
  deleteServerViaApi,
  designateEmbeddingViaApi,
  ensureAdmin,
  registerServerViaApi,
  restoreSchemaViaApi,
  setEnabledModelsViaApi,
  uniqueUsername,
} from "./fixtures.ts";
import { LIVE_LLM_BASE_URL, UNREACHABLE_BASE_URL, requireLoadedEmbeddingModel } from "./liveLlm.ts";
import {
  addTestDbColumn,
  addTestDbIndex,
  dropTestDbTable,
  readTestDbColumns,
  readTestDbIndexes,
  readTestDbRows,
  readTestDbTableNames,
  retypeTestDbColumn,
  updateTestDbRows,
} from "./testDbTamper.ts";
import {
  createTableViaUi,
  driftRowActionLabels,
  openDatabasePage,
  openDatabasePageAsAdmin,
  readDriftRow,
  readDriftRows,
  readRebuildControl,
  rebuildIndexViaUi,
  syncTableViaUi,
  type DriftRow,
} from "./adminDatabase.ts";

/** The ten registry tables the drift report lists (DoD-1). */
const REGISTRY_TABLES = [
  "users",
  "auth_sessions",
  "llm_servers",
  "models",
  "characters",
  "setups",
  "sessions",
  "messages",
  "memos",
  "translations",
];

/** The undeclared nullable TEXT column added to `models` for the lossy-drift scenarios (DEC-F019-3). */
const EXTRA_COLUMN = "rp_undeclared_note";

/** The undeclared explicit index added to `models` for the non-lossy drift (DEC-F019-3), and its column. */
const EXTRA_INDEX = "ix_rp_undeclared_created_at";
const EXTRA_INDEX_COLUMN = "created_at";

/** The badge DOM texts of the three report statuses (DEC-F019-7). */
const IN_SYNC = "In sync";
const DRIFTED = "Drifted";
const MISSING = "Missing";

/** The completion line and the no-designation alert of the rebuild (DoD-12, DoD-13). */
const REBUILD_COMPLETE = "Index rebuild complete.";
const NO_DESIGNATION = "No embedding model is designated.";

/** `adminApi`: an admin API session for preconditions and the restore, disposed after the test. */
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

// The page and the admin API need a configured instance with `ADMIN`; make it so here so the spec
// passes alone on a fresh test DB (integration_test/AGENTS.md § Conventions).
test.beforeAll(async ({ request }) => {
  await ensureAdmin(request);
});

/**
 * The DEC-F019-4 restore, in its order: undo an un-castable value (when given), then Sync every
 * table back through the app, then delete the test's own servers. Each step runs even if the one
 * before it threw, so a failed restore never leaves a server behind; the first failure propagates.
 */
async function restore(admin: APIRequestContext, serverIds: readonly string[], undo?: () => void): Promise<void> {
  try {
    undo?.();
  } finally {
    try {
      await restoreSchemaViaApi(admin);
    } finally {
      for (const id of serverIds) await deleteServerViaApi(admin, id);
    }
  }
}

/**
 * Registers an offline server (`UNREACHABLE_BASE_URL`) with one uniquely named enabled model, so
 * `models` holds an app-made row (DEC-F019-3); no LLM call. The server id is pushed to `serverIds`
 * as soon as it exists, for the restore to delete. Returns the model name.
 */
async function seedModelRow(admin: APIRequestContext, serverIds: string[]): Promise<string> {
  const server = await registerServerViaApi(admin, {
    name: uniqueUsername("db-srv"),
    kind: "llamaswap",
    baseUrl: UNREACHABLE_BASE_URL,
  });
  serverIds.push(server.id);
  const model = uniqueUsername("db-model");
  await setEnabledModelsViaApi(admin, server.id, [model]);
  return model;
}

/** The "; "-joined part of a Columns / Indexes cell that starts with `label` (e.g. "Extra:"), or null. */
function cellPart(cell: string, label: "Missing:" | "Extra:" | "Changed:"): string | null {
  return (
    cell
      .split(";")
      .map((p) => p.trim())
      .find((p) => p.startsWith(label)) ?? null
  );
}

/** The comma-separated names after `label` in a Columns cell (empty when the part is absent). */
function cellNames(cell: string, label: "Missing:" | "Extra:" | "Changed:"): string[] {
  const part = cellPart(cell, label);
  if (part === null) return [];
  return part
    .slice(label.length)
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
}

/** The observed row for `table` (throws if the page has none, so callers read a definite row). */
async function definiteRow(page: Page, table: string): Promise<DriftRow> {
  const row = await readDriftRow(page, table);
  if (row === null) throw new Error(`the drift report has no row for ${table}`);
  return row;
}

/** Each row narrowed to the given columns; a column absent from a row reads as a sentinel, not null. */
function projectRows(
  rows: Array<Record<string, string | null>>,
  columns: readonly string[],
): Array<Record<string, string | null>> {
  return rows.map((r) =>
    Object.fromEntries(columns.map((c): [string, string | null] => [c, c in r ? r[c] : "<absent column>"])),
  );
}

// ---------------------------------------------------------------------------------------------
// The drift report
// ---------------------------------------------------------------------------------------------

test.describe("the drift report", () => {
  /** DoD-1 + DoD-2 (US-017.AC-1): the report lists the ten tables with missing / drifted / in-sync states and cells. */
  test("DoD-1 DoD-2 the report lists every registry table with its state, the extra column and in-sync dashes", async ({
    page,
    adminApi,
  }) => {
    try {
      dropTestDbTable("translations");
      addTestDbColumn("models", EXTRA_COLUMN, "TEXT");
      await openDatabasePageAsAdmin(page);

      const rows = await readDriftRows(page);
      const byTable = new Map(rows.map((r) => [r.table, r]));

      // DoD-1: a row for each of the ten registry tables (presence, not order — DEC-F019-7).
      expect(rows.map((r) => r.table)).toEqual(expect.arrayContaining(REGISTRY_TABLES));
      expect(byTable.get("translations")?.status).toBe(MISSING);
      expect(byTable.get("models")?.status).toBe(DRIFTED);
      expect(byTable.get("users")?.status).toBe(IN_SYNC);
      expect(byTable.get("characters")?.status).toBe(IN_SYNC);

      // DoD-2: the models row names the undeclared column under "Extra:".
      expect(cellNames(byTable.get("models")?.columns ?? "", "Extra:")).toContain(EXTRA_COLUMN);
      // DoD-2: every in-sync row reads "—" in both cells.
      const inSync = rows.filter((r) => r.status === IN_SYNC);
      expect(inSync.length).toBeGreaterThanOrEqual(2);
      for (const r of inSync) {
        expect({ table: r.table, columns: r.columns, indexes: r.indexes }).toEqual({
          table: r.table,
          columns: "—",
          indexes: "—",
        });
      }
    } finally {
      await restore(adminApi, []);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Remediation
// ---------------------------------------------------------------------------------------------

test.describe("remediation", () => {
  /** DoD-3: the missing row offers exactly Create, the drifted row exactly Sync, an in-sync row nothing. */
  test("DoD-3 row actions follow the state: Create on missing, Sync on drifted, none when in sync", async ({
    page,
    adminApi,
  }) => {
    try {
      dropTestDbTable("translations");
      addTestDbColumn("models", EXTRA_COLUMN, "TEXT");
      await openDatabasePageAsAdmin(page);

      expect(await driftRowActionLabels(page, "translations")).toEqual(["Create"]);
      expect(await driftRowActionLabels(page, "models")).toEqual(["Sync"]);
      expect(await driftRowActionLabels(page, "users")).toBeNull();
    } finally {
      await restore(adminApi, []);
    }
  });

  /** DoD-4 + DoD-5 (US-018.AC-1, AC-2): Create re-creates a dropped table as declared; the row reads in sync, also after reload. */
  test("DoD-4 DoD-5 Create re-creates the dropped translations table and the row reads In sync after a reload", async ({
    page,
    adminApi,
  }) => {
    try {
      const before = readTestDbColumns("translations");
      expect(before.length).toBeGreaterThan(0);
      dropTestDbTable("translations");
      await openDatabasePageAsAdmin(page);

      // DoD-4: applied, with no confirm dialog.
      expect(await createTableViaUi(page, "translations")).toEqual({ outcome: "applied" });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // DoD-4: the table is back with the same columns (names, declared types, NOT NULL).
      expect(readTestDbColumns("translations")).toEqual(before);

      // DoD-5: the report shows it in sync with no action trigger…
      expect((await definiteRow(page, "translations")).status).toBe(IN_SYNC);
      expect(await driftRowActionLabels(page, "translations")).toBeNull();
      // …and still does on a fresh load of the page (the report re-reads on open).
      await openDatabasePage(page);
      expect((await definiteRow(page, "translations")).status).toBe(IN_SYNC);
      expect(await driftRowActionLabels(page, "translations")).toBeNull();
    } finally {
      await restore(adminApi, []);
    }
  });

  /** DoD-6 (US-018.AC-1, AC-2): an undeclared index is reported and removed by a Sync with no confirm. */
  test("DoD-6 Sync removes an undeclared index without a confirm and the row reads In sync after a reload", async ({
    page,
    adminApi,
  }) => {
    try {
      addTestDbIndex("models", EXTRA_INDEX, [EXTRA_INDEX_COLUMN]);
      expect(readTestDbIndexes("models")).toContain(EXTRA_INDEX);
      await openDatabasePageAsAdmin(page);

      const drifted = await definiteRow(page, "models");
      expect(drifted.status).toBe(DRIFTED);
      expect(cellPart(drifted.indexes, "Extra:") ?? "").toContain(EXTRA_INDEX_COLUMN);

      expect(await syncTableViaUi(page, "models", "confirm")).toEqual({ outcome: "applied", confirm: null });

      expect(readTestDbIndexes("models")).not.toContain(EXTRA_INDEX);
      expect((await definiteRow(page, "models")).status).toBe(IN_SYNC);
      await openDatabasePage(page);
      expect((await definiteRow(page, "models")).status).toBe(IN_SYNC);
    } finally {
      await restore(adminApi, []);
    }
  });

  /**
   * DoD-7 + DoD-8 (US-018.AC-3, AC-4): Sync on an undeclared column asks to confirm, naming it; Cancel
   * sends nothing — the column and every models row stay, and the row still reads Drifted.
   */
  test("DoD-7 DoD-8 a lossy Sync asks 'Sync models?' naming the column, and Cancel changes nothing", async ({
    page,
    adminApi,
  }) => {
    const serverIds: string[] = [];
    try {
      // A models row (made by the app, before the tamper) so "rows unchanged" is checked over real data.
      await seedModelRow(adminApi, serverIds);
      addTestDbColumn("models", EXTRA_COLUMN, "TEXT");
      const rowsBefore = readTestDbRows("models");
      expect(rowsBefore.length).toBeGreaterThan(0);
      await openDatabasePageAsAdmin(page);

      const outcome = await syncTableViaUi(page, "models", "cancel");

      // DoD-7: the confirm dialog's title and body.
      expect(outcome.confirm).not.toBeNull();
      expect(outcome.confirm?.title).toBe("Sync models?");
      expect(outcome.confirm?.body).toContain(EXTRA_COLUMN);
      // DoD-8: cancelled; the DB still has the column and the same rows; the page row is unchanged.
      expect(outcome.outcome).toBe("cancelled");
      expect(readTestDbColumns("models").map((c) => c.name)).toContain(EXTRA_COLUMN);
      expect(readTestDbRows("models")).toEqual(rowsBefore);
      const row = await definiteRow(page, "models");
      expect(row.status).toBe(DRIFTED);
      expect(cellNames(row.columns, "Extra:")).toContain(EXTRA_COLUMN);
    } finally {
      await restore(adminApi, serverIds);
    }
  });

  /** DoD-9 (US-018.AC-5, AC-2): a confirmed lossy Sync drops only the undeclared column; every declared value is kept. */
  test("DoD-9 a confirmed lossy Sync drops the undeclared column and keeps every declared value", async ({
    page,
    adminApi,
  }) => {
    const serverIds: string[] = [];
    try {
      const model = await seedModelRow(adminApi, serverIds);
      // The declared columns and the rows, read before the tamper (DEC-F019-5).
      const declared = readTestDbColumns("models").map((c) => c.name);
      const rowsBefore = readTestDbRows("models");
      expect(rowsBefore.some((r) => r.model_name === model)).toBe(true);
      addTestDbColumn("models", EXTRA_COLUMN, "TEXT");
      await openDatabasePageAsAdmin(page);

      const outcome = await syncTableViaUi(page, "models", "confirm");

      expect(outcome.outcome).toBe("applied");
      expect(readTestDbColumns("models").map((c) => c.name)).not.toContain(EXTRA_COLUMN);
      const rowsAfter = readTestDbRows("models");
      expect(rowsAfter).toHaveLength(rowsBefore.length);
      expect(projectRows(rowsAfter, declared)).toEqual(projectRows(rowsBefore, declared));
      expect((await definiteRow(page, "models")).status).toBe(IN_SYNC);
    } finally {
      await restore(adminApi, serverIds);
    }
  });

  /**
   * DoD-10 + DoD-11 (US-018.AC-6, AC-7): a Sync whose re-type cannot cast a value fails, leaves models
   * exactly as it was with no scratch table, and the page shows a failure alert with the row still Drifted.
   */
  test("DoD-10 DoD-11 a Sync that cannot cast a value fails, leaves models untouched and shows a failure alert", async ({
    page,
    adminApi,
  }) => {
    const serverIds: string[] = [];
    let model: string | null = null;
    try {
      model = await seedModelRow(adminApi, serverIds);
      retypeTestDbColumn("models", "embedding_dim", "TEXT");
      expect(updateTestDbRows("models", { embedding_dim: "not-a-number" }, { model_name: model })).toBe(1);
      const columnsBefore = readTestDbColumns("models");
      const indexesBefore = readTestDbIndexes("models");
      const rowsBefore = readTestDbRows("models");
      await openDatabasePageAsAdmin(page);

      const drifted = await definiteRow(page, "models");
      expect(drifted.status).toBe(DRIFTED);
      expect(cellPart(drifted.columns, "Changed:") ?? "").toContain("embedding_dim");

      const outcome = await syncTableViaUi(page, "models", "confirm");

      // DoD-10: failed, with no confirm shown (the drift is not lossy).
      expect(outcome.outcome).toBe("failed");
      expect(outcome.confirm).toBeNull();
      // DoD-10: models is identical to before the attempt; no scratch table is left.
      expect(readTestDbColumns("models")).toEqual(columnsBefore);
      expect(readTestDbIndexes("models")).toEqual(indexesBefore);
      expect(readTestDbRows("models")).toEqual(rowsBefore);
      expect(readTestDbTableNames().filter((t) => t.startsWith("_alembic_tmp_"))).toEqual([]);
      // DoD-11: a failure alert with text, and the row still reads Drifted.
      expect(outcome.outcome === "failed" ? outcome.alertText.trim() : "").not.toBe("");
      expect((await definiteRow(page, "models")).status).toBe(DRIFTED);
    } finally {
      const written = model;
      // Undo the un-castable value first, so the restoring Sync can cast the column back (DEC-F019-4).
      const undo =
        written === null
          ? undefined
          : (): void => {
              updateTestDbRows("models", { embedding_dim: null }, { model_name: written });
            };
      await restore(adminApi, serverIds, undo);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The rebuild
// ---------------------------------------------------------------------------------------------

test.describe("the rebuild", () => {
  /** DoD-12 (US-019.AC-1) — live: with the embedding model designated, Rebuild index completes. */
  test("DoD-12 rebuilding the index with a designated embedding model completes", async ({ page, adminApi }) => {
    test.setTimeout(180_000);
    // The page is opened first: it touches only the test stack, and reaching a 019 helper before the
    // live gate keeps this test red against the stubs off the LAN too (DEC-F017-4, DoD-20).
    await openDatabasePageAsAdmin(page);
    // The live gate comes before anything touches the live server (DEC-F019-6, DEC-F018-5).
    const embed = await requireLoadedEmbeddingModel();
    let serverId: string | null = null;
    try {
      const server = await registerServerViaApi(adminApi, {
        name: uniqueUsername("db-live"),
        kind: "llamaswap",
        baseUrl: LIVE_LLM_BASE_URL,
      });
      serverId = server.id;
      await designateEmbeddingViaApi(adminApi, server.id, embed);

      expect(await rebuildIndexViaUi(page)).toEqual({ outcome: "completed", completionText: REBUILD_COMPLETE });
      await expect(page.getByText(REBUILD_COMPLETE)).toBeVisible();
    } finally {
      if (serverId !== null) await deleteServerViaApi(adminApi, serverId);
    }
  });

  /** DoD-13: with no designation, Rebuild index is offered and enabled, and fails with the no-designation alert (offline). */
  test("DoD-13 with no embedding designation the rebuild is offered and fails with the no-designation alert", async ({
    page,
    adminApi,
  }) => {
    await clearAnyEmbeddingViaApi(adminApi);
    await openDatabasePageAsAdmin(page);

    expect(await readRebuildControl(page)).toEqual({ visible: true, enabled: true });
    expect(await rebuildIndexViaUi(page)).toEqual({ outcome: "failed", alertText: NO_DESIGNATION });
    await expect(page.getByText(REBUILD_COMPLETE)).toHaveCount(0);
  });
});
