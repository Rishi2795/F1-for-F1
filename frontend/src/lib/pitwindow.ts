import type { DriverRace, LapDoc } from "../types/api";

/** What a stop would have done on every lap a driver could have taken it, from the real gaps between the cars that day.
 *  The recipe was checked on real stops; the pipeline does the same sums and publishes the score (pipeline/f1data/pitwall.py). */
export type PitLoss = { seconds: number; undercut: number[] | null };
export type Neighbour = { code: string; gap: number };
export type StopOption = {
  lap: number;
  /** the place the car would have come out in */
  place: number;
  ahead: Neighbour | null;
  behind: Neighbour | null;
  /** the car ahead before the stop, and the chance of getting past it by stopping first */
  undercut: { code: string; chance: number } | null;
};
/** `neutral`: laps under or next to a safety car. The field bunches up and half of it stops at once, so where a car comes out cannot be
 *  told (checked on real stops: right one time in five), and those laps are left out of `options`. */
export type StopWindow = { stop: number; first: number; actual: number; realPlace: number | null; options: StopOption[]; neutral: number[] };

const FIRST_LAP_OF_STINT = 5; // nobody plans a shorter stint
const COVER_LAPS = 2; // the car ahead usually answers within two laps
const UNDERCUT_RANGE_S = 6;

/** The same features the pipeline fits (`undercut_features`). */
export function undercutChance(weights: number[], gap: number, laps: number, tyreAge: number, newTyre: string | null): number {
  const near = Math.min(Math.max(gap, 0), 12) / 3;
  const x = [1, near, laps - 1, Math.min(tyreAge, 35) / 10, newTyre === "SOFT" ? 1 : newTyre === "MEDIUM" ? 0.5 : 0, near * (laps - 1)];
  return 1 / (1 + Math.exp(-x.reduce((sum, v, i) => sum + v * (weights[i] ?? 0), 0)));
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

export function stopWindows(doc: LapDoc, drivers: DriverRace[], code: string, loss: PitLoss): StopWindow[] {
  const gaps = new Map(doc.drivers.map((d) => [d.code, d.gap]));
  const at = (c: string, lap: number) => gaps.get(c)?.[lap - 1] ?? null;
  const car = drivers.find((d) => d.driver_code === code);
  const stints = car?.stints ?? [];
  const pits = new Map(drivers.map((d) => [d.driver_code, (d.stints ?? []).slice(0, -1).map((s) => s.lap_end)]));

  const slow = (lap: number) => ["SC", "VSC", "R"].includes(doc.status[lap - 1]);
  const isNeutral = (lap: number) => slow(lap - 1) || slow(lap) || slow(lap + 1);

  const option = (lap: number, stintStart: number, newTyre: string | null): StopOption | null => {
    const before = at(code, lap - 1);
    if (before === null || lap + 1 > doc.laps) return null;
    const others = [...gaps.keys()].filter((c) => c !== code);
    // how much the field moved against the leader meanwhile, read from cars that did not stop themselves
    const moved = others.flatMap((c) => {
      const [a, b] = [at(c, lap - 1), at(c, lap + 1)];
      return a !== null && b !== null && a < 60 && !pits.get(c)?.some((p) => Math.abs(p - lap) <= 1) ? [b - a] : [];
    });
    const mine = before + loss.seconds + (moved.length >= 5 ? median(moved) : 0);
    const field = others.flatMap((c) => { const g = at(c, lap + 1); return g === null ? [] : [{ code: c, gap: g }]; }).sort((a, b) => a.gap - b.gap);
    if (field.length < 5) return null;
    const inFront = field.filter((c) => c.gap < mine);
    const next = field.find((c) => c.gap >= mine);
    const last = inFront.at(-1);
    const target = others.flatMap((c) => { const g = at(c, lap - 1); return g !== null && g < before ? [{ code: c, gap: before - g }] : []; }).sort((a, b) => a.gap - b.gap)[0];
    const green = [lap - 1, lap, lap + 1, lap + 2].every((l) => (doc.status[l - 1] ?? "G") === "G");
    const open = target && target.gap <= UNDERCUT_RANGE_S && !pits.get(target.code)?.some((p) => p === lap || p === lap - 1);
    return {
      lap,
      place: inFront.length + 1,
      ahead: last ? { code: last.code, gap: mine - last.gap } : null,
      behind: next ? { code: next.code, gap: next.gap - mine } : null,
      undercut: loss.undercut && green && open ? { code: target.code, chance: undercutChance(loss.undercut, target.gap, COVER_LAPS, lap - stintStart, newTyre) } : null,
    };
  };

  return stints.slice(0, -1).flatMap((stint, i) => {
    const start = stint.lap_end - stint.laps;
    const first = Math.max(3, start + FIRST_LAP_OF_STINT);
    const options: StopOption[] = [];
    const neutral: number[] = [];
    // only up to the lap they really stopped: after that the real gaps already contain the stop
    for (let lap = first; lap <= stint.lap_end; lap++) {
      if (isNeutral(lap)) {
        neutral.push(lap);
        continue;
      }
      const o = option(lap, start, stints[i + 1].compound ?? null);
      if (o) options.push(o);
    }
    return options.length >= 2 ? [{ stop: i + 1, first, actual: stint.lap_end, realPlace: car?.lap_positions?.[stint.lap_end] ?? null, options, neutral }] : [];
  });
}

/** The lap that would have brought the car out furthest up, and in the clearest air among equals. */
export function bestOption(options: StopOption[]): StopOption {
  const air = (o: StopOption) => Math.min(o.ahead?.gap ?? 30, 30);
  return options.reduce((best, o) => (o.place < best.place || (o.place === best.place && air(o) > air(best)) ? o : best));
}
