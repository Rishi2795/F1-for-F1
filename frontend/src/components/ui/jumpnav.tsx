import { chip } from "./chipstyle";

/** Chips that jump to the sections of a long page: one swipeable row on a phone. */
export function JumpNav({ items }: { items: { id: string; label: string }[] }) {
  const go = (id: string) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  };
  return (
    <nav aria-label="On this page" className="relative -mx-5 overflow-x-auto px-5 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
      <ul className="flex w-max gap-2 md:w-auto md:flex-wrap">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => go(item.id)} className={`${chip(false)} whitespace-nowrap`}>{item.label}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
