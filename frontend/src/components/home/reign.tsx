import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { DriverSilhouette } from "../ui/driversilhouette";
import { useApi } from "../../hooks/useApi";
import { useDriverImages } from "../../lib/driverimages";
import { COLOUR, GREY, reveal } from "../../lib/colourreveal";
import { hideBroken } from "../../lib/images";
import { champions, type Champion } from "../../lib/champions";
import type { DriverListEntry, DriverProfile } from "../../types/api";

/** Photographs used here in place of the official portrait. Temporary, like the others on this page, until the site has its own art. */
const PHOTOS: Record<string, string> = {
  VER: "https://i.pinimg.com/736x/2e/1f/a3/2e1fa3c0cc232ed9c7b5a3cab31b12e6.jpg",
  HAM: "https://i.pinimg.com/736x/96/8a/4a/968a4a1ae6eff274e6c7f28e8565af20.jpg",
};

function Card({ d, lead, most, i }: { d: Champion; lead: boolean; most: number; i: number }) {
  const still = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const photo = failed ? undefined : PHOTOS[d.code];
  const appear = { initial: still ? (false as const) : GREY, whileInView: COLOUR, viewport: { once: true, amount: 0.4 }, transition: reveal(i) };
  const years = useApi<DriverProfile>(`/drivers/${d.code}`).data?.title_years;
  const image = useDriverImages()(d.code, 6);
  const color = `#${(d.team_color ?? "888888").replace("#", "")}`;
  return (
    <li
      className={`relative min-h-0 overflow-hidden border border-white/10 bg-zinc-900 md:col-span-1 md:h-[var(--h)] md:flex-1 ${lead ? "col-span-2" : ""}`}
      style={{ "--h": `${50 + 50 * (d.titles / most)}%` } as React.CSSProperties}
    >
      <span aria-hidden="true" className="absolute inset-0" style={{ backgroundImage: `radial-gradient(ellipse 85% 75% at 50% 100%, ${color}77, transparent 72%)` }} />
      {photo ? <motion.img {...appear} src={photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover object-[50%_15%]" />
        : image?.kind === "official" ? <motion.img {...appear} src={image.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hideBroken} className="absolute inset-0 h-full w-full object-cover object-top" />
        : image?.kind === "licensed" ? <img src={`/drivers/${image.photo.file}`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover object-top" />
        : <DriverSilhouette color={color} className="absolute bottom-0 left-1/2 h-[80%] w-[90%] -translate-x-1/2" />}
      <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black via-black/10 to-transparent" />
      <div className="absolute inset-x-3 bottom-3 md:inset-x-4 md:bottom-4">
        <p className="text-xs text-red-300 md:text-sm">{d.titles === 1 ? "1 title" : `${d.titles} titles`}</p>
        <h3 className="text-lg font-black uppercase italic leading-none tracking-tighter text-white md:text-2xl">{d.name.split(" ").at(-1)}</h3>
        {years && <p className="mt-1 text-[11px] leading-snug text-zinc-300">{years.join(", ")}</p>}
      </div>
    </li>
  );
}

export function Reign() {
  const list = useApi<DriverListEntry[]>("/drivers").data;
  const shown = list ? champions(list) : [];
  return (
    <section data-scene data-title="The reign" className="home-scene relative flex h-[100svh] w-full flex-col overflow-hidden border-t border-white/5 bg-[#030303] px-6 pb-24 pr-10 pt-8 md:px-16 md:pb-12 md:pt-12">
      <p className="text-sm text-zinc-400">World champions on the current grid</p>
      <h2 className="text-5xl font-black uppercase italic leading-[0.85] tracking-tighter text-white md:text-8xl">The <span className="text-red-500">reign</span></h2>
      <ul className="mx-auto mt-6 grid min-h-0 w-full max-w-6xl flex-1 grid-cols-2 gap-2 md:flex md:max-h-[550px] md:items-end md:gap-4">
        {shown.map((d, i) => <Card key={d.code} d={d} i={i} lead={i === 0 && shown.length % 2 === 1} most={shown[0].titles} />)}
      </ul>
    </section>
  );
}
