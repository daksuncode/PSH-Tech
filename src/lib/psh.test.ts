import { describe, expect, it } from "vitest";
import { calibrateRecent, forecastDays, monthKey, panelOrientation, recentDays, trendMonths, distanceM, ringAreaM2 } from "./psh";

describe("recentDays", () => {
  const normal = { annual: 5, monthly: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };
  const day = (date: string, w: (number | null)[]) => w.map((x, h) => [`${date}T${String(h).padStart(2, "0")}:00`, x] as const);

  it("sums hourly W/m² into PSH, fills a lone gap from its neighbours, drops gappy days", () => {
    const hours = [
      ...day("2026-09-30", [0, 1000, 2000, null, 1000, 0]), // gap filled with (2000 + 1000) / 2
      ...day("2026-10-01", [0, null, null, null, 500, 0]), // 3 gaps: dropped
      ...day("2026-10-02", [0, 3000, 3000, 0]),
    ];
    const days = recentDays(
      { time: hours.map(([t]) => t), shortwave_radiation: hours.map(([, x]) => x) },
      normal,
    );
    expect(days).toEqual([
      { date: "2026-09-30", psh: 5.5, normal: 9 },
      { date: "2026-10-02", psh: 6, normal: 10 },
    ]);
  });
});

describe("forecastDays", () => {
  it("applies other losses and the Faiman cell temperature per hour", () => {
    const days = forecastDays(
      {
        time: ["2026-10-18T11:00", "2026-10-18T12:00", "2026-10-19T12:00"],
        global_tilted_irradiance: [1000, 0, 500],
        temperature_2m: [25, 28, 30],
        wind_speed_10m: [0, 3, 0],
      },
      2,
    );
    // Day 1, calm: cell 25 + 1000/25 = 65 °C → factor 1 − 0.004·40 = 0.84; 2 kWp × 1 × 0.9 × 0.84.
    expect(days[0].kwh).toBeCloseTo(1.512);
    expect(days[0].tempLoss).toBeCloseTo(0.16);
    expect(days[0].cellMax).toBeCloseTo(65);
    expect(days[0].airMax).toBe(28);
    // Day 2: cell 30 + 500/25 = 50 °C → factor 0.9; 2 × 0.5 × 0.9 × 0.9.
    expect(days[1].kwh).toBeCloseTo(0.81);
    expect(days[1].irradiation).toBeCloseTo(0.5);
  });

  it("cools the panel with wind", () => {
    const [day] = forecastDays(
      { time: ["2026-10-18T12:00"], global_tilted_irradiance: [1000], temperature_2m: [25], wind_speed_10m: [5] },
      1,
    );
    expect(day.cellMax).toBeCloseTo(25 + 1000 / (25 + 6.84 * 5));
    expect(day.windDay).toBe(5);
  });

  it("runs roof-mounted panels hotter", () => {
    const h = { time: ["2026-10-18T12:00"], global_tilted_irradiance: [1000], temperature_2m: [25], wind_speed_10m: [0] };
    expect(forecastDays(h, 1, 0.8)[0].cellMax).toBeCloseTo(25 + 1000 / 20);
  });
});

describe("panelOrientation", () => {
  it("faces the equator with at least 10° tilt", () => {
    expect(panelOrientation(-6.9)).toEqual({ tilt: 10, azimuth: 180 });
    expect(panelOrientation(3.6)).toEqual({ tilt: 10, azimuth: 0 });
    expect(panelOrientation(-10.4)).toEqual({ tilt: 10, azimuth: 180 });
  });
});

