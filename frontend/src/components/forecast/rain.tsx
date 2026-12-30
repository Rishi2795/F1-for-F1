import { CloudRain, Sun } from "lucide-react";
import { pct } from "../../lib/forecast";
import type { RainChance } from "../../types/api";

/** The chance that a race needs wet tyres, in words. Shown in the last week before a race, when a forecast means something. */
export function Rain({ rain, className = "" }: { rain: RainChance | null | undefined; className?: string }) {
  if (!rain) return null;
  const Icon = rain.chance >= 0.3 ? CloudRain : Sun;
  return (
    <p className={`flex items-start gap-2 text-sm text-zinc-300 ${className}`}>
      <Icon aria-hidden="true" size={18} className={`mt-0.5 shrink-0 ${rain.chance >= 0.3 ? "text-sky-400" : "text-amber-300"}`} />
      <span>{rain.chance >= 0.6 ? "Expect a wet race" : rain.chance >= 0.3 ? "Rain could decide this one" : "Should stay dry"}: <b className="text-white">{pct(rain.chance)}</b> chance of needing wet tyres.</span>
    </p>
  );
}
