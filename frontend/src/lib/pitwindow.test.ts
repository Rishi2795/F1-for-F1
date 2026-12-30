import { describe, expect, it } from "vitest";
import { bestOption, stopWindows, undercutChance } from "./pitwindow";
import type { DriverRace, LapDoc } from "../types/api";

const LAPS = 40;
const codes = Array.from({ length: 10 }, (_, i) => `D${i}`);
/** Ten cars three seconds apart. D2 stops on lap 20; the back half already stopped on lap 10. */
const doc = (status: string[] = Array(LAPS).fill("G")) =>
  ({
    laps: LAPS, status, incidents: [], undercuts: [],
    drivers: codes.map((code, i) => ({ code, gap: Array.from({ length: LAPS }, (_, n) => i * 3 + (i >= 5 && n + 1 >= 10 ? 20 : 0) + (i === 2 && n + 1 >= 20 ? 20 : 0)) })),
  }) as unknown as LapDoc;
const stint = (lap_end: number, laps: number, compound: string) => ({ lap_end, laps, compound });
const drivers = codes.map((driver_code, i) => ({
  driver_code,
  lap_positions: Array(LAPS).fill(i + 1),
  stints: i === 2 ? [stint(20, 20, "MEDIUM"), stint(40, 20, "HARD")] : i >= 5 ? [stint(10, 10, "SOFT"), stint(40, 30, "HARD")] : [stint(40, 40, "HARD")],
})) as unknown as DriverRace[];
const loss = { seconds: 20, undercut: [1, -2, 0.5, -0.4, 0.9, 0.1] };

describe("the pit window", () => {
  const [window] = stopWindows(doc(), drivers, "D2", loss);

  it("covers the laps a driver could have stopped on, up to the real stop", () => {
    expect(window.actual).toBe(20);
    expect(window.options[0].lap).toBe(5);
    expect(window.options.at(-1)?.lap).toBe(20);
  });

  it("counts the cars a stop drops behind, and who is around it", () => {
    const early = window.options.find((o) => o.lap === 6)!; // nobody else has stopped: 6 + 20 = 26 s, behind D8
    expect([early.place, early.ahead?.code, early.behind?.code]).toEqual([9, "D8", "D9"]);
    const late = window.options.find((o) => o.lap === 18)!; // the back half has stopped: only D0, D1, D3 and D4 are in front
    expect(late.place).toBe(5);
    expect(late.ahead?.gap).toBeCloseTo(14);
    expect(bestOption(window.options).place).toBe(5);
  });

  it("does not guess around a safety car", () => {
    const status = Array(LAPS).fill("G");
    status[8] = "SC";
    const [w] = stopWindows(doc(status), drivers, "D2", loss);
    expect(w.neutral).toEqual([8, 9, 10]);
    expect(w.options.some((o) => w.neutral.includes(o.lap))).toBe(false);
  });

  it("an undercut is likelier from close behind", () => {
    expect(undercutChance(loss.undercut, 0.8, 2, 15, "HARD")).toBeGreaterThan(undercutChance(loss.undercut, 4, 2, 15, "HARD"));
    expect(window.options.find((o) => o.lap === 12)?.undercut?.code).toBe("D1");
  });

  it("has nothing to say about a car that never stopped", () => {
    expect(stopWindows(doc(), drivers, "D0", loss)).toEqual([]);
  });
});
