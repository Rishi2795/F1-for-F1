import type { RaceIndexEntry } from "../types/api";
import { raceStart } from "./schedule";

/** The next race that is really still to come. A race whose day has passed is not "next", even if its result is not in yet. */
export function comingRace(races: RaceIndexEntry[], now: Date): RaceIndexEntry | null {
  const today = now.toISOString().slice(0, 10);
  return [...races]
    .sort((a, b) => a.round - b.round)
    .find((r) => {
      if (r.data_status !== "scheduled") return false;
      const start = raceStart(r);
      return start ? start.getTime() > now.getTime() : r.date >= today;
    }) ?? null;
}

/** The most eventful race that has been run, by the excitement score. */
export function raceOfTheSeason(races: RaceIndexEntry[]): RaceIndexEntry | null {
  return races.filter((r) => r.excitement != null).sort((a, b) => (b.excitement as number) - (a.excitement as number))[0] ?? null;
}
