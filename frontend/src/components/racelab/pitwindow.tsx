import { useMemo, useState } from "react";
import { chip } from "../ui/chipstyle";
import { ordinal } from "../../lib/ratings";
import { pct } from "../../lib/forecast";
import { bestOption, stopWindows, type PitLoss, type StopOption } from "../../lib/pitwindow";
import type { DriverRace, LapDoc } from "../../types/api";

export type PitCheck = { stops: number; exact: number; within_one: number };
const W = 520;
const H = 170;
const M = { l: 44, r: 16, t: 14, b: 26 };

/** Move a driver's stop to another lap and see where it would have dropped them, in the traffic that was really there. */
export function PitWindow({ doc, drivers, loss, check }: { doc: LapDoc; drivers: DriverRace[]; loss: PitLoss; check?: PitCheck | null }) {
  const choices = useMemo(() => drivers.filter((d) => stopWindows(doc, drivers, d.driver_code, loss).length > 0), [doc, drivers, loss]);
  const [picked, setPicked] = useState<string | null>(null);
  const [stop, setStop] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const car = choices.find((d) => d.driver_code === picked) ?? choices[0];
  const windows = useMemo(() => (car ? stopWindows(doc, drivers, car.driver_code, loss) : []), [doc, drivers, car, loss]);
  const window = windows[Math.min(stop, windows.length - 1)];
  if (!car || !window) return <p className="text-zinc-400">No stops with enough timing data to work out where they would have rejoined.</p>;

  const { options } = window;
  const nameOf = (code: string) => drivers.find((d) => d.driver_code === code)?.driver_name.split(" ").at(-1) ?? code;
  const best = bestOption(options);
  const at = Math.max(0, options.findIndex((o) => o.lap === chosen));
  const now = chosen === null ? options.at(-1)! : options[at];
  const underFlag = window.neutral.includes(window.actual);
  const last = options.at(-1)!;
  const places = options.map((o) => o.place);
  const [lo, hi] = [Math.max(1, Math.min(...places) - 1), Math.max(...places) + 1];
  const x = (lap: number) => M.l + ((lap - window.first) / Math.max(1, window.actual - window.first)) * (W - M.l - M.r);
  const y = (place: number) => M.t + ((place - lo) / Math.max(1, hi - lo)) * (H - M.t - M.b);
  const path = options.map((o, i) => (i && o.lap - options[i - 1].lap === 1 ? `H${x(o.lap).toFixed(1)}V${y(o.place).toFixed(1)}` : `M${x(o.lap).toFixed(1)},${y(o.place).toFixed(1)}`)).join("");
  const surname = car.driver_name.split(" ").at(-1);

  return (
    <div className="space-y-5">
      <div role="group" aria-label="Choose a driver to move the stop of" className="flex flex-wrap gap-2">
        {choices.map((d) => (
          <button key={d.driver_code} type="button" aria-pressed={d === car} onClick={() => { setPicked(d.driver_code); setStop(0); setChosen(null); }} className={`${chip(d === car)} !px-2.5`}>{d.driver_code}</button>
        ))}
      </div>
      {windows.length > 1 && (
        <div role="group" aria-label="Choose a stop" className="flex gap-2">
          {windows.map((w, i) => <button key={w.stop} type="button" aria-pressed={w === window} onClick={() => { setStop(i); setChosen(null); }} className={chip(w === window)}>{ordinal(w.stop)} stop</button>)}
        </div>
      )}

      <div className="glass space-y-5 p-5 md:p-6">
        <label className="block">
          <span className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-lg text-white">{surname} stops on <b>lap {now.lap}</b></span>
            <span className="text-sm text-zinc-400">really stopped on lap {window.actual}{underFlag ? ", with the safety car" : ""}</span>
          </span>
          <input type="range" min={0} max={options.length - 1} value={options.indexOf(now)} onChange={(e) => setChosen(options[Number(e.target.value)].lap)} aria-label="Lap of the stop" aria-valuetext={`Lap ${now.lap}, rejoins ${ordinal(now.place)}`} className="mt-3 h-2 w-full cursor-pointer accent-red-600" />
        </label>

        <div className="grid gap-px border border-white/10 bg-white/10 sm:grid-cols-3" aria-live="polite">
          <Fact label="Comes out" value={ordinal(now.place)} note={now.lap === window.actual && window.realPlace ? `in reality: ${ordinal(window.realPlace)}` : "once the stop is done"} />
          <Fact label="Road ahead" value={now.ahead ? `${now.ahead.gap.toFixed(1)}s` : "Clear"} note={now.ahead ? `behind ${nameOf(now.ahead.code)}${now.ahead.gap < 2 ? ", stuck in traffic" : ""}` : "nobody in front"} />
          <Fact label="Undercut" value={now.undercut ? pct(now.undercut.chance) : "—"} note={now.undercut ? `chance of jumping ${nameOf(now.undercut.code)}` : "no car within reach ahead"} />
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Place ${surname} would have come out in, for a stop on laps ${options[0].lap} to ${last.lap}: from ${ordinal(Math.max(...places))} to ${ordinal(Math.min(...places))}`} className="w-full max-w-3xl">
          {[...new Set([Math.min(...places), Math.max(...places)])].map((p) => <g key={p}><line x1={M.l} x2={W - M.r} y1={y(p)} y2={y(p)} stroke="#fff" strokeOpacity="0.1" /><text x={M.l - 8} y={y(p) + 5} textAnchor="end" fontSize="14" className="fill-zinc-400">P{p}</text></g>)}
          {window.neutral.map((lap) => <rect key={lap} x={x(lap) - 0.5 * (x(window.first + 1) - x(window.first))} width={x(window.first + 1) - x(window.first)} y={M.t} height={H - M.t - M.b} fill="#fbbf24" fillOpacity="0.16" />)}
          <path d={path} fill="none" stroke="#ef4444" strokeWidth="3" />
          <circle cx={x(best.lap)} cy={y(best.place)} r="6" fill="#34d399" />
          <circle cx={x(now.lap)} cy={y(now.place)} r="8" fill="#fff" />
          {[window.first, window.actual].map((lap, i) => <text key={lap} x={x(lap)} y={H - 6} textAnchor={i ? "end" : "start"} fontSize="14" className="fill-zinc-400">lap {lap}</text>)}
        </svg>
        <p className="text-zinc-200">{verdict(surname ?? car.driver_code, best, last, window.actual)}</p>
        {window.neutral.length > 0 && <p className="text-sm text-amber-200">Yellow marks laps around a safety car. So many cars stop at once that nobody can say where one would come out, so those laps are left out.</p>}
        {best.lap !== last.lap && <button type="button" onClick={() => setChosen(best.lap)} className={chip(false)}>Show lap {best.lap}</button>}
      </div>
      <p className="text-xs text-zinc-500">
        From the real gaps that day and the usual cost of a stop here ({loss.seconds.toFixed(1)} s). It shows where the car rejoins, not how the rest of the race would have gone.
        {check && ` Checked on ${check.stops} real stops it had not seen: the exact place ${Math.round(check.exact * 100)}% of the time, and within one place ${Math.round(check.within_one * 100)}%.`}
      </p>
    </div>
  );
}

function verdict(name: string, best: StopOption, last: StopOption, actual: number): string {
  if (last.lap !== actual) return `Of the laps we can judge, lap ${best.lap} would have brought ${name} out furthest up: ${ordinal(best.place)}.`;
  if (best.lap === last.lap || (best.place === last.place && (best.ahead?.gap ?? 30) - (last.ahead?.gap ?? 30) < 1)) return `${name} stopped at about the right moment: no earlier lap would have brought them out clearly better.`;
  if (best.place === last.place) return `Lap ${best.lap} would have given the same place with clearer road ahead.`;
  return `Lap ${best.lap} would have brought ${name} out ${ordinal(best.place)} instead of ${ordinal(last.place)}. Stopping early also means older tyres at the end.`;
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="glass-cell p-4">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className="mt-1 font-serif text-4xl text-white">{value}</p>
      <p className="mt-1 text-sm text-zinc-400">{note}</p>
    </div>
  );
}
