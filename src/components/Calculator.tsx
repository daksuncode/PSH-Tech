import { useRef, useState, type ChangeEvent } from "react";
import type { BillReading } from "../../shared/protocol";
import { DEFAULTS, hitungPlts } from "../../shared/solar";
import { GOLONGAN_RUMAH, PLN_TARIFF_R1 } from "../../shared/tariff";
import { readBillPhoto } from "../lib/ai";
import { locale, pick } from "../lib/i18n";
import { DAYS_IN_MONTH, SYSTEMS, type Climatology, type LatLon, type SystemType } from "../lib/psh";
import ProductionForecast from "./ProductionForecast";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const S = pick({
  en: {
    billUnread: "Couldn't read the kWh usage from this photo.",
    billRead: (kwh: string, details: string) => `Read ${kwh} kWh${details}`,
    billEstimated: (tariff: string) => `, estimated from the bill total at Rp${tariff}/kWh`,
    readingBill: "Reading the bill…",
    fillFromBill: "Fill in from a photo of your PLN bill",
    photoPrivacy: "The photo is only sent for the AI to read and is not stored.",
    title: "Cost comparison",
    plnPower: "PLN connection power",
    roofType: "Roof type",
    roofFrame: "Roof frame",
    monthlyBill: "Monthly electricity bill (Rp)",
    pvSize: "PV system size (kWp)",
    kwhMonth: (kwh: string) => `≈ ${kwh} kWh/month`,
    sizedFor: (pct: number) => ` · sized for daytime use (${pct}%)`,
    suggested: (kwp: string) => `suggested ${kwp} kWp`,
    use: "use",
    useCap: "Use",
    fits: "fits",
    panels: (n: string) => `${n} panels`,
    drawHint: (area: string) => `Draw the ${area} with the button at the top centre of the map.`,
    withoutPv: "Without solar PV",
    withPv: "With solar PV",
    plnBillMonth: "PLN bill per month",
    installCost: "Installation cost (one-off)",
    totalYears: (years: number) => `Total over ${years} years`,
    considerOnly: (tariff: string) => (
      <>
        <strong>For consideration only.</strong> At 900 VA (tariff Rp{tariff}/kWh) the savings are small and daytime
        use is limited. Firm figures start from 1,300 VA.
      </>
    ),
    savings: (saved: string, years: string, horizon: number, total: string) => (
      <>
        Save <strong>{saved} a month</strong>. The installation pays back in <strong>±{years} years</strong>, and
        over {horizon} years your total spending drops by <strong>{total}</strong>.
      </>
    ),
    noPayback: (years: number) => `At this size, the savings don't cover the installation cost within ${years} years.`,
    blocked: (
      <>
        <strong>Subsidised 450 VA connections aren't covered by the rooftop PV calculation.</strong> The tariff is
        only Rp415/kWh, so the savings would never cover the installation cost over the panels' lifetime. Consider it
        after upgrading to 1,300 VA or more.
      </>
    ),
    fillPrompt: "Enter your electricity bill or a PV system size to see the comparison.",
    produced: "Electricity produced",
    panelsDt: (wp: number) => `${wp} Wp panels`,
    pieces: (n: string) => n,
    areaDt: (area: string) => `${cap(area)} area`,
    coverage: "Share of usage covered",
    perDay: "Per day",
    perMonth: "Per month",
    worstMonth: "Lowest month",
    advanced: "Advanced settings",
    plnTariff: "PLN tariff (Rp/kWh)",
    costPerKwp: "Installation cost (Rp/kWp)",
    efficiency: "System efficiency (0–1)",
    daytimeUse: "Daytime usage (%)",
    techTitle: "Technical details: cost comparison",
    pvType: "PV system type",
    sunData: "Solar data",
    sunLine: (psh: string, source: string) => `PSH ${psh} h/day, annual average from ${source}`,
    drawnArea: "Drawn area",
    drawnLine: (area: string, m2: string, n: string, kwp: string, per: string) =>
      `${cap(area)} ±${m2} m², fits ${n} panels (${kwp} kWp) at ±${per} m² per panel; setbacks, obstructions and shade not yet deducted`,
    formula: "Formulas",
    formulas: [
      "demand = bill ÷ tariff",
      "size = demand × daytime share ÷ (PSH × PR × 30.42)",
      "output = PSH × kWp × PR",
      "savings = min(output, demand × daytime share) × tariff",
      "payback = installation cost ÷ savings per year",
    ],
    values: "Values used",
    tariffLine: (tariff: string, def: string) => `Tariff Rp${tariff}/kWh (default: ${def})`,
    costLine: (cost: string) => `Installation cost Rp${cost}/kWp (market estimate; replace with a contractor's quote)`,
    roofLine: (roof: string, frame: string | null, cost: string, area: string) =>
      `${cap(roof)}${frame ? ` on a ${frame} frame` : ""}: cost ×${cost}, area per panel ×${area} relative to a tile roof`,
    usageLine: (pct: number, pr: string) => `Daytime usage share ${pct}%, system efficiency (PR) ${pr}`,
    panelLine: (wp: number) => `${wp} Wp panels; size rounded up to whole panels`,
    rules: "Rules",
    rulesText:
      "Electricity exported to PLN does not reduce the bill (Permen ESDM 2/2024). Without a battery, night-time use still comes from PLN.",
    notCounted: "Not yet included",
    notCountedText: "Tariff increases, panel degradation (±0.5%/year), maintenance, inverter replacement, and the PLN minimum charge.",
    gsaCompare: "GSA comparison",
    gsaLine: (kwh: string) =>
      `${kwh} kWh/year from Global Solar Atlas PVOUT (GSA's own loss model, without the PR above)`,
    gsaFormula: "Σ (monthly PVOUT × days) × kWp",
  },
  id: {
    billUnread: "Pemakaian kWh tidak terbaca dari foto ini.",
    billRead: (kwh: string, details: string) => `Terbaca ${kwh} kWh${details}`,
    billEstimated: (tariff: string) => `, dihitung dari total tagihan dengan tarif Rp${tariff}/kWh`,
    readingBill: "Membaca tagihan…",
    fillFromBill: "Isi dari foto tagihan PLN",
    photoPrivacy: "Foto hanya dikirim untuk dibaca AI dan tidak disimpan.",
    title: "Perbandingan pengeluaran",
    plnPower: "Daya listrik PLN",
    roofType: "Jenis atap",
    roofFrame: "Rangka atap",
    monthlyBill: "Tagihan listrik per bulan (Rp)",
    pvSize: "Ukuran PLTS (kWp)",
    kwhMonth: (kwh: string) => `≈ ${kwh} kWh/bulan`,
    sizedFor: (pct: number) => ` · ukuran untuk pemakaian siang (${pct}%)`,
    suggested: (kwp: string) => `disarankan ${kwp} kWp`,
    use: "pakai",
    useCap: "Pakai",
    fits: "muat",
    panels: (n: string) => `${n} panel`,
    drawHint: (area: string) => `Gambar ${area} lewat tombol di tengah atas peta.`,
    withoutPv: "Tanpa PLTS",
    withPv: "Dengan PLTS",
    plnBillMonth: "Tagihan PLN per bulan",
    installCost: "Biaya pasang (sekali)",
    totalYears: (years: number) => `Total ${years} tahun`,
    considerOnly: (tariff: string) => (
      <>
        <strong>Bahan pertimbangan saja.</strong> Daya 900 VA (tarif Rp{tariff}/kWh) membuat penghematannya kecil dan
        pemakaian siangnya terbatas. Hitungan pasti mulai dari 1.300 VA.
      </>
    ),
    savings: (saved: string, years: string, horizon: number, total: string) => (
      <>
        Hemat <strong>{saved} per bulan</strong>. Biaya pasang kembali dalam <strong>±{years} tahun</strong>, dan
        selama {horizon} tahun total pengeluaranmu turun <strong>{total}</strong>.
      </>
    ),
    noPayback: (years: number) => `Dengan ukuran ini, penghematannya belum menutup biaya pasang dalam ${years} tahun.`,
    blocked: (
      <>
        <strong>Daya 450 VA bersubsidi belum masuk hitungan PLTS atap.</strong> Tarifnya hanya Rp415/kWh, jadi
        penghematannya tidak akan menutup biaya pasang selama umur panel. Pertimbangkan setelah naik daya ke 1.300 VA
        atau lebih.
      </>
    ),
    fillPrompt: "Isi tagihan listrik atau ukuran PLTS untuk melihat perbandingannya.",
    produced: "Listrik yang dihasilkan",
    panelsDt: (wp: number) => `Panel ${wp} Wp`,
    pieces: (n: string) => `${n} keping`,
    areaDt: (area: string) => `Luas ${area}`,
    coverage: "Menutup pemakaian",
    perDay: "Per hari",
    perMonth: "Per bulan",
    worstMonth: "Bulan paling sedikit",
    advanced: "Pengaturan lanjutan",
    plnTariff: "Tarif PLN (Rp/kWh)",
    costPerKwp: "Biaya pasang (Rp/kWp)",
    efficiency: "Efisiensi sistem (0–1)",
    daytimeUse: "Pemakaian saat siang (%)",
    techTitle: "Detail teknis: perbandingan pengeluaran",
    pvType: "Jenis PLTS",
    sunData: "Data matahari",
    sunLine: (psh: string, source: string) => `PSH ${psh} jam/hari, rata-rata tahunan ${source}`,
    drawnArea: "Area digambar",
    drawnLine: (area: string, m2: string, n: string, kwp: string, per: string) =>
      `${area} ±${m2} m², muat ${n} panel (${kwp} kWp) dengan ±${per} m² per panel; belum dikurangi jarak tepi, penghalang, dan bayangan`,
    formula: "Rumus",
    formulas: [
      "kebutuhan = tagihan ÷ tarif",
      "ukuran = kebutuhan × porsi siang ÷ (PSH × PR × 30,42)",
      "produksi = PSH × kWp × PR",
      "hemat = min(produksi, kebutuhan × porsi siang) × tarif",
      "balik modal = biaya pasang ÷ hemat per tahun",
    ],
    values: "Nilai yang dipakai",
    tariffLine: (tariff: string, def: string) => `Tarif Rp${tariff}/kWh (bawaan: ${def})`,
    costLine: (cost: string) => `Biaya pasang Rp${cost}/kWp (perkiraan pasar; ganti dengan penawaran kontraktor)`,
    roofLine: (roof: string, frame: string | null, cost: string, area: string) =>
      `Atap ${roof}${frame ? `, rangka ${frame}` : ""}: biaya ×${cost}, luas per panel ×${area} terhadap atap genteng`,
    usageLine: (pct: number, pr: string) => `Porsi pemakaian siang ${pct}%, efisiensi sistem (PR) ${pr}`,
    panelLine: (wp: number) => `Panel ${wp} Wp; ukuran dibulatkan ke atas per panel`,
    rules: "Aturan",
    rulesText:
      "Listrik yang diekspor ke PLN tidak mengurangi tagihan (Permen ESDM 2/2024). Tanpa baterai, pemakaian malam tetap dari PLN.",
    notCounted: "Belum dihitung",
    notCountedText: "Kenaikan tarif, degradasi panel (±0,5%/tahun), perawatan, ganti inverter, dan rekening minimum PLN.",
    gsaCompare: "Pembanding GSA",
    gsaLine: (kwh: string) =>
      `${kwh} kWh/tahun dari PVOUT Global Solar Atlas (model rugi-rugi GSA sendiri, tanpa PR di atas)`,
    gsaFormula: "Σ (PVOUT bulan × hari) × kWp",
  },
});

