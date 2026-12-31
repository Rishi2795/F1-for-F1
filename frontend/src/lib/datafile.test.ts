import { describe, expect, it } from "vitest";
import { dataFile } from "./datafile";

describe("where the data lives", () => {
  it("maps every address the site asks for", () => {
    const expected: Record<string, string> = {
      "/seasons": "seasons.json",
      "/seasons/2026/races": "seasons/2026/races.json",
      "/seasons/2026/standings": "seasons/2026/standings.json",
      "/seasons/2026/team-pace": "teampace/2026.json",
      "/seasons/2026/duels": "duels/2026.json",
      "/seasons/2026/races/23": "seasons/2026/race_23.json",
      "/seasons/2026/races/07": "seasons/2026/race_7.json",
      "/seasons/2026/races/9/replay": "replay/2026/9.json",
      "/drivers/ver": "drivers/VER.json",
      "/ratings/model": "ratings/model.json",
      "/ratings/VER": "ratings/history/VER.json",
      "/predictions/next": "predictions/next.json",
      "/circuits/monte-carlo": "circuits/monte-carlo.json",
      "/simulator/model": "simulator/model.json",
      "/meta": "manifest.json",
    };
    for (const [path, file] of Object.entries(expected)) expect(dataFile(path), path).toBe(file);
  });

  it("refuses anything else, so no address can reach outside the data", () => {
    for (const path of ["/", "/seasons/abc/races", "/circuits/../manifest", "/circuits/..%2fnews", "/drivers/TOOLONG", "/predictions/secret"]) expect(dataFile(path), path).toBeNull();
  });
});
