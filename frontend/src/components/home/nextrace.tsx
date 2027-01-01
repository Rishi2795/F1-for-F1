import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Clapperboard, Gamepad2, Target, Trophy, type LucideIcon } from "lucide-react";
import { useApi } from "../../hooks/useApi";
import { Rain } from "../forecast/rain";
import { DriverAvatar } from "../ui/driveravatar";
import { DriverSilhouette } from "../ui/driversilhouette";
import { useDriverImages } from "../../lib/driverimages";
import { pct, reviewSummary } from "../../lib/forecast";
import { comingRace, raceOfTheSeason } from "../../lib/nextrace";
import { countdown, raceStart, sessionTime, weekendRange } from "../../lib/schedule";
import { slugify } from "../../lib/slug";
import { readableOnDark } from "../../lib/color";
import type { SeasonList } from "../../lib/seasons";
import type { CircuitDoc, DriverProfile, ForecastReviewRow, NextForecasts, RaceForecast, RaceIndexEntry, TitleDriver, TitleForecast } from "../../types/api";

const hex = (color: string | null | undefined) => readableOnDark(`#${(color ?? "888888").replace("#", "")}`);
const short = (event: string) => event.replace(" Grand Prix", "");

/** The section after the hero, always about now: the next race while there is one, the season just finished when there is not. */
export function NextRace() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const season = useApi<SeasonList>("/seasons").data?.seasons[0];
  const calendar = useApi<{ races: RaceIndexEntry[] }>(season ? `/seasons/${season}/races` : null);
  const forecasts = useApi<NextForecasts>("/predictions/next").data;
  const title = useApi<TitleForecast>("/predictions/championship").data;
  const races = calendar.data?.races ?? [];
  const race = comingRace(races, now);
  const forecast = race ? forecasts?.races.find((r) => r.season === race.season && r.round === race.round) : undefined;
  const loading = !calendar.data && !calendar.error;

  return (
    <section data-scene data-title="Next race" className="home-scene relative flex min-h-[100svh] w-full flex-col justify-center overflow-hidden border-t border-white/5 bg-[#050505]">
      {loading ? <p role="status" className="px-6 text-zinc-400 lg:px-24">Loading the season…</p>
        : race ? <Upcoming race={race} forecast={forecast} now={now} />
        : <SeasonStory title={title} races={races} />}
    </section>
  );
}

/** One of the three things to do next: a whole-card link. */
function Action({ to, Icon, label, text, color, primary = false }: { to: string; Icon: LucideIcon; label: string; text: ReactNode; color: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={`group flex items-center gap-3 border px-3 py-2.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white md:gap-4 md:p-5 ${primary ? "border-red-500 bg-red-500 text-black hover:bg-red-400" : "border-white/15 bg-[#0a0a0a]/90 text-white hover:border-white/60 hover:bg-[#161616]"}`}
    >
      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border md:h-11 md:w-11" style={primary ? { borderColor: "#00000055" } : { borderColor: color, color }}><Icon size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold md:text-base">{label}</span>
        <span className={`block text-xs leading-snug md:text-sm ${primary ? "text-black/80" : "text-zinc-400"}`}>{text}</span>
      </span>
      <ArrowRight aria-hidden="true" size={18} className="shrink-0 transition-transform duration-300 group-hover:translate-x-1" />
    </Link>
  );
}

const FRAME = "relative z-10 mx-auto w-full max-w-[1240px] px-5 pb-20 pr-9 pt-6 md:px-12 md:pb-24 md:pt-10 lg:px-16";
const ACTIONS = "mt-4 grid gap-2 md:mt-8 md:grid-cols-3 md:gap-4";

function SeasonStory({ title, races }: { title: TitleForecast | null; races: RaceIndexEntry[] }) {
  const champion = title?.clinched_driver ? title.drivers.find((d) => d.code === title.clinched_driver) : undefined;
  const review = useApi<ForecastReviewRow[]>("/predictions/review").data;
  const model = review?.length ? reviewSummary(review) : null;
  const best = raceOfTheSeason(races);
  const color = hex(champion?.team_color);
  return (
    <>
      {champion && <ChampionBackdrop champion={champion} season={title!.season} color={color} />}
      <div className={FRAME}>
        {champion && title ? <ChampionFacts champion={champion} title={title} color={color} /> : (
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-red-400">Between races</p>
            <h2 className="mt-2 text-4xl font-black uppercase italic leading-[0.95] tracking-tighter text-white md:text-7xl">Make your own race</h2>
            <p className="mt-3 text-zinc-300 md:text-lg">The next forecast appears with the next race. Until then, every circuit is open.</p>
          </div>
        )}
        <div className={ACTIONS}>
          <Action primary to="/simulation?run=1" Icon={Gamepad2} label="Run a strategy" text="Pick the stops and race it 500 times" color="#fff" />
          {best && <Action to={`/race/${best.season}/${best.round}`} Icon={Clapperboard} label="Race of the season" text={<>{short(best.event_name)}, <b className="text-white">{(best.excitement as number).toFixed(1)}</b> out of 10 for excitement</>} color="#fbbf24" />}
          <Action to="/play" Icon={Target} label="Beat the model" text={model ? <>A new mystery race every day. It had the winner in its top three in <b className="text-white">{model.top3} of the last {model.races}</b></> : "A new mystery race every day"} color="#38bdf8" />
        </div>
      </div>
    </>
  );
}

