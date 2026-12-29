import { describe, expect, it } from "vitest";
import { buildReplay, paceFromHistory, realPlan, scoreReplay } from "./backtest";
import { K, MODEL } from "./fixture";
import type { RaceDoc } from "../../types/api";

const stints = (laps: number) => [
  { number: 1, compound: "MEDIUM", laps: 20, tyre_age_start: 0 },
  { number: 2, compound: "HARD", laps, tyre_age_start: 0 },
];
const doc = (rainfall = false) =>
  ({
    derived: { total_laps: 50 },
    weather: { rainfall },
    drivers: Array.from({ length: 12 }, (_, i) => ({
      driver_code: `D${i}`, driver_name: `D${i}`, team: `T${i >> 1}`, team_color: null, finish: i + 1, classified: true,
      grid: i + 1, pace_gap_s: i * 0.2, stints: stints(30),
    })),
  }) as unknown as RaceDoc;

describe("replaying real races", () => {
  it("takes pace only from the races before", () => {
    expect(paceFromHistory(doc(), [doc(), doc()])).toBeNull();
    const pace = paceFromHistory(doc(), [doc(), doc(), doc()]) as Map<string, number>;
    expect(pace.get("D0")).toBeLessThan(pace.get("D11") as number);
  });

  it("stretches the strategy of a car that retired to full distance", () => {
    const retired = { ...doc().drivers[0], stints: stints(5) } as unknown as RaceDoc["drivers"][number];
    expect((realPlan(retired, 50) as { laps: number }[]).reduce((n, s) => n + s.laps, 0)).toBe(50);
  });

  it("skips wet races and scores dry ones", () => {
    const history = [doc(), doc(), doc()];
    expect(buildReplay(MODEL, K, doc(true), history)).toBeNull();
    const replay = buildReplay(MODEL, K, doc(), history);
    expect(replay).not.toBeNull();
    const score = scoreReplay(MODEL, replay!, 40);
    expect(score.gridPlaces).toBe(0);
    expect(score.places).toBeLessThan(2);
  });
});
