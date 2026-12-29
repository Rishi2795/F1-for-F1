import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../../hooks/useApi";
import { pct } from "../../lib/forecast";
import { comingRace } from "../../lib/nextrace";
import { countdown, raceStart, weekendRange } from "../../lib/schedule";
import { slugify } from "../../lib/slug";
import { readableOnDark } from "../../lib/color";
import type { SeasonList } from "../../lib/seasons";
import type { NextForecasts, RaceIndexEntry, TitleForecast } from "../../types/api";

const primary = "inline-flex items-center justify-center bg-red-500 px-5 py-3.5 text-sm font-bold text-black transition-colors hover:bg-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";
const secondary = "inline-flex items-center justify-center border border-white/25 px-5 py-3.5 text-sm font-bold text-white transition-colors hover:border-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600";

/** The site's tools on the next race, one screen: when it is, who should win, and a strategy to try. */
export function NextRace() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const season = useApi<SeasonList>("/seasons").data?.seasons[0];
  const calendar = useApi<{ races: RaceIndexEntry[] }>(season ? `/seasons/${season}/races` : null);
  const forecasts = useApi<NextForecasts>("/predictions/next");
  const title = useApi<TitleForecast>("/predictions/championship").data;
  const loading = !calendar.data && !calendar.error;
  const race = calendar.data ? comingRace(calendar.data.races, now) : null;
  const forecast = race ? forecasts.data?.races.find((r) => r.season === race.season && r.round === race.round) : undefined;
  const start = race ? raceStart(race) : null;
  const left = start ? countdown(start.getTime() - now.getTime()) : null;
  const champion = title?.clinched_driver ? title.drivers.find((d) => d.code === title.clinched_driver) : undefined;

  return (
    <section data-scene data-title="Next race" className="home-scene relative flex min-h-[100svh] w-full items-center overflow-hidden border-t border-white/5 bg-[#050505] px-6 py-8 pr-10 lg:px-24">
      <div className="mx-auto w-full max-w-[1100px] pb-20 md:pb-0">
        {loading ? <p role="status" className="text-zinc-400">Loading the next race…</p> : race ? (
          <div className="grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-16">
            <div>
              <p className="text-sm text-red-400">Next race · round {race.round} · {weekendRange(race)}</p>
              <h2 className="mt-2 text-4xl font-black uppercase italic leading-[0.95] tracking-tighter text-white md:text-7xl">{race.event_name}</h2>
              {left && (
                <dl className="mt-5 flex gap-6" aria-label={`Starts in ${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}>
                  {([["days", left.days], ["hours", left.hours], ["minutes", left.minutes]] as const).map(([unit, value]) => (
                    <div key={unit} className="flex flex-col-reverse">
                      <dt className="text-xs text-zinc-400">{unit}</dt>
                      <dd className="font-serif text-4xl text-white md:text-6xl">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            <div className="space-y-5">
              {forecast && (
                <div>
                  <h3 className="mb-2 text-sm text-zinc-400">Who the model expects to win</h3>
                  <ol className="space-y-2">
                    {forecast.drivers.slice(0, 3).map((d) => (
                      <li key={d.code} className="flex items-baseline justify-between gap-4 border-b border-white/10 pb-2" style={{ borderLeft: `3px solid ${readableOnDark(`#${(d.team_color ?? "888888").replace("#", "")}`)}`, paddingLeft: "0.75rem" }}>
                        <span className="text-lg text-white">{d.name}</span>
                        <span className="font-serif text-2xl text-white">{pct(d.win)}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                <Link to={`/simulation?circuit=${slugify(race.location)}&run=1`} className={primary}>Run a strategy here</Link>
                <Link to="/forecast" className={secondary}>See why</Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-3xl">
            <p className="text-sm text-red-400">{champion ? `The ${title?.season} title is decided` : "Between races"}</p>
            <h2 className="mt-2 text-4xl font-black uppercase italic leading-[0.95] tracking-tighter text-white md:text-7xl">{champion ? champion.name : "No race on the calendar yet"}</h2>
            <p className="mt-4 text-lg text-zinc-300">
              {champion ? `World champion with ${champion.points} points after round ${title?.as_of_round}. ` : ""}The next forecast appears with the next race. Until then, run any circuit yourself.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/simulation?run=1" className={primary}>Run a strategy</Link>
              <Link to="/standings" className={secondary}>Full standings</Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
