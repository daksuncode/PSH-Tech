import { describe, expect, it } from "vitest";
import type { OutlookRequest, TrendMonth } from "../../shared/protocol";
import { outlookPayload } from "../src/routes/explain";
import type { RegionSummary } from "../src/regions";
import { OutlookRequestSchema } from "../src/schemas";

const region: RegionSummary = {
  tingkat: "kabupaten",
  id: 1,
  nama: "Kab. Contoh",
  provinsi: "Jawa Timur",
  nasa_power: { psh_tahunan: 5, psh_bulanan: Array(12).fill(5) },
  global_solar_atlas: { psh_tahunan: 4, psh_bulanan_estimasi: Array(12).fill(4), pvout_kwh_per_kwp_hari: 3.5 },
  selisih_gsa_minus_nasa: -1,
};

// Oct 2025 .. Sep 2026 observed at +10 %, Oct 2026 .. Sep 2027 at the long-term average.
const months: TrendMonth[] = Array.from({ length: 24 }, (_, i) => {
  const d = new Date(Date.UTC(2025, 9 + i, 1));
  const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  return i < 12 ? { month, kind: "observed", anomaly: 0.1 } : { month, kind: "normal", anomaly: 0 };
});

describe("outlookPayload", () => {
  it("applies anomalies to the chosen long-term average and totals 1 kWp output", () => {
    const p = outlookPayload(region, { region: { level: "kabupaten", id: 1 }, source: "nasa", months });
    expect(p.rata_rata_jangka_panjang).toBe("NASA POWER");
    expect(p.dua_belas_bulan_terakhir[0]).toEqual({
      bulan: "Okt 2025",
      jenis: "pengamatan",
      psh_jam_per_hari: 5.5,
      selisih_persen: 10,
      produksi_1_kwp_kwh: Math.round(5.5 * 0.8 * 31),
    });
    // 365 days in each half: Oct 2025–Sep 2026 and Oct 2026–Sep 2027.
    expect(p.produksi_1_kwp_kwh.normal_periode_yang_sama).toBe(Math.round(5 * 0.8 * 365));
    expect(p.produksi_1_kwp_kwh.dua_belas_bulan_terakhir).toBe(Math.round(5.5 * 0.8 * 365));
    expect(p.produksi_1_kwp_kwh.dua_belas_bulan_ke_depan).toBe(Math.round(5 * 0.8 * 365));
    expect(p.dua_belas_bulan_ke_depan[0].jenis).toBe("rata-rata jangka panjang");
  });

  it("uses Global Solar Atlas when asked and available, else NASA POWER", () => {
    const req: OutlookRequest = { region: { level: "kabupaten", id: 1 }, source: "gsa", months };
    expect(outlookPayload(region, req).dua_belas_bulan_terakhir[0].psh_jam_per_hari).toBe(4.4);
    const noGsa = { ...region, global_solar_atlas: null };
    expect(outlookPayload(noGsa, req).rata_rata_jangka_panjang).toBe("NASA POWER");
  });
});

describe("OutlookRequestSchema", () => {
  const ok = { region: { level: "kabupaten", id: 1 }, source: "nasa", months };

  it("accepts 24 well-formed months", () => {
    expect(OutlookRequestSchema.safeParse(ok).success).toBe(true);
  });

  it("rejects a short series, bad month keys and implausible anomalies", () => {
    expect(OutlookRequestSchema.safeParse({ ...ok, months: months.slice(1) }).success).toBe(false);
    expect(OutlookRequestSchema.safeParse({ ...ok, months: [{ ...months[0], month: "2025-13" }, ...months.slice(1)] }).success).toBe(false);
    expect(OutlookRequestSchema.safeParse({ ...ok, months: [{ ...months[0], anomaly: 2 }, ...months.slice(1)] }).success).toBe(false);
    expect(OutlookRequestSchema.safeParse({ ...ok, source: "diff" }).success).toBe(false);
  });
});