describe("trendMonths", () => {
  const clim = { JAN: 4, FEB: 4, MAR: 4, APR: 4, MAY: 4, JUN: 4, JUL: 4, AUG: 4, SEP: 5, OCT: 5, NOV: 5, DEC: 5 };
  const days = (ym: string, n: number, v: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`${ym}${String(i + 1).padStart(2, "0")}`, v]));
  const today = new Date(2026, 9, 18); // 18 Oct 2026

  it("puts 12 complete past months before this month and the next 11", () => {
    const months = trendMonths(today, {}, clim, null);
    expect(months.map((m) => m.month).slice(0, 2)).toEqual(["2025-10", "2025-11"]);
    expect(months[11].month).toBe("2026-09");
    expect(months[12].month).toBe("2026-10");
    expect(months[23].month).toBe("2027-09");
    expect(months.every((m) => m.kind === "normal" && m.anomaly === 0)).toBe(true);
  });

  it("takes past anomalies from NASA daily vs NASA climatology, skipping fill values and thin months", () => {
    const daily = { ...days("202509", 30, 5.5), "20250915": -999, ...days("202608", 19, 6) };
    const months = trendMonths(today, daily, clim, null);
    expect(months.find((m) => m.month === "2025-09")).toBeUndefined(); // before the window
    const sep = trendMonths(new Date(2026, 8, 1), daily, clim, null)[0]; // Sep 2025 opens the window seen from Sep 2026
    expect(sep).toMatchObject({ month: "2025-09", kind: "observed" });
    expect(sep.anomaly).toBeCloseTo(0.1); // 5.5 vs 5, the −999 day ignored
    expect(months[10]).toEqual({ month: "2026-08", kind: "normal", anomaly: 0 }); // only 19 days
  });

  it("turns SEAS5 anomalies into ratios against the model's own climatology", () => {
    const seasonal = {
      time: ["2026-10-01", "2026-11-01"],
      shortwave_radiation_mean: [110, 90],
      shortwave_radiation_anomaly: [10, -10],
    };
    const months = trendMonths(today, {}, clim, seasonal);
    expect(months[12]).toMatchObject({ month: "2026-10", kind: "forecast" });
    expect(months[12].anomaly).toBeCloseTo(0.1); // 110 vs 100
    expect(months[13].anomaly).toBeCloseTo(-0.1); // 90 vs 100
    expect(months[14]).toMatchObject({ kind: "normal", anomaly: 0 });
  });
});

describe("calibrateRecent", () => {
  const clim = { OCT: 5 } as Record<string, number>;
  const sat = Array.from({ length: 10 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, "0")}`, psh: 6.6, normal: 6 }));

  it("divides out the satellite/NASA ratio and applies the anomaly to the chosen normal", () => {
    // Satellite reads 10 % above NASA on the shared days (1–7 Oct); NASA has nothing after that.
    const daily = Object.fromEntries(sat.slice(0, 7).map((d) => [d.date.replaceAll("-", ""), 6]));
    const { days, ratio } = calibrateRecent(sat, daily, clim);
    expect(ratio).toBeCloseTo(1.1);
    expect(days.map((d) => d.date)).toEqual(sat.slice(-7).map((d) => d.date));
    // 6.6 / 1.1 = 6 on NASA's scale = +20 % vs NASA's 5 → 6 × 1.2 on the chosen normal.
    expect(days[0].psh).toBeCloseTo(7.2);
  });

  it("keeps raw values without a week of overlap", () => {
    const { days, ratio } = calibrateRecent(sat, { "20261001": 6 }, clim);
    expect(ratio).toBeNull();
    expect(days[0].psh).toBe(6.6);
  });
});

describe("monthKey", () => {
  it("crosses year boundaries", () => {
    expect(monthKey(new Date(2026, 0, 31), -1)).toBe("2025-12");
    expect(monthKey(new Date(2026, 11, 1), 1)).toBe("2027-01");
  });
});

describe("distanceM", () => {
  it("measures edges along both axes", () => {
    expect(distanceM([110, 0], [110.001, 0])).toBeCloseTo(111.32, 1);
    expect(distanceM([110, -7], [110, -6.999])).toBeCloseTo(110.54, 1);
    // A degree of longitude shrinks away from the equator.
    expect(distanceM([110, -7], [110.001, -7])).toBeCloseTo(111.32 * Math.cos((7 * Math.PI) / 180), 1);
  });
});

describe("ringAreaM2", () => {
  it("measures a small square near the equator", () => {
    // 0.001° × 0.001° at the equator ≈ 111.32 m × 110.54 m.
    const ring: [number, number][] = [[110, 0], [110.001, 0], [110.001, 0.001], [110, 0.001]];
    expect(ringAreaM2(ring)).toBeCloseTo(111.32 * 110.54, -1);
  });

  it("ignores winding order and needs three corners", () => {
    const cw: [number, number][] = [[110, -7], [110, -6.999], [110.001, -6.999], [110.001, -7]];
    expect(ringAreaM2(cw)).toBeCloseTo(ringAreaM2([...cw].reverse()), 6);
    expect(ringAreaM2(cw.slice(0, 2))).toBe(0);
  });
});
