import type { DriverListEntry } from "../types/api";

export type Champion = DriverListEntry & { titles: number };

/** The world champions on the latest grid, most titles first. Straight from the published data, so it never needs editing. */
export function champions(list: DriverListEntry[]): Champion[] {
  const latest = Math.max(0, ...list.map((d) => d.latest_season));
  return list
    .filter((d): d is Champion => d.latest_season === latest && (d.titles ?? 0) > 0)
    .sort((a, b) => b.titles - a.titles || a.name.localeCompare(b.name))
    .slice(0, 5);
}
