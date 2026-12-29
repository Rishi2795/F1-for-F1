import { defineConfig } from "vitest/config";

/** Only for `npm run sim:backtest`: slow, and it rewrites src/lib/sim/validation.json. */
export default defineConfig({ test: { include: ["tests/sim-backtest.test.ts"], disableConsoleIntercept: true } });
