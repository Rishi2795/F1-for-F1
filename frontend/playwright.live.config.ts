import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** `npm run e2e:live`: a quick pass over every page with the data in backend/data/published as it is now. */
export default defineConfig({ ...base, testDir: "./e2e-live" });
