import { useRef, useState, type ChangeEvent } from "react";
import type { BillReading } from "../../shared/protocol";
import { DEFAULTS, hitungPlts } from "../../shared/solar";
import { GOLONGAN_RUMAH, PLN_TARIFF_R1 } from "../../shared/tariff";
import { readBillPhoto } from "../lib/ai";
import { DAYS_IN_MONTH, SYSTEMS, type Climatology, type LatLon, type SystemType } from "../lib/psh";
import ProductionForecast from "./ProductionForecast";

/** Years the comparison runs over: a typical panel performance warranty. */
const YEARS = 25;

// ponytail: cost/area factors are installer rules of thumb, not a published survey; replace with real quotes.
/** `biaya` scales the installed cost per kWp, `luas` the roof area per panel. Genteng is the baseline the presets assume. */
const ATAP = [
  { id: "genteng", label: "Genteng (tanah liat/keramik/beton)", biaya: 1, luas: 1, catatan: "" },
  { id: "metal", label: "Metal / spandek", biaya: 0.95, luas: 1, catatan: "Rel dijepit langsung ke gelombang atap, pemasangan paling mudah." },
  {
    id: "dak", label: "Dak beton (datar)", biaya: 1.1, luas: 1.3,
    catatan: "Panel dipasang di rangka miring dengan pemberat, dan antarbaris perlu jarak supaya tidak saling membayangi.",
  },
  {
    id: "asbes", label: "Asbes", biaya: 1, luas: 1,
    catatan: "Tidak disarankan: asbes rapuh dan debunya berbahaya kalau dibor. Ganti dulu dengan metal/spandek.",
  },
] as const;
const RANGKA = [
  { id: "baja", label: "Baja ringan", biaya: 1, catatan: "Panel + rel menambah ±15 kg/m²; minta installer cek kekuatan rangka." },
  { id: "kayu", label: "Kayu", biaya: 1.05, catatan: "Cek rayap dan kayu lapuk; sering perlu perkuatan (±5% biaya)." },
] as const;

