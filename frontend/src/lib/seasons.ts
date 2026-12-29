/** `raced` are the seasons with at least one result; a new calendar is listed before it has any. */
export type SeasonList = { seasons: number[]; raced?: number[] };

export function resultSeasons(list: SeasonList | null | undefined): number[] {
  if (!list) return [];
  return list.raced?.length ? list.raced : list.seasons;
}
