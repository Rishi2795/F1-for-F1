/** Scores the simulator against real races and fits its hand-set values. Slow, so it only runs on request:
 *    npm run sim:backtest
 *  It writes src/lib/sim/validation.json, which the simulator's model card shows. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildReplay, scoreReplay, type Replay, type Score } from "../src/lib/sim/backtest";
import type { Tuning } from "../src/lib/sim/race";
import { slugify } from "../src/lib/slug";
import type { SimModel } from "../src/lib/sim/types";
import type { RaceDoc } from "../src/types/api";

const DATA = process.env.SIM_DATA ?? resolve(__dirname, "../../backend/data/published");
const json = <T>(path: string) => JSON.parse(readFileSync(resolve(DATA, path), "utf-8")) as T;
const TUNE = 2024;
const TEST = [2025, 2026];
const GRID = { formS: [0.3, 0.38, 0.5, 0.65], traffic: [1, 2, 3.5, 6], pass: [0, 1.8, 2.4, 3, 4, 5] };
/** The values the simulator used before it was ever tested against a race. */
const UNFITTED: Tuning = { formS: 0.38, traffic: 1, dnfP: 0.07, pass: 0 };

function replays(model: SimModel): Map<number, Replay[]> {
  const out = new Map<number, Replay[]>();
  const history: RaceDoc[] = [];
  for (const season of [TUNE - 1, TUNE, ...TEST]) {
    for (let round = 1; round <= 30; round++) {
      if (!existsSync(resolve(DATA, `seasons/${season}/race_${round}.json`))) continue;
      const race = json<RaceDoc>(`seasons/${season}/race_${round}.json`);
      const circuit = model.circuits.find((c) => c.slug === slugify(race.location));
      const replay = circuit && season >= TUNE ? buildReplay(model, circuit, race, history) : null;
      if (replay) out.set(season, [...(out.get(season) ?? []), replay]);
      history.push(race);
    }
  }
  return out;
}

const mean = (rows: Score[]) => {
  const avg = (k: keyof Score) => Number((rows.reduce((n, r) => n + r[k], 0) / rows.length).toFixed(3));
  return { races: rows.length, places: avg("places"), grid_places: avg("gridPlaces"), winner_picked: avg("winnerPicked"), pole_won: avg("poleWon"), winner_log_loss: avg("winnerLogLoss") };
};

describe.runIf(process.env.SIM_BACKTEST)("simulator against real races", () => {
  it("fits the hand-set values on one season and scores the later ones", { timeout: 3_600_000 }, () => {
    const model = json<SimModel>("simulator/model.json");
    const all = replays(model);
    const tune = all.get(TUNE) as Replay[];
    const test = TEST.flatMap((s) => all.get(s) ?? []);

    // the retirement chance is counted, not searched
    let out = 0;
    let starts = 0;
    for (let round = 1; round <= 30; round++) {
      if (!existsSync(resolve(DATA, `seasons/${TUNE}/race_${round}.json`))) continue;
      for (const d of json<RaceDoc>(`seasons/${TUNE}/race_${round}.json`).drivers) {
        starts += 1;
        if (!d.classified) out += 1;
      }
    }
    const dnfP = Number((out / starts).toFixed(3));

    let best: Tuning = { ...UNFITTED, dnfP };
    let bestLoss = Infinity;
        for (const formS of GRID.formS) {
      for (const traffic of GRID.traffic) for (const pass of GRID.pass) {
        const tuning = { formS, traffic, dnfP, pass };
        const m = mean(tune.map((r) => scoreReplay(model, r, 120, tuning)));
        // places and winner odds both matter; each is scaled to the size of its own differences
        const loss = m.places / 3 + m.winner_log_loss / 2;
        if (loss < bestLoss) [best, bestLoss] = [tuning, loss];
      }
    }
    const before = mean(test.map((r) => scoreReplay(model, r, 400, UNFITTED)));
    const after = mean(test.map((r) => scoreReplay(model, r, 400, best)));
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ best, tune_races: tune.length, before, after }));
    writeFileSync(
      resolve(__dirname, "../src/lib/sim/validation.json"),
      JSON.stringify({ tune_season: TUNE, test_seasons: TEST, tune_races: tune.length, fitted: best, before, after }, null, 2) + "\n",
    );
    expect(test.length).toBeGreaterThan(10);
  });
});