const fmt = (v: number, digits = 0) =>
  v.toLocaleString("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** Rupiah, shortened to juta/miliar so large systems stay readable. */
function rp(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `Rp${fmt(v / 1e9, 2)} miliar`;
  if (a >= 1e6) return `Rp${fmt(v / 1e6, 1)} juta`;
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
        setStatus({ text: reading.catatan || "Pemakaian kWh tidak terbaca dari foto ini.", error: true });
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
          `Terbaca ${fmt(usage.kwh)} kWh${details.length ? ` (${details.join(", ")})` : ""}` +
          (usage.estimated ? `, dihitung dari total tagihan dengan tarif Rp${fmt(PLN_TARIFF_R1, 1)}/kWh` : "") +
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
        {busy ? "Membaca tagihan…" : "Isi dari foto tagihan PLN"}
      </button>
      {status && <p className={status.error ? "ai-error" : "hint"}>{status.text}</p>}
      <p className="muted small">Foto hanya dikirim untuk dibaca AI dan tidak disimpan.</p>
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
  const onRoof = preset.areaLabel === "atap";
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
        <h3>Perbandingan pengeluaran</h3>
        {billReader && <BillUpload onKwh={(kwh) => setBill(Math.round(kwh * tarif))} />}
        {(golongan || onRoof) && (
          <div className="fields">
            {golongan && (
              <label>
                Daya listrik PLN
                <select
                  value={golId}
                  onChange={(e) => {
                    setGolId(e.target.value);
                    setTarif(GOLONGAN_RUMAH.find((g) => g.id === e.target.value)!.tarif);
                  }}
                >
                  {GOLONGAN_RUMAH.map((g) => (
                    <option key={g.id} value={g.id}>{g.label}</option>
                  ))}
                </select>
              </label>
            )}
            {onRoof && (
              <label>
                Jenis atap
                <select value={atapId} onChange={(e) => pickRoof(e.target.value, rangkaId)}>
                  {ATAP.map((a) => (
                    <option key={a.id} value={a.id}>{a.label}</option>
                  ))}
                </select>
              </label>
            )}
            {onRoof && rangka && (
              <label>
                Rangka atap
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
            Tagihan listrik per bulan (Rp)
            <input type="number" min={0} step={10000} value={bill} onChange={num(setBill)} />
          </label>
          <label>
            Ukuran PLTS (kWp)
            <input
              type="number" min={0} step={0.1}
              value={kwpOverride === null ? suggested?.kapasitas_kwp_terpasang ?? "" : kwpOverride || ""}
              onChange={(e) => setKwpOverride(Number(e.target.value) || 0)}
            />
          </label>
        </div>
        <p className="muted small">
          ≈ {fmt(tarif > 0 ? bill / tarif : 0)} kWh/bulan
          {kwpOverride === null
            ? ` · ukuran untuk pemakaian siang (${siang}%)`
            : suggested && (
              <>
                {" "}· disarankan {fmt(suggested.kapasitas_kwp_terpasang, 2)} kWp{" "}
                <button type="button" className="link-btn" onClick={() => setKwpOverride(null)}>
                  pakai
                </button>
              </>
            )}
        </p>
        <div className="roof-row">
          {roofArea ? (
            <>
              <span className="small">
                {preset.areaLabel[0].toUpperCase() + preset.areaLabel.slice(1)} ±{fmt(roofArea)} m² · muat{" "}
                <strong>{fmt(roofPanels)} panel</strong> ({fmt(roofKwp, 2)} kWp)
              </span>
              {roofPanels > 0 && (
                <button type="button" className="link-btn" onClick={() => setKwpOverride(roofKwp)}>
                  Pakai
                </button>
              )}
            </>
          ) : (
            <span className="muted small">Gambar {preset.areaLabel} lewat tombol di tengah atas peta.</span>
          )}
        </div>

        {plan ? (
          <>
            <table className="compare-table">
              <thead>
                <tr>
                  <th />
                  <th>Tanpa PLTS</th>
                  <th>Dengan PLTS</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>Tagihan PLN per bulan</th>
                  <td>{rp(bill)}</td>
                  <td>{rp(billWith)}</td>
                </tr>
                <tr>
                  <th>Biaya pasang (sekali)</th>
                  <td>—</td>
                  <td>{rp(plan.biaya_investasi_rp)}</td>
                </tr>
                <tr>
                  <th>Total {YEARS} tahun</th>
                  <td>{rp(totalWithout)}</td>
                  <td>{rp(totalWith)}</td>
                </tr>
              </tbody>
            </table>
            <div className="compare-bars" aria-hidden="true">
              <span>Tanpa PLTS</span>
              <i style={{ width: `${(totalWithout / max) * 100}%` }} />
              <span>Dengan PLTS</span>
              <i className="solar" style={{ width: `${(totalWith / max) * 100}%` }} />
            </div>
            {golongan?.layak === "pertimbangkan" && (
              <p className="hint">
                <strong>Bahan pertimbangan saja.</strong> Daya 900 VA (tarif Rp{fmt(golongan.tarif)}/kWh) membuat
                penghematannya kecil dan pemakaian siangnya terbatas. Hitungan pasti mulai dari 1.300 VA.
              </p>
            )}
            <p className="result">
              {plan.balik_modal_tahun !== null && plan.balik_modal_tahun <= YEARS ? (
                <>
                  Hemat <strong>{rp(savedMonth)} per bulan</strong>. Biaya pasang kembali dalam{" "}
                  <strong>±{fmt(plan.balik_modal_tahun, 1)} tahun</strong>, dan selama {YEARS} tahun total
                  pengeluaranmu turun <strong>{rp(totalWithout - totalWith)}</strong>.
                </>
              ) : (
                <>Dengan ukuran ini, penghematannya belum menutup biaya pasang dalam {YEARS} tahun.</>
              )}
            </p>
          </>
        ) : blocked ? (
          <p className="result">
            <strong>Daya 450 VA bersubsidi belum masuk hitungan PLTS atap.</strong> Tarifnya hanya Rp415/kWh, jadi
            penghematannya tidak akan menutup biaya pasang selama umur panel. Pertimbangkan setelah naik daya ke
            1.300 VA atau lebih.
          </p>
        ) : (
          <p className="muted small">Isi tagihan listrik atau ukuran PLTS untuk melihat perbandingannya.</p>
        )}
      </section>

      {plan && (
        <section>
          <h3>Listrik yang dihasilkan</h3>
          <dl className="stats">
            <div><dt>Panel {DEFAULTS.dayaPanelWp} Wp</dt><dd>{fmt(plan.jumlah_panel)} keping</dd></div>
            <div><dt>Luas {preset.areaLabel}</dt><dd>±{fmt(plan.jumlah_panel * areaPerPanel)} m²</dd></div>
            <div>
              <dt>Menutup pemakaian</dt>
              <dd>{plan.porsi_kebutuhan_tertutup_persen === null ? "—" : `${fmt(plan.porsi_kebutuhan_tertutup_persen)}%`}</dd>
            </div>
            <div><dt>Per hari</dt><dd>{fmt(plan.produksi_kwh_hari, 1)} kWh</dd></div>
            <div><dt>Per bulan</dt><dd>{fmt(plan.produksi_kwh_bulan)} kWh</dd></div>
            <div><dt>Bulan paling sedikit</dt><dd>{fmt(worst)} kWh</dd></div>
          </dl>
        </section>
      )}

      {plan && point && <ProductionForecast point={point} kwp={kwp} cooling={preset.cooling} />}

      <details className="accordion advanced">
        <summary>Pengaturan lanjutan</summary>
        <div className="fields">
          <label>
            Tarif PLN (Rp/kWh)
            <input type="number" min={0} step={0.01} value={tarif} onChange={num(setTarif)} />
          </label>
          <label>
            Biaya pasang (Rp/kWp)
            <input type="number" min={0} step={100000} value={biaya} onChange={num(setBiaya)} />
          </label>
          <label>
            Efisiensi sistem (0–1)
            <input type="number" min={0.5} max={1} step={0.01} value={pr} onChange={num(setPr)} />
          </label>
          <label>
            Pemakaian saat siang (%)
            <input type="number" min={1} max={100} step={5} value={siang} onChange={num(setSiang)} />
          </label>
        </div>
      </details>

      <div className="print-only tech">
        <h4>Detail teknis: perbandingan pengeluaran</h4>
        <dl>
          <dt>Jenis PLTS</dt>
          <dd>
            {preset.label} ({preset.hint})
          </dd>
          <dt>Data matahari</dt>
          <dd>
            PSH {fmt(data.annual, 2)} jam/hari, rata-rata tahunan {sourceLabel}
          </dd>
          {roofArea != null && (
            <>
              <dt>Area digambar</dt>
              <dd>
                {preset.areaLabel} ±{fmt(roofArea)} m², muat {fmt(roofPanels)} panel ({fmt(roofKwp, 2)} kWp) dengan ±
                {fmt(areaPerPanel, 1)} m² per panel; belum dikurangi jarak tepi, penghalang, dan bayangan
              </dd>
            </>
          )}
          <dt>Rumus</dt>
          <dd>
            <span className="formula">kebutuhan = tagihan ÷ tarif</span>
            <span className="formula">ukuran = kebutuhan × porsi siang ÷ (PSH × PR × 30,42)</span>
            <span className="formula">produksi = PSH × kWp × PR</span>
            <span className="formula">hemat = min(produksi, kebutuhan × porsi siang) × tarif</span>
            <span className="formula">balik modal = biaya pasang ÷ hemat per tahun</span>
          </dd>
          <dt>Nilai yang dipakai</dt>
          <dd>
            <ul>
              <li>Tarif Rp{fmt(tarif, 2)}/kWh (bawaan: {golongan ? `R-1 ${golongan.label}` : preset.tarifLabel})</li>
              <li>Biaya pasang Rp{fmt(biaya)}/kWp (perkiraan pasar; ganti dengan penawaran kontraktor)</li>
              {onRoof && (
                <li>
                  Atap {atap.label.toLowerCase()}
                  {rangka ? `, rangka ${rangka.label.toLowerCase()}` : ""}: biaya ×{fmt(atap.biaya * (rangka?.biaya ?? 1), 2)}, luas
                  per panel ×{fmt(atap.luas, 1)} terhadap atap genteng
                </li>
              )}
              <li>
                Porsi pemakaian siang {siang}%, efisiensi sistem (PR) {fmt(pr, 2)}
              </li>
              <li>Panel {DEFAULTS.dayaPanelWp} Wp; ukuran dibulatkan ke atas per panel</li>
            </ul>
          </dd>
          <dt>Aturan</dt>
          <dd>
            Listrik yang diekspor ke PLN tidak mengurangi tagihan (Permen ESDM 2/2024). Tanpa baterai, pemakaian
            malam tetap dari PLN.
          </dd>
          <dt>Belum dihitung</dt>
          <dd>Kenaikan tarif, degradasi panel (±0,5%/tahun), perawatan, ganti inverter, dan rekening minimum PLN.</dd>
          {pvoutYearly != null && (
            <>
              <dt>Pembanding GSA</dt>
              <dd>
                {fmt(pvoutYearly)} kWh/tahun dari PVOUT Global Solar Atlas (model rugi-rugi GSA sendiri, tanpa PR
                di atas)
                <span className="formula">Σ (PVOUT bulan × hari) × kWp</span>
              </dd>
            </>
          )}
        </dl>
      </div>
    </>
  );
}
