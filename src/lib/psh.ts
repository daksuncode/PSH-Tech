// Peak Sun Hours (PSH) helpers.
//
// PSH = daily solar irradiation on a horizontal surface (kWh/m²/day) divided by
// the 1 kW/m² standard test irradiance, so the number is the same; only the
// unit changes to "hours/day".

import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { Topology } from "topojson-specification";
import { feature } from "topojson-client";
import { gsaMonthlyEstimate } from "../../shared/gsa";
import { PLN_TARIFF_B2, PLN_TARIFF_I3, PLN_TARIFF_R1 } from "../../shared/tariff";
import type { TrendMonth } from "../../shared/protocol";
import { pick } from "./i18n";

export const MONTHS: readonly string[] = pick({
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  id: ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"],
});

export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Period selector: 0 = annual average, 1..12 = month. */
export type Period = number;

/** Climatology for one location: annual mean followed by Jan..Dec. */
export type Climatology = {
  annual: number;
  monthly: number[];
};

/** Administrative level shown on the map. */
export type Level = "kabupaten" | "kecamatan";

export const LEVEL_LABEL: Record<Level, string> = pick({
  en: { kabupaten: "Regency/City", kecamatan: "District" },
  id: { kabupaten: "Kabupaten/Kota", kecamatan: "Kecamatan" },
});

/** Data shown on the map; "diff" is Global Solar Atlas minus NASA POWER. */
export type Source = "nasa" | "gsa" | "diff";

export const SOURCE_LABEL: Record<Source, string> = {
  nasa: "NASA POWER",
  gsa: "Global Solar Atlas",
  diff: pick({ en: "Difference (GSA − NASA)", id: "Selisih (GSA − NASA)" }),
};

/**
 * Region properties written by scripts/build-regions.mjs: name, parent names,
 * NASA POWER PSH as p0 (annual) .. p12 (Dec), and — where Global Solar Atlas
 * has data — GSA GHI g0 (annual PSH) and PVOUT v0 (annual) .. v12 (Dec).
 */
export type RegionProps = {
  id: number;
  n: string;
  kb?: string;
  pr: string;
  g0?: number;
} & Record<`p${number}`, number> & Partial<Record<`v${number}`, number>>;

export type Regions = FeatureCollection<Polygon | MultiPolygon, RegionProps>;

export function nasaClimatology(r: RegionProps): Climatology {
  return {
    annual: r.p0,
    monthly: Array.from({ length: 12 }, (_, i) => r[`p${i + 1}`]),
  };
}

/**
 * GSA publishes monthly values only for PVOUT, so monthly GHI is estimated as
 * annual GHI × (PVOUT that month / PVOUT annual). Null where GSA has no data.
 */
export function gsaClimatology(r: RegionProps): Climatology | null {
  const pvout = gsaPvout(r);
  if (r.g0 === undefined || !pvout?.[0]) return null;
  return { annual: r.g0, monthly: gsaMonthlyEstimate(r.g0, pvout) };
}

/** GSA PVOUT (kWh/kWp/day): annual then Jan..Dec, or null. */
export function gsaPvout(r: RegionProps): number[] | null {
  const v = Array.from({ length: 13 }, (_, k) => r[`v${k}`]);
  return v.every((x): x is number => x !== undefined) ? v : null;
}

/** The value the map shows for a region, or null when GSA has no data. */
export function regionValue(r: RegionProps, source: Source, period: Period): number | null {
  const nasa = periodValue(nasaClimatology(r), period);
  if (source === "nasa") return nasa;
  const gsa = gsaClimatology(r);
  if (!gsa) return null;
  const g = periodValue(gsa, period);
  return source === "gsa" ? g : g - nasa;
}

/** "+0.12" / "−0.30": signed, with a true minus sign; no sign when it rounds to zero. */
export function formatSigned(v: number, digits = 2): string {
  const s = Math.abs(v).toFixed(digits);
  if (Number(s) === 0) return s;
  return v > 0 ? `+${s}` : `−${s}`;
}

// Source names mark cities with a "Kota " prefix; everything else is a kabupaten.
const regencyLabel = (name: string) => (name.startsWith("Kota ") ? name : `Kab. ${name}`);

/** Display name; kabupaten get "Kab." so "Bandung" isn't confused with "Kota Bandung". */
export function regionName(r: RegionProps): string {
  return r.kb === undefined ? regencyLabel(r.n) : r.n;
}

/** Parent names, e.g. "Kota Bandung, Jawa Barat". */
export function regionParents(r: RegionProps): string {
  return r.kb ? `${regencyLabel(r.kb)}, ${r.pr}` : r.pr;
}

