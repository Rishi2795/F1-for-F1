/** Where each address of the API lives among the published files, so the site can read them directly from its own host.
 *  The API (backend/app/routers) maps the same addresses to the same files. Null for an address neither knows. */
const ROUTES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^\/seasons$/, () => "seasons.json"],
  [/^\/seasons\/(\d{4})\/(races|standings)$/, (m) => `seasons/${m[1]}/${m[2]}.json`],
  [/^\/seasons\/(\d{4})\/team-pace$/, (m) => `teampace/${m[1]}.json`],
  [/^\/seasons\/(\d{4})\/duels$/, (m) => `duels/${m[1]}.json`],
  [/^\/seasons\/(\d{4})\/races\/(\d{1,2})$/, (m) => `seasons/${m[1]}/race_${Number(m[2])}.json`],
  [/^\/seasons\/(\d{4})\/races\/(\d{1,2})\/(laps|telemetry|replay|incidents)$/, (m) => `${m[3]}/${m[1]}/${Number(m[2])}.json`],
  [/^\/drivers$/, () => "drivers/index.json"],
  [/^\/drivers\/([A-Za-z]{3})$/, (m) => `drivers/${m[1].toUpperCase()}.json`],
  [/^\/ratings$/, () => "ratings/current.json"],
  [/^\/ratings\/model$/, () => "ratings/model.json"],
  [/^\/ratings\/([A-Za-z]{3})$/, (m) => `ratings/history/${m[1].toUpperCase()}.json`],
  [/^\/predictions\/(next|championship|review|rewind|model)$/, (m) => `predictions/${m[1]}.json`],
  [/^\/circuits$/, () => "circuits/index.json"],
  [/^\/circuits\/([a-z0-9-]{2,60})$/, (m) => `circuits/${m[1]}.json`],
  [/^\/coverage$/, () => "coverage.json"],
  [/^\/meta$/, () => "manifest.json"],
  [/^\/news$/, () => "news.json"],
  [/^\/simulator\/model$/, () => "simulator/model.json"],
];

export function dataFile(path: string): string | null {
  for (const [pattern, file] of ROUTES) {
    const match = path.match(pattern);
    if (match) return file(match);
  }
  return null;
}
