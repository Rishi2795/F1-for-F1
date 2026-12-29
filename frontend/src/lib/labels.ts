export type Side = "right" | "left" | "top" | "bottom";
type Box = { x0: number; y0: number; x1: number; y1: number };

const TEXT_W = 24;
const TEXT_H = 12;
const DOT = 7;

/** Which side of its dot each name goes on so names do not overlap each other or another dot. A name with no free side is
 *  null: the dot still shows it on hover or focus. Points are in pixels. */
export function placeLabels(points: { x: number; y: number }[]): (Side | null)[] {
  const taken: Box[] = points.map((p) => ({ x0: p.x - DOT, y0: p.y - DOT, x1: p.x + DOT, y1: p.y + DOT }));
  const boxFor = (p: { x: number; y: number }, side: Side): Box => {
    const gap = DOT + 2;
    if (side === "right") return { x0: p.x + gap, y0: p.y - TEXT_H / 2, x1: p.x + gap + TEXT_W, y1: p.y + TEXT_H / 2 };
    if (side === "left") return { x0: p.x - gap - TEXT_W, y0: p.y - TEXT_H / 2, x1: p.x - gap, y1: p.y + TEXT_H / 2 };
    const y0 = side === "top" ? p.y - gap - TEXT_H : p.y + gap;
    return { x0: p.x - TEXT_W / 2, y0, x1: p.x + TEXT_W / 2, y1: y0 + TEXT_H };
  };
  return points.map((p) => {
    for (const side of ["right", "left", "top", "bottom"] as const) {
      const b = boxFor(p, side);
      if (taken.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)) continue;
      taken.push(b);
      return side;
    }
    return null;
  });
}

/** Heights for a column of names, moved down just enough that no two are closer than `gap`. */
export function spread(items: { id: string; y: number }[], gap: number): Map<string, number> {
  const out = new Map<string, number>();
  let last = -Infinity;
  for (const { id, y } of [...items].sort((a, b) => a.y - b.y)) {
    last = Math.max(y, last + gap);
    out.set(id, last);
  }
  return out;
}
