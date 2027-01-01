import { overtakingEase } from "./physics";
import type { Summary } from "./montecarlo";
import type { PlanStint, SimCircuit } from "./types";

/** The same plan with the first stop `by` laps later (negative = earlier), or null when that leaves a stint too short. */
export function shiftFirstStop(plan: PlanStint[], by: number): PlanStint[] | null {
  if (plan.length < 2 || plan[0].laps + by < 5 || plan[1].laps - by < 5) return null;
  return plan.map((s, i) => (i === 0 ? { ...s, laps: s.laps + by } : i === 1 ? { ...s, laps: s.laps - by } : { ...s }));
}

/** The finishing places that cover the middle eight runs in ten. */
export function likelyRange(finish: number[]): [number, number] {
  const at = (q: number) => {
    let seen = 0;
    for (let i = 0; i < finish.length; i++) {
      seen += finish[i];
      if (seen >= q - 1e-9) return i + 1;
    }
    return finish.length;
  };
  return [at(0.1), at(0.9)];
}

export type StopTest = { by: number; lap: number; summary: Summary };

const places = (n: number) => `${n.toFixed(1)} ${n.toFixed(1) === "1.0" ? "place" : "places"}`;
const MEANINGFUL = 0.3; // smaller differences than this are luck at these run counts

/** Plain-language findings from a set of runs. Every number comes from those runs; nothing is asserted beyond them. */
export function insights(
  mine: Summary,
  circuit: SimCircuit,
  stops: { base: Summary; tests: StopTest[] },
  safety: { none: Summary; mid: Summary } | null,
): string[] {
  const out: string[] = [];
  const gained = mine.meanStart - mine.meanPosition;
  const [best, worst] = likelyRange(mine.whenFinished);
  out.push(
    `Starting around P${Math.round(mine.meanStart)}, you ${Math.abs(gained) < MEANINGFUL ? "tend to finish about where you start" : `${gained > 0 ? "gain" : "lose"} ${places(Math.abs(gained))} on average`}. When the car finishes, eight runs in ten end between P${best} and P${worst}.`,
  );

  const top = [...stops.tests].sort((a, b) => a.summary.meanPosition - b.summary.meanPosition)[0];
  if (top) {
    const better = stops.base.meanPosition - top.summary.meanPosition;
    out.push(
      better >= MEANINGFUL
        ? `Making the first stop ${Math.abs(top.by)} laps ${top.by > 0 ? "later" : "earlier"}, on lap ${top.lap}, finishes ${places(better)} higher in the same races.`
        : `Moving the first stop a few laps either way does not gain anything measurable: your timing is not what decides this race.`,
    );
  }

  if (mine.meanHeld >= 3) {
    const hard = overtakingEase(circuit) < 0.4;
    out.push(`You spend ${Math.round(mine.meanHeld)} laps stuck behind a car you cannot get past. ${hard ? "Passing is difficult here, so track position matters more than tyre life." : "A stop that rejoins in clear air is worth testing."}`);
  } else {
    out.push("You are rarely stuck behind another car, so the result comes down to pace and tyre wear.");
  }

  if (safety) {
    const swing = safety.none.meanPosition - safety.mid.meanPosition;
    if (Math.abs(swing) >= MEANINGFUL) out.push(`A mid-race safety car ${swing > 0 ? "helps" : "hurts"} this plan by ${places(Math.abs(swing))} compared with a clean race.`);
  }
  return out;
}
