// Playwright config for the browser integration suite under `integration_test/`.
// Boots a throwaway stack for the run on the suite's own ports (`integration_test/ports.ts`):
// uvicorn on 8284 against the TEST database (`integration_test/.test_db/test.sqlite`, wiped
// at the start of each run) and the Vite dev server on 8293 (`integration_test/vite.config.ts`),
// which proxies `/api` to it. The dev pair (8184 / 8193) is never touched, so the host dev
// servers may keep running.
//
// RULE: browser tests run against the test DB only, never the main one
// (`backend/data/rphelper.sqlite` or the prod `/data` volume). See integration_test/AGENTS.md.
// The guards below and `reuseExistingServer: false` enforce it — do not weaken them.
import { rmSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { TEST_API_PORT, TEST_UI_PORT } from "./integration_test/ports.ts";
import { assertTestDb, testDbDir, testDbFilename } from "./integration_test/testDb.ts";

const frontendDir = import.meta.dirname;
const backendDir = path.resolve(frontendDir, "../backend");

assertTestDb();

const python = process.platform === "win32" ? ".venv/Scripts/python" : ".venv/bin/python";

// Wipe once per run, in the main process only — workers re-load this config and must not.
if (process.env.TEST_WORKER_INDEX === undefined) {
  rmSync(testDbDir, { recursive: true, force: true });
}

export default defineConfig({
  testDir: "./integration_test",
  testMatch: "**/*.spec.ts",
  outputDir: "./integration_test/.results",
  fullyParallel: false,
  workers: 1, // one shared backend + SQLite file
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${TEST_UI_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      name: "api",
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port ${TEST_API_PORT}`,
      cwd: backendDir,
      url: `http://127.0.0.1:${TEST_API_PORT}/api/health`,
      // Never reuse: whatever already listens on 8284 was not started on the test DB by this
      // config. With `false`, Playwright refuses to start when the port is taken.
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        RPHELPER_DATA_DIR: testDbDir,
        RPHELPER_DB_FILENAME: testDbFilename,
        RPHELPER_LOG_FILE_PATH: path.join(testDbDir, "logs/rphelper.log"),
      },
    },
    {
      name: "ui",
      command: "npx vite --config integration_test/vite.config.ts",
      cwd: frontendDir,
      url: `http://localhost:${TEST_UI_PORT}/login/`,
      // Never reuse: a Vite this config did not start may proxy to the dev backend (main DB).
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
