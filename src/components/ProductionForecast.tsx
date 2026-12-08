import { useEffect, useState } from "react";
import { locale, pick } from "../lib/i18n";
import {
  PV_OTHER_LOSSES, PV_TEMP_COEFF, fetchForecastHourly, forecastDays, panelOrientation,
  type LatLon, type OpenMeteoForecast,
} from "../lib/psh";

const S = pick({
  en: {
    days: ["Today", "Tomorrow", "Day after"],
    loadError: "Couldn't load the weather forecast.",
    title: "3-day electricity forecast",
    loading: "Loading the weather forecast…",
    weather: (sun: string, air: string, wind: string, cell: string, loss: string) =>
      `Sun ${sun} h · ${air}°C · wind ${wind} m/s · panel ${cell}°C (−${loss}% from heat)`,
    total: (kwh: string, kwp: string) => (
      <>
        Total ±<strong>{kwh} kWh</strong> over 3 days from a {kwp} kWp system.
      </>
    ),
    techTitle: "Technical details: 3-day electricity forecast",
    source: "Source",
    sourceText: "Open-Meteo Forecast API (best match model), hourly: GTI, 2 m air temperature, 10 m wind",
    point: "Location",
    panel: "Panels",
    facing: (north: boolean, azimuth: number, tilt: number) =>
      `Facing ${north ? "north" : "south"} (azimuth ${azimuth}°), tilt ${tilt}°`,
    formula: "Formulas",
    otherLoss: "other losses",
    constants: "Constants",
    gammaNote: "temperature coefficient of silicon panels",
    coolingNote: "cooling factor (1 = open rack; lower = close to the roof, hotter)",
    otherLine: (pct: string) => `Other losses ${pct}%: inverter, cabling, dust, mismatch`,
    faiman: (u0: string) => `25 and ${u0}: Faiman model, pvlib defaults`,
    u1: "6.84",
    subHour: "h",
    subAir: "air",
    subWind: "wind",
    result: "Result",
    resultText: (eff: string, temp: string, other: string) =>
      `Effective efficiency ${eff}%: panel temperature loss ${temp}% and other losses ${other}%. The calculator's PR isn't used here so the temperature loss isn't counted twice.`,
  },
  id: {
    days: ["Hari ini", "Besok", "Lusa"],
    loadError: "Prakiraan cuaca tidak bisa dimuat.",
    title: "Perkiraan listrik 3 hari",
    loading: "Memuat prakiraan cuaca…",
    weather: (sun: string, air: string, wind: string, cell: string, loss: string) =>
      `Sinar ${sun} jam · ${air}°C · angin ${wind} m/s · panel ${cell}°C (−${loss}% karena panas)`,
    total: (kwh: string, kwp: string) => (
      <>
        Total ±<strong>{kwh} kWh</strong> dalam 3 hari dari panel {kwp} kWp.
      </>
    ),
    techTitle: "Detail teknis: perkiraan listrik 3 hari",
    source: "Sumber",
    sourceText: "Open-Meteo Forecast API (model best match), per jam: GTI, suhu udara 2 m, angin 10 m",
    point: "Titik",
    panel: "Panel",
    facing: (north: boolean, azimuth: number, tilt: number) =>
      `Menghadap ${north ? "utara" : "selatan"} (azimuth ${azimuth}°), kemiringan ${tilt}°`,
    formula: "Rumus",
    otherLoss: "rugi lain",
    constants: "Konstanta",
    gammaNote: "koefisien suhu panel silikon",
    coolingNote: "faktor pendinginan (1 = rangka terbuka; lebih kecil = dekat atap, lebih panas)",
    otherLine: (pct: string) => `Rugi lain ${pct}%: inverter, kabel, debu, mismatch`,
    faiman: (u0: string) => `25 dan ${u0}: model Faiman, nilai bawaan pvlib`,
    u1: "6,84",
    subHour: "jam",
    subAir: "udara",
    subWind: "angin",
    result: "Hasil",
    resultText: (eff: string, temp: string, other: string) =>
      `Efisiensi efektif ${eff}%: rugi suhu panel ${temp}% dan rugi lain ${other}%. PR di kalkulator tidak dipakai di sini supaya rugi suhu tidak terhitung dua kali.`,
  },
});