/** PLN power tiers by id; Indonesian reuses the labels in shared/tariff. */
const GOL_LABEL = pick<Record<string, string>>({
  en: {
    "450": "450 VA (subsidised)",
    "900": "900 VA (subsidised)",
    "900-rtm": "900 VA RTM (non-subsidised)",
    "1300": "1,300 VA",
    "2200": "2,200 VA",
    "3500": "3,500–5,500 VA (R-2)",
    "6600": "6,600 VA and up (R-3)",
  },
  id: Object.fromEntries(GOLONGAN_RUMAH.map((g) => [g.id, g.label])),
});

/** Years the comparison runs over: a typical panel performance warranty. */
const YEARS = 25;

// ponytail: cost/area factors are installer rules of thumb, not a published survey; replace with real quotes.
/** `biaya` scales the installed cost per kWp, `luas` the roof area per panel. Genteng is the baseline the presets assume. */
const ATAP = [
  {
    id: "genteng", label: pick({ en: "Tile (clay/ceramic/concrete)", id: "Genteng (tanah liat/keramik/beton)" }),
    biaya: 1, luas: 1, catatan: "",
  },
  {
    id: "metal", label: pick({ en: "Metal sheet", id: "Metal / spandek" }), biaya: 0.95, luas: 1,
    catatan: pick({
      en: "Rails clamp straight onto the roof corrugations; the easiest install.",
      id: "Rel dijepit langsung ke gelombang atap, pemasangan paling mudah.",
    }),
  },
  {
    id: "dak", label: pick({ en: "Flat concrete roof", id: "Dak beton (datar)" }), biaya: 1.1, luas: 1.3,
    catatan: pick({
      en: "Panels sit on tilted, ballasted frames, and rows need spacing so they don't shade each other.",
      id: "Panel dipasang di rangka miring dengan pemberat, dan antarbaris perlu jarak supaya tidak saling membayangi.",
    }),
  },
  {
    id: "asbes", label: pick({ en: "Asbestos", id: "Asbes" }), biaya: 1, luas: 1,
    catatan: pick({
      en: "Not recommended: asbestos is brittle and its dust is hazardous when drilled. Replace it with metal sheet first.",
      id: "Tidak disarankan: asbes rapuh dan debunya berbahaya kalau dibor. Ganti dulu dengan metal/spandek.",
    }),
  },
] as const;
const RANGKA = [
  {
    id: "baja", label: pick({ en: "Light steel", id: "Baja ringan" }), biaya: 1,
    catatan: pick({
      en: "Panels + rails add ±15 kg/m²; have the installer check the frame's strength.",
      id: "Panel + rel menambah ±15 kg/m²; minta installer cek kekuatan rangka.",
    }),
  },
  {
    id: "kayu", label: pick({ en: "Wood", id: "Kayu" }), biaya: 1.05,
    catatan: pick({
      en: "Check for termites and rot; it often needs reinforcing (±5% of cost).",
      id: "Cek rayap dan kayu lapuk; sering perlu perkuatan (±5% biaya).",
    }),
  },
] as const;

