import { Suspense, lazy, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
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
import { lang, locale, pick, setLang } from "../lib/i18n";

// MapLibre is the heaviest dependency; load it in its own chunk.
const PshMap = lazy(() => import("./PshMap"));
// Chat (and its markdown renderer) loads only when the drawer is opened.
const AiChat = lazy(() => import("./AiChat"));

const S = pick({
  en: {
    tabs: { ringkasan: "Summary", tren: "Trend", penjelasan: "Explanation", kalkulator: "Calculator" },
    language: "Language",
    closePanel: "Close panel",
    openPanel: "Open panel",
    loadingMap: "Loading map…",
    loadingLevelMap: (level: string) => `Loading ${level} map…`,
    focusOn: (name: string) => `Focus on ${name}`,
    drawArea: (area: string) => `Draw ${area}`,
    drawCorners: (area: string) => `Click the corners of the ${area}; click the first point or double-click to finish`,
    cancelEsc: "Cancel (Esc)",
    redraw: "Redraw",
    remove: "Clear",
    pickRegionFirst: "Click a region on the map first",
    askAi: "Ask the AI assistant",
    legendGroup: "Map data and legend",
    mapColors: "Map colours",
    satellite: "Satellite imagery",
    dataSource: "Data source",
    period: "Period",
    annualAverage: "Annual average",
    diffLegend: "GSA − NASA difference (h/day)",
    pshLegend: "Peak sun hours per day",
    noGsaData: "No GSA data",
    title: "Indonesia Sunshine Map",
    subtitle: "See how much electricity solar panels can produce in your area",
    loadError: (err: string) => `Failed to load region data: ${err}`,
    emptyTitle: "Pick a region on the map",
    emptyBody:
      "Click a regency/city, then pick a district, to see how much sunshine it gets, the latest weather, and an estimate of solar panel output.",
    reportTitle: "Solar PV Potential Technical Report",
    reportPoint: (lat: string, lon: string) => ` · point ${lat}, ${lon}`,
    reportSystem: "PV system type:",
    reportMap: "Map:",
    reportCreated: "Created",
    hDay: "h/day",
    noGsaRegion: "No GSA data for this region.",
    meaningPre: "That means a 1 kWp solar panel produces about",
    meaningPost: "of electricity per day.",
    preparingReport: "Preparing report…",
    reportBtn: "Technical report (PDF)",
    pickKecIn: (name: string) => `Pick a district in ${name}`,
    loadingKec: "Loading district list…",
    tabsLabel: "Region details",
    diff: "Difference",
    monthlyHours: "Sun hours by month",
    aiExplanation: "AI explanation",
    explainWithAi: "Explain with AI",
    whatIsPsh: "What are peak sun hours (PSH)?",
    pshBody:
      "The number of hours per day if all the day's sunlight were packed into full, strong sun. The higher it is, the more electricity solar panels produce.",
    pshKwh: (kwh: string) => `${kwh} kWh per day from a 1 kWp panel (±2 modules).`,
    dataFrom: "Where does the data come from?",
    nasaDesc: ": NASA satellites, ±110 km grid cells.",
    gsaDesc: " (World Bank): more detailed, ±280 m.",
    diffDesc: ": red = Global Solar Atlas is higher, blue = lower.",
    techTitle: "Technical details: data and method",
    techPsh:
      "Daily global horizontal irradiation (GHI) ÷ 1 kW/m² (STC irradiance). The figure equals GHI in kWh/m²/day, in units of h/day.",
    techNasaPre: "Parameter ",
    techNasaPost:
      ", long-term climatology, 1° grid (±110 km). Region value = average of the grid, bilinearly interpolated at sample points inside the polygon.",
    techGsa:
      "ESMAP/Solargis. GHI ±280 m and PVOUT ±1 km (kWh/kWp/day). Region value = average of pixels whose centre lies inside the polygon. GSA only publishes monthly PVOUT, so monthly GHI is estimated:",
    techGsaFormula: "monthly GHI = annual GHI × monthly PVOUT ÷ annual PVOUT",
    techBoundsTitle: "Region boundaries",
    techBounds:
      "BPS via OCHA HDX COD-AB / geoBoundaries, simplified for the map. Very small islands may not be covered by the GSA raster.",
    techProdTitle: "Output",
    techProdFormula: "output = PSH × kWp × PR",
    techProd: "Default PR 0.8: combined temperature, inverter, cable, soiling and mismatch losses.",
    techPointTitle: "Point data",
    techPoint:
      "Trend and the 3-day power forecast use the clicked coordinates (or the centre of the district picked from the list), not the region average.",
    creditSat: "Satellite, weather & seasonal forecasts:",
    creditBounds: "Region boundaries: BPS via",
    creditMap: "Map:",
  },
  id: {
    tabs: { ringkasan: "Ringkasan", tren: "Tren", penjelasan: "Penjelasan", kalkulator: "Kalkulator" },
    language: "Bahasa",
    closePanel: "Tutup panel",
    openPanel: "Buka panel",
    loadingMap: "Memuat peta…",
    loadingLevelMap: (level: string) => `Memuat peta ${level}…`,
    focusOn: (name: string) => `Fokus ke ${name}`,
    drawArea: (area: string) => `Gambar ${area}`,
    drawCorners: (area: string) => `Klik sudut-sudut ${area}; klik titik pertama atau klik dua kali untuk selesai`,
    cancelEsc: "Batal (Esc)",
    redraw: "Gambar ulang",
    remove: "Hapus",
    pickRegionFirst: "Klik wilayah di peta dulu",
    askAi: "Tanya asisten AI",
    legendGroup: "Data peta dan legenda",
    mapColors: "Warna peta",
    satellite: "Citra satelit",
    dataSource: "Sumber data",
    period: "Periode",
    annualAverage: "Rata-rata tahunan",
    diffLegend: "Selisih GSA − NASA (jam/hari)",
    pshLegend: "Jam matahari efektif per hari",
    noGsaData: "Tidak ada data GSA",
    title: "Peta Sinar Matahari Indonesia",
    subtitle: "Cek berapa listrik yang bisa dihasilkan panel surya di wilayahmu",
    loadError: (err: string) => `Gagal memuat data wilayah: ${err}`,
    emptyTitle: "Pilih wilayah di peta",
    emptyBody:
      "Klik kabupaten/kota, lalu pilih kecamatannya, untuk melihat seberapa banyak sinar matahari di sana, cuaca terbaru, dan perkiraan listrik dari panel surya.",
    reportTitle: "Laporan Teknis Potensi PLTS",
    reportPoint: (lat: string, lon: string) => ` · titik ${lat}, ${lon}`,
    reportSystem: "Jenis PLTS:",
    reportMap: "Peta:",
    reportCreated: "Dibuat",
    hDay: "jam/hari",
    noGsaRegion: "Tidak ada data GSA untuk wilayah ini.",
    meaningPre: "Artinya panel surya 1 kWp menghasilkan sekitar",
    meaningPost: "listrik per hari.",
    preparingReport: "Menyiapkan laporan…",
    reportBtn: "Laporan teknis (PDF)",
    pickKecIn: (name: string) => `Pilih kecamatan di ${name}`,
    loadingKec: "Memuat daftar kecamatan…",
    tabsLabel: "Detail wilayah",
    diff: "Selisih",
    monthlyHours: "Jam matahari tiap bulan",
    aiExplanation: "Penjelasan AI",
    explainWithAi: "Jelaskan dengan AI",
    whatIsPsh: "Apa itu jam matahari efektif (PSH)?",
    pshBody:
      "Jumlah jam per hari kalau semua sinar matahari dipadatkan jadi terik penuh. Makin tinggi, makin banyak listrik dari panel surya.",
    pshKwh: (kwh: string) => `${kwh} kWh per hari dari panel 1 kWp (±2 keping).`,
    dataFrom: "Dari mana datanya?",
    nasaDesc: ": satelit NASA, petak ±110 km.",
    gsaDesc: " (Bank Dunia): lebih detail, ±280 m.",
    diffDesc: ": merah = Global Solar Atlas lebih tinggi, biru = lebih rendah.",
    techTitle: "Detail teknis: data dan cara hitung",
    techPsh:
      "Iradiasi global horizontal (GHI) harian ÷ 1 kW/m² (iradiansi STC). Angkanya sama dengan GHI dalam kWh/m²/hari, satuannya jam/hari.",
    techNasaPre: "Parameter ",
    techNasaPost:
      ", klimatologi jangka panjang, grid 1° (±110 km). Nilai wilayah = rata-rata grid yang diinterpolasi bilinear di titik-titik sampel di dalam poligon.",
    techGsa:
      "ESMAP/Solargis. GHI ±280 m dan PVOUT ±1 km (kWh/kWp/hari). Nilai wilayah = rata-rata piksel yang titik tengahnya di dalam poligon. GSA hanya menerbitkan PVOUT bulanan, jadi GHI bulanan diestimasi:",
    techGsaFormula: "GHI bulan = GHI tahunan × PVOUT bulan ÷ PVOUT tahunan",
    techBoundsTitle: "Batas wilayah",
    techBounds:
      "BPS lewat OCHA HDX COD-AB / geoBoundaries, disederhanakan untuk peta. Pulau sangat kecil bisa tidak tercakup raster GSA.",
    techProdTitle: "Produksi",
    techProdFormula: "produksi = PSH × kWp × PR",
    techProd: "PR bawaan 0,8: gabungan rugi suhu, inverter, kabel, debu, dan mismatch.",
    techPointTitle: "Data titik",
    techPoint:
      "Tren dan Perkiraan listrik 3 hari memakai koordinat yang diklik (atau titik tengah kecamatan yang dipilih dari daftar), bukan rata-rata wilayah.",
    creditSat: "Satelit, prakiraan cuaca & musiman:",
    creditBounds: "Batas wilayah: BPS via",
    creditMap: "Peta:",
  },
});

const SOURCES: Source[] = ["nasa", "gsa", "diff"];
const TABS = (["ringkasan", "tren", "penjelasan", "kalkulator"] as const).map((id) => ({ id, label: S.tabs[id] }));
type Tab = (typeof TABS)[number]["id"];
const fmt = (v: number, digits = 2) =>
  v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** A 3×2 grid of PV cells. */
const PanelIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 3h12l1 8H1z M5.5 3l-.5 8 M10.5 3l.5 8 M1.5 7h13" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M8 11v3M5 14h6" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export default function PshExplorer() {
  // Both levels load once and stay cached; kecamatan only once a kabupaten is picked.
  const [data, setData] = useState<Partial<Record<Level, Regions>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const inFlight = useRef(new Set<Level>());
  const [period, setPeriod] = useState<Period>(0);
  const [source, setSource] = useState<Source>("nasa");
  const [chatOpen, setChatOpen] = useState(false);
  // Mounted on first open, then kept: closing slides it away (CSS) and the conversation survives.
  const [chatMounted, setChatMounted] = useState(false);
  const openChat = () => {
    setChatMounted(true);
    setChatOpen(true);
  };
  const aiAvailable = useAiAvailable();
  // Drill-down: a kabupaten from the map, then one of its kecamatan from the list (or the map).
  const [kab, setKab] = useState<{ region: RegionProps; point: LatLon } | null>(null);
  const [kec, setKec] = useState<{ region: RegionProps; point: LatLon } | null>(null);
  const [focus, setFocus] = useState<{ bounds: Bounds; key: string } | null>(null);
  const [system, setSystem] = useState<SystemType>("rumah");
  const [showColors, setShowColors] = useState(true);
  const [satellite, setSatellite] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  // Kecamatan list: open for a new kabupaten, folds away once one is picked.
  const [kecListOpen, setKecListOpen] = useState(true);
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

  // The map always shows kabupaten; a picked kecamatan is drawn on it as an outline only.
  const regions = data.kabupaten ?? null;
  const kecFeature = kec ? data.kecamatan?.features.find((x) => x.properties.id === kec.region.id) ?? null : null;
  const selected = kec?.region ?? kab?.region ?? null;
  const point = kec?.point ?? kab?.point ?? null;
  const level: Level = kec ? "kecamatan" : "kabupaten";
  const kecamatan = useMemo(
    () => kab && data.kecamatan?.features
      .filter((f) => f.properties.kb === kab.region.n && f.properties.pr === kab.region.pr)
      .sort((a, b) => a.properties.n.localeCompare(b.properties.n, "id")),
    [kab, data.kecamatan],
  );
  // The same kecamatan, drawn on the map as thin lines.
  const subdivisions = useMemo<Regions | null>(
    () => (kecamatan ? { type: "FeatureCollection", features: kecamatan } : null),
    [kecamatan],
  );

  function chooseKec(f: Regions["features"][number], at?: LatLon) {
    const bounds = regionBounds(f.geometry);
    // ponytail: a list pick has no click, so the bbox centre stands in; it can fall outside very concave kecamatan.
    const centre = { lat: (bounds[0][1] + bounds[1][1]) / 2, lon: (bounds[0][0] + bounds[1][0]) / 2 };
    setKec({ region: f.properties, point: at ?? centre });
    setKecListOpen(false);
    setFocus({ bounds, key: `kec:${f.properties.id}` });
  }

  function onMapSelect(region: RegionProps, at: LatLon) {
    setKab({ region, point: at });
    setKec(null);
    setKecListOpen(true);
    ensure("kecamatan");
    // Fly in so its kecamatan lines are big enough to see and click.
    const f = data.kabupaten?.features.find((x) => x.properties.id === region.id);
    if (f) setFocus({ bounds: regionBounds(f.geometry), key: `kab:${region.id}:${Date.now()}` });
  }

  /** Fly back to the selected region (kecamatan first). */
  function refocus() {
    const f = kecFeature ?? data.kabupaten?.features.find((x) => x.properties.id === kab?.region.id);
    // Unique key: the same region again must still fly.
    if (f) setFocus({ bounds: regionBounds(f.geometry), key: `focus:${f.properties.id}:${Date.now()}` });
  }

  function backToKab() {
    setKec(null);
    setKecListOpen(true);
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
    <div className={["layout", panelOpen ? "" : "panel-closed", chatOpen ? "chat-open" : ""].join(" ").trim()}>
      <div className="map-wrap">
        <button type="button" className="map-ctrl map-burger" onClick={() => setPanelOpen(!panelOpen)}
          aria-expanded={panelOpen} aria-controls="side-panel" title={panelOpen ? S.closePanel : S.openPanel}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        <Suspense fallback={<div className="map map-loading">{S.loadingMap}</div>}>
          <PshMap
            regions={regions}
            source={source}
            period={period}
            // One outline at a time: the kecamatan once picked, else its kabupaten.
            selectedId={kec ? null : kab?.region.id ?? null}
            highlight={kecFeature}
            subdivisions={subdivisions}
            onSelectKec={(id, at) => {
              const f = kecamatan?.find((x) => x.properties.id === id);
              if (f) chooseKec(f, at);
            }}
            onSelect={onMapSelect}
            // Match --left-space / --right-space in index.css; on phones the panel is a bottom sheet instead.
            // ponytail: no bottom padding for the phone sheet; add it if regions hide under it.
            padLeft={panelOpen && !matchMedia("(max-width: 760px)").matches ? 424 : 0}
            padRight={chatOpen && matchMedia("(min-width: 1201px)").matches ? 464 : 0}
            focus={focus}
            showColors={showColors}
            satellite={satellite}
            drawing={drawing}
            drawCenter={point}
            drawZoom={SYSTEMS[system].onRoof ? 18 : 16}
            roof={roof}
            onDrawn={(ring) => {
              setRoof(ring);
              setDrawing(false);
            }}
            onCancelDraw={() => setDrawing(false)}
          />
        </Suspense>
        {!regions && !loadError && <div className="map-status">{S.loadingLevelMap(LEVEL_LABEL.kabupaten.toLowerCase())}</div>}
        {selected && (
          <button type="button" className="map-ctrl map-focus" onClick={refocus}
            title={S.focusOn(regionName(selected))} aria-label={S.focusOn(regionName(selected))}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <circle cx="9" cy="9" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="9" cy="9" r="1.6" fill="currentColor" />
              <path d="M9 1v3M9 14v3M1 9h3M14 9h3" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </button>
        )}
        {regions && (
          <div className="map-hud" role="group" aria-label={S.drawArea(SYSTEMS[system].areaLabel)}>
            {drawing ? (
              <>
                <span>{S.drawCorners(SYSTEMS[system].areaLabel)}</span>
                <button type="button" onClick={() => setDrawing(false)}>{S.cancelEsc}</button>
              </>
            ) : roof ? (
              <>
                <PanelIcon />
                {/* Panel count depends on the roof type picked in the calculator, so it lives there. */}
                <span>
                  {SYSTEMS[system].areaLabel[0].toUpperCase() + SYSTEMS[system].areaLabel.slice(1)}{" "}
                  <strong>±{Math.round(ringAreaM2(roof)).toLocaleString(locale)} m²</strong>
                </span>
                <button type="button" onClick={() => setDrawing(true)}>{S.redraw}</button>
                <button type="button" onClick={() => setRoof(null)}>{S.remove}</button>
              </>
            ) : (
              <button type="button" className="map-hud-main" disabled={!point} onClick={() => setDrawing(true)}
                title={point ? undefined : S.pickRegionFirst}>
                <PanelIcon /> {S.drawArea(SYSTEMS[system].areaLabel)}
              </button>
            )}
          </div>
        )}
        {aiAvailable && !chatOpen && (
          <button type="button" className="ai-open" aria-controls="chat-panel" onClick={openChat}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6A.5.5 0 0 1 5 19.2V16a2.5 2.5 0 0 1-1-2z"
                stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"
              />
              <path d="M12 6.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="currentColor" />
            </svg>
            {S.askAi}
          </button>
        )}
        <div className="legend" role="group" aria-label={S.legendGroup}>
          <label className="legend-toggle">
            <span>{S.mapColors}</span>
            <input type="checkbox" role="switch" checked={showColors} onChange={(e) => setShowColors(e.target.checked)} />
          </label>
          <label className="legend-toggle">
            <span>{S.satellite}</span>
            <input type="checkbox" role="switch" checked={satellite} onChange={(e) => setSatellite(e.target.checked)} />
          </label>
          <div className="legend-controls">
            <label>
              {S.dataSource}
              <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
                {SOURCES.map((s) => (
                  <option key={s} value={s} disabled={s !== "nasa" && !gsaAvailable}>
                    {SOURCE_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {S.period}
              <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
                <option value={0}>{S.annualAverage}</option>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            </label>
          </div>
          {showColors && (
            <>
              <span className="legend-title">
                {source === "diff" ? S.diffLegend : S.pshLegend}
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
                  <i style={{ background: NO_DATA_COLOR }} /> {S.noGsaData}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Closed = hidden by CSS, not unmounted, so tabs and calculator inputs survive. */}
      {/* AI chat on the right, beside the info panel on the left, so answers can be read against the numbers. */}
      {chatMounted && (
        <aside className="chat-panel" id="chat-panel" data-open={chatOpen} inert={!chatOpen}>
          <Suspense fallback={<div className="ai-chat" />}>
            <AiChat
              region={selected ? { level, id: selected.id } : null}
              regionName={selected ? `${regionName(selected)}, ${regionParents(selected)}` : null}
              onClose={() => setChatOpen(false)}
            />
          </Suspense>
        </aside>
      )}

      <aside className="panel" id="side-panel">
        <header className="panel-head">
          <img src="/favicon.svg" alt="" width={36} height={36} />
          <div>
            <h1>{S.title}</h1>
            <p className="muted small">{S.subtitle}</p>
          </div>
          <div className="lang-switch" role="group" aria-label={S.language}>
            <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>EN</button>
            <button type="button" aria-pressed={lang === "id"} onClick={() => setLang("id")}>ID</button>
          </div>
        </header>
        {loadError && <p className="notice">{S.loadError(loadError)}</p>}

        {!selected && !loadError && (
          <div className="empty">
            <strong>{S.emptyTitle}</strong>
            <p className="muted small">{S.emptyBody}</p>
          </div>
        )}
        {selected && nasa && calcData && (
          <>
            <header className="print-only report-head">
              <h1>{S.reportTitle}</h1>
              <p>
                {regionName(selected)}, {regionParents(selected)} ({LEVEL_LABEL[level]})
                {point && S.reportPoint(point.lat.toFixed(4), point.lon.toFixed(4))}
              </p>
              <p>
                {S.reportSystem} {SYSTEMS[system].label} · {S.reportMap} {SOURCE_LABEL[source]},{" "}
                {periodLabel(period).toLowerCase()} · {S.reportCreated}{" "}
                {new Date().toLocaleString(locale, { dateStyle: "long", timeStyle: "short" })}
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
                <small> {S.hDay}</small>
              </span>
              <span className="chip">
                {SOURCE_LABEL[source]} · {periodLabel(period)}
              </span>
              {value === null && <span className="muted small">{S.noGsaRegion}</span>}
              {value !== null && source !== "diff" && (
                <span className="hero-meaning">
                  {S.meaningPre} <strong>{fmt(value * 0.8, 1)} kWh</strong> {S.meaningPost}
                </span>
              )}
              <button type="button" className="secondary report-btn" disabled={preparing} onClick={() => void printReport()}>
                {preparing ? S.preparingReport : S.reportBtn}
              </button>
            </section>

            {kab && (
              <details className="accordion kec-list" open={kecListOpen} onToggle={(e) => setKecListOpen(e.currentTarget.open)}>
                <summary>
                  {S.pickKecIn(regionName(kab.region))}
                  {kecamatan && ` (${kecamatan.length})`}
                </summary>
                {!kecamatan ? (
                  <p className="muted small">{S.loadingKec}</p>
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

            <div className="tabs" role="tablist" aria-label={S.tabsLabel} onKeyDown={onTabKey}>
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
              <h2 className="print-only">{S.tabs.ringkasan}</h2>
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
                    <dt>{S.diff}</dt>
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
                <h3>{S.monthlyHours}</h3>
                <MonthlyChart series={series} period={period} />
              </section>
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-tren" aria-labelledby="tab-tren" hidden={tab !== "tren"}>
              <h2 className="print-only">{S.tabs.tren}</h2>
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
              <h2 className="print-only">{S.tabs.penjelasan}</h2>
              {aiAvailable && (
                <section className="card">
                  <h3>{S.aiExplanation}</h3>
                  <ExplainCard
                    path="explain"
                    body={{ region: { level, id: selected.id }, source, period }}
                    resetKey={`${level}:${selected.id}:${source}:${period}`}
                    label={S.explainWithAi}
                  />
                </section>
              )}
              <details className="accordion" open>
                <summary>{S.whatIsPsh}</summary>
                <div className="accordion-body">
                  <p>{S.pshBody}</p>
                  <p>
                    {regionName(selected)}: <strong>{fmt(calcData.annual)} {S.hDay}</strong> ≈{" "}
                    {S.pshKwh(fmt(calcData.annual * 0.8, 1))}
                  </p>
                </div>
              </details>
              <details className="accordion">
                <summary>{S.dataFrom}</summary>
                <ul className="accordion-body plain-list">
                  <li>
                    <strong>NASA POWER</strong>{S.nasaDesc}
                  </li>
                  <li>
                    <strong>Global Solar Atlas</strong>{S.gsaDesc}
                  </li>
                  <li>
                    <strong>{S.diff}</strong>{S.diffDesc}
                  </li>
                </ul>
              </details>
              <div className="print-only tech">
                <h4>{S.techTitle}</h4>
                <dl>
                  <dt>PSH</dt>
                  <dd>{S.techPsh}</dd>
                  <dt>NASA POWER</dt>
                  <dd>
                    {S.techNasaPre}<code>ALLSKY_SFC_SW_DWN</code>{S.techNasaPost}
                  </dd>
                  <dt>Global Solar Atlas 2.0</dt>
                  <dd>
                    {S.techGsa}
                    <span className="formula">{S.techGsaFormula}</span>
                  </dd>
                  <dt>{S.techBoundsTitle}</dt>
                  <dd>{S.techBounds}</dd>
                  <dt>{S.techProdTitle}</dt>
                  <dd>
                    <span className="formula">{S.techProdFormula}</span>
                    {S.techProd}
                  </dd>
                  <dt>{S.techPointTitle}</dt>
                  <dd>{S.techPoint}</dd>
                </dl>
              </div>
            </div>

            <div className="tab-panel" role="tabpanel" id="panel-kalkulator" aria-labelledby="tab-kalkulator" hidden={tab !== "kalkulator"}>
              <h2 className="print-only">{S.tabs.kalkulator}</h2>
              <Calculator
                key={system}
                system={system}
                data={calcData}
                sourceLabel={calcLabel}
                pvout={gsaPvout(selected)}
                billReader={aiAvailable}
                point={point}
                roofArea={roof && ringAreaM2(roof)}
              />
            </div>
          </>
        )}

        {/* On screen these credits sit in the map's (i) attribution; the PDF report has no map, so it prints them here. */}
        <footer className="print-only muted small">
          Data: <a href="https://power.larc.nasa.gov" target="_blank" rel="noreferrer">NASA POWER</a>
          {" · "}
          <a href="https://globalsolaratlas.info" target="_blank" rel="noreferrer">Global Solar Atlas 2.0</a>
          {" "}© 2019 Solargis (CC BY 4.0)
          {" · "}{S.creditSat} <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Open-Meteo</a>
          {" "}(CC BY 4.0), Himawari-9 JMA/JAXA, ECMWF SEAS5
          {" · "}{S.creditBounds}{" "}
          <a href="https://data.humdata.org/dataset/cod-ab-idn" target="_blank" rel="noreferrer">OCHA HDX</a>
          {" / "}
          <a href="https://www.geoboundaries.org" target="_blank" rel="noreferrer">geoBoundaries</a>
          {" "}(CC BY 3.0 IGO)
          {" · "}{S.creditMap} <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>{" "}
          © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
        </footer>
      </aside>
    </div>
  );
}
