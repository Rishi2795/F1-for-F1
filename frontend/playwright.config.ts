import { defineConfig } from "@playwright/test";

/** Port for the test API. Set E2E_API_PORT when something else (an older dev server) already holds 8000. */
const API_PORT = process.env.E2E_API_PORT ?? "8000";
/** Port for the test site. Set E2E_WEB_PORT to run two halves of the suite side by side (each from its own copy). */
const WEB_PORT = process.env.E2E_WEB_PORT ?? "4173";
process.env.E2E_API = `http://localhost:${API_PORT}/api`; // for tests that read the API directly
const LIVE = process.env.E2E_DATA === "published";
const SITE = `http://127.0.0.1:${WEB_PORT}`;

/** Browser tests run against the production build (vite preview) talking to the real API
 *  serving published data: a fixed snapshot (e2e/snapshot.mjs), or the current files with E2E_DATA=published. Needs Python deps from backend/requirements.txt. */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  workers: 2, // one API process serves every worker: more parallelism makes pages time out, not tests faster
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: SITE, viewport: { width: 1280, height: 800 } },
  webServer: [
    {
      command: `${LIVE ? "" : "node ../frontend/e2e/snapshot.mjs && "}python -m uvicorn app.main:app --port ${API_PORT}`,
      cwd: "../backend",
      url: `http://localhost:${API_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      env: { RATE_LIMIT_PER_MINUTE: "0", ALLOWED_ORIGINS: SITE, DATA_DIR: LIVE ? "data/published" : "../frontend/.e2e-data/306f1efb1c43" },
    },
    {
      command: `npm run build && npx vite preview --port ${WEB_PORT} --strictPort --host 127.0.0.1`,
      url: SITE,
      // Always build and serve fresh. Reusing a leftover server silently tests a stale build.
      reuseExistingServer: false,
      env: { VITE_API_URL: `http://localhost:${API_PORT}/api`, PREVIEW_API: `http://localhost:${API_PORT}` },
      timeout: 120_000,
    },
  ],
});
