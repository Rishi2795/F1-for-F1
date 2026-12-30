import { useState } from "react";
import { chip } from "../ui/chipstyle";
import { movers, multiplier, pct, stageName, swing } from "../../lib/forecast";
import type { RaceForecast } from "../../types/api";

const signed = (points: number) => `${points > 0 ? "▲" : "▼"} ${Math.abs(points).toFixed(1)}`;

/** Why the model gives one driver the chance it does, and what has changed since the last forecast. */
export function Explain({ race }: { race: RaceForecast }) {
  const [code, setCode] = useState<string | null>(null);
  const d = race.drivers.find((x) => x.code === code) ?? race.drivers[0];
  if (!d?.factors?.length) return null;
  const widest = Math.max(...race.drivers.flatMap((x) => (x.factors ?? []).map((f) => Math.abs(f.value))), 0.01);
  const moved = movers(race.drivers);
  const change = swing(d);

  return (
    <section aria-labelledby="explain-h" className="glass space-y-4 p-5 md:p-6">
      <h3 id="explain-h" className="text-xl font-black uppercase italic tracking-tighter text-white">
        Why {d.name} is at {pct(d.win)}
      </h3>
      <div role="group" aria-label="Choose a driver to explain" className="flex flex-wrap gap-2">
        {race.drivers.slice(0, 10).map((x) => (
          <button key={x.code} type="button" aria-pressed={x.code === d.code} onClick={() => setCode(x.code)} className={chip(x.code === d.code)}>
            {x.code}
          </button>
        ))}
      </div>
      <ul className="space-y-3">
        {d.factors.map((f) => (
          <li key={f.name} className="grid grid-cols-[1fr_4rem] items-center gap-x-3 gap-y-1 sm:grid-cols-[12rem_1fr_4rem]">
            <span className="text-sm text-zinc-300">{f.name}</span>
            <span aria-hidden="true" className="relative order-last col-span-2 h-2 bg-white/10 sm:order-none sm:col-span-1">
              <span className="absolute inset-y-0 left-1/2 w-px bg-white/40" />
              <span
                className={`absolute inset-y-0 ${f.value >= 0 ? "left-1/2 bg-emerald-400" : "right-1/2 bg-red-500"}`}
                style={{ width: `${(Math.abs(f.value) / widest) * 50}%` }}
              />
            </span>
            <span className="text-right font-mono text-xs text-zinc-200">{multiplier(f.value)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-zinc-500">
        Each line compares {d.code} with the average driver in this race: × raises the chance of finishing ahead, ÷ lowers it.
        {d.practice_gap !== null && d.practice_gap !== undefined && ` One-lap pace this weekend: ${d.practice_gap === 0 ? "the quickest of all" : `${d.practice_gap.toFixed(2)}% off the quickest`}.`}
        {" "}Retirement risk, {pct(d.dnf)}, is counted separately.
      </p>
      {change !== null && (
        <p className="text-sm text-zinc-300">
          {d.code} was at {pct(d.win_before as number)} {stageName(race.previous_stage)} and is now at {pct(d.win)}.
        </p>
      )}
      {moved.length > 0 && (
        <div className="border-t border-white/10 pt-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-zinc-400">Biggest moves since the forecast {stageName(race.previous_stage)}</p>
          <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-zinc-300">
            {moved.map((x) => (
              <li key={x.code}>
                <b className="text-white">{x.code}</b> {signed(swing(x) as number)} points, now {pct(x.win)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
