import { useEffect, useState } from "react";
import type { RegionRef, TrendMonth } from "../../shared/protocol";
import {
  MONTHS, calibrateRecent, fetchTrend, formatSigned, recentDays, trendMonths,
  type Climatology, type LatLon, type RecentDay, type TrendData,
} from "../lib/psh";
import ExplainCard from "./ExplainCard";

/** Performance ratio for the 1 kWp figures, the calculator's default. */
const PR = 0.8;
const W = 320;
const KIND_LABEL: Record<TrendMonth["kind"], string> = {
  observed: "Sudah terjadi (data NASA)",
  forecast: "Perkiraan musim (model ECMWF)",
  normal: "Kondisi biasanya",
};
const KIND_SHORT: Record<TrendMonth["kind"], string> = {
  observed: "Sudah terjadi",
  forecast: "Perkiraan",
  normal: "Biasanya",
};

const fmt = (v: number, digits = 2) =>
  v.toLocaleString("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: digits });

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
      .catch(() => !ctrl.signal.aborted && setError("Data tidak bisa dimuat. Coba lagi nanti."));
    return () => ctrl.abort();
  }, [lat, lon]);

  if (error) return <p className="ai-error">{error}</p>;
  if (!data) return <p className="muted small" data-loading>Memuat data satelit dan perkiraan musim…</p>;

  const months = trendMonths(data.today, data.daily, data.clim, data.seasonal);
  const forecastMonths = months.filter((m) => m.kind === "forecast").length;
  const recent = data.satellite && calibrateRecent(recentDays(data.satellite, normal), data.daily, data.clim);

  return (
    <>
      <section>
        <h3>Seminggu terakhir</h3>
        {recent && recent.days.length > 0 ? (
          <RecentChart days={recent.days} normalLabel={normalLabel} />
        ) : (
          <p className="muted small">Data satelit tidak bisa dimuat untuk titik ini.</p>
        )}
        <div className="print-only tech">
          <h4>Detail teknis: seminggu terakhir</h4>
          <dl>
            <dt>Sumber</dt>
            <dd>
              Satelit Himawari-9 (JMA/JAXA) lewat Open-Meteo Satellite Radiation API, model{" "}
              <code>jma_jaxa_himawari</code>
            </dd>
            <dt>Resolusi</dt>
            <dd>0,05° (±5 km), data per jam</dd>
            <dt>Titik</dt>
            <dd>
              {lat.toFixed(4)}, {lon.toFixed(4)}
            </dd>
            <dt>Pengolahan</dt>
            <dd>
              <ul>
                <li>GHI per jam dijumlahkan per hari (waktu setempat).</li>
                <li>Jam kosong diisi rata-rata jam sebelum dan sesudahnya.</li>
                <li>Hari dengan lebih dari 2 jam kosong dibuang.</li>
              </ul>
            </dd>
            <dt>Kalibrasi</dt>
            <dd>
              {recent?.ratio != null ? (
                <>
                  Di titik ini satelit membaca {formatSigned((recent.ratio - 1) * 100, 0)}% dibanding NASA POWER
                  harian, pada hari yang datanya ada di keduanya.
                  <span className="formula">PSH hari = PSH satelit ÷ rasio ÷ normal NASA × normal {normalLabel}</span>
                </>
              ) : (
                "Belum bisa (kurang dari 7 hari yang datanya ada di NASA dan satelit), jadi angkanya mentah dan bisa lebih tinggi dari aslinya."
              )}
            </dd>
          </dl>
        </div>
      </section>

      <section>
        <h3>Setahun terakhir dan setahun ke depan</h3>
        <TrendChart months={months} normal={normal} />
        <div className="print-only tech">
          <h4>Detail teknis: setahun terakhir dan ke depan</h4>
          <dl>
            <dt>Bulan lalu</dt>
            <dd>
              NASA POWER harian <code>ALLSKY_SFC_SW_DWN</code>, grid ±110 km, tertinggal ±1 minggu. Bulan dengan
              minimal 20 hari data dipakai; sisanya dianggap kondisi biasanya.
            </dd>
            <dt>Bulan depan</dt>
            <dd>
              {data.seasonal
                ? `ECMWF SEAS5 lewat Open-Meteo Seasonal API (diperbarui tiap tanggal 5), ${forecastMonths} bulan. Perkiraan musim hanya memberi arah umum: lebih cerah atau lebih mendung dari biasanya.`
                : "Perkiraan musim tidak bisa dimuat."}{" "}
              Lebih jauh dari ±6 bulan belum ada model yang bisa memperkirakan, jadi dipakai kondisi biasanya.
            </dd>
            <dt>Rumus</dt>
            <dd>
              <span className="formula">anomali = rata-rata bulan ÷ normal sumbernya − 1</span>
              <span className="formula">PSH bulan = normal {normalLabel} × (1 + anomali)</span>
              <span className="formula">produksi 1 kWp = PSH × hari × PR 0,8</span>
            </dd>
            <dt>Kenapa anomali</dt>
            <dd>Tiap sumber dibandingkan dengan normalnya sendiri, jadi bias satelit atau model saling menghapus.</dd>
          </dl>
        </div>
      </section>

      {ai && (
        <section className="card">
          <h3>Analisa AI</h3>
          <ExplainCard
            path="outlook"
            body={{ region, source, months }}
            resetKey={`${region.level}:${region.id}:${source}:${lat}:${lon}`}
            label="Analisa dengan AI"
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
        Rata-rata <strong>{fmt(recent)} jam/hari</strong>,{" "}
        {Math.round(pct) === 0 ? (
          "sama seperti biasanya"
        ) : (
          <>
            <strong>
              {fmt(Math.abs(pct), 0)}% lebih {pct > 0 ? "cerah" : "mendung"}
            </strong>{" "}
            dari biasanya
          </>
        )}{" "}
        (biasanya {fmt(normal)} jam/hari menurut {normalLabel}).
      </p>
      <figure className="chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`PSH harian 7 hari terakhir, rata-rata ${fmt(recent)} jam/hari`}>
          {days.map((d, i) => {
            const [yr, mo, da] = d.date.split("-").map(Number);
            const label = new Date(yr, mo - 1, da).toLocaleDateString("id-ID", { weekday: "short", day: "numeric" });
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
        <figcaption>Garis putus-putus = kondisi biasanya ({fmt(normal)} jam/hari).</figcaption>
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
            ["Setahun terakhir", past],
            ["Setahun ke depan", next],
          ] as const
        ).map(([title, t]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>
              {fmt(t.psh)} <small>jam/hari · {formatSigned(t.pct, 0)}% dari biasanya</small>
            </dd>
            <dd>
              <small>Panel 1 kWp ≈ {fmt(t.kwh, 0)} kWh</small>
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
          aria-label={`PSH bulanan: 12 bulan terakhir rata-rata ${fmt(past.psh)}, 12 bulan ke depan ${fmt(next.psh)} jam/hari`}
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
            Setahun terakhir
          </text>
          <text x={PAD.left + 18 * slot} y={H - 4} className="axis" textAnchor="middle">
            Setahun ke depan
          </text>
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: `${tipLeft}%` }}>
            <strong>{rows[hover].label}</strong>
            <div>
              {fmt(rows[hover].psh)} jam/hari ({formatSigned(rows[hover].anomaly * 100, 0)}%)
            </div>
            <div>{KIND_LABEL[rows[hover].kind]}</div>
          </div>
        )}
        <figcaption>Garis putus-putus = kondisi biasanya tiap bulan.</figcaption>
        <details className="accordion">
          <summary>Lihat tabel</summary>
          <table>
            <thead>
              <tr>
                <th>Bulan</th>
                <th>Jam/hari</th>
                <th>Dibanding biasanya</th>
                <th>Data</th>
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