/** The champion, large, in a wash of their team's colour, with the year standing behind them. */
function ChampionBackdrop({ champion, season, color }: { champion: TitleDriver; season: number; color: string }) {
  const image = useDriverImages()(champion.code, 6);
  const [failed, setFailed] = useState(false);
  const src = failed || !image ? null : image.kind === "official" ? image.url : `/drivers/${image.photo.file}`;
  return (
    <div aria-hidden="true" className="absolute inset-0">
      <span className="absolute inset-0" style={{ backgroundImage: `radial-gradient(ellipse 60% 75% at 78% 45%, ${color}55, transparent 70%)` }} />
      <span className="absolute -right-3 top-2 select-none text-[34vw] font-black italic leading-none tracking-tighter text-transparent md:right-2 md:top-6 md:text-[25vw]" style={{ WebkitTextStroke: `2px ${color}66` } as CSSProperties}>{season}</span>
      <span className="absolute -right-10 top-0 h-[44svh] w-[78vw] md:right-[2%] md:top-auto md:bottom-0 md:h-[88svh] md:w-[46vw]">
        {src ? <img src={src} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-contain object-bottom [mask-image:linear-gradient(to_bottom,#000_55%,transparent)] md:object-top md:[mask-image:none]" />
          : <DriverSilhouette color={color} className="absolute bottom-0 left-1/2 h-[85%] w-auto -translate-x-1/2" />}
      </span>
      <span className="absolute inset-0 bg-gradient-to-t from-[#050505] from-30% via-[#050505]/50 via-60% to-transparent md:from-10% md:via-transparent" />
      <span className="absolute inset-y-0 left-0 hidden w-3/5 bg-gradient-to-r from-[#050505] via-[#050505]/80 to-transparent md:block" />
    </div>
  );
}

function ChampionFacts({ champion, title, color }: { champion: TitleDriver; title: TitleForecast; color: string }) {
  const wins = useApi<DriverProfile>(`/drivers/${champion.code}`).data?.seasons.find((s) => s.season === title.season)?.wins;
  const top = useMemo(() => [...title.drivers].sort((a, b) => b.points - a.points).slice(0, 3), [title]);
  const margin = top.length > 1 ? top[0].points - top[1].points : null;
  const facts = [["points", champion.points], ["wins", wins], ["clear of second", margin]].filter((f): f is [string, number] => typeof f[1] === "number");
  const names = champion.name.split(" ");
  return (
    <div className="max-w-xl pt-[24svh] md:pt-0 max-md:[@media(max-height:700px)]:pt-[19svh]">
      <p className="flex items-center gap-2 text-sm font-semibold" style={{ color }}><Trophy aria-hidden="true" size={16} /> {title.season} world champion</p>
      <h2 className="mt-1.5 uppercase italic leading-[0.88] tracking-tighter text-white md:mt-3">
        {names.length > 1 && <span className="block text-xl font-bold md:text-3xl">{names.slice(0, -1).join(" ")} </span>}
        <span className="block text-5xl font-black md:text-[5.5rem]">{names.at(-1)}</span>
      </h2>
      <dl className="mt-3 flex gap-6 md:mt-6 md:gap-10">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-xs text-zinc-400 md:text-sm">{label}</dt>
            <dd className="font-serif text-3xl leading-tight text-white md:text-5xl">{value}</dd>
          </div>
        ))}
      </dl>
      <ol aria-label={`${title.season} championship, top three`} className="mt-3 space-y-1.5 md:mt-7 md:space-y-3 [@media(max-height:700px)]:hidden">
        {top.map((d, i) => (
          <li key={d.code}>
            <Link to={`/driver/${d.code}`} className="group grid grid-cols-[1.25rem_7rem_1fr_2.5rem] items-center gap-2 text-sm md:grid-cols-[1.5rem_9rem_1fr_3rem] md:text-base">
              <span className="font-black italic text-zinc-400">{i + 1}</span>
              <span className="truncate font-semibold text-white group-hover:underline">{d.name.split(" ").at(-1)}</span>
              <span aria-hidden="true" className="h-1.5 bg-white/10"><span className="f1-grow-x block h-full" style={{ width: `${(d.points / top[0].points) * 100}%`, backgroundColor: hex(d.team_color) }} /></span>
              <span className="text-right font-serif text-white">{d.points}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Upcoming({ race, forecast, now }: { race: RaceIndexEntry; forecast?: RaceForecast; now: Date }) {
  const slug = slugify(race.location);
  const outline = useApi<CircuitDoc>(`/circuits/${slug}`).data?.outline?.points;
  const start = raceStart(race);
  const left = start ? countdown(start.getTime() - now.getTime()) : null;
  const session = race.sessions?.find((s) => new Date(s.starts).getTime() > now.getTime());
  const widest = forecast?.drivers[0]?.win || 1;
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0">
        <span className="absolute inset-0 bg-[radial-gradient(ellipse_55%_70%_at_76%_42%,rgba(220,38,38,0.28),transparent_70%)]" />
        {outline && <TrackLine points={outline} />}
        <span className="absolute inset-0 bg-gradient-to-t from-[#050505] from-15% to-transparent md:bg-gradient-to-r md:from-[#050505] md:from-20% md:via-[#050505]/60" />
      </div>
      <div className={FRAME}>
        <div className="grid gap-5 md:grid-cols-[1.2fr_1fr] md:items-end md:gap-14">
          <div>
            <p className="text-sm font-semibold text-red-400">Next race · round {race.round} · {weekendRange(race)}</p>
            <h2 className="mt-2 text-[2.6rem] font-black uppercase italic leading-[0.9] tracking-tighter text-white md:text-7xl">{race.event_name}</h2>
            {left && (
              <dl className="mt-4 grid max-w-md grid-cols-3 gap-px border border-white/15 bg-white/15 md:mt-8" aria-label={`Starts in ${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}>
                {([["days", left.days], ["hours", left.hours], ["minutes", left.minutes]] as const).map(([unit, value]) => (
                  <div key={unit} className="flex flex-col-reverse bg-[#050505]/85 px-3 py-2 md:px-5 md:py-4">
                    <dt className="text-xs text-zinc-400 md:text-sm">{unit}</dt>
                    <dd className="font-serif text-4xl leading-none text-white md:text-6xl">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {session && <p className="mt-3 text-sm text-zinc-300">{session.name === "Race" ? "Lights out" : `Next on track: ${session.name}`}, {sessionTime(session)}</p>}
            <Rain rain={forecast?.rain} className="mt-2" />
          </div>
          {forecast && (
            <div className="md:border md:border-white/10 md:bg-[#050505]/85 md:p-6">
              <h3 className="mb-2 text-sm font-semibold text-zinc-300 md:mb-4">Who the model expects to win</h3>
              <ol className="space-y-2 md:space-y-4">
                {forecast.drivers.slice(0, 3).map((d) => (
                  <li key={d.code} className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-x-3">
                    <DriverAvatar code={d.code} color={d.team_color} size={40} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-white md:text-lg">{d.name}</span>
                      <span aria-hidden="true" className="mt-1 block h-1.5 bg-white/10"><span className="f1-grow-x block h-full" style={{ width: `${(d.win / widest) * 100}%`, backgroundColor: hex(d.team_color) }} /></span>
                    </span>
                    <span className="font-serif text-2xl text-white md:text-4xl">{pct(d.win)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
        <div className={ACTIONS}>
          <Action primary to={`/simulation?circuit=${slug}&run=1`} Icon={Gamepad2} label="Run a strategy here" text={`Race ${short(race.event_name)} 300 times`} color="#fff" />
          <Action to="/play" Icon={Trophy} label="Beat the model" text="Lock in your podium before race day" color="#fbbf24" />
          <Action to="/forecast" Icon={Target} label="See why" text="What raises and lowers each driver's odds" color="#38bdf8" />
        </div>
      </div>
    </>
  );
}

/** The circuit itself, drawing itself in behind the text. */
function TrackLine({ points }: { points: number[][] }) {
  const d = useMemo(() => `${points.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ")} Z`, [points]);
  return (
    <svg viewBox="-40 -40 1080 1080" focusable="false" className="absolute -right-16 top-4 h-[46svh] w-[90vw] opacity-80 md:-right-10 md:top-[4svh] md:h-[80svh] md:w-[60vw]">
      <path d={d} fill="none" stroke="#dc2626" strokeOpacity="0.22" strokeWidth="44" strokeLinejoin="round" />
      <path d={d} pathLength={1} fill="none" stroke="#ef4444" strokeWidth="9" strokeLinejoin="round" strokeLinecap="round" className="f1-draw" />
      <circle cx={points[0][0]} cy={points[0][1]} r="16" fill="#fff" />
    </svg>
  );
}
