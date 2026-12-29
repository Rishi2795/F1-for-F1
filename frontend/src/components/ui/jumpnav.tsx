import { chip } from "./chipstyle";

/** Chips that jump to the sections of a long page. The row stays at the top of the screen while you read; `top` leaves room for a
 *  page that has a bar of its own there. */
export function JumpNav({ items, top = "top-0" }: { items: { id: string; label: string }[]; top?: string }) {
  const go = (id: string) => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  };
  return (
    <nav aria-label="On this page" className={`sticky ${top} z-30 -mx-5 overflow-x-auto border-b border-white/10 bg-[#050505]/95 px-5 py-2.5 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden`}>
      <ul className="flex w-max gap-2">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => go(item.id)} className={`${chip(false)} whitespace-nowrap`}>{item.label}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