export type Bounds = [[number, number], [number, number]];

/** [[west, south], [east, north]] of a region's geometry. */
export function regionBounds(g: Polygon | MultiPolygon): Bounds {
  const rings = g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    for (const [x, y] of ring) {
      w = Math.min(w, x);
      e = Math.max(e, x);
      s = Math.min(s, y);
      n = Math.max(n, y);
    }
  }
  return [[w, s], [e, n]];
}

// Metres per degree for the flat projection below; well under 1 % off for anything a few km across.
const M_PER_DEG_LON = 111_320;
const M_PER_DEG_LAT = 110_540;

/** Distance in m between two nearby lon/lat points (a roof edge). */
export function distanceM([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): number {
  const kx = M_PER_DEG_LON * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * M_PER_DEG_LAT);
}

/** Area in m² of a small lon/lat ring (a roof or a plot), on a flat projection around its first corner. */
export function ringAreaM2(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const [lon0, lat0] = ring[0];
  const kx = M_PER_DEG_LON * Math.cos((lat0 * Math.PI) / 180);
  const ky = M_PER_DEG_LAT;
  let twice = 0;
  ring.forEach(([lon, lat], i) => {
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    twice += (lon - lon0) * kx * (lat2 - lat0) * ky - (lon2 - lon0) * kx * (lat - lat0) * ky;
  });
  return Math.abs(twice) / 2;
}

/** Load a level's TopoJSON from public/data and convert it to GeoJSON. */
export async function loadRegions(level: Level): Promise<Regions> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${level}.topo.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const topo = (await res.json()) as Topology;
  return feature(topo, topo.objects.regions) as unknown as Regions;
}

// Single-hue sequential ramp (light -> dark orange): low PSH recedes toward
// the basemap, high PSH reads as the strongest colour. Stops span the bulk of
// NASA POWER monthly values over Indonesia (~3.5-7 h/day; annual ~4.4-6.2).
export const PSH_RAMP: [number, string][] = [
  [3.5, "#fdebdc"],
  [4.0, "#fbcfae"],
  [4.5, "#f7ad7f"],
  [5.0, "#f08a53"],
  [5.5, "#e2662d"],
  [6.0, "#b84b1a"],
  [6.5, "#843311"],
];

// Diverging ramp for GSA − NASA: blue where GSA is lower, red where it is
// higher, neutral grey at zero.
export const DIFF_RAMP: [number, string][] = [
  [-0.75, "#184f95"],
  [-0.5, "#3987e5"],
  [-0.25, "#9ec5f4"],
  [0, "#f0efec"],
  [0.25, "#f6b3b0"],
  [0.5, "#e34948"],
  [0.75, "#a32525"],
];

/** Fill for regions without Global Solar Atlas data (tiny islands). */
export const NO_DATA_COLOR = "#c9c7c1";

export const rampFor = (source: Source) => (source === "diff" ? DIFF_RAMP : PSH_RAMP);

export function periodLabel(period: Period): string {
  return period === 0 ? pick({ en: "Annual average", id: "Rata-rata tahunan" }) : MONTHS[period - 1];
}

export function periodValue(c: Climatology, period: Period): number {
  return period === 0 ? c.annual : c.monthly[period - 1];
}

/** One past day from satellite data, next to the long-term average for its month. */
export type RecentDay = { date: string; psh: number; normal: number };

/** `hourly` block of an Open-Meteo response with `hourly=shortwave_radiation` (W/m², mean of the preceding hour). */
export type OpenMeteoHourly = { time: string[]; shortwave_radiation: (number | null)[] };

/**
 * Hourly W/m² summed per local day into kWh/m² (= PSH). Himawari has a
 * recurring missing hour near sunset at some points, so a gap is filled with
 * the mean of its neighbours; days with more than 2 gaps are dropped.
 */
