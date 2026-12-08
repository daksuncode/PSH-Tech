import { useEffect, useState } from "react";
import type { RegionRef, TrendMonth } from "../../shared/protocol";
import {
  MONTHS, calibrateRecent, fetchTrend, formatSigned, recentDays, trendMonths,
  type Climatology, type LatLon, type RecentDay, type TrendData,
} from "../lib/psh";
import { locale, pick } from "../lib/i18n";
import ExplainCard from "./ExplainCard";

const S = pick({
  en: {
    kindLabel: {
      observed: "Observed (NASA data)",
      forecast: "Seasonal forecast (ECMWF model)",
      normal: "Typical conditions",
    } as Record<TrendMonth["kind"], string>,
    kindShort: {
      observed: "Observed",
      forecast: "Forecast",
      normal: "Typical",
    } as Record<TrendMonth["kind"], string>,
    loadError: "Couldn't load the data. Try again later.",
    loading: "Loading satellite data and seasonal forecast…",
    lastWeek: "Last 7 days",
    noSatellite: "Satellite data couldn't be loaded for this point.",
    techWeek: "Technical details: last 7 days",
    source: "Source",
    satSource: "Himawari-9 satellite (JMA/JAXA) via the Open-Meteo Satellite Radiation API, model",
    resolution: "Resolution",
    resValue: "0.05° (±5 km), hourly data",
    point: "Point",
    processing: "Processing",
    steps: [
      "Hourly GHI is summed per day (local time).",
      "Missing hours are filled with the average of the hours before and after.",
      "Days with more than 2 missing hours are dropped.",
    ],
    calibration: "Calibration",
    calibRatio: (pct: string) =>
      `At this point the satellite reads ${pct}% compared with daily NASA POWER, on days with data in both.`,
    calibFormula: (n: string) => `daily PSH = satellite PSH ÷ ratio ÷ NASA normal × ${n} normal`,
    calibNone:
      "Not yet possible (fewer than 7 days with both NASA and satellite data), so the figures are raw and may read higher than actual.",
    yearTitle: "Past year and year ahead",
    techYear: "Technical details: past year and year ahead",
    pastMonths: "Past months",
    pastA: "Daily NASA POWER",
    pastB: ", ±110 km grid, about 1 week behind. Months with at least 20 days of data are used; the rest count as typical conditions.",
    nextMonths: "Coming months",
    seasonal: (n: number) =>
      `ECMWF SEAS5 via the Open-Meteo Seasonal API (updated on the 5th of each month), ${n} months. A seasonal forecast only gives the general direction: sunnier or cloudier than usual.`,
    seasonalNone: "The seasonal forecast couldn't be loaded.",
    beyond: "No model can forecast further than about 6 months ahead, so typical conditions are used.",
    formula: "Formula",
    fAnomaly: "anomaly = monthly average ÷ that source's normal − 1",
    fMonth: (n: string) => `monthly PSH = ${n} normal × (1 + anomaly)`,
    fKwp: "1 kWp output = PSH × days × PR 0.8",
    whyAnomaly: "Why anomalies",
    whyText: "Each source is compared with its own normal, so satellite or model biases cancel out.",
    aiTitle: "AI analysis",
    aiButton: "Analyze with AI",
    average: "Average",
    hDay: "h/day",
    same: "the same as usual",
    more: (pct: string, sunny: boolean) => `${pct}% ${sunny ? "sunnier" : "cloudier"}`,
    thanUsual: "than usual",
    usual: (v: string, src: string) => `(usually ${v} h/day according to ${src}).`,
    recentAria: (v: string) => `Daily PSH for the last 7 days, average ${v} h/day`,
    dashedRecent: (v: string) => `Dashed line = typical conditions (${v} h/day).`,
    pastYear: "Past year",
    nextYear: "Next year",
    vsUsual: (pct: string) => `h/day · ${pct}% vs. usual`,
    kwp: (v: string) => `1 kWp panel ≈ ${v} kWh`,
    trendAria: (p: string, n: string) =>
      `Monthly PSH: last 12 months average ${p}, next 12 months ${n} h/day`,
    dashedTrend: "Dashed line = typical conditions for each month.",
    showTable: "Show table",
    month: "Month",
    hDayCol: "h/day",
    vsUsualCol: "vs. usual",
    data: "Data",
  },
  id: {
    kindLabel: {
      observed: "Sudah terjadi (data NASA)",
      forecast: "Perkiraan musim (model ECMWF)",
      normal: "Kondisi biasanya",
    },
    kindShort: {
      observed: "Sudah terjadi",
      forecast: "Perkiraan",
      normal: "Biasanya",
    },
    loadError: "Data tidak bisa dimuat. Coba lagi nanti.",
    loading: "Memuat data satelit dan perkiraan musim…",
    lastWeek: "Seminggu terakhir",
    noSatellite: "Data satelit tidak bisa dimuat untuk titik ini.",
    techWeek: "Detail teknis: seminggu terakhir",
    source: "Sumber",
    satSource: "Satelit Himawari-9 (JMA/JAXA) lewat Open-Meteo Satellite Radiation API, model",
    resolution: "Resolusi",
    resValue: "0,05° (±5 km), data per jam",
    point: "Titik",
    processing: "Pengolahan",
    steps: [
      "GHI per jam dijumlahkan per hari (waktu setempat).",
      "Jam kosong diisi rata-rata jam sebelum dan sesudahnya.",
      "Hari dengan lebih dari 2 jam kosong dibuang.",
    ],
    calibration: "Kalibrasi",
    calibRatio: (pct: string) =>
      `Di titik ini satelit membaca ${pct}% dibanding NASA POWER harian, pada hari yang datanya ada di keduanya.`,
    calibFormula: (n: string) => `PSH hari = PSH satelit ÷ rasio ÷ normal NASA × normal ${n}`,
    calibNone:
      "Belum bisa (kurang dari 7 hari yang datanya ada di NASA dan satelit), jadi angkanya mentah dan bisa lebih tinggi dari aslinya.",
    yearTitle: "Setahun terakhir dan setahun ke depan",
    techYear: "Detail teknis: setahun terakhir dan ke depan",
    pastMonths: "Bulan lalu",
    pastA: "NASA POWER harian",
    pastB: ", grid ±110 km, tertinggal ±1 minggu. Bulan dengan minimal 20 hari data dipakai; sisanya dianggap kondisi biasanya.",
    nextMonths: "Bulan depan",
    seasonal: (n: number) =>
      `ECMWF SEAS5 lewat Open-Meteo Seasonal API (diperbarui tiap tanggal 5), ${n} bulan. Perkiraan musim hanya memberi arah umum: lebih cerah atau lebih mendung dari biasanya.`,
    seasonalNone: "Perkiraan musim tidak bisa dimuat.",
    beyond: "Lebih jauh dari ±6 bulan belum ada model yang bisa memperkirakan, jadi dipakai kondisi biasanya.",
    formula: "Rumus",
    fAnomaly: "anomali = rata-rata bulan ÷ normal sumbernya − 1",
    fMonth: (n: string) => `PSH bulan = normal ${n} × (1 + anomali)`,
    fKwp: "produksi 1 kWp = PSH × hari × PR 0,8",
    whyAnomaly: "Kenapa anomali",
    whyText: "Tiap sumber dibandingkan dengan normalnya sendiri, jadi bias satelit atau model saling menghapus.",
    aiTitle: "Analisa AI",
    aiButton: "Analisa dengan AI",
    average: "Rata-rata",
    hDay: "jam/hari",
    same: "sama seperti biasanya",
    more: (pct: string, sunny: boolean) => `${pct}% lebih ${sunny ? "cerah" : "mendung"}`,
    thanUsual: "dari biasanya",
    usual: (v: string, src: string) => `(biasanya ${v} jam/hari menurut ${src}).`,
    recentAria: (v: string) => `PSH harian 7 hari terakhir, rata-rata ${v} jam/hari`,
    dashedRecent: (v: string) => `Garis putus-putus = kondisi biasanya (${v} jam/hari).`,
    pastYear: "Setahun terakhir",
    nextYear: "Setahun ke depan",
    vsUsual: (pct: string) => `jam/hari · ${pct}% dari biasanya`,
    kwp: (v: string) => `Panel 1 kWp ≈ ${v} kWh`,
    trendAria: (p: string, n: string) =>
      `PSH bulanan: 12 bulan terakhir rata-rata ${p}, 12 bulan ke depan ${n} jam/hari`,
    dashedTrend: "Garis putus-putus = kondisi biasanya tiap bulan.",
    showTable: "Lihat tabel",
    month: "Bulan",
    hDayCol: "Jam/hari",
    vsUsualCol: "Dibanding biasanya",
    data: "Data",
  },
});

