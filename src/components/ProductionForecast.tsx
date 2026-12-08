import { useEffect, useState } from "react";
import {
  PV_OTHER_LOSSES, PV_TEMP_COEFF, fetchForecastHourly, forecastDays, panelOrientation,
  type LatLon, type OpenMeteoForecast,
} from "../lib/psh";

const DAY_LABEL = ["Hari ini", "Besok", "Lusa"];

const fmt = (v: number, digits = 1) =>
  v.toLocaleString("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: digits });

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
      .catch(() => !ctrl.signal.aborted && setError("Prakiraan cuaca tidak bisa dimuat."));
    return () => ctrl.abort();
  }, [lat, lon]);

  const days = hourly && forecastDays(hourly, kwp, cooling);
  const { tilt, azimuth } = panelOrientation(lat);
  const total = days?.reduce((sum, d) => sum + d.kwh, 0) ?? 0;
  const ideal = days?.reduce((sum, d) => sum + d.ideal, 0) ?? 0;
  const tempLoss = ideal ? 1 - total / ideal : 0;

  return (
    <section>
      <h3>Perkiraan listrik 3 hari</h3>
      {!days && !error && <p className="muted small" data-loading>Memuat prakiraan cuaca…</p>}
      {error && <p className="ai-error">{error}</p>}
      {days && (
        <>
          <ul className="forecast">
            {days.map((d, i) => {
              const [yr, mo, da] = d.date.split("-").map(Number);
              const date = new Date(yr, mo - 1, da).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
              return (
                <li key={d.date}>
                  <span>
                    {DAY_LABEL[i] ?? date} <span className="muted small">{date}</span>
                  </span>
                  <strong>{fmt(d.kwh)} kWh</strong>
                  <span className="muted small">
                    Sinar {fmt(d.irradiation)} jam · {fmt(d.airMax, 0)}°C · angin {fmt(d.windDay)} m/s · panel{" "}
                    {fmt(d.cellMax, 0)}°C (−{fmt(d.tempLoss * 100, 0)}% karena panas)
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="result">
            Total ±<strong>{fmt(total)} kWh</strong> dalam 3 hari dari panel {fmt(kwp)} kWp.
          </p>
        </>
      )}
      <div className="print-only tech">
        <h4>Detail teknis: perkiraan listrik 3 hari</h4>
        <dl>
          <dt>Sumber</dt>
          <dd>Open-Meteo Forecast API (model best match), per jam: GTI, suhu udara 2 m, angin 10 m</dd>
          <dt>Titik</dt>
          <dd>
            {lat.toFixed(4)}, {lon.toFixed(4)}
          </dd>
          <dt>Panel</dt>
          <dd>
            Menghadap {azimuth === 180 ? "utara" : "selatan"} (azimuth {azimuth}°), kemiringan {tilt}°
          </dd>
          <dt>Rumus</dt>
          <dd>
            <span className="formula">
              E<sub>jam</sub> = kWp × GTI ÷ 1000 × (1 − rugi lain) × (1 + γ × (T<sub>panel</sub> − 25))
            </span>
            <span className="formula">
              T<sub>panel</sub> = T<sub>udara</sub> + GTI ÷ (c × (25 + 6,84 × v<sub>angin</sub>))
            </span>
          </dd>
          <dt>Konstanta</dt>
          <dd>
            <ul>
              <li>γ = −{fmt(Math.abs(PV_TEMP_COEFF) * 100, 1)}%/°C, koefisien suhu panel silikon</li>
              <li>c = {fmt(cooling, 1)}, faktor pendinginan (1 = rangka terbuka; lebih kecil = dekat atap, lebih panas)</li>
              <li>Rugi lain {fmt(PV_OTHER_LOSSES * 100, 0)}%: inverter, kabel, debu, mismatch</li>
              <li>25 dan 6,84: model Faiman, nilai bawaan pvlib</li>
            </ul>
          </dd>
          {days && (
            <>
              <dt>Hasil</dt>
              <dd>
                Efisiensi efektif {fmt((1 - PV_OTHER_LOSSES) * (1 - tempLoss) * 100, 0)}%: rugi suhu panel{" "}
                {fmt(tempLoss * 100, 0)}% dan rugi lain {fmt(PV_OTHER_LOSSES * 100, 0)}%. PR di kalkulator tidak
                dipakai di sini supaya rugi suhu tidak terhitung dua kali.
              </dd>
            </>
          )}
        </dl>
      </div>
    </section>
  );
}
