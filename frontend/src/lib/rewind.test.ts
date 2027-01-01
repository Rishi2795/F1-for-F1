import { describe, expect, it } from "vitest";
import { anotherRace, dayKey, raceOfTheDay, streak, type Plays } from "./rewind";
import type { RewindRace } from "../types/api";

const play = (race: string) => ({ race, codes: [], you: 1, model: 1 });
const races = Array.from({ length: 71 }, (_, i) => ({ season: 2024, round: i + 1 }) as RewindRace);

describe("the daily race", () => {
  it("is the same all day, and every race has its day before one repeats", () => {
    expect(raceOfTheDay(races, "2027-01-02")).toBe(raceOfTheDay(races, "2027-01-02"));
    const days = Array.from({ length: 71 }, (_, i) => dayKey(new Date(2027, 0, 1 + i)));
    expect(new Set(days.map((d) => raceOfTheDay(races, d)?.round)).size).toBe(71);
  });
  it("copes with any number of races", () => {
    for (let n = 1; n < 90; n++) expect(raceOfTheDay(races.slice(0, n), "2027-01-02")).toBeDefined();
    expect(raceOfTheDay([], "2027-01-02")).toBeUndefined();
  });
});

describe("the streak", () => {
  const plays: Plays = { "2026-12-30": play("a"), "2026-12-31": play("b"), "2027-01-01": play("c"), "2026-12-27": play("d"), "x:2024-3": play("2024-3") };
  it("counts days in a row, over a new year, and is not lost before today's race is played", () => {
    expect(streak(plays, "2027-01-01")).toBe(3);
    expect(streak(plays, "2027-01-02")).toBe(3);
    expect(streak(plays, "2027-01-03")).toBe(0);
    expect(streak({}, "2027-01-01")).toBe(0);
  });
});

describe("another race", () => {
  it("prefers one not played yet and never repeats the one on screen", () => {
    const three = races.slice(0, 3);
    const plays = { "x:2024-1": play("2024-1") };
    for (const p of [0, 0.5, 0.999]) expect(anotherRace(three, plays, "2024-2", p)?.round).toBe(3);
    const all = { a: play("2024-1"), b: play("2024-2"), c: play("2024-3") };
    expect(anotherRace(three, all, "2024-2", 0)?.round).toBe(1);
  });
});
