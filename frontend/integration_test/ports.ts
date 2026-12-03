// The browser suite's own port pair — hardcoded literals like the dev pair (8184 / 8193),
// deliberately different so the suite can run while the dev servers are up and can never
// talk to the dev backend (which serves the main DB).
/** uvicorn for the browser suite, on the test DB. */
export const TEST_API_PORT = 8284;
/** Vite dev server for the browser suite; proxies `/api` to `TEST_API_PORT`. */
export const TEST_UI_PORT = 8293;
