import { Suspense, lazy, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAiAvailable } from "../lib/ai";
import Calculator from "./Calculator";
import ExplainCard from "./ExplainCard";
import MonthlyChart, { type Series } from "./MonthlyChart";
import SunTrend from "./SunTrend";
import SystemPicker from "./SystemPicker";
import {
  LEVEL_LABEL, MONTHS, NO_DATA_COLOR, SOURCE_LABEL, SYSTEMS, formatSigned, gsaClimatology, gsaPvout,
  loadRegions, nasaClimatology, periodLabel, periodValue, rampFor, regionBounds, regionName, regionParents, ringAreaM2,
  regionValue,
  type Bounds, type LatLon, type Level, type Period, type RegionProps, type Regions, type Source, type SystemType,
} from "../lib/psh";

// MapLibre is the heaviest dependency; load it in its own chunk.
const PshMap = lazy(() => import("./PshMap"));
// Chat (and its markdown renderer) loads only when the drawer is opened.
const AiChat = lazy(() => import("./AiChat"));

const SOURCES: Source[] = ["nasa", "gsa", "diff"];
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
  // Both levels load once and stay cached; kecamatan only once a kabupaten is picked.
  const [data, setData] = useState<Partial<Record<Level, Regions>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const inFlight = useRef(new Set<Level>());
  const [mapLevel, setMapLevel] = useState<Level>("kabupaten");
  const [period, setPeriod] = useState<Period>(0);
  const [source, setSource] = useState<Source>("nasa");
  const [chatOpen, setChatOpen] = useState(false);
  const aiAvailable = useAiAvailable();
  // Drill-down: a kabupaten from the map, then one of its kecamatan from the list (or the map).
  const [kab, setKab] = useState<{ region: RegionProps; point: LatLon } | null>(null);
  const [kec, setKec] = useState<{ region: RegionProps; point: LatLon } | null>(null);
  const [focus, setFocus] = useState<{ bounds: Bounds; key: string } | null>(null);
  const [system, setSystem] = useState<SystemType>("rumah");
  const [showColors, setShowColors] = useState(true);
  // Roof (or plot) drawn on the map as lon/lat corners; drawing = clicks add corners.
  const [drawing, setDrawing] = useState(false);
  const [roof, setRoof] = useState<[number, number][] | null>(null);
  const [tab, setTab] = useState<Tab>("ringkasan");
  // The Tren tab fetches from three outside services, so it mounts on first open (then stays, like the others).
  const [trendOpened, setTrendOpened] = useState(false);
  const [preparing, setPreparing] = useState(false);

  // Printing is the engineer report: every accordion opens for the page, then closes again.
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      opened = [...document.querySelectorAll<HTMLDetailsElement>("details:not([open])")];
      opened.forEach((d) => (d.open = true));
    };
    const after = () => opened.forEach((d) => (d.open = false));
    addEventListener("beforeprint", before);
    addEventListener("afterprint", after);
    return () => {
      removeEventListener("beforeprint", before);
      removeEventListener("afterprint", after);
    };
  }, []);

  function ensure(l: Level) {
    if (data[l] || inFlight.current.has(l)) return;
    inFlight.current.add(l);
    loadRegions(l)
      .then((d) => setData((prev) => ({ ...prev, [l]: d })))
      .catch((err: Error) => setLoadError(err.message))
      .finally(() => inFlight.current.delete(l));
  }
  useEffect(() => ensure("kabupaten"), []);

  const regions = data[mapLevel] ?? null;
  const selected = kec?.region ?? kab?.region ?? null;
  const point = kec?.point ?? kab?.point ?? null;
  const level: Level = kec ? "kecamatan" : "kabupaten";
  const kecamatan = kab && data.kecamatan?.features
    .filter((f) => f.properties.kb === kab.region.n && f.properties.pr === kab.region.pr)
    .sort((a, b) => a.properties.n.localeCompare(b.properties.n, "id"));

  function chooseKec(f: Regions["features"][number], at?: LatLon) {
    const bounds = regionBounds(f.geometry);
    // ponytail: a list pick has no click, so the bbox centre stands in; it can fall outside very concave kecamatan.
    const centre = { lat: (bounds[0][1] + bounds[1][1]) / 2, lon: (bounds[0][0] + bounds[1][0]) / 2 };
    setKec({ region: f.properties, point: at ?? centre });
    setMapLevel("kecamatan");
    setFocus({ bounds, key: `kec:${f.properties.id}` });
  }

  function onMapSelect(region: RegionProps, at: LatLon) {
    if (mapLevel === "kabupaten") {
      setKab({ region, point: at });
      setKec(null);
      ensure("kecamatan");
      return;
    }
    // On the kecamatan map a click can land in another kabupaten; follow it.
    const parent = data.kabupaten?.features.find((f) => f.properties.n === region.kb && f.properties.pr === region.pr);
    if (parent && parent.properties.id !== kab?.region.id) setKab({ region: parent.properties, point: at });
    const f = data.kecamatan?.features.find((x) => x.properties.id === region.id);
    if (f) chooseKec(f, at);
  }

  function backToKab() {
    setKec(null);
    setMapLevel("kabupaten");
    const f = kab && data.kabupaten?.features.find((x) => x.properties.id === kab.region.id);
    if (f) setFocus({ bounds: regionBounds(f.geometry), key: `kab:${f.properties.id}` });
  }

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

  async function printReport() {
    setPreparing(true);
    setTrendOpened(true);
    // ponytail: waits for [data-loading] markers to clear (max ~15 s); per-section onReady callbacks if this gets flaky.
    await new Promise((r) => setTimeout(r, 200));
    for (let i = 0; i < 30 && document.querySelector("[data-loading]"); i++) {
      await new Promise((r) => setTimeout(r, 500));
    }
    setPreparing(false);
    print();
  }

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
            onSelect={onMapSelect}
            focus={focus}
            showColors={showColors}
            drawing={drawing}
            drawCenter={point}
            drawZoom={SYSTEMS[system].areaLabel === "lahan" ? 16 : 18}
            roof={roof}
            onDrawn={(ring) => {
              setRoof(ring);
              setDrawing(false);
            }}
            onCancelDraw={() => setDrawing(false)}
          />
        </Suspense>
        {!regions && !loadError && <div className="map-status">Memuat peta {LEVEL_LABEL[mapLevel].toLowerCase()}…</div>}
        {drawing && (
          <div className="map-status">Klik sudut-sudut {SYSTEMS[system].areaLabel}; klik titik pertama atau klik dua kali untuk selesai · Esc batal</div>
        )}
        <div className="legend" role="group" aria-label="Data peta dan legenda">
          <label className="legend-toggle">
            <span>Warna peta</span>
            <input type="checkbox" role="switch" checked={showColors} onChange={(e) => setShowColors(e.target.checked)} />
          </label>
          <div className="legend-controls">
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
          {showColors && (
            <>
              <span className="legend-title">
                {source === "diff" ? "Selisih GSA − NASA (jam/hari)" : "Jam matahari efektif per hari"}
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
            </>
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
            <h1>Peta Sinar Matahari Indonesia</h1>
            <p className="muted small">Cek berapa listrik yang bisa dihasilkan panel surya di wilayahmu</p>
          </div>
        </header>
        {aiAvailable && (
          <button type="button" className="ai-open" onClick={() => setChatOpen(true)}>
            Tanya asisten AI
          </button>
        )}

        {loadError && <p className="notice">Gagal memuat data wilayah: {loadError}</p>}

        {!selected && !loadError && (
          <div className="empty">
            <strong>Pilih wilayah di peta</strong>
            <p className="muted small">
              Klik kabupaten/kota, lalu pilih kecamatannya, untuk melihat seberapa banyak sinar matahari
              di sana, cuaca terbaru, dan perkiraan listrik dari panel surya.
            </p>
          </div>
        )}
        {selected && nasa && calcData && (
          <>
            <header className="print-only report-head">
              <h1>Laporan Teknis Potensi PLTS</h1>
              <p>
                {regionName(selected)}, {regionParents(selected)} ({LEVEL_LABEL[level]})
                {point && ` · titik ${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`}
              </p>
              <p>
                Jenis PLTS: {SYSTEMS[system].label} · Peta: {SOURCE_LABEL[source]},{" "}
                {periodLabel(period).toLowerCase()} · Dibuat{" "}
                {new Date().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })}
              </p>
            </header>
            {kec && kab && (
              <button type="button" className="back-btn" onClick={backToKab}>
                ← {regionName(kab.region)}
              </button>
            )}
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
              {value !== null && source !== "diff" && (
                <span className="hero-meaning">
                  Artinya panel surya 1 kWp menghasilkan sekitar <strong>{fmt(value * 0.8, 1)} kWh</strong> listrik
                  per hari.
                </span>
              )}
              <button type="button" className="secondary report-btn" disabled={preparing} onClick={() => void printReport()}>
                {preparing ? "Menyiapkan laporan…" : "Laporan teknis (PDF)"}
              </button>
            </section>

            {kab && (
              <details className="accordion kec-list" open>
                <summary>
                  Pilih kecamatan di {regionName(kab.region)}
                  {kecamatan && ` (${kecamatan.length})`}
                </summary>
                {!kecamatan ? (
                  <p className="muted small">Memuat daftar kecamatan…</p>
                ) : (
                  <ul>
                    {kecamatan.map((f) => {
                      const v = regionValue(f.properties, source, period);
                      return (
                        <li key={f.properties.id}>
                          <button
                            type="button"
                            aria-pressed={kec?.region.id === f.properties.id}
                            onClick={() => chooseKec(f)}
                          >
                            <span>{f.properties.n}</span>
                            <span className="muted">
                              {v === null ? "—" : source === "diff" ? formatSigned(v) : fmt(v)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </details>
            )}

            <SystemPicker value={system} onChange={setSystem} />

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
              <h2 className="print-only">Ringkasan</h2>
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
                <h3>Jam matahari tiap bulan</h3>
                <MonthlyChart series={series} period={period} />
              </section>
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-tren" aria-labelledby="tab-tren" hidden={tab !== "tren"}>
              <h2 className="print-only">Tren</h2>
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
              <h2 className="print-only">Penjelasan</h2>
              {aiAvailable && (
                <section className="card">
                  <h3>Penjelasan AI</h3>
                  <ExplainCard
                    path="explain"
                    body={{ region: { level, id: selected.id }, source, period }}
                    resetKey={`${level}:${selected.id}:${source}:${period}`}
                    label="Jelaskan dengan AI"
                  />
                </section>
              )}
              <details className="accordion" open>
                <summary>Apa itu jam matahari efektif (PSH)?</summary>
                <div className="accordion-body">
                  <p>
                    Jumlah jam per hari kalau semua sinar matahari dipadatkan jadi terik penuh. Makin tinggi,
                    makin banyak listrik dari panel surya.
                  </p>
                  <p>
                    {regionName(selected)}: <strong>{fmt(calcData.annual)} jam/hari</strong> ≈{" "}
                    {fmt(calcData.annual * 0.8, 1)} kWh per hari dari panel 1 kWp (±2 keping).
                  </p>
                </div>
              </details>
              <details className="accordion">
                <summary>Dari mana datanya?</summary>
                <ul className="accordion-body plain-list">
                  <li>
                    <strong>NASA POWER</strong>: satelit NASA, petak ±110 km.
                  </li>
                  <li>
                    <strong>Global Solar Atlas</strong> (Bank Dunia): lebih detail, ±280 m.
                  </li>
                  <li>
                    <strong>Selisih</strong>: merah = Global Solar Atlas lebih tinggi, biru = lebih rendah.
                  </li>
                </ul>
              </details>
              <div className="print-only tech">
                <h4>Detail teknis: data dan cara hitung</h4>
                <dl>
                  <dt>PSH</dt>
                  <dd>
                    Iradiasi global horizontal (GHI) harian ÷ 1 kW/m² (iradiansi STC). Angkanya sama dengan GHI dalam
                    kWh/m²/hari, satuannya jam/hari.
                  </dd>
                  <dt>NASA POWER</dt>
                  <dd>
                    Parameter <code>ALLSKY_SFC_SW_DWN</code>, klimatologi jangka panjang, grid 1° (±110 km). Nilai
                    wilayah = rata-rata grid yang diinterpolasi bilinear di titik-titik sampel di dalam poligon.
                  </dd>
                  <dt>Global Solar Atlas 2.0</dt>
                  <dd>
                    ESMAP/Solargis. GHI ±280 m dan PVOUT ±1 km (kWh/kWp/hari). Nilai wilayah = rata-rata piksel yang
                    titik tengahnya di dalam poligon. GSA hanya menerbitkan PVOUT bulanan, jadi GHI bulanan
                    diestimasi:
                    <span className="formula">GHI bulan = GHI tahunan × PVOUT bulan ÷ PVOUT tahunan</span>
                  </dd>
                  <dt>Batas wilayah</dt>
                  <dd>
                    BPS lewat OCHA HDX COD-AB / geoBoundaries, disederhanakan untuk peta. Pulau sangat kecil bisa
                    tidak tercakup raster GSA.
                  </dd>
                  <dt>Produksi</dt>
                  <dd>
                    <span className="formula">produksi = PSH × kWp × PR</span>
                    PR bawaan 0,8: gabungan rugi suhu, inverter, kabel, debu, dan mismatch.
                  </dd>
                  <dt>Data titik</dt>
                  <dd>
                    Tren dan Perkiraan listrik 3 hari memakai koordinat yang diklik (atau titik tengah kecamatan
                    yang dipilih dari daftar), bukan rata-rata wilayah.
                  </dd>
                </dl>
              </div>
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-kalkulator" aria-labelledby="tab-kalkulator" hidden={tab !== "kalkulator"}>
              <h2 className="print-only">Kalkulator</h2>
              <Calculator
                key={system}
                system={system}
                data={calcData}
                sourceLabel={calcLabel}
                pvout={gsaPvout(selected)}
                billReader={aiAvailable}
                point={point}
                roofArea={roof && ringAreaM2(roof)}
                drawing={drawing}
                onDraw={() => setDrawing(true)}
                onCancelDraw={() => setDrawing(false)}
                onClearRoof={() => setRoof(null)}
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
