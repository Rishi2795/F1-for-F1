import { describe, expect, it } from "vitest";
import { K, MODEL } from "./fixture";
import { insights, likelyRange, shiftFirstStop } from "./insights";
import { monteCarlo, type Scenario, type Summary } from "./montecarlo";
import { suggestPlans } from "./plan";

const summary = (over: Partial<Summary>) => ({ meanStart: 8, meanPosition: 6, meanHeld: 0, finish: [0, 0, 0, 0, 0.5, 0.5], whenFinished: [0, 0, 0, 0, 0.5, 0.5], ...over }) as Summary;

describe("simulator insights", () => {
  it("moves the first stop without changing the race distance", () => {
    const plan = suggestPlans(MODEL, K, K.laps, 35, 1)[0].plan;
    const later = shiftFirstStop(plan, 3)!;
    expect(later.reduce((n, s) => n + s.laps, 0)).toBe(K.laps);
    expect(shiftFirstStop(plan, -100)).toBeNull();
  });

  it("finds the range eight runs in ten fall into", () => {
    expect(likelyRange([0.05, 0.05, 0.4, 0.4, 0.05, 0.05])).toEqual([2, 4]);
  });

  it("only reports differences larger than luck", () => {
    const quiet = insights(summary({}), K, { base: summary({}), tests: [{ by: 3, lap: 20, summary: summary({ meanPosition: 5.9 }) }] }, null);
    expect(quiet[1]).toContain("does not gain anything measurable");
    const loud = insights(summary({}), K, { base: summary({}), tests: [{ by: -3, lap: 14, summary: summary({ meanPosition: 4.5 }) }] }, null);
    expect(loud[1]).toContain("3 laps earlier, on lap 14, finishes 1.5 places higher");
  });

  it("records the start and time stuck in traffic from real runs", () => {
    const plan = suggestPlans(MODEL, K, K.laps, 35, 1)[0].plan;
    const s: Scenario = { model: MODEL, circuit: K, total: K.laps, trackTemp: 35, player: { code: "A", trim: 0, slot: 6, plan }, weather: { kind: "dry" }, events: { sc: [], vsc: [] }, scProb: 0 };
    const out = monteCarlo(s, 30);
    expect(out.meanStart).toBe(6);
    expect(out.meanHeld).toBeGreaterThan(0); // the quickest driver starting last has to get past slower cars
  });
});
