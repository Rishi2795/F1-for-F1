import { describe, expect, it } from "vitest";
import { K, MODEL } from "./fixture";
import { forWeekend } from "./weekend";
import type { SimModel } from "./types";
import type { RaceForecast } from "../../types/api";

const codes = Array.from({ length: 12 }, (_, i) => `D${i}`);
const model: SimModel = { ...MODEL, teams: [{ name: "T", offset_s: 0, color: null }], drivers: codes.map((code) => ({ code, name: code, team: "T", offset_s: 0, color: null, races: 20 })) };
const race = (over: Partial<RaceForecast> = {}) =>
  ({ event_name: K.name, mode: "post_qualifying", drivers: codes.map((code, i) => ({ code, grid: 12 - i, quali_gap: (11 - i) * 0.1 })), ...over }) as unknown as RaceForecast;

describe("simulating a real weekend", () => {
  it("uses the real grid and the pace qualifying showed", () => {
    const out = forWeekend(model, K, race()) as SimModel;
    expect(out.grid?.[0]).toBe("D11");
    const pace = new Map(out.drivers.map((d) => [d.code, d.offset_s]));
    expect(pace.get("D11")).toBeLessThan(pace.get("D0") as number);
  });

  it("changes nothing before qualifying, or for another circuit", () => {
    expect(forWeekend(model, K, race({ mode: "pre_qualifying" }))).toBeNull();
    expect(forWeekend(model, K, race({ event_name: "Another Grand Prix" }))).toBeNull();
    expect(forWeekend(model, K, undefined)).toBeNull();
  });
});