const fmt = (v: number, digits = 0) =>
  v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** Rupiah, shortened to million/billion (juta/miliar) so large systems stay readable. */
const BIG = pick({ en: { bn: "billion", mn: "million" }, id: { bn: "miliar", mn: "juta" } });
function rp(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `Rp${fmt(v / 1e9, 2)} ${BIG.bn}`;
  if (a >= 1e6) return `Rp${fmt(v / 1e6, 1)} ${BIG.mn}`;
  return `Rp${fmt(Math.round(v / 1000) * 1000)}`;
}

type Props = {
  data: Climatology;
  sourceLabel: string;
  /** GSA PVOUT (kWh/kWp/day), annual then Jan..Dec, when available. */
  pvout?: number[] | null;
  /** Show the "read my PLN bill" upload (needs the AI backend). */
  billReader?: boolean;
  /** Clicked point for the 3-day forecast. */
  point?: LatLon | null;
  system: SystemType;
  /** m² of the roof or plot drawn on the map (with the map's floating button), if any. */
  roofArea: number | null;
};

/** Monthly kWh from a reading: the kWh figure, else the bill amount at the R-1 tariff. */
function kwhFromReading(r: BillReading): { kwh: number; estimated: boolean } | null {
  if (r.pemakaian_kwh && r.pemakaian_kwh > 0) return { kwh: Math.round(r.pemakaian_kwh), estimated: false };
  if (r.total_tagihan_rp && r.total_tagihan_rp > 0) {
    return { kwh: Math.round(r.total_tagihan_rp / PLN_TARIFF_R1), estimated: true };
  }
  return null;
}

