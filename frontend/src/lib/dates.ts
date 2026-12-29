/** "2026-11-22" -> "22 Nov", or "22 Nov 2026" with the year. The date is a calendar day, so no time zone is involved. */
export function shortDate(iso: string, year = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: year ? "numeric" : undefined, timeZone: "UTC" });
}
