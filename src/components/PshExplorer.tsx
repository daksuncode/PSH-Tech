import { Suspense, lazy, useEffect, useState, type KeyboardEvent } from "react";
import { useAiAvailable } from "../lib/ai";
import Calculator from "./Calculator";
import ExplainCard from "./ExplainCard";
import MonthlyChart, { type Series } from "./MonthlyChart";
import SunTrend from "./SunTrend";
import {
  LEVEL_LABEL, MONTHS, NO_DATA_COLOR, SOURCE_LABEL, formatSigned, gsaClimatology, gsaPvout,
  loadRegions, nasaClimatology, periodLabel, periodValue, rampFor, regionName, regionParents,
  regionValue,
  type LatLon, type Level, type Period, type RegionProps, type Regions, type Source,
} from "../lib/psh";

// MapLibre is the heaviest dependency; load it in its own chunk.
const PshMap = lazy(() => import("./PshMap"));
// Chat (and its markdown renderer) loads only when the drawer is opened.
const AiChat = lazy(() => import("./AiChat"));

const LEVELS: Level[] = ["kabupaten", "kecamatan"];
const SOURCES: Source[] = ["nasa", "gsa", "diff"];
const GSA_MONTHLY_NOTE = "GSA bulanan = estimasi dari GHI tahunan × profil PVOUT bulanan GSA.";
const TABS = [
  { id: "ringkasan", label: "Ringkasan" },
  { id: "tren", label: "Tren" },
  { id: "penjelasan", label: "Penjelasan" },
  { id: "kalkulator", label: "Kalkulator" },
] as const;
type Tab = (typeof TABS)[number]["id"];
const fmt = (v: number, digits = 2) =>
  v.toLocaleString("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: digits });

export default function PshExplorer() {
  const [level, setLevel] = useState<Level>("kabupaten");
  const [regions, setRegions] = useState<Regions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<Period>(0);
  const [source, setSource] = useState<Source>("nasa");
  const [chatOpen, setChatOpen] = useState(false);
  const aiAvailable = useAiAvailable();
  const [selected, setSelected] = useState<RegionProps | null>(null);
  const [point, setPoint] = useState<LatLon | null>(null);
  const [tab, setTab] = useState<Tab>("ringkasan");
  // The Tren tab fetches from three outside services, so it mounts on first open (then stays, like the others).
  const [trendOpened, setTrendOpened] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setSelected(null);
    loadRegions(level)
      .then((data) => !cancelled && setRegions(data))
      .catch((err: Error) => !cancelled && setLoadError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [level]);

  const gsaAvailable = !!regions?.features.some((f) => f.properties.g0 !== undefined);
  const nasa = selected && nasaClimatology(selected);
  const gsa = selected && gsaClimatology(selected);
  const value = selected && regionValue(selected, source, period);
  // The calculator follows the chosen source; "diff" uses the finer GSA data.
  const calcData = source === "nasa" ? nasa : gsa ?? nasa;
  const calcSource = source === "nasa" || !gsa ? "nasa" : "gsa";
  const calcLabel = SOURCE_LABEL[calcSource];
  const series: Series[] = [
    ...(nasa ? [{ key: "nasa", label: SOURCE_LABEL.nasa, data: nasa }] : []),
    ...(gsa ? [{ key: "gsa", label: SOURCE_LABEL.gsa, data: gsa }] : []),
  ];
  const ramp = rampFor(source);

  function selectTab(id: Tab) {
    setTab(id);
    if (id === "tren") setTrendOpened(true);
  }

  // Arrow keys / Home / End move between tabs (WAI-ARIA tabs pattern).
  function onTabKey(e: KeyboardEvent) {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const id = TABS[(next + TABS.length) % TABS.length].id;
    selectTab(id);
    document.getElementById(`tab-${id}`)?.focus();
  }

  return (
    <div className="layout">
      <div className="map-wrap">
        <Suspense fallback={<div className="map map-loading">Memuat peta…</div>}>
          <PshMap
            regions={regions}
            source={source}
            period={period}
            selectedId={selected?.id ?? null}
            onSelect={(region, at) => {
              setSelected(region);
              setPoint(at);
            }}
          />
        </Suspense>
        {loading && <div className="map-status">Memuat data {LEVEL_LABEL[level].toLowerCase()}…</div>}
        <div className="legend" aria-label="Legenda PSH">
          <span className="legend-title">
            {source === "diff" ? "Selisih GSA − NASA (jam/hari)" : `PSH (jam/hari) · ${SOURCE_LABEL[source]}`}
            {" · "}{periodLabel(period)}
          </span>
          <div className="legend-ramp">
            {ramp.map(([stop, color]) => (
              <span key={stop} style={{ background: color }} />
            ))}
          </div>
          <div className="legend-ticks">
            {ramp.map(([stop]) => (
              <span key={stop}>{source === "diff" && stop !== 0 ? `${stop > 0 ? "+" : "−"}${Math.abs(stop)}` : stop}</span>
            ))}
          </div>
          {source !== "nasa" && (
            <div className="legend-nodata">
              <i style={{ background: NO_DATA_COLOR }} /> Tidak ada data GSA
            </div>
          )}
        </div>
      </div>

      <aside className="panel">
        {chatOpen && (
          <Suspense fallback={<div className="ai-chat" />}>
            <AiChat
              region={selected ? { level, id: selected.id } : null}
              regionName={selected ? `${regionName(selected)}, ${regionParents(selected)}` : null}
              onClose={() => setChatOpen(false)}
            />
          </Suspense>
        )}
        <header className="panel-head">
          <img src="/favicon.svg" alt="" width={36} height={36} />
          <div>
            <h1>Peta Peak Sun Hours Indonesia</h1>
            <p className="muted small">Jam matahari puncak per wilayah untuk perencanaan PLTS</p>
          </div>
        </header>
        {aiAvailable && (
          <button type="button" className="ai-open" onClick={() => setChatOpen(true)}>
            Tanya asisten AI
          </button>
        )}

        <div className="controls">
          <div className="segmented" role="group" aria-label="Tingkat wilayah">
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={level === l}
                onClick={() => setLevel(l)}
              >
                {LEVEL_LABEL[l]}
              </button>
            ))}
          </div>
          <div className="controls-row">
            <label>
              Sumber data
              <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
                {SOURCES.map((s) => (
                  <option key={s} value={s} disabled={s !== "nasa" && !gsaAvailable}>
                    {SOURCE_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Periode
              <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
                <option value={0}>Rata-rata tahunan</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loadError && <p className="notice">Gagal memuat data wilayah: {loadError}</p>}

        {!selected && !loadError && (
          <div className="empty">
            <strong>Pilih wilayah di peta</strong>
            <p className="muted small">
              Klik {LEVEL_LABEL[level].toLowerCase()} untuk melihat nilai PSH, tren 12 bulan terakhir
              dan ke depan, penjelasan, dan kalkulator PLTS.
            </p>
          </div>
        )}
        {selected && nasa && calcData && (
          <>
            <section className="hero">
              <h2>{regionName(selected)}</h2>
              <span className="muted small">{regionParents(selected)}</span>
              <span className="hero-value">
                {value === null ? "—" : source === "diff" ? formatSigned(value) : value.toFixed(2)}
                <small> jam/hari</small>
              </span>
              <span className="chip">
                {SOURCE_LABEL[source]} · {periodLabel(period)}
              </span>
              {value === null && <span className="muted small">Tidak ada data GSA untuk wilayah ini.</span>}
            </section>

            <div className="tabs" role="tablist" aria-label="Detail wilayah" onKeyDown={onTabKey}>
              {TABS.map((t) => (
                <button
                  key={t.id}
                  id={`tab-${t.id}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  aria-controls={`panel-${t.id}`}
                  tabIndex={tab === t.id ? 0 : -1}
                  onClick={() => selectTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Panels stay mounted so a streamed AI explanation and calculator inputs survive tab switches. */}
            <div className="tab-panel" role="tabpanel" id="panel-ringkasan" aria-labelledby="tab-ringkasan" hidden={tab !== "ringkasan"}>
              {gsa && (
                <dl className="stats compare">
                  <div>
                    <dt>NASA POWER</dt>
                    <dd>{periodValue(nasa, period).toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt>Global Solar Atlas</dt>
                    <dd>{periodValue(gsa, period).toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt>Selisih</dt>
                    <dd>
                      {formatSigned(periodValue(gsa, period) - periodValue(nasa, period))}
                      <small>
                        {" "}({formatSigned(
                          ((periodValue(gsa, period) - periodValue(nasa, period)) / periodValue(nasa, period)) * 100,
                          0,
                        )}%)
                      </small>
                    </dd>
                  </div>
                </dl>
              )}
              <section>
                <h3>PSH bulanan</h3>
                <MonthlyChart series={series} period={period} note={gsa ? GSA_MONTHLY_NOTE : undefined} />
              </section>
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-tren" aria-labelledby="tab-tren" hidden={tab !== "tren"}>
              {trendOpened && point && (
                <SunTrend
                  point={point}
                  region={{ level, id: selected.id }}
                  normal={calcData}
                  source={calcSource}
                  normalLabel={calcLabel}
                  ai={aiAvailable}
                />
              )}
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-penjelasan" aria-labelledby="tab-penjelasan" hidden={tab !== "penjelasan"}>
              {aiAvailable && (
                <section className="card">
                  <h3>Penjelasan AI</h3>
                  <p className="muted small">
                    Arti angka wilayah ini, beda NASA dan GSA, serta pola musimannya.
                  </p>
                  <ExplainCard
                    path="explain"
                    body={{ region: { level, id: selected.id }, source, period }}
                    resetKey={`${level}:${selected.id}:${source}:${period}`}
                    label="Jelaskan dengan AI"
                  />
                </section>
              )}
              <section>
                <h3>Apa itu PSH?</h3>
                <p>
                  Peak Sun Hours adalah radiasi matahari harian yang dinyatakan sebagai jumlah jam
                  penyinaran penuh 1 kW/m². Radiasi 5 kWh/m²/hari sama dengan 5 jam PSH.
                </p>
                <p>
                  Di {regionName(selected)}, rata-rata {fmt(calcData.annual)} jam/hari berarti tiap 1 kWp panel
                  menghasilkan sekitar <strong>{fmt(calcData.annual * 0.8, 1)} kWh per hari</strong>{" "}
                  (dengan performance ratio 0,8).
                </p>
              </section>
              <section>
                <h3>Sumber data</h3>
                <p>
                  <strong>NASA POWER</strong>: grid 1° (±110 km) yang diinterpolasi ke dalam batas
                  wilayah, jadi wilayah yang berdekatan bisa bernilai mirip.
                </p>
                <p>
                  <strong>Global Solar Atlas</strong>: rata-rata piksel ±280 m (GHI) di dalam batas
                  wilayah, lebih cocok untuk membandingkan wilayah yang berdekatan. Nilai bulanannya
                  diestimasi dari GHI tahunan × profil PVOUT bulanan.
                </p>
                <p>
                  <strong>Selisih</strong> = GSA − NASA. Positif (merah di peta) berarti GSA lebih tinggi.
                </p>
              </section>
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-kalkulator" aria-labelledby="tab-kalkulator" hidden={tab !== "kalkulator"}>
              <Calculator
                data={calcData}
                sourceLabel={calcLabel}
                pvout={gsaPvout(selected)}
                billReader={aiAvailable}
                point={point}
              />
            </div>
          </>
        )}

        <footer className="muted small">
          Data: <a href="https://power.larc.nasa.gov" target="_blank" rel="noreferrer">NASA POWER</a>
          {" · "}
          <a href="https://globalsolaratlas.info" target="_blank" rel="noreferrer">Global Solar Atlas 2.0</a>
          {" "}© 2019 Solargis (CC BY 4.0)
          {" · "}Satelit, prakiraan cuaca & musiman: <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a>
          {" "}(CC BY 4.0), Himawari-9 JMA/JAXA, ECMWF SEAS5
          {" · "}Batas wilayah: BPS via{" "}
          <a href="https://data.humdata.org/dataset/cod-ab-idn" target="_blank" rel="noreferrer">OCHA HDX</a>
          {" / "}
          <a href="https://www.geoboundaries.org" target="_blank" rel="noreferrer">geoBoundaries</a>
          {" "}(CC BY 3.0 IGO)
          {" · "}Peta: <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>{" "}
          © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
        </footer>
      </aside>
    </div>
  );
}
