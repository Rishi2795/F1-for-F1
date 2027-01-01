import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../../hooks/useApi";
import { useLocalState } from "../../hooks/useLocalState";
import { DriverAvatar } from "../ui/driveravatar";
import { chip } from "../ui/chipstyle";
import { ShareButton } from "../ui/sharebutton";
import { ErrorState, Skeleton } from "../ui/states";
import { apiGet } from "../../lib/api";
import { readableOnDark } from "../../lib/color";
import { pct } from "../../lib/forecast";
import { scorePodium, tally } from "../../lib/picks";
import { ordinal } from "../../lib/ratings";
import { anotherRace, dayKey, raceId, raceOfTheDay, streak, type Plays } from "../../lib/rewind";
import type { RaceDoc, RewindDoc, RewindDriver, RewindRace } from "../../types/api";

const podiumOf = (race: RaceDoc): string[] =>
  race.drivers.filter((d) => d.classified && d.finish !== null && d.finish <= 3).sort((a, b) => (a.finish as number) - (b.finish as number)).map((d) => d.driver_code);
const hex = (d?: RewindDriver) => readableOnDark(`#${(d?.team_color ?? "888888").replace("#", "")}`);
const surname = (d?: RewindDriver) => d?.name.split(" ").at(-1) ?? "";
const resultPath = (r: RewindRace) => `/seasons/${r.season}/races/${r.round}`;

/** A real past race with its name hidden: the visitor sees what the model saw, picks a podium, then finds out which race it was. */
export function MysteryRace({ doc }: { doc: RewindDoc }) {
  const [today] = useState(() => dayKey(new Date()));
  const [plays, setPlays] = useLocalState<Plays>("f1.rewind", {});
  const [extra, setExtra] = useState<RewindRace | null>(null);
  const race = extra ?? raceOfTheDay(doc.races, today);
  if (!race) return null;
  const key = extra ? `x:${raceId(race)}` : today;
  const run = streak(plays, today);
  const score = tally(Object.values(plays));
  const played = plays[key];
  // a day's race can change if the list grew since it was played: keep showing the one that was played
  const shown = (played && doc.races.find((r) => raceId(r) === played.race)) || race;
  const another = () => setExtra(anotherRace(doc.races, plays, raceId(shown), Math.random()) ?? null);

  return (
    <section aria-labelledby="mystery-h" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold text-red-400">{extra ? "Extra race" : "Today's mystery race"}</p>
          <h2 id="mystery-h" className="mt-1 text-3xl font-black uppercase italic tracking-tighter text-white md:text-4xl">Which podium do you see?</h2>
          <p className="mt-2 text-zinc-300">A real race from {doc.races[0].season} to {doc.races[doc.races.length - 1].season}, name hidden. You see what the model saw before the start. Pick the podium, then find out which race it was.</p>
        </div>
        {score.races > 0 && (
          <dl className="flex gap-6" data-testid="mystery-score">
            {([["day streak", run], ["you", score.you], ["model", score.model]] as const).map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse"><dt className="text-xs text-zinc-400">{label}</dt><dd className="font-serif text-3xl leading-none text-white">{value}</dd></div>
            ))}
          </dl>
        )}
      </div>
      {played
        ? <Reveal key={key} race={shown} codes={played.codes} doc={doc} onAnother={another} daily={!extra} days={run} />
        : <Pick key={key} race={race} onDone={(codes, podium) => setPlays({ ...plays, [key]: { race: raceId(race), codes, you: scorePodium(codes, podium), model: scorePodium(race.model, podium) } })} />}
    </section>
  );
}

