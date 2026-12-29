import { Race, type CarSpec, type Tuning } from "./race";
import { drawEvents, fitPlan } from "./plan";
import { rng } from "./rng";
import { DRY, type Compound, type PlanStint, type SimCircuit, type SimModel } from "./types";
import type { RaceDoc } from "../../types/api";

/** Replays a real dry race in the simulator, with the real grid and the real tyre strategies, and scores the result.
 *  Car pace comes only from earlier races, so the replay never sees how the race it is judging went. */

export const PACE_WINDOW = 6;
const MAX_PACE_GAP = 4;

type Driver = RaceDoc["drivers"][number];

/** Seconds a lap off the best for each entrant of `race`, from the races before it: the team's recent pace plus the
 *  driver's own recent offset from that team. Null when the history is too thin to say. */
export function paceFromHistory(race: RaceDoc, history: RaceDoc[]): Map<string, number> | null {
  const recent = history.slice(-PACE_WINDOW);
  if (recent.length < 3) return null;
  const team = new Map<string, number[]>();
  const own = new Map<string, number[]>();
  for (const doc of recent) {
    const byTeam = new Map<string, number[]>();
    for (const d of doc.drivers) {
      if (d.pace_gap_s === null || d.pace_gap_s === undefined) continue;
      byTeam.set(d.team, [...(byTeam.get(d.team) ?? []), Math.min(d.pace_gap_s, MAX_PACE_GAP)]);
    }
    for (const [name, gaps] of byTeam) {
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      team.set(name, [...(team.get(name) ?? []), mean]);
    }
    for (const d of doc.drivers) {
      const gaps = byTeam.get(d.team);
      if (d.pace_gap_s === null || d.pace_gap_s === undefined || !gaps) continue;
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      own.set(d.driver_code, [...(own.get(d.driver_code) ?? []), Math.min(d.pace_gap_s, MAX_PACE_GAP) - mean]);
    }
  }
  const avg = (v: number[] | undefined, fallback: number) => (v?.length ? v.reduce((a, b) => a + b, 0) / v.length : fallback);
  const field = avg([...team.values()].map((v) => avg(v, 0)), 0);
  return new Map(race.drivers.map((d) => [d.driver_code, avg(team.get(d.team), field) + avg(own.get(d.driver_code), 0)]));
}

/** The strategy a driver really ran, stretched to full distance if they retired. Null if it used wet-weather tyres. */
export function realPlan(d: Driver, total: number): PlanStint[] | null {
  const stints = d.stints ?? [];
  if (!stints.length || stints.some((s) => !(DRY as string[]).includes(s.compound ?? ""))) return null;
  return fitPlan(stints.map((s) => ({ compound: s.compound as Compound, laps: s.laps, startAge: s.tyre_age_start ?? 0 })), total);
}

export type Replay = { circuit: SimCircuit; total: number; cars: CarSpec[]; finish: Map<string, number> };

export function buildReplay(model: SimModel, circuit: SimCircuit, race: RaceDoc, history: RaceDoc[]): Replay | null {
  const total = race.derived.total_laps;
  const pace = paceFromHistory(race, history);
  if (!total || !pace || race.weather?.rainfall) return null;
  const cars: CarSpec[] = [];
  const spare = suggestFallback(total);
  let known = 0;
  for (const d of race.drivers) {
    const plan = realPlan(d, total);
    if (!plan && (d.stints ?? []).some((s) => s.compound === "INTERMEDIATE" || s.compound === "WET")) return null;
    if (plan) known += 1;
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
  if (known < race.drivers.length * 0.8) return null;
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