function BillUpload({ onKwh }: { onKwh: (kwh: number) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const reading = await readBillPhoto(file);
      const usage = reading.terbaca ? kwhFromReading(reading) : null;
      if (!usage) {
        setStatus({ text: reading.catatan || S.billUnread, error: true });
        return;
      }
      onKwh(usage.kwh);
      const details = [
        reading.periode,
        reading.daya_va ? `${fmt(reading.daya_va)} VA` : null,
        reading.golongan_tarif,
      ].filter(Boolean);
      setStatus({
        text:
          S.billRead(fmt(usage.kwh), details.length ? ` (${details.join(", ")})` : "") +
          (usage.estimated ? S.billEstimated(fmt(PLN_TARIFF_R1, 1)) : "") +
          ".",
        error: false,
      });
    } catch (err) {
      setStatus({ text: (err as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bill-upload">
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} />
      <button type="button" className="secondary" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? S.readingBill : S.fillFromBill}
      </button>
      {status && <p className={status.error ? "ai-error" : "hint"}>{status.text}</p>}
      <p className="muted small">{S.photoPrivacy}</p>
    </div>
  );
}

/**
 * "Perbandingan pengeluaran": the PLN bill with and without PV over 25 years,
 * from the same hitungPlts the AI assistant uses, with the chosen system
 * type's tariff and installed cost as defaults. Mount with `key={system}` so
 * switching type resets every input to that type's defaults.
 */
export default function Calculator({
  data, sourceLabel, pvout, billReader, point, system, roofArea,
}: Props) {
  const preset = SYSTEMS[system];
  const [bill, setBill] = useState(preset.defaultBill);
  /** null = use the suggested size; 0 = field cleared. */
  const [kwpOverride, setKwpOverride] = useState<number | null>(null);
  const [tarif, setTarif] = useState(preset.tarif);
  const [biaya, setBiaya] = useState(preset.biayaPerKwp);
  const [pr, setPr] = useState(0.8);
  const [siang, setSiang] = useState(Math.round(preset.daytimeShare * 100));
  const [golId, setGolId] = useState<string>("1300");
  const [atapId, setAtapId] = useState<string>("genteng");
  const [rangkaId, setRangkaId] = useState<string>("baja");

  const golongan = system === "rumah" ? GOLONGAN_RUMAH.find((g) => g.id === golId)! : null;
  const onRoof = preset.onRoof;
  const atap = ATAP.find((a) => a.id === atapId)!;
  // A flat concrete slab carries its own frame; there is no rafter type to pick.
  const rangka = atap.id === "dak" ? null : RANGKA.find((r) => r.id === rangkaId)!;
  const areaPerPanel = preset.areaPerPanel * (onRoof ? atap.luas : 1);
  /** Changing the roof resets the cost per kWp to the preset scaled by its factors (still editable below). */
  function pickRoof(a: string, r: string) {
    setAtapId(a);
    setRangkaId(r);
    const af = ATAP.find((x) => x.id === a)!.biaya;
    const rf = a === "dak" ? 1 : RANGKA.find((x) => x.id === r)!.biaya;
    setBiaya(Math.round((preset.biayaPerKwp * af * rf) / 100_000) * 100_000);
  }
  // 450 VA subsidised: Rp415/kWh is too cheap for PV to ever pay back, so no comparison is shown.
  const blocked = golongan?.layak === "tidak";

  const base = {
    psh: data.annual,
    tagihanRpBulan: bill,
    tarifRpPerKwh: tarif,
    biayaRpPerKwp: biaya,
    performanceRatio: pr,
    porsiSiang: Math.min(100, siang) / 100,
  };
  const valid = tarif > 0 && pr > 0 && siang > 0;
  const suggested = valid && bill > 0 ? hitungPlts(base) : null;
  const plan = !valid || blocked ? null : kwpOverride === null ? suggested : kwpOverride > 0 ? hitungPlts({ ...base, kapasitasKwp: kwpOverride }) : null;

  const kwp = plan?.kapasitas_kwp_terpasang ?? 0;
  const savedMonth = (plan?.penghematan_rp_tahun ?? 0) / 12;
  const billWith = Math.max(0, bill - savedMonth);
  const totalWithout = bill * 12 * YEARS;
  const totalWith = (plan?.biaya_investasi_rp ?? 0) + billWith * 12 * YEARS;
  const max = Math.max(totalWithout, totalWith, 1);
  const worst = Math.min(...data.monthly) * kwp * pr * 30;
  const pvoutYearly = pvout && pvout.slice(1).reduce((sum, v, i) => sum + v * DAYS_IN_MONTH[i], 0) * kwp;
  // ponytail: whole area ÷ m² per panel (spacing included); no setbacks, chimneys or shade.
  const roofPanels = roofArea ? Math.floor(roofArea / areaPerPanel) : 0;
  const roofKwp = (roofPanels * DEFAULTS.dayaPanelWp) / 1000;
  const num = (set: (v: number) => void) => (e: ChangeEvent<HTMLInputElement>) => set(Number(e.target.value) || 0);

  return (
    <>
      <section>
        <h3>{S.title}</h3>
        {billReader && <BillUpload onKwh={(kwh) => setBill(Math.round(kwh * tarif))} />}
        {(golongan || onRoof) && (
          <div className="fields">
            {golongan && (
              <label>
                {S.plnPower}
                <select
                  value={golId}
                  onChange={(e) => {
                    setGolId(e.target.value);
                    setTarif(GOLONGAN_RUMAH.find((g) => g.id === e.target.value)!.tarif);
                  }}
                >
                  {GOLONGAN_RUMAH.map((g) => (
                    <option key={g.id} value={g.id}>{GOL_LABEL[g.id]}</option>
                  ))}
                </select>
              </label>
            )}
            {onRoof && (
              <label>
                {S.roofType}
                <select value={atapId} onChange={(e) => pickRoof(e.target.value, rangkaId)}>
                  {ATAP.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
              </label>
            )}
            {onRoof && rangka && (
              <label>
                {S.roofFrame}
                <select value={rangkaId} onChange={(e) => pickRoof(atapId, e.target.value)}>
                  {RANGKA.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {onRoof && (atap.catatan || rangka?.catatan) && (
          <p className="muted small">{[atap.catatan, rangka?.catatan].filter(Boolean).join(" ")}</p>
        )}
        <div className="fields">
          <label>
            {S.monthlyBill}
            <input type="number" min={0} step={10000} value={bill} onChange={num(setBill)} />
          </label>
          <label>
            {S.pvSize}
            <input
              type="number" min={0} step={0.1}
              value={kwpOverride === null ? suggested?.kapasitas_kwp_terpasang ?? "" : kwpOverride || ""}
              onChange={(e) => setKwpOverride(Number(e.target.value) || 0)}
            />
          </label>
        </div>
        <p className="muted small">
          {S.kwhMonth(fmt(tarif > 0 ? bill / tarif : 0))}
          {kwpOverride === null
            ? S.sizedFor(siang)
            : suggested && (
              <>
                {" "}· {S.suggested(fmt(suggested.kapasitas_kwp_terpasang, 2))}{" "}
                <button type="button" className="link-btn" onClick={() => setKwpOverride(null)}>
                  {S.use}
                </button>
              </>
            )}
        </p>
        <div className="roof-row">
          {roofArea ? (
            <>
              <span className="small">
                {cap(preset.areaLabel)} ±{fmt(roofArea)} m² · {S.fits}{" "}
                <strong>{S.panels(fmt(roofPanels))}</strong> ({fmt(roofKwp, 2)} kWp)
              </span>
              {roofPanels > 0 && (
                <button type="button" className="link-btn" onClick={() => setKwpOverride(roofKwp)}>
                  {S.useCap}
                </button>
              )}
            </>
          ) : (
            <span className="muted small">{S.drawHint(preset.areaLabel)}</span>
          )}
        </div>

        {plan ? (
          <>
            <table className="compare-table">
              <thead>
                <tr>
                  <th />
                  <th>{S.withoutPv}</th>
                  <th>{S.withPv}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>{S.plnBillMonth}</th>
                  <td>{rp(bill)}</td>
                  <td>{rp(billWith)}</td>
                </tr>
                <tr>
                  <th>{S.installCost}</th>
                  <td>—</td>
                  <td>{rp(plan.biaya_investasi_rp)}</td>
                </tr>
                <tr>
                  <th>{S.totalYears(YEARS)}</th>
                  <td>{rp(totalWithout)}</td>
                  <td>{rp(totalWith)}</td>
                </tr>
              </tbody>
            </table>
            <div className="compare-bars" aria-hidden="true">
              <span>{S.withoutPv}</span>
              <i style={{ width: `${(totalWithout / max) * 100}%` }} />
              <span>{S.withPv}</span>
              <i className="solar" style={{ width: `${(totalWith / max) * 100}%` }} />
            </div>
            {golongan?.layak === "pertimbangkan" && <p className="hint">{S.considerOnly(fmt(golongan.tarif))}</p>}
            <p className="result">
              {plan.balik_modal_tahun !== null && plan.balik_modal_tahun <= YEARS
                ? S.savings(rp(savedMonth), fmt(plan.balik_modal_tahun, 1), YEARS, rp(totalWithout - totalWith))
                : S.noPayback(YEARS)}
            </p>
          </>
        ) : blocked ? (
          <p className="result">{S.blocked}</p>
        ) : (
          <p className="muted small">{S.fillPrompt}</p>
        )}
      </section>

      {plan && (
        <section>
          <h3>{S.produced}</h3>
          <dl className="stats">
            <div><dt>{S.panelsDt(DEFAULTS.dayaPanelWp)}</dt><dd>{S.pieces(fmt(plan.jumlah_panel))}</dd></div>
            <div><dt>{S.areaDt(preset.areaLabel)}</dt><dd>±{fmt(plan.jumlah_panel * areaPerPanel)} m²</dd></div>
            <div>
              <dt>{S.coverage}</dt>
              <dd>{plan.porsi_kebutuhan_tertutup_persen === null ? "—" : `${fmt(plan.porsi_kebutuhan_tertutup_persen)}%`}</dd>
            </div>
            <div><dt>{S.perDay}</dt><dd>{fmt(plan.produksi_kwh_hari, 1)} kWh</dd></div>
            <div><dt>{S.perMonth}</dt><dd>{fmt(plan.produksi_kwh_bulan)} kWh</dd></div>
            <div><dt>{S.worstMonth}</dt><dd>{fmt(worst)} kWh</dd></div>
          </dl>
        </section>
      )}

      {plan && point && <ProductionForecast point={point} kwp={kwp} cooling={preset.cooling} />}

      <details className="accordion advanced">
        <summary>{S.advanced}</summary>
        <div className="fields">
          <label>
            {S.plnTariff}
            <input type="number" min={0} step={0.01} value={tarif} onChange={num(setTarif)} />
          </label>
          <label>
            {S.costPerKwp}
            <input type="number" min={0} step={100000} value={biaya} onChange={num(setBiaya)} />
          </label>
          <label>
            {S.efficiency}
            <input type="number" min={0.5} max={1} step={0.01} value={pr} onChange={num(setPr)} />
          </label>
          <label>
            {S.daytimeUse}
            <input type="number" min={1} max={100} step={5} value={siang} onChange={num(setSiang)} />
          </label>
        </div>
      </details>

      <div className="print-only tech">
        <h4>{S.techTitle}</h4>
        <dl>
          <dt>{S.pvType}</dt>
          <dd>
            {preset.label} ({preset.hint})
          </dd>
          <dt>{S.sunData}</dt>
          <dd>{S.sunLine(fmt(data.annual, 2), sourceLabel)}</dd>
          {roofArea != null && (
            <>
              <dt>{S.drawnArea}</dt>
              <dd>
                {S.drawnLine(preset.areaLabel, fmt(roofArea), fmt(roofPanels), fmt(roofKwp, 2), fmt(areaPerPanel, 1))}
              </dd>
            </>
          )}
          <dt>{S.formula}</dt>
          <dd>
            {S.formulas.map((f) => (
              <span key={f} className="formula">{f}</span>
            ))}
          </dd>
          <dt>{S.values}</dt>
          <dd>
            <ul>
              <li>{S.tariffLine(fmt(tarif, 2), golongan ? `R-1 ${GOL_LABEL[golongan.id]}` : preset.tarifLabel)}</li>
              <li>{S.costLine(fmt(biaya))}</li>
              {onRoof && (
                <li>
                  {S.roofLine(
                    atap.label.toLowerCase(),
                    rangka ? rangka.label.toLowerCase() : null,
                    fmt(atap.biaya * (rangka?.biaya ?? 1), 2),
                    fmt(atap.luas, 1),
                  )}
                </li>
              )}
              <li>{S.usageLine(siang, fmt(pr, 2))}</li>
              <li>{S.panelLine(DEFAULTS.dayaPanelWp)}</li>
            </ul>
          </dd>
          <dt>{S.rules}</dt>
          <dd>{S.rulesText}</dd>
          <dt>{S.notCounted}</dt>
          <dd>{S.notCountedText}</dd>
          {pvoutYearly != null && (
            <>
              <dt>{S.gsaCompare}</dt>
              <dd>
                {S.gsaLine(fmt(pvoutYearly))}
                <span className="formula">{S.gsaFormula}</span>
              </dd>
            </>
          )}
        </dl>
      </div>
    </>
  );
}
