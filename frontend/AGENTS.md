# frontend

<!-- agent-ready:start -->

The React 19 + TypeScript + Vite frontend, built as four entry documents (`app`, `admin`, `login`, `bootstrap`) that call the backend same-origin under `/api/...`. TypeScript only; commands (build, test, typecheck) are in the root `AGENTS.md`.

## Glossary

**Subfolders:**
- `integration_test/` — the Playwright browser integration suite, run against its own uvicorn + Vite stack on 8284 / 8293 and the test DB.
- `dev/` — dev-server-only helpers wired by `vite.config.ts`: entry routing that mirrors prod nginx, and the proxy / request logs.
- `src/` — the sources, one folder per entry plus `shared/` and the two stylesheets.
- `tests/` — the Vitest suite, mirroring `src/` plus cross-cutting guards.

**Files:**
- `.gitignore` — keeps `node_modules`, build output and test / Vite caches out of git.
- `package-lock.json` — the npm lockfile.
- `package.json` — the npm manifest: dependencies and the `build` / `test` / `typecheck` / `dev` scripts.
- `tsconfig.json` — TypeScript config for `src` and `tests`.
- `playwright.config.ts` — the Playwright config: boots uvicorn on 8284 (on the test DB `integration_test/.test_db/test.sqlite`, never the main one) and Vite on 8293 for the browser suite.
- `tsconfig.integration.json` — TypeScript config for `playwright.config.ts` and `integration_test/`.
- `tsconfig.node.json` — TypeScript config for the Node-side `vite.config.ts`.
- `vite.config.ts` — the multi-entry Vite build, the Vitest config and the dev server / `/api` proxy on port 8193.

See also: docs/architecture/frontend-structure.md

<!-- agent-ready:end -->
