import { chip } from "./chipstyle";

/** A row of season chips, newest first. */
export function SeasonChips({ seasons, value, onChange }: { seasons: number[]; value: number; onChange: (season: number) => void }) {
  return (
    <div role="group" aria-label="Season" className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden">
      {[...seasons].sort((a, b) => b - a).map((s) => (
        <button key={s} type="button" aria-pressed={s === value} onClick={() => onChange(s)} className={`${chip(s === value)} shrink-0`}>{s}</button>
      ))}
    </div>
  );
}