/** Performance ratio for the 1 kWp figures, the calculator's default. */
const PR = 0.8;
const W = 320;
const KIND_LABEL = S.kindLabel;
const KIND_SHORT = S.kindShort;

const fmt = (v: number, digits = 2) =>
  v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });

type Props = {
  point: LatLon;
  region: RegionRef;
  /** Long-term average the anomalies are applied to. */
  normal: Climatology;
  source: "nasa" | "gsa";
  normalLabel: string;
  /** Show the AI analysis (needs the backend). */
  ai: boolean;
};

/** Tren tab: the last 7 days, the last 12 months and the next 12 at the clicked point. */
export default function SunTrend({ point, region, normal, source, normalLabel, ai }: Props) {
  const { lat, lon } = point;
  const [data, setData] = useState<TrendData | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Refetch only when the point moves; the long-term average is applied at render time.
  useEffect(() => {
    const ctrl = new AbortController();
    setData(null);
    setError(null);
    fetchTrend(lat, lon, new Date(), ctrl.signal)
      .then(setData)
      .catch(() => !ctrl.signal.aborted && setError(S.loadError));
    return () => ctrl.abort();
  }, [lat, lon]);

  if (error) return <p className="ai-error">{error}</p>;
  if (!data) return <p className="muted small" data-loading>{S.loading}</p>;

  const months = trendMonths(data.today, data.daily, data.clim, data.seasonal);
  const forecastMonths = months.filter((m) => m.kind === "forecast").length;
  const recent = data.satellite && calibrateRecent(recentDays(data.satellite, normal), data.daily, data.clim);

  return (
    <>
      <section>
        <h3>{S.lastWeek}</h3>
        {recent && recent.days.length > 0 ? (
          <RecentChart days={recent.days} normalLabel={normalLabel} />
        ) : (
          <p className="muted small">{S.noSatellite}</p>
        )}
        <div className="print-only tech">
          <h4>{S.techWeek}</h4>
          <dl>
            <dt>{S.source}</dt>
            <dd>
              {S.satSource}{" "}
              <code>jma_jaxa_himawari</code>
            </dd>
            <dt>{S.resolution}</dt>
            <dd>{S.resValue}</dd>
            <dt>{S.point}</dt>
            <dd>
              {lat.toFixed(4)}, {lon.toFixed(4)}
            </dd>
            <dt>{S.processing}</dt>
            <dd>
              <ul>
                {S.steps.map((step) => <li key={step}>{step}</li>)}
              </ul>
            </dd>
            <dt>{S.calibration}</dt>
            <dd>
              {recent?.ratio != null ? (
                <>
                  {S.calibRatio(formatSigned((recent.ratio - 1) * 100, 0))}
                  <span className="formula">{S.calibFormula(normalLabel)}</span>
                </>
              ) : (
                S.calibNone
              )}
            </dd>
          </dl>
        </div>
      </section>

      <section>
        <h3>{S.yearTitle}</h3>
        <TrendChart months={months} normal={normal} />
        <div className="print-only tech">
          <h4>{S.techYear}</h4>
          <dl>
            <dt>{S.pastMonths}</dt>
            <dd>
              {S.pastA} <code>ALLSKY_SFC_SW_DWN</code>{S.pastB}
            </dd>
            <dt>{S.nextMonths}</dt>
            <dd>
              {data.seasonal ? S.seasonal(forecastMonths) : S.seasonalNone}{" "}
              {S.beyond}
            </dd>
            <dt>{S.formula}</dt>
            <dd>
              <span className="formula">{S.fAnomaly}</span>
              <span className="formula">{S.fMonth(normalLabel)}</span>
              <span className="formula">{S.fKwp}</span>
            </dd>
            <dt>{S.whyAnomaly}</dt>
            <dd>{S.whyText}</dd>
          </dl>
        </div>
      </section>

      {ai && (
        <section className="card">
          <h3>{S.aiTitle}</h3>
          <ExplainCard
            path="outlook"
            body={{ region, source, months }}
            resetKey={`${region.level}:${region.id}:${source}:${lat}:${lon}`}
            label={S.aiButton}
          />
        </section>
      )}
    </>
  );
}