const fmt = (v: number, digits = 1) =>
  v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** "Prakiraan 3 hari": PV output from the weather forecast at the clicked point, with panel-temperature losses. */
/** `cooling` scales the panel heat loss (1 = open rack, lower = roof-mounted, hotter). */
export default function ProductionForecast({ point, kwp, cooling }: { point: LatLon; kwp: number; cooling: number }) {
  const { lat, lon } = point;
  const [hourly, setHourly] = useState<OpenMeteoForecast | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Refetch only when the point moves; kWp is applied at render time.
  useEffect(() => {
    const ctrl = new AbortController();
    setHourly(null);
    setError(null);
    fetchForecastHourly(lat, lon, ctrl.signal)
      .then(setHourly)
      .catch(() => !ctrl.signal.aborted && setError(S.loadError));
    return () => ctrl.abort();
  }, [lat, lon]);

  const days = hourly && forecastDays(hourly, kwp, cooling);
  const { tilt, azimuth } = panelOrientation(lat);
  const total = days?.reduce((sum, d) => sum + d.kwh, 0) ?? 0;
  const ideal = days?.reduce((sum, d) => sum + d.ideal, 0) ?? 0;
  const tempLoss = ideal ? 1 - total / ideal : 0;

  return (
    <section>
      <h3>{S.title}</h3>
      {!days && !error && <p className="muted small" data-loading>{S.loading}</p>}
      {error && <p className="ai-error">{error}</p>}
      {days && (
        <>
          <ul className="forecast">
            {days.map((d, i) => {
              const [yr, mo, da] = d.date.split("-").map(Number);
              const date = new Date(yr, mo - 1, da).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
              return (
                <li key={d.date}>
                  <span>
                    {S.days[i] ?? date} <span className="muted small">{date}</span>
                  </span>
                  <strong>{fmt(d.kwh)} kWh</strong>
                  <span className="muted small">
                    {S.weather(fmt(d.irradiation), fmt(d.airMax, 0), fmt(d.windDay), fmt(d.cellMax, 0), fmt(d.tempLoss * 100, 0))}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="result">{S.total(fmt(total), fmt(kwp))}</p>
        </>
      )}
      <div className="print-only tech">
        <h4>{S.techTitle}</h4>
        <dl>
          <dt>{S.source}</dt>
          <dd>{S.sourceText}</dd>
          <dt>{S.point}</dt>
          <dd>
            {lat.toFixed(4)}, {lon.toFixed(4)}
          </dd>
          <dt>{S.panel}</dt>
          <dd>{S.facing(azimuth === 180, azimuth, tilt)}</dd>
          <dt>{S.formula}</dt>
          <dd>
            <span className="formula">
              E<sub>{S.subHour}</sub> = kWp × GTI ÷ 1000 × (1 − {S.otherLoss}) × (1 + γ × (T<sub>panel</sub> − 25))
            </span>
            <span className="formula">
              T<sub>panel</sub> = T<sub>{S.subAir}</sub> + GTI ÷ (c × (25 + {S.u1} × v<sub>{S.subWind}</sub>))
            </span>
          </dd>
          <dt>{S.constants}</dt>
          <dd>
            <ul>
              <li>γ = −{fmt(Math.abs(PV_TEMP_COEFF) * 100, 1)}%/°C, {S.gammaNote}</li>
              <li>c = {fmt(cooling, 1)}, {S.coolingNote}</li>
              <li>{S.otherLine(fmt(PV_OTHER_LOSSES * 100, 0))}</li>
              <li>{S.faiman(S.u1)}</li>
            </ul>
          </dd>
          {days && (
            <>
              <dt>{S.result}</dt>
              <dd>
                {S.resultText(
                  fmt((1 - PV_OTHER_LOSSES) * (1 - tempLoss) * 100, 0),
                  fmt(tempLoss * 100, 0),
                  fmt(PV_OTHER_LOSSES * 100, 0),
                )}
              </dd>
            </>
          )}
        </dl>
      </div>
    </section>
  );
}
