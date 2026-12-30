import { describe, expect, it } from "vitest";
import { champions } from "./champions";
import { shortDate } from "./dates";
import { placeLabels, spread } from "./labels";
import { comingRace, raceOfTheSeason } from "./nextrace";
import { chanceAhead } from "./ratings";
import { wrap } from "./sharecard";
import type { DriverListEntry, RaceIndexEntry } from "../types/api";

const race = (round: number, date: string, status = "scheduled") => ({ round, date, data_status: status, sessions: [{ name: "Race", starts: `${date}T14:00:00Z` }] }) as unknown as RaceIndexEntry;
const driver = (code: string, titles: number, latest_season = 2026) => ({ code, name: code, titles, latest_season }) as DriverListEntry;

describe("the next race", () => {
  it("skips a race that has started but has no result yet", () => {
    const list = [race(3, "2027-04-20"), race(1, "2027-03-01", "ok"), race(2, "2027-04-01")];
    expect(comingRace(list, new Date("2027-03-20T00:00:00Z"))?.round).toBe(2);
    expect(comingRace(list, new Date("2027-04-01T15:00:00Z"))?.round).toBe(3);
    expect(comingRace(list, new Date("2027-12-01T00:00:00Z"))).toBeNull();
  });
});

describe("race of the season", () => {
  it("is the highest score among races that have one", () => {
    const scored = (round: number, excitement: number | null) => ({ round, excitement }) as RaceIndexEntry;
    expect(raceOfTheSeason([scored(1, 5), scored(2, 9.3), scored(3, null)])?.round).toBe(2);
    expect(raceOfTheSeason([scored(3, null)])).toBeNull();
  });
});

describe("the reign", () => {
  it("lists only drivers with two titles or more who are still racing, most titles first", () => {
    expect(champions([driver("AAA", 2), driver("BBB", 7), driver("CCC", 4, 2022), driver("DDD", 1)]).map((d) => d.code)).toEqual(["BBB", "AAA"]);
  });
});

describe("same car, who wins", () => {
  it("reads the published scale: 400 points is ten to one", () => {
    expect(chanceAhead(1500, 1500)).toBe(0.5);
    expect(chanceAhead(1900, 1500)).toBeCloseTo(10 / 11);
  });
});

describe("map names", () => {
  it("moves a name aside when its usual side is taken, and drops it when nothing is free", () => {
    expect(placeLabels([{ x: 100, y: 100 }, { x: 118, y: 100 }])).toEqual(["left", "right"]);
    const crowd = Array.from({ length: 9 }, (_, i) => ({ x: 100 + (i % 3) * 10, y: 100 + Math.floor(i / 3) * 10 }));
    expect(placeLabels(crowd)).toContain(null);
  });
});

describe("share cards", () => {
  it("wraps long titles and marks what was cut", () => {
    const measure = (s: string) => s.length;
    expect(wrap("one two three", 7, 3, measure)).toEqual(["one two", "three"]);
    expect(wrap("one two three four", 7, 2, measure)).toEqual(["one two", "three…"]);
  });
});

describe("small readability helpers", () => {
  it("writes dates the way people do", () => {
    expect(shortDate("2026-11-22")).toBe("22 Nov");
    expect(shortDate("2026-03-01", true)).toBe("1 Mar 2026");
    expect(shortDate("soon")).toBe("soon");
  });

  it("keeps names in a column apart", () => {
    const out = spread([{ id: "a", y: 10 }, { id: "b", y: 11 }, { id: "c", y: 60 }], 12);
    expect([out.get("a"), out.get("b"), out.get("c")]).toEqual([10, 22, 60]);
  });
});
