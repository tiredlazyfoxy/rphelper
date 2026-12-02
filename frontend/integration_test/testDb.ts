// The browser suite's test database — the ONLY database these tests may touch.
// Never the main one (`backend/data/rphelper.sqlite`, or the prod `/data` volume).
// `playwright.config.ts` points the backend it boots here; specs may import these to assert on it.
import path from "node:path";

/** `frontend/integration_test/` — the suite's root. */
export const testRoot = import.meta.dirname;
/** The test DB's directory; wiped at the start of every run. */
export const testDbDir = path.join(testRoot, ".test_db");
/** The test DB's file name; deliberately not the main DB's `rphelper.sqlite`. */
export const testDbFilename: string = "test.sqlite";
/** Absolute path of the test DB file. */
export const testDbPath = path.join(testDbDir, testDbFilename);

/** Throws unless the test DB lives inside `integration_test/` under a non-main file name. */
export function assertTestDb(): void {
  const rel = path.relative(testRoot, testDbDir);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel) || testDbFilename === "rphelper.sqlite") {
    throw new Error(`browser tests must use the test DB inside ${testRoot}, got ${testDbPath}`);
  }
}