export function recentDays(hourly: OpenMeteoHourly, normal: Climatology): RecentDay[] {
  const v = hourly.shortwave_radiation;
  const days = new Map<string, { wh: number; gaps: number }>();
  hourly.time.forEach((t, i) => {
    const day = days.get(t.slice(0, 10)) ?? { wh: 0, gaps: 0 };
    const w = v[i];
    if (w == null) {
      day.gaps++;
      day.wh += ((v[i - 1] ?? 0) + (v[i + 1] ?? 0)) / 2;
    } else {
      day.wh += w;
    }
    days.set(t.slice(0, 10), day);
  });
  return [...days]
    .filter(([, d]) => d.gaps <= 2)
    .map(([date, d]) => ({ date, psh: d.wh / 1000, normal: normal.monthly[Number(date.slice(5, 7)) - 1] }));
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/**
 * The last `days` complete days (local time at the point) of Himawari-9 irradiance
 * from the Open-Meteo Satellite Radiation API (CC BY 4.0, ±5 km, ~30 min delay).
 */
// ponytail: one point (the click), not a region average; sample several points inside the polygon if that matters.
export async function fetchRecentHourly(lat: number, lon: number, days: number, signal?: AbortSignal): Promise<OpenMeteoHourly> {
  const url =
    "https://satellite-api.open-meteo.com/v1/archive" +
    `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    `&hourly=shortwave_radiation&models=jma_jaxa_himawari&past_days=${days}&forecast_days=0&timezone=auto`;
  return (await getJson<{ hourly: OpenMeteoHourly }>(url, signal)).hourly;
}

/** NASA POWER `ALLSKY_SFC_SW_DWN`: daily {"YYYYMMDD": v} or climatology {"JAN": v, …}; −999 = missing. */
export type PowerSeries = Record<string, number>;

/** `monthly` block of the Open-Meteo seasonal API (ECMWF SEAS5): monthly totals in MJ/m². */
export type SeasonalMonthly = {
  time: string[];
  shortwave_radiation_mean: (number | null)[];
  shortwave_radiation_anomaly: (number | null)[];
};

const CLIM_KEYS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const nasaNormal = (clim: PowerSeries, month: string) => clim[CLIM_KEYS[Number(month.slice(5, 7)) - 1]];

/** "YYYY-MM" of the month `n` months after the one containing `d`. */
export function monthKey(d: Date, n = 0): string {
  const m = new Date(d.getFullYear(), d.getMonth() + n, 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * 24 months as anomalies vs the long-term average: the 12 complete months
 * before `today` from NASA POWER daily data (vs NASA's own climatology, so
 * both come from one product), then this month and the next 11 from ECMWF
 * SEAS5 (vs the model's own climatology, so model bias cancels). Months
 * without data, and those past the ~6-month seasonal horizon, are "normal".
 */
export function trendMonths(today: Date, daily: PowerSeries, clim: PowerSeries, seasonal: SeasonalMonthly | null): TrendMonth[] {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const [day, v] of Object.entries(daily)) {
    if (v < 0) continue;
    const key = `${day.slice(0, 4)}-${day.slice(4, 6)}`;
    const s = sums.get(key) ?? { sum: 0, n: 0 };
    s.sum += v;
    s.n++;
    sums.set(key, s);
  }
  const past = Array.from({ length: 12 }, (_, i): TrendMonth => {
    const month = monthKey(today, i - 12);
    const s = sums.get(month);
    // NASA's near-real-time data lags about a week; a month needs most of its days.
    return s && s.n >= 20
      ? { month, kind: "observed", anomaly: s.sum / s.n / nasaNormal(clim, month) - 1 }
      : { month, kind: "normal", anomaly: 0 };
  });
  const next = Array.from({ length: 12 }, (_, i): TrendMonth => {
    const month = monthKey(today, i);
    const k = seasonal?.time.findIndex((t) => t.startsWith(month)) ?? -1;
    const mean = seasonal?.shortwave_radiation_mean[k];
    const anomaly = seasonal?.shortwave_radiation_anomaly[k];
    return mean != null && anomaly != null
      ? { month, kind: "forecast", anomaly: anomaly / (mean - anomaly) }
      : { month, kind: "normal", anomaly: 0 };
  });
  return [...past, ...next];
}

/**
 * The last 7 satellite days on the scale of each day's `normal`. Himawari via
 * Open-Meteo reads higher than NASA POWER and GSA (+8 % and +11 % at the point
 * checked, Sumenep), so each day is divided by the satellite/NASA ratio over
 * the days both have (NASA lags about a week), taken as an anomaly vs NASA's
 * climatology and applied to `normal`. With fewer than 7 shared days the raw
 * satellite values are kept and `ratio` is null.
 */
export function calibrateRecent(sat: RecentDay[], daily: PowerSeries, clim: PowerSeries): { days: RecentDay[]; ratio: number | null } {
  const nasa = (d: RecentDay) => daily[d.date.replaceAll("-", "")] ?? -1;
  const both = sat.filter((d) => nasa(d) >= 0);
  if (both.length < 7) return { days: sat.slice(-7), ratio: null };
  const ratio = both.reduce((s, d) => s + d.psh, 0) / both.reduce((s, d) => s + nasa(d), 0);
  return {
    days: sat.slice(-7).map((d) => ({ ...d, psh: (d.normal * d.psh) / ratio / nasaNormal(clim, d.date) })),
    ratio,
  };
}

export type TrendData = {
  today: Date;
  daily: PowerSeries;
  clim: PowerSeries;
  /** Null when the seasonal forecast could not be loaded. */
  seasonal: SeasonalMonthly | null;
  /** Last 30 days of satellite data, null when it could not be loaded. */
  satellite: OpenMeteoHourly | null;
};

const ymd = (d: Date) => monthKey(d).replace("-", "") + String(d.getDate()).padStart(2, "0");

/** Everything the Tren tab needs for one point, in parallel. All CORS-enabled, no key. */
export async function fetchTrend(lat: number, lon: number, today: Date, signal?: AbortSignal): Promise<TrendData> {
  const at = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}`;
  const power = (path: string, query = "") =>
    getJson<{ properties: { parameter: { ALLSKY_SFC_SW_DWN: PowerSeries } } }>(
      `https://power.larc.nasa.gov/api/temporal/${path}/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&${at}&format=JSON${query}`,
      signal,
    ).then((j) => j.properties.parameter.ALLSKY_SFC_SW_DWN);
  const [daily, clim, seasonal, satellite] = await Promise.all([
    power("daily", `&start=${monthKey(today, -12).replace("-", "")}01&end=${ymd(today)}`),
    power("climatology"),
    getJson<{ monthly: SeasonalMonthly }>(
      `https://seasonal-api.open-meteo.com/v1/seasonal?${at}&monthly=shortwave_radiation_mean,shortwave_radiation_anomaly`,
      signal,
    ).then((j) => j.monthly, () => null),
    fetchRecentHourly(lat, lon, 30, signal).catch(() => null),
  ]);
  return { today, daily, clim, seasonal, satellite };
}

export type LatLon = { lat: number; lon: number };

export type SystemType = "rumah" | "komersial" | "skala-besar";

export type SystemPreset = {
  label: string;
  hint: string;
  tarif: number;
  tarifLabel: string;
  biayaPerKwp: number;
  defaultBill: number;
  /** m² of roof or land per 550 Wp panel, spacing included. */
  areaPerPanel: number;
  areaLabel: string;
  /** Rooftop (roof type and frame apply) rather than a ground-mounted plot. */
  onRoof: boolean;
  /** Scales the Faiman heat-loss coefficients: panels close to a roof run hotter than open racks. */
  cooling: number;
  /** Share of use while the sun is up: homes use most at night, offices by day, factories in shifts. */
  daytimeShare: number;
};

// Calibration knobs: typical Indonesian market figures, all editable in the calculator.
export const SYSTEMS: Record<SystemType, SystemPreset> = {
  rumah: {
    label: pick({ en: "Home", id: "Rumah" }),
    hint: pick({ en: "House roof, 1–10 kWp", id: "Atap rumah, 1–10 kWp" }),
    tarif: PLN_TARIFF_R1,
    tarifLabel: pick({ en: "R-1 household 1,300–2,200 VA", id: "R-1 rumah tangga 1.300–2.200 VA" }),
    biayaPerKwp: 14_000_000,
    defaultBill: 500_000,
    areaPerPanel: 2.6,
    areaLabel: pick({ en: "roof", id: "atap" }),
    onRoof: true,
    cooling: 0.8,
    daytimeShare: 0.4,
  },
  komersial: {
    label: pick({ en: "Commercial", id: "Komersial" }),
    hint: pick({ en: "Shophouse, office, warehouse, 10–200 kWp", id: "Ruko, kantor, gudang, 10–200 kWp" }),
    tarif: PLN_TARIFF_B2,
    tarifLabel: pick({ en: "B-2 business 6,600 VA–200 kVA", id: "B-2 bisnis 6.600 VA–200 kVA" }),
    biayaPerKwp: 11_000_000,
    defaultBill: 10_000_000,
    areaPerPanel: 2.6,
    areaLabel: pick({ en: "roof", id: "atap" }),
    onRoof: true,
    cooling: 0.9,
    daytimeShare: 0.75,
  },
  "skala-besar": {
    label: pick({ en: "Large scale", id: "Skala besar" }),
    hint: pick({ en: "Ground-mounted, for industry, ≥500 kWp", id: "Di lahan, untuk industri, ≥500 kWp" }),
    tarif: PLN_TARIFF_I3,
    tarifLabel: pick({
      en: "I-3 industrial above 200 kVA, off-peak rate",
      id: "I-3 industri di atas 200 kVA, luar waktu beban puncak",
    }),
    biayaPerKwp: 9_000_000,
    defaultBill: 200_000_000,
    areaPerPanel: 5.5,
    areaLabel: pick({ en: "land", id: "lahan" }),
    onRoof: false,
    cooling: 1,
    daytimeShare: 0.6,
  },
};

/** Equator-facing panel at latitude tilt, at least 10° so rain keeps it clean. Azimuth as Open-Meteo: 0° S, 180° N. */
export function panelOrientation(lat: number): { tilt: number; azimuth: number } {
  return { tilt: Math.max(10, Math.round(Math.abs(lat))), azimuth: lat < 0 ? 180 : 0 };
}

// PV forecast model. Calibration knobs: tune these to the actual panels and site.
/** Power temperature coefficient of crystalline silicon, per °C above 25 °C. */
export const PV_TEMP_COEFF = -0.004;
/** Faiman cell-temperature model (pvlib defaults): U0 W/m²K, U1 W/m³sK. */
const FAIMAN_U0 = 25;
const FAIMAN_U1 = 6.84;
/** Losses other than temperature: inverter, wiring, soiling, mismatch. */
export const PV_OTHER_LOSSES = 0.1;

/** `hourly` block of an Open-Meteo forecast (W/m² mean of the preceding hour, °C, m/s). */
export type OpenMeteoForecast = {
  time: string[];
  global_tilted_irradiance: (number | null)[];
  temperature_2m: (number | null)[];
  wind_speed_10m: (number | null)[];
};

export type ForecastDay = {
  date: string;
  /** Expected PV output, kWh. */
  kwh: number;
  /** Output if the panel stayed at 25 °C, kWh. */
  ideal: number;
  /** Irradiation on the tilted panel, kWh/m². */
  irradiation: number;
  airMax: number;
  /** Mean wind while the sun is up, m/s. */
  windDay: number;
  cellMax: number;
  /** Share of output lost to panel heating, 0..1. */
  tempLoss: number;
};

/**
 * Hourly yield = kWp × GTI/1000 × (1 − other losses) × (1 + γ·(T_cell − 25)),
 * with T_cell = T_air + GTI / (cooling·(U0 + U1·wind)) (Faiman; cooling 1 = open rack).
 */
export function forecastDays(h: OpenMeteoForecast, kwp: number, cooling = 1): ForecastDay[] {
  type Acc = { kwh: number; ideal: number; wh: number; airMax: number; wind: number; sunHours: number; cellMax: number };
  const days = new Map<string, Acc>();
  h.time.forEach((t, i) => {
    const date = t.slice(0, 10);
    const d = days.get(date) ?? { kwh: 0, ideal: 0, wh: 0, airMax: -Infinity, wind: 0, sunHours: 0, cellMax: -Infinity };
    const g = h.global_tilted_irradiance[i] ?? 0;
    const air = h.temperature_2m[i] ?? 25;
    const wind = h.wind_speed_10m[i] ?? 0;
    const cell = air + g / (cooling * (FAIMAN_U0 + FAIMAN_U1 * wind));
    const ideal = kwp * (g / 1000) * (1 - PV_OTHER_LOSSES);
    d.ideal += ideal;
    d.kwh += ideal * (1 + PV_TEMP_COEFF * (cell - 25));
    d.wh += g;
    d.airMax = Math.max(d.airMax, air);
    if (g > 0) {
      d.wind += wind;
      d.sunHours++;
      d.cellMax = Math.max(d.cellMax, cell);
    }
    days.set(date, d);
  });
  return [...days].map(([date, d]) => ({
    date,
    kwh: d.kwh,
    ideal: d.ideal,
    irradiation: d.wh / 1000,
    airMax: d.airMax,
    windDay: d.sunHours ? d.wind / d.sunHours : 0,
    cellMax: d.sunHours ? d.cellMax : d.airMax,
    tempLoss: d.ideal ? 1 - d.kwh / d.ideal : 0,
  }));
}

/** Today and the next 2 days (local time at the point) from the Open-Meteo forecast API (CC BY 4.0). */
export async function fetchForecastHourly(lat: number, lon: number, signal?: AbortSignal): Promise<OpenMeteoForecast> {
  const { tilt, azimuth } = panelOrientation(lat);
  const url =
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&tilt=${tilt}&azimuth=${azimuth}` +
    "&hourly=global_tilted_irradiance,temperature_2m,wind_speed_10m&wind_speed_unit=ms&forecast_days=3&timezone=auto";
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { hourly: OpenMeteoForecast }).hourly;
}
