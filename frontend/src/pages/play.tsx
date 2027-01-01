import { useEffect, useMemo, useState } from "react";
import { useApi } from "../hooks/useApi";
import { apiGet } from "../lib/api";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useLocalState } from "../hooks/useLocalState";
import { ErrorState, Skeleton } from "../components/ui/states";
import { PageHead } from "../components/ui/pagehead";
import { chip } from "../components/ui/chipstyle";
import { readableOnDark } from "../lib/color";
import { picksClosed, scorePodium, tally, type Picks } from "../lib/picks";
import { pct } from "../lib/forecast";
import { MysteryRace } from "../components/play/mystery";
import type { NextForecasts, RaceDoc, RewindDoc } from "../types/api";
import { shortDate } from "../lib/dates";
import { Link } from "react-router-dom";

/** The real podium of each picked race that has a result; `undefined` while loading, `null` when there is none yet. */
function usePodiums(ids: string[]) {
  const [podiums, setPodiums] = useState<Record<string, string[] | null>>({});
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    for (const id of key ? key.split(",") : []) {
      const [season, round] = id.split("-").map(Number);
      apiGet<RaceDoc>(`/seasons/${season}/races/${round}`)
        .then((race) => race.drivers.filter((d) => d.classified && d.finish !== null && d.finish <= 3).sort((a, b) => (a.finish as number) - (b.finish as number)).map((d) => d.driver_code))
        .catch(() => null)
        .then((podium) => live && setPodiums((all) => ({ ...all, [id]: podium })));
    }
    return () => {
      live = false;
    };
  }, [key]);
  return podiums;
}

function Result({ id, actual, picks, model }: { id: string; actual: string[] | null | undefined; picks: string[]; model: string[] }) {
  if (actual === undefined) return <span className="text-zinc-500">checking…</span>;
  if (actual === null) return <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-zinc-500">Awaiting result</span>;
  const you = scorePodium(picks, actual);
  const them = scorePodium(model, actual);
  return (
    <span data-testid={`result-${id}`} className="font-mono text-xs uppercase tracking-widest text-zinc-300">
      {actual.join(" · ")} — YOU <b className="text-white">{you}</b> / MODEL <b className="text-white">{them}</b>{" "}
      <span className={you > them ? "text-white" : you < them ? "text-red-400" : "text-zinc-500"}>{you > them ? "YOU WIN" : you < them ? "MODEL WINS" : "DRAW"}</span>
    </span>
  );
}

