/** The site's own artwork: a night circuit as light trails. Drawn here, so it needs no photograph and no other site. */
export function SpeedArt({ color = "#dc2626", seed = 0, className = "" }: { color?: string; seed?: number; className?: string }) {
  const trails = Array.from({ length: 16 }, (_, i) => {
    const k = (i * 37 + seed * 53) % 100;
    const y = 18 + i * 5.2;
    const bend = 26 + ((k * 7) % 40);
    return { d: `M-10 ${y + 42} C ${bend} ${y + 34}, ${bend + 22} ${y - 6}, 170 ${y - 26 + (k % 9)}`, w: 0.25 + (k % 5) * 0.16, o: 0.18 + (k % 7) * 0.09, white: k % 4 === 0 };
  });
  return (
    <svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className={className}>
      <rect width="160" height="100" fill="#070707" />
      {trails.map((t, i) => <path key={i} d={t.d} fill="none" stroke={t.white ? "#ffffff" : color} strokeWidth={t.w} strokeOpacity={t.o} strokeLinecap="round" />)}
    </svg>
  );
}
