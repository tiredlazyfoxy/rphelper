// Vite config for the browser suite: the project's `vite.config.ts` with only the ports
// swapped for the test pair, so `/api` is proxied to the test backend (test DB), never to
// the dev one on 8184. Started by `playwright.config.ts`; not used by `npm run dev/build`.
import { defineConfig, mergeConfig } from "vite";
import baseConfig from "../vite.config.ts";
import { TEST_API_PORT, TEST_UI_PORT } from "./ports.ts";

const base = { ...baseConfig };
delete base.test; // Vitest-only block; Vite's own config type does not know it.

export default mergeConfig(
  base,
  defineConfig({
    server: {
      port: TEST_UI_PORT,
      strictPort: true,
      proxy: {
        "/api": { target: `http://localhost:${TEST_API_PORT}` },
      },
    },
  }),
);
