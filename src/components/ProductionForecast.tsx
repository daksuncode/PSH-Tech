import { useEffect, useState } from "react";
import {
  PV_OTHER_LOSSES, PV_TEMP_COEFF, fetchForecastHourly, forecastDays, panelOrientation,
  type LatLon, type OpenMeteoForecast,
} from "../lib/psh";

const DAY_LABEL = ["Hari ini", "Besok", "Lusa"];

const fmt = (v: number, digits = 1) =>
  v.toLocaleString("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** "Prakiraan 3 hari": PV output from the weather forecast at the clicked point, with panel-temperature losses. */
export default function ProductionForecast({ point, kwp }: { point: LatLon; kwp: number }) {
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

  const days = hourly && forecastDays(hourly, kwp);
  const { tilt, azimuth } = panelOrientation(lat);
  const total = days?.reduce((sum, d) => sum + d.kwh, 0) ?? 0;
  const ideal = days?.reduce((sum, d) => sum + d.ideal, 0) ?? 0;
  const tempLoss = ideal ? 1 - total / ideal : 0;

  return (
    <section>
      <h3>Prakiraan 3 hari</h3>
      {!days && !error && <p className="muted small">Memuat prakiraan cuaca…</p>}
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
                    Radiasi panel {fmt(d.irradiation)} kWh/m² · udara maks {fmt(d.airMax, 0)}°C ·
                    angin {fmt(d.windDay)} m/s · panel maks {fmt(d.cellMax, 0)}°C (rugi suhu{" "}
                    {fmt(d.tempLoss * 100, 0)}%)
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="result">
            Total <strong>{fmt(total)} kWh</strong> dari {fmt(kwp)} kWp. PR efektif{" "}
            <strong>{fmt((1 - PV_OTHER_LOSSES) * (1 - tempLoss), 2)}</strong>: rugi suhu panel{" "}
            {fmt(tempLoss * 100, 0)}% + rugi lain {fmt(PV_OTHER_LOSSES * 100, 0)}%.
          </p>
        </>
      )}
      <p className="muted small">
        Prakiraan cuaca Open-Meteo di titik yang diklik. Panel menghadap{" "}
        {azimuth === 180 ? "utara" : "selatan"}, kemiringan {tilt}°. Suhu panel dihitung per jam dari
        suhu udara dan angin (model Faiman), dengan koefisien −{fmt(Math.abs(PV_TEMP_COEFF) * 100, 1)}%/°C di atas
        25°C. Rugi lain (inverter, kabel, debu) diasumsikan {fmt(PV_OTHER_LOSSES * 100, 0)}%, jadi PR di
        atas tidak dipakai di sini.
      </p>
    </section>
  );
}
