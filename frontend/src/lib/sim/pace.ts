import type { RaceDoc } from "../../types/api";

/** How fast each car is, in seconds a lap against the average car. The recipe and its numbers were chosen by replaying the 2024 races
 *  and checked on later ones (`npm run sim:backtest`). The pipeline does the same for today's cars (pipeline/f1data/simpace.py). */
const HALF_LIFE = 3;
const MEMORY = 24;
const QUALI_SHARE = 0.4;
const SPREAD = 1.2;
const TEAM_WEIGHT = 1.5;
const MAX_GAP = 4;
/** How much of a car's pace comes from this weekend's qualifying once it is known; the rest is recent form. */
export const WEEKEND_SHARE = 0.5;
const MAX_QUALI_GAP = 3.5;

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);

/** Pace from the races before this one. Null when there is too little history to say. */
export function historyPace(race: RaceDoc, history: RaceDoc[], baseLap: number): Map<string, number> | null {
  const recent = history.slice(-MEMORY).reverse();
  if (recent.length < 3) return null;
  const gaps = (field: "pace_gap_s" | "quali_gap_pct") => {
    const add = (m: Map<string, [number, number]>, key: string, w: number, v: number) => {
      const [sum, weight] = m.get(key) ?? [0, 0];
      m.set(key, [sum + w * v, weight + w]);
    };
    const own = new Map<string, [number, number]>();
    const team = new Map<string, [number, number]>();
    recent.forEach((doc, age) => {
      const known = doc.drivers.flatMap((d) => (d[field] == null ? [] : [{ d, v: Math.min(d[field] as number, MAX_GAP) }]));
      const mid = mean(known.map((k) => k.v));
      const w = 0.5 ** (age / HALF_LIFE);
      for (const { d, v } of known) {
        add(own, d.driver_code, w, v - mid);
        if (doc.season === race.season) add(team, d.team, w, v - mid);
      }
    });
    return (code: string, name: string) => {
      const [sum, weight] = own.get(code) ?? [0, 0];
      const t = team.get(name);
      return (sum + TEAM_WEIGHT * (t ? t[0] / t[1] : 0.5)) / (weight + TEAM_WEIGHT);
    };
  };
  const pace = gaps("pace_gap_s");
  const quali = gaps("quali_gap_pct");
  return new Map(race.drivers.map((d) => [d.driver_code, SPREAD * ((1 - QUALI_SHARE) * pace(d.driver_code, d.team) + QUALI_SHARE * quali(d.driver_code, d.team) * (baseLap / 100))]));
}

/** Recent pace corrected by what qualifying just showed. A driver without a time keeps their recent pace. */
export function weekendPace(base: Map<string, number>, qualiGaps: Map<string, number>, baseLap: number): Map<string, number> {
  const capped = [...qualiGaps].map(([code, gap]) => [code, Math.min(gap, MAX_QUALI_GAP)] as const);
  if (capped.length < 5) return base;
  const mid = mean(capped.map(([, gap]) => gap));
  const now = new Map(capped.map(([code, gap]) => [code, SPREAD * (gap - mid) * (baseLap / 100)]));
  return new Map([...base].map(([code, pace]) => [code, now.has(code) ? (1 - WEEKEND_SHARE) * pace + WEEKEND_SHARE * (now.get(code) as number) : pace]));
}
