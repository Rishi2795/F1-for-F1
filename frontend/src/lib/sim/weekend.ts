import type { RaceForecast } from "../../types/api";
import { weekendPace } from "./pace";
import type { SimCircuit, SimModel } from "./types";

/** The model for a real race weekend: the real starting order, and pace corrected by qualifying. Null until qualifying is done. */
export function forWeekend(model: SimModel, circuit: SimCircuit, race: RaceForecast | undefined): SimModel | null {
  if (!race || race.mode !== "post_qualifying" || race.event_name !== circuit.name) return null;
  const gridded = race.drivers.filter((d) => d.grid != null);
  const gaps = new Map(race.drivers.flatMap((d) => (d.quali_gap == null ? [] : [[d.code, d.quali_gap] as const])));
  if (gridded.length < 10 || gaps.size < 10) return null;
  const team = new Map(model.teams.map((t) => [t.name, t.offset_s]));
  const base = new Map(model.drivers.map((d) => [d.code, (team.get(d.team) ?? 0) + d.offset_s]));
  const pace = weekendPace(base, gaps, circuit.base_lap_s);
  return {
    ...model,
    drivers: model.drivers.map((d) => ({ ...d, offset_s: (pace.get(d.code) ?? 0) - (team.get(d.team) ?? 0) })),
    grid: gridded.sort((a, b) => (a.grid as number) - (b.grid as number)).map((d) => d.code),
  };
}
