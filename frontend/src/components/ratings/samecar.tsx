import { useState } from "react";
import { control } from "../sim/format";
import { ShareButton } from "../ui/sharebutton";
import { readableOnDark } from "../../lib/color";
import { chanceAhead, type RatingView } from "../../lib/ratings";
import { pct } from "../../lib/forecast";

/** Two drivers, first as they are and then in equal cars: what the driver/car split is for. */
export function SameCar({ views }: { views: RatingView[] }) {
  const ranked = [...views].sort((a, b) => a.entry.rank - b.entry.rank);
  const [a, setA] = useState(ranked[0].entry.code);
  const [b, setB] = useState((ranked.find((v) => v.entry.team !== ranked[0].entry.team) ?? ranked[1]).entry.code);
  const one = ranked.find((v) => v.entry.code === a) ?? ranked[0];
  const two = ranked.find((v) => v.entry.code === b) ?? ranked[1];
  const now = chanceAhead(one.entry.driver + one.entry.car, two.entry.driver + two.entry.car);
  const equal = chanceAhead(one.entry.driver, two.entry.driver);
  const car = equal - now;
  const helped = car > 0 ? two : one;
  const same = one.entry.code === two.entry.code;
  const color = readableOnDark(`#${(one.entry.team_color ?? "888888").replace("#", "")}`);
  const early = [one, two].filter((v) => v.entry.provisional).map((v) => v.entry.name);
  const select = (label: string, value: string, onChange: (code: string) => void) => (
    <label className="block text-sm text-zinc-300">
      <span className="mb-1 block text-xs text-zinc-400">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={control}>
        {ranked.map((v) => <option key={v.entry.code} value={v.entry.code}>{v.entry.name}</option>)}
      </select>
    </label>
  );
  const row = (label: string, p: number) => (
    <div role="img" aria-label={`${label}: ${one.entry.name} ${pct(p)}, ${two.entry.name} ${pct(1 - p)}`}>
      <p className="mb-1 text-sm text-zinc-300">{label}</p>
      <div aria-hidden="true" className="flex items-center gap-3">
        <span className="w-14 text-right font-serif text-2xl text-white">{pct(p)}</span>
        <span className="flex h-2.5 flex-1 gap-px bg-white/10">
          <span style={{ width: `${p * 100}%`, backgroundColor: color, transition: "width 300ms" }} />
          <span className="flex-1 bg-zinc-600" />
        </span>
        <span className="w-14 font-serif text-2xl text-white">{pct(1 - p)}</span>
      </div>
    </div>
  );

  return (
    <div className="glass space-y-5 p-5 md:p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {select("First driver", a, setA)}
        {select("Second driver", b, setB)}
      </div>
      {same ? <p className="text-zinc-300">Pick two different drivers to compare.</p> : (
        <>
          {row("Chance of finishing ahead, in their own cars", now)}
          {row("Chance of finishing ahead, in equal cars", equal)}
          <p className="text-zinc-200">
            {Math.abs(car) < 0.03
              ? "Their cars are rated about level, so what separates them is the drivers."
              : `${helped.entry.name}'s car is worth ${Math.round(Math.abs(car) * 100)} percentage points in this match-up.`}
          </p>
          {early.length > 0 && <p className="text-sm text-amber-300">{early.join(" and ")}: fewer than 15 races so far, so this can still move a lot.</p>}
          <div className="flex flex-wrap items-center gap-4">
            <ShareButton
              label={`${one.entry.name} against ${two.entry.name} in equal cars`}
              card={() => ({
                kicker: "Same car, who wins?", title: `${one.entry.name} v ${two.entry.name}`, color, file: `same-car-${a}-${b}`.toLowerCase(),
                big: `${pct(equal)} – ${pct(1 - equal)}`,
                lines: [`Chance of finishing ahead in equal cars`, `In their own cars: ${pct(now)} – ${pct(1 - now)}`],
              })}
            />
            <p className="text-xs text-zinc-500">From the ratings, when both finish. An estimate, not a verdict.</p>
          </div>
        </>
      )}
    </div>
  );
}
