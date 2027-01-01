import type { RewindRace } from "../types/api";

/** One finished game: the race it was, and what each side scored. */
export type Play = { race: string; codes: string[]; you: number; model: number };
/** Keyed by the day (YYYY-MM-DD) for the shared daily race, and by "x:season-round" for extra ones. */
export type Plays = Record<string, Play>;

export const raceId = (r: Pick<RewindRace, "season" | "round">): string => `${r.season}-${r.round}`;

const pad = (n: number) => String(n).padStart(2, "0");
/** The visitor's own calendar day, so the race changes at their midnight. */
export const dayKey = (now: Date): string => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const dayNumber = (key: string): number => Math.round(Date.parse(`${key}T00:00:00Z`) / 86_400_000);

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Today's race: the same for everybody, jumping around the seasons, and no repeat until every race has had its day. */
export function raceOfTheDay<T>(races: T[], day: string): T | undefined {
  const n = races.length;
  if (!n) return undefined;
  let step = Math.max(1, Math.round(n * 0.38));
  while (gcd(step, n) !== 1) step += 1;
  return races[(((dayNumber(day) * step) % n) + n) % n];
}

/** Days in a row with the daily race played, counting back from today (or yesterday, while today's is still open). */
export function streak(plays: Plays, today: string): number {
  const days = new Set(Object.keys(plays).filter((k) => /^\d{4}-/.test(k)).map(dayNumber));
  let at = dayNumber(today);
  if (!days.has(at)) at -= 1;
  let run = 0;
  while (days.has(at - run)) run += 1;
  return run;
}

/** A race not played yet; any race but the one on screen once they have all been played. `pick` is a number from 0 to 1. */
export function anotherRace(races: RewindRace[], plays: Plays, current: string, pick: number): RewindRace | undefined {
  const done = new Set(Object.values(plays).map((p) => p.race));
  const open = races.filter((r) => !done.has(raceId(r)) && raceId(r) !== current);
  const from = open.length ? open : races.filter((r) => raceId(r) !== current);
  return from[Math.min(from.length - 1, Math.floor(pick * from.length))];
}
