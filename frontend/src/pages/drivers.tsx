import { useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { prefetch } from "../lib/api";
import { ErrorState, Skeleton } from "../components/ui/states";
import { DriverSilhouette } from "../components/ui/driversilhouette";
import { ChampionBadge } from "../components/ui/championbadge";
import { chip } from "../components/ui/chipstyle";
import { readableOnDark } from "../lib/color";
import { framing, useDriverPhotos, type Photo } from "../lib/driverphotos";
import { portrait } from "../lib/headshots";
import type { DriverListEntry } from "../types/api";

type Show = "all" | "grid" | "champions";
const SHOW: { key: Show; label: string }[] = [
  { key: "all", label: "ALL" },
  { key: "grid", label: "ON THE GRID" },
  { key: "champions", label: "CHAMPIONS" },
];

export default function Drivers() {
  const { data, error, loading, reload } = useApi<DriverListEntry[]>("/drivers");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  useDocumentTitle("Drivers");
  const photos = useDriverPhotos();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const latest = Math.max(0, ...(data ?? []).map((d) => d.latest_season));
    return (data ?? [])
      .filter((d) => show === "all" || (show === "grid" ? d.latest_season === latest : (d.titles ?? 0) > 0))
      .filter((d) => d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q));
  }, [data, search, show]);

  return (
    <div className="min-h-screen py-8 text-zinc-200 md:py-14">
      <div className="page mb-5 space-y-3 text-center md:mb-10 md:space-y-4">
        <h1 className="text-4xl font-black uppercase italic tracking-tighter text-white md:text-7xl">The <span className="text-red-500">drivers</span></h1>
        <p className="text-sm text-zinc-400">Every driver on the grid since 2020, from official results and timing data.</p>
        <label className="sr-only" htmlFor="driver-search">
          Search drivers
        </label>
        <input
          id="driver-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search driver…"
          className="mx-auto w-full max-w-md rounded border border-white/10 bg-black px-4 py-3 text-sm outline-none focus:border-red-600"
        />
        <div role="group" aria-label="Which drivers" className="-mx-5 flex gap-2 overflow-x-auto px-5 pt-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
          {SHOW.map((s) => (
            <button key={s.key} type="button" aria-pressed={show === s.key} onClick={() => setShow(s.key)} className={chip(show === s.key)}>{s.label}</button>
          ))}
        </div>
      </div>

      {error && <ErrorState error={error} onRetry={reload} />}

      <div className="page grid grid-cols-3 gap-2 sm:gap-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {loading && Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-sm" />)}
        {filtered.map((d) => (
          <DriverCard key={d.code} d={d} photo={photos[d.code]} />
        ))}
      </div>
      {Object.keys(photos).length > 0 && (
        <details className="page mt-10 text-xs text-zinc-500">
          <summary className="cursor-pointer">Photo credits</summary>
          <ul className="mt-2 space-y-1">
            {Object.entries(photos).map(([code, p]) => (
              <li key={code}>
                {code}: © {p.credit}, {p.licenceUrl ? <a href={p.licenceUrl} className="underline" rel="noopener noreferrer">{p.licence}</a> : p.licence}
                {p.source ? <> · <a href={p.source} className="underline" rel="noopener noreferrer">Wikimedia Commons</a></> : null} · resized and cropped
              </li>
            ))}
          </ul>
        </details>
      )}
      {!loading && !error && filtered.length === 0 && (
        <p className="text-center text-sm text-zinc-500">No driver matches “{search}”.</p>
      )}
    </div>
  );
}

function DriverCard({ d, photo }: { d: DriverListEntry; photo?: Photo }) {
  const official = portrait(d.image, 4);
  const [failed, setFailed] = useState(false); // a portrait that does not load leaves the number design, not a broken picture
  const colour = `#${(d.team_color ?? "888888").replace("#", "")}`;
  const text = readableOnDark(colour);
  return (
    <Link
      to={`/driver/${d.code}`}
      onMouseEnter={() => prefetch(`/drivers/${d.code}`)}
      className="group relative block aspect-[3/4.3] overflow-hidden rounded-sm sm:aspect-[3/4] border border-white/10 bg-[#080808] transition-all duration-300 hover:-translate-y-1 hover:border-[var(--team)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
      style={{ "--team": colour, backgroundImage: `linear-gradient(165deg, ${colour}55 0%, ${colour}18 38%, #050505 78%)` } as CSSProperties}
    >
      {/* the number, huge and outlined: top-right behind a photo, or centred when there is no photo */}
      {d.number !== null && d.number !== undefined && (
        <span
          aria-hidden="true"
          className="f1-outline absolute -right-1 top-0 text-[4.6rem] font-black italic leading-none sm:-right-2 sm:top-1 sm:text-[9rem]"
          style={{ "--stroke": `${colour}66` } as CSSProperties}
        >
          {d.number}
        </span>
      )}
      {!photo && !(official && !failed) && <DriverSilhouette color={colour} className="absolute bottom-0 left-1/2 h-[86%] w-[92%] -translate-x-1/2" />}
      {!photo && official && !failed && (
        <img src={official} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="absolute bottom-0 left-1/2 h-[90%] w-auto max-w-none -translate-x-1/2 object-contain object-bottom" />
      )}
      {photo && <img src={`/drivers/${photo.file}`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: framing(photo, 0.75, 0.36) }} />}
      <span className="absolute left-1.5 top-1.5 z-10 rounded-sm border border-white/20 bg-black/40 px-1 py-0.5 font-mono text-[11px] sm:left-3 sm:top-3 sm:px-1.5 sm:text-[11px] font-bold tracking-widest text-zinc-200">{d.code}</span>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black via-black/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 z-10 space-y-1 p-2 sm:space-y-1.5 sm:p-4">
        <p className="flex items-center gap-1.5 sm:gap-2 text-[11px] font-semibold uppercase tracking-wider sm:text-xs" style={{ color: text }}>
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colour }} />
          <span className="truncate max-sm:text-[11px] max-sm:tracking-normal">{d.team ?? "—"}</span>
        </p>
        <h2 className="line-clamp-2 text-[12px] font-black leading-tight text-white sm:text-xl">{d.name}</h2>
        <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400 max-sm:hidden">
          <span>{d.latest_season === new Date().getFullYear() || d.latest_season >= 2026 ? `Raced ${d.latest_season}` : `Last raced ${d.latest_season}`}</span>
          {d.titles !== null && d.titles > 0 && <ChampionBadge titles={d.titles} compact />}
        </div>
      </div>
      {photo && <span className="absolute right-1.5 top-1.5 z-10 max-w-[80%] truncate rounded-sm bg-black/60 px-1.5 py-0.5 text-[11px] text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">© {photo.credit}</span>}
    </Link>
  );
}