function RecentChart({ days, normalLabel }: { days: RecentDay[]; normalLabel: string }) {
  const H = 120;
  const PAD = { top: 14, right: 4, bottom: 20, left: 4 };
  const BAR_GAP = 8;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const recent = mean(days.map((d) => d.psh));
  const normal = mean(days.map((d) => d.normal));
  const pct = (recent / normal - 1) * 100;

  const max = Math.max(7, Math.ceil(Math.max(normal, ...days.map((d) => d.psh))));
  const plotH = H - PAD.top - PAD.bottom;
  const slot = (W - PAD.left - PAD.right) / days.length;
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;

  return (
    <>
      <p>
        {S.average} <strong>{fmt(recent)} {S.hDay}</strong>,{" "}
        {Math.round(pct) === 0 ? (
          S.same
        ) : (
          <>
            <strong>{S.more(fmt(Math.abs(pct), 0), pct > 0)}</strong>{" "}
            {S.thanUsual}
          </>
        )}{" "}
        {S.usual(fmt(normal), normalLabel)}
      </p>
      <figure className="chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={S.recentAria(fmt(recent))}>
          {days.map((d, i) => {
            const [yr, mo, da] = d.date.split("-").map(Number);
            const label = new Date(yr, mo - 1, da).toLocaleDateString(locale, { weekday: "short", day: "numeric" });
            const x = PAD.left + i * slot + BAR_GAP / 2;
            const w = slot - BAR_GAP;
            const top = y(d.psh);
            return (
              <g key={d.date}>
                <rect x={x} y={top} width={w} height={PAD.top + plotH - top} rx={3} className="bar" />
                <text x={x + w / 2} y={top - 4} className="label" textAnchor="middle">
                  {fmt(d.psh, 1)}
                </text>
                <text x={x + w / 2} y={H - 6} className="axis" textAnchor="middle">
                  {label}
                </text>
              </g>
            );
          })}
          <line x1={PAD.left} x2={W - PAD.right} y1={y(normal)} y2={y(normal)} className="ref" />
        </svg>
        <figcaption>{S.dashedRecent(fmt(normal))}</figcaption>
      </figure>
    </>
  );
}

