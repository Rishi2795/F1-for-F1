import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const PORT = process.env.E2E_WEB_PORT ?? "4173";
const SITE = `http://127.0.0.1:${PORT}`;

/** `npm run e2e:live`: every page of the site exactly as it is hosted, with the data in backend/data/published as it is now and no API. */
export default defineConfig({
  ...base,
  testDir: "./e2e-live",
  use: { ...base.use, baseURL: SITE },
  webServer: {
    command: `npm run build:site && npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: SITE,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
