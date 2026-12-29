/** Scoring for the podium game: 3 points for the right driver in the right place, 1 for a podium finisher in the wrong place. */
export function scorePodium(picks: string[], actual: string[]): number {
  return picks.reduce((total, code, i) => total + (actual[i] === code ? 3 : actual.slice(0, 3).includes(code) ? 1 : 0), 0);
}

export type Pick = { codes: string[]; model: string[]; savedAt: string; event: string; date: string };
export type Picks = Record<string, Pick>;

/** Picks close when race day begins (UTC), so a result can never be "predicted" from stale forecast data. */
export const picksClosed = (raceDate: string, now = new Date()): boolean => now.toISOString().slice(0, 10) >= raceDate;

export type Tally = { races: number; you: number; model: number; won: number; drawn: number; lost: number };

export function tally(scores: { you: number; model: number }[]): Tally {
  return scores.reduce<Tally>(
    (t, s) => ({
      races: t.races + 1,
      you: t.you + s.you,
      model: t.model + s.model,
      won: t.won + (s.you > s.model ? 1 : 0),
      drawn: t.drawn + (s.you === s.model ? 1 : 0),
      lost: t.lost + (s.you < s.model ? 1 : 0),
    }),
    { races: 0, you: 0, model: 0, won: 0, drawn: 0, lost: 0 },
  );
}