export default function Play() {
  useDocumentTitle("Predict the podium");
  const next = useApi<NextForecasts>("/predictions/next");
  const past = useApi<RewindDoc>("/predictions/rewind");
  const [picks, setPicks] = useLocalState<Picks>("f1.picks", {});
  const [which, setWhich] = useState(0);
  const [draft, setDraft] = useState<string[]>([]);
  const race = next.data?.races[Math.min(which, (next.data?.races.length ?? 1) - 1)];
  const key = race ? `${race.season}-${race.round}` : "";
  const saved = key ? picks[key] : undefined;
  const modelTop = useMemo(() => (race ? race.drivers.slice(0, 3).map((d) => d.code) : []), [race]);
  const toggle = (code: string) => setDraft((d) => (d.includes(code) ? d.filter((c) => c !== code) : d.length >= 3 ? d : [...d, code]));
  const save = () => race && draft.length === 3 && setPicks({ ...picks, [key]: { codes: draft, model: modelTop, savedAt: new Date().toISOString(), event: race.event_name, date: race.date } });
  const color = (code: string) => readableOnDark(`#${(race?.drivers.find((d) => d.code === code)?.team_color ?? "888888").replace("#", "")}`);
  const history = Object.entries(picks).sort((a, b) => b[1].date.localeCompare(a[1].date));

  const podiums = usePodiums(history.map(([id]) => id));
  const score = tally(history.flatMap(([id, p]) => {
    const actual = podiums[id];
    return actual ? [{ you: scorePodium(p.codes, actual), model: scorePodium(p.model, actual) }] : [];
  }));
  const closed = race ? picksClosed(race.date) : false;

  return (
    <div className="min-h-screen pb-32 pt-10 md:pt-12 text-zinc-300">
      <div className="page space-y-10">
        <PageHead kicker="Play" title="Beat the" accent="model" intro="Pick the podium and see if you can out-think our forecast. Your picks stay on this device." />
        {next.loading && <Skeleton className="h-72" />}
        {next.error && <ErrorState error={next.error} onRetry={next.reload} subject="forecast" />}
        {next.data && !race && !past.loading && !past.data && (
          <section aria-labelledby="closed-h" className="glass space-y-4 p-6">
            <h2 id="closed-h" className="text-2xl font-black uppercase italic tracking-tighter text-white">Picks open with the next season</h2>
            <p className="max-w-2xl text-zinc-300">There is no race left to predict. When the new calendar is out, pick your podium here and see whether you can beat the model.</p>
            <p className="text-zinc-300">Until then:</p>
            <div className="flex flex-wrap gap-2">
              <Link to="/simulation?run=1" className={chip(true)}>Test a race strategy</Link>
              <Link to="/forecast" className={chip(false)}>See how the model did</Link>
              <Link to="/watch" className={chip(false)}>Find a race to rewatch</Link>
            </div>
          </section>
        )}
        {race && next.data && (
          <section aria-labelledby="pick-h" className="space-y-6">
            <h2 id="pick-h" className="sr-only">Make your pick</h2>
            {next.data.races.length > 1 && (
              <div role="group" aria-label="Choose a race" className="flex flex-wrap gap-2">
                {next.data.races.map((r, i) => <button key={r.round} type="button" aria-pressed={i === which} onClick={() => { setWhich(i); setDraft([]); }} className={chip(i === which)}>{r.event_name.replace(" Grand Prix", "")} · {shortDate(r.date)}</button>)}
              </div>
            )}
            <div className="grid gap-px border border-white/10 bg-white/10 sm:grid-cols-3" role="group" aria-label="Your podium">
              {[0, 1, 2].map((i) => {
                const code = saved ? saved.codes[i] : draft[i];
                return (
                  <div key={i} className="glass-cell p-5">
                    <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-zinc-400">P{i + 1}</p>
                    <p className="mt-2 min-h-[2.5rem] font-serif text-3xl text-white" style={code ? { borderLeft: `3px solid ${color(code)}`, paddingLeft: "0.75rem" } : undefined}>{code ?? "—"}</p>
                    <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.1em] text-zinc-500">MODEL: {modelTop[i]}</p>
                  </div>
                );
              })}
            </div>
            {!saved && closed ? (
              <p className="text-sm text-zinc-300">Picks for the {race.event_name} have closed: they shut when race day begins. The next race opens with the next forecast.</p>
            ) : saved ? (
              <p className="text-sm text-zinc-300">Locked in for the {race.event_name}. The model chose {modelTop.join(", ")}. Come back after the race to see who scored more. {!closed && <button type="button" onClick={() => { const { [key]: _gone, ...rest } = picks; void _gone; setPicks(rest); setDraft([]); }} className="ml-2 font-mono text-[11px] uppercase tracking-[0.1em] text-red-400 underline underline-offset-4">Change my pick</button>}</p>
            ) : (
              <>
                <div role="group" aria-label="Pick three drivers in finishing order" className="flex flex-wrap gap-2">
                  {race.drivers.map((d) => (
                    <button key={d.code} type="button" aria-pressed={draft.includes(d.code)} onClick={() => toggle(d.code)} className={chip(draft.includes(d.code))}>
                      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: color(d.code) }} />
                      {d.code}<span className="font-normal text-zinc-500">{pct(d.win)}</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-4">
                  <button type="button" disabled={draft.length < 3} onClick={save} className="border border-red-600 bg-red-600 px-6 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:border-white/20 disabled:bg-transparent disabled:text-zinc-500">Lock in podium</button>
                  <span className="text-sm text-zinc-500">Tap three drivers in the order you expect them to finish. The percentage is the model's win chance.</span>
                </div>
              </>
            )}
          </section>
        )}
        {past.data && past.data.races.length > 0 && <MysteryRace doc={past.data} />}
        {next.data && !race && past.data && <p className="text-sm text-zinc-400">Picks for real races open with the next season's calendar.</p>}
        {history.length > 0 && (
          <section aria-labelledby="hist-h" className="space-y-4">
            <h2 id="hist-h" className="text-2xl font-black uppercase italic tracking-tighter text-white">Your picks</h2>
            {score.races > 0 && (
              <p data-testid="scoreboard" className="glass px-5 py-4 text-zinc-200">
                <b className="font-serif text-2xl text-white">You {score.you} – {score.model} Model</b>
                <span className="block text-sm text-zinc-400">
                  Over {score.races} finished {score.races === 1 ? "race" : "races"}: you won {score.won}, drew {score.drawn} and lost {score.lost}.
                </span>
              </p>
            )}
            <ul className="divide-y divide-white/10 glass">
              {history.map(([id, p]) => {
                return (
                  <li key={id} className="grid gap-2 px-5 py-4 md:grid-cols-[1fr_auto]">
                    <span><span className="font-semibold text-white">{p.event.replace(" Grand Prix", "")}</span> <span className="font-mono text-xs text-zinc-500">{shortDate(p.date, true)}</span><span className="block text-sm text-zinc-400">You: {p.codes.join(" · ")} · Model: {p.model.join(" · ")}</span></span>
                    <Result id={id} actual={podiums[id]} picks={p.codes} model={p.model} />
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-zinc-500">Scoring: 3 points for the right driver in the right place, 1 for a podium finisher in the wrong place. Maximum 9.</p>
          </section>
        )}
      </div>
    </div>
  );
}