function TrendChart({ months, normal }: { months: TrendMonth[]; normal: Climatology }) {
  const [hover, setHover] = useState<number | null>(null);
  const H = 150;
  const PAD = { top: 8, right: 2, bottom: 32, left: 2 };
  const rows = months.map((m) => {
    const [year, month] = m.month.split("-").map(Number);
    const base = normal.monthly[month - 1];
    const days = new Date(year, month, 0).getDate();
    return { ...m, label: `${MONTHS[month - 1]} ${year}`, base, psh: base * (1 + m.anomaly), days };
  });
  type Row = (typeof rows)[number];
  const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((s, r) => s + f(r), 0);
  // Day-weighted, so the average PSH and the kWh agree.
  const total = (rs: Row[]) => {
    const kwh = sum(rs, (r) => r.psh * r.days) * PR;
    return { kwh, psh: kwh / PR / sum(rs, (r) => r.days), pct: (kwh / (sum(rs, (r) => r.base * r.days) * PR) - 1) * 100 };
  };
  const past = total(rows.slice(0, 12));
  const next = total(rows.slice(12));

  const max = Math.max(7, Math.ceil(Math.max(...rows.map((r) => Math.max(r.psh, r.base)))));
  const plotH = H - PAD.top - PAD.bottom;
  const floor = PAD.top + plotH;
  const slot = (W - PAD.left - PAD.right) / rows.length;
  const y = (v: number) => floor - (v / max) * plotH;
  // Keep the tooltip inside the panel at the outer months.
  const tipLeft = hover === null ? 0 : Math.min(78, Math.max(22, ((PAD.left + (hover + 0.5) * slot) / W) * 100));

  return (
    <>
      <dl className="stats trend">
        {(
          [
            [S.pastYear, past],
            [S.nextYear, next],
          ] as const
        ).map(([title, t]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>
              {fmt(t.psh)} <small>{S.vsUsual(formatSigned(t.pct, 0))}</small>
            </dd>
            <dd>
              <small>{S.kwp(fmt(t.kwh, 0))}</small>
            </dd>
          </div>
        ))}
      </dl>
      <figure className="chart">
        <div className="chart-legend">
          {(["observed", "forecast", "normal"] as const).map((k) => (
            <span key={k}>
              <i className={`swatch trend-${k}`} />
              {KIND_SHORT[k]}
            </span>
          ))}
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={S.trendAria(fmt(past.psh), fmt(next.psh))}
        >
          {rows.map((r, i) => {
            const x = PAD.left + i * slot;
            return (
              <g key={r.month}>
                <rect x={x + 1.5} y={y(r.psh)} width={slot - 3} height={floor - y(r.psh)} rx={2} className={`bar trend-${r.kind}`} />
                <text x={x + slot / 2} y={floor + 11} className="axis" textAnchor="middle">
                  {r.label[0]}
                </text>
                <rect
                  x={x} y={PAD.top} width={slot} height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              </g>
            );
          })}
          <path d={rows.map((r, i) => `M${PAD.left + i * slot},${y(r.base)}h${slot}`).join("")} className="ref" fill="none" />
          <line x1={PAD.left + 12 * slot} x2={PAD.left + 12 * slot} y1={PAD.top} y2={floor + 14} className="divider" />
          <text x={PAD.left + 6 * slot} y={H - 4} className="axis" textAnchor="middle">
            {S.pastYear}
          </text>
          <text x={PAD.left + 18 * slot} y={H - 4} className="axis" textAnchor="middle">
            {S.nextYear}
          </text>
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: `${tipLeft}%` }}>
            <strong>{rows[hover].label}</strong>
            <div>
              {fmt(rows[hover].psh)} {S.hDay} ({formatSigned(rows[hover].anomaly * 100, 0)}%)
            </div>
            <div>{KIND_LABEL[rows[hover].kind]}</div>
          </div>
        )}
        <figcaption>{S.dashedTrend}</figcaption>
        <details className="accordion">
          <summary>{S.showTable}</summary>
          <table>
            <thead>
              <tr>
                <th>{S.month}</th>
                <th>{S.hDayCol}</th>
                <th>{S.vsUsualCol}</th>
                <th>{S.data}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month}>
                  <td>{r.label}</td>
                  <td>{fmt(r.psh)}</td>
                  <td>{formatSigned(r.anomaly * 100, 0)}%</td>
                  <td>{KIND_SHORT[r.kind]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </figure>
    </>
  );
}
