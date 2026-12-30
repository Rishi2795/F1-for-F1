import { Race, type CarSpec, type Tuning } from "./race";
import { drawEvents, fitPlan } from "./plan";
import { historyPace, weekendPace } from "./pace";
import { rng } from "./rng";
import { DRY, type Compound, type PlanStint, type SimCircuit, type SimModel } from "./types";
import type { RaceDoc } from "../../types/api";

/** Replays a real dry race in the simulator, with the real grid and the real tyre strategies, and scores the result.
 *  Car pace comes from earlier races and this weekend's qualifying, so the replay never sees how the race it is judging went. */

type Driver = RaceDoc["drivers"][number];

/** The strategy a driver really ran, stretched to full distance if they retired. Null if it used wet-weather tyres. */
export function realPlan(d: Driver, total: number): PlanStint[] | null {
  const stints = d.stints ?? [];
  if (!stints.length || stints.some((s) => !(DRY as string[]).includes(s.compound ?? ""))) return null;
  return fitPlan(stints.map((s) => ({ compound: s.compound as Compound, laps: s.laps, startAge: s.tyre_age_start ?? 0 })), total);
}

export type Replay = { circuit: SimCircuit; total: number; cars: CarSpec[]; finish: Map<string, number> };

/** `useQualifying` false replays the race as it looked before qualifying: recent form only (the starting grid is still the real one). */
export function buildReplay(model: SimModel, circuit: SimCircuit, race: RaceDoc, history: RaceDoc[], useQualifying = true): Replay | null {
  const total = race.derived.total_laps;
  const recent = historyPace(race, history, circuit.base_lap_s);
  const known = new Map(race.drivers.flatMap((d) => (d.quali_gap_pct == null ? [] : [[d.driver_code, d.quali_gap_pct] as const])));
  const pace = recent && useQualifying ? weekendPace(recent, known, circuit.base_lap_s) : recent;
  if (!total || !pace || race.weather?.rainfall) return null;
  const cars: CarSpec[] = [];
  const spare = suggestFallback(total);
  let ran = 0;
  for (const d of race.drivers) {
    const plan = realPlan(d, total);
    if (!plan && (d.stints ?? []).some((s) => s.compound === "INTERMEDIATE" || s.compound === "WET")) return null;
    if (plan) ran += 1;
    cars.push({
      code: d.driver_code,
      name: d.driver_name,
      team: d.team,
      color: d.team_color ?? null,
      car: pace.get(d.driver_code) ?? 0,
      grid: d.grid ?? race.drivers.length,
      plan: plan ?? spare, // retired before any lap, or a compound the sources do not have
    });
  }
  if (ran < race.drivers.length * 0.8) return null;
  const finish = new Map(race.drivers.filter((d) => d.classified && d.finish !== null).map((d) => [d.driver_code, d.finish as number]));
  return finish.size >= 10 ? { circuit, total, cars, finish } : null;
}

const suggestFallback = (total: number): PlanStint[] => fitPlan([{ compound: "MEDIUM", laps: Math.round(total / 2) }, { compound: "HARD", laps: 1 }], total);

export type Score = {
  /** mean absolute error of the predicted finishing place, over classified finishers */
  places: number;
  /** the same for "everyone finishes where they started" */
  gridPlaces: number;
  winnerPicked: number;
  poleWon: number;
  winnerLogLoss: number;
};

export function scoreReplay(model: SimModel, r: Replay, runs: number, tuning?: Partial<Tuning>): Score {
  const sum = new Map<string, number>(r.cars.map((c) => [c.code, 0]));
  const wins = new Map<string, number>(r.cars.map((c) => [c.code, 0]));
  for (let i = 0; i < runs; i++) {
    const events = drawEvents(rng(5000 + i), r.circuit, r.total);
    const race = new Race({
      model, circuit: r.circuit, total: r.total, cars: r.cars, weather: { kind: "dry" },
      trackTemp: r.circuit.track_temp_c, events, seed: 9000 + i * 7, tuning,
    });
    for (const car of race.runToEnd()) {
      sum.set(car.code, (sum.get(car.code) as number) + car.position);
      if (car.position === 1) wins.set(car.code, (wins.get(car.code) as number) + 1);
    }
  }
  // rank by average finish so the prediction and the result are both whole places
  const predicted = [...r.finish.keys()].sort((a, b) => (sum.get(a) as number) - (sum.get(b) as number));
  const real = [...r.finish.keys()].sort((a, b) => (r.finish.get(a) as number) - (r.finish.get(b) as number));
  const grid = new Map(r.cars.map((c) => [c.code, c.grid]));
  const byGrid = [...r.finish.keys()].sort((a, b) => (grid.get(a) as number) - (grid.get(b) as number));
  const error = (order: string[]) => order.reduce((n, code, i) => n + Math.abs(i - real.indexOf(code)), 0) / order.length;
  const winner = real[0];
  const favourite = [...wins.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return {
    places: error(predicted),
    gridPlaces: error(byGrid),
    winnerPicked: favourite === winner ? 1 : 0,
    poleWon: byGrid[0] === winner ? 1 : 0,
    winnerLogLoss: -Math.log(Math.max((wins.get(winner) as number) / runs, 0.5 / runs)),
  };
}
