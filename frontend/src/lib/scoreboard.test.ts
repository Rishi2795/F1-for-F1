import { describe, expect, it } from "vitest";
import { movers, multiplier, swing } from "./forecast";
import { picksClosed, tally } from "./picks";
import { resultSeasons } from "./seasons";
import type { ForecastDriver } from "../types/api";

const driver = (code: string, win: number, before?: number) => ({ code, win, win_before: before }) as ForecastDriver;

describe("forecast explanations", () => {
  it("reads a strength as a multiplier", () => {
    expect(multiplier(Math.log(2))).toBe("×2.0");
    expect(multiplier(-Math.log(3))).toBe("÷3.0");
    expect(multiplier(0.01)).toBe("no effect");
  });

  it("ranks the biggest moves and ignores noise and unknowns", () => {
    const list = [driver("AAA", 0.3, 0.2), driver("BBB", 0.1, 0.35), driver("CCC", 0.2, 0.201), driver("DDD", 0.4)];
    expect(movers(list).map((d) => d.code)).toEqual(["BBB", "AAA"]);
    expect(swing(list[3])).toBeNull();
  });
});

describe("you against the model", () => {
  it("closes picks when race day begins", () => {
    expect(picksClosed("2027-03-07", new Date("2027-03-06T23:00:00Z"))).toBe(false);
    expect(picksClosed("2027-03-07", new Date("2027-03-07T00:00:00Z"))).toBe(true);
  });

  it("adds up a running score", () => {
    expect(tally([{ you: 4, model: 2 }, { you: 1, model: 1 }, { you: 0, model: 3 }])).toEqual({ races: 3, you: 5, model: 6, won: 1, drawn: 1, lost: 1 });
  });

  it("opens result pages on a season that has results", () => {
    expect(resultSeasons({ seasons: [2027, 2026], raced: [2026] })).toEqual([2026]);
    expect(resultSeasons({ seasons: [2026] })).toEqual([2026]);
  });
});