function Pick({ race, onDone }: { race: RewindRace; onDone: (codes: string[], podium: string[]) => void }) {
  const [draft, setDraft] = useState<string[]>([]);
  const [state, setState] = useState<"open" | "checking" | "failed">("open");
  const toggle = (code: string) => setDraft((d) => (d.includes(code) ? d.filter((c) => c !== code) : d.length >= 3 ? d : [...d, code]));
  const lock = () => {
    setState("checking");
    apiGet<RaceDoc>(resultPath(race)).then((r) => onDone(draft, podiumOf(r))).catch(() => setState("failed"));
  };
  return (
    <div className="space-y-4">
      <ol aria-label="The grid: pick three drivers in finishing order" className="grid gap-px border border-white/10 bg-white/10 lg:grid-cols-2">
        {race.drivers.map((d) => {
          const place = draft.indexOf(d.code) + 1;
          const last = d.form.map((f) => (f ? `P${f}` : "out"));
          return (
            <li key={d.code}>
              <button
                type="button"
                aria-pressed={place > 0}
                aria-label={`${d.name}, ${d.team}. Starts ${d.grid ? ordinal(d.grid) : "from the pit lane"}. ${last.length ? `Last races: ${last.join(", ")}.` : "No earlier races."} ${d.standing ? `${ordinal(d.standing)} in the championship.` : ""}${place ? ` Your P${place}.` : ""}`}
                onClick={() => toggle(d.code)}
                className={`grid w-full grid-cols-[2.25rem_2rem_minmax(0,1fr)_auto_2.25rem] items-center gap-3 px-3 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white ${place ? "bg-[#26262b]" : "bg-[#0c0c0e] hover:bg-[#17171a]"}`}
                style={place ? { boxShadow: `inset 3px 0 0 ${hex(d)}` } : undefined}
              >
                <span className="font-serif text-xl text-zinc-300">{d.grid ?? "PL"}</span>
                <DriverAvatar code={d.code} color={d.team_color} />
                <span className="min-w-0"><span className="block truncate font-semibold text-white"><span className="hidden sm:inline">{d.name}</span><span className="sm:hidden">{surname(d)}</span></span><span className="block truncate text-xs text-zinc-400">{d.team}</span></span>
                <span className="text-right text-xs leading-snug text-zinc-300"><span className="block whitespace-nowrap tabular-nums">{last.length ? last.join(" · ") : "debut"}</span><span className="block whitespace-nowrap text-zinc-400">{d.standing ? `${ordinal(d.standing)} in title race` : "season opener"}</span></span>
                <span aria-hidden="true" className={`grid h-9 w-9 place-items-center rounded-full border text-xs font-bold ${place ? "border-red-500 bg-red-500 text-black" : "border-white/20 text-transparent"}`}>P{place || ""}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="sticky bottom-20 z-10 flex items-center gap-x-4 border border-white/20 bg-[#0c0c0e] p-3 md:static md:border-0 md:bg-transparent md:p-0">
        <button type="button" disabled={draft.length < 3 || state === "checking"} onClick={lock} className="shrink-0 bg-red-500 px-4 py-3 text-sm md:px-6 font-bold text-black transition-colors hover:bg-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-zinc-400">{state === "checking" ? "Checking the result…" : "Lock in and reveal"}</button>
        <p role="status" className="text-sm text-zinc-300">{draft.length ? draft.map((c, i) => `P${i + 1} ${c}`).join(" · ") : "Tap three drivers, winner first."}</p>
      </div>
      {state === "failed" && <p role="alert" className="text-sm text-amber-300">The result could not be loaded. Your picks are still here: try again.</p>}
      <p className="text-xs text-zinc-400">Left: starting place. Right: the last three races before this one, and the championship at that point. Out means did not finish.</p>
    </div>
  );
}

function Reveal({ race, codes, doc, onAnother, daily, days }: { race: RewindRace; codes: string[]; doc: RewindDoc; onAnother: () => void; daily: boolean; days: number }) {
  const result = useApi<RaceDoc>(resultPath(race));
  if (result.loading) return <Skeleton className="h-72" />;
  if (!result.data) return <ErrorState error={result.error} onRetry={result.reload} subject="race result" />;
  const podium = podiumOf(result.data);
  const you = scorePodium(codes, podium);
  const model = scorePodium(race.model, podium);
  const by = new Map(race.drivers.map((d) => [d.code, d]));
  const surprise = podium.map((c) => by.get(c)).filter((d): d is RewindDriver => !!d).sort((a, b) => a.podium - b.podium)[0];
  const verdict = you > model ? "You beat the model" : you < model ? "The model wins this one" : "A draw";
  const points = (code: string, i: number) => (podium[i] === code ? 3 : podium.includes(code) ? 1 : 0);
  const cell = (code: string, i: number) => {
    const p = points(code, i);
    return <td className="py-3 pr-3"><span className={p === 3 ? "font-bold text-emerald-300" : p === 1 ? "text-amber-200" : "text-zinc-400"}>{surname(by.get(code)) || code}</span><span className="ml-2 text-xs text-zinc-400">+{p}</span></td>;
  };
  return (
    <div className="glass space-y-6 p-5 md:p-7">
      <div role="status">
        <p className="text-sm text-zinc-400">It was the</p>
        <p className="text-3xl font-black uppercase italic tracking-tighter text-white md:text-5xl">{race.event_name} {race.season}</p>
        <p className="mt-3 text-xl text-white">{verdict}: <b data-testid="mystery-result">{you} to {model}</b>, out of 9.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[20rem] text-left text-sm sm:text-base">
          <caption className="sr-only">The real podium, your picks and the model's picks</caption>
          <thead><tr className="text-xs text-zinc-400"><th scope="col" className="w-10 pb-2 font-normal"><span className="sr-only">Place</span></th><th scope="col" className="pb-2 font-normal">Real podium</th><th scope="col" className="pb-2 font-normal">You</th><th scope="col" className="pb-2 font-normal">Model</th></tr></thead>
          <tbody>
            {podium.map((code, i) => (
              <tr key={code} className="border-t border-white/10">
                <th scope="row" className="py-3 font-serif text-xl font-normal text-zinc-300">{i + 1}</th>
                <td className="py-3 pr-3 font-semibold text-white">{surname(by.get(code)) || code}</td>
                {cell(codes[i], i)}
                {cell(race.model[i], i)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {surprise && surprise.podium < 0.35 && (
        <p className="text-zinc-200">The surprise was {surprise.name}: on the podium {surprise.grid ? `from ${ordinal(surprise.grid)} on the grid` : "from the pit lane"}, when the model gave a {pct(surprise.podium)} chance of it.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onAnother} className={chip(true)}>Play another race</button>
        <Link to={`/race/${race.season}/${race.round}`} className={chip(false)}>See how the race went</Link>
        <ShareButton
          label="this result"
          card={() => ({
            kicker: daily ? `Mystery race · ${dayKey(new Date())}` : "Mystery race", title: verdict, big: `${you} – ${model}`, color: "#ef4444", file: "beat-the-model",
            // the race itself stays a secret: whoever sees the picture may still want to play
            lines: [`Me against the model, out of 9`, days > 1 ? `${days} days in a row` : "Can you read a grid better than a model?"],
          })}
        />
      </div>
      <p className="text-xs text-zinc-400">3 points for the right driver in the right place, 1 for a podium finisher in the wrong place. The model averages {doc.model_average.toFixed(1)} a race, and copying the first three on the grid {doc.grid_average.toFixed(1)}. It only used what was known before the start. {daily && "A new race arrives at midnight."}</p>
    </div>
  );
}
