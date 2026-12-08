// POST /api/explain — plain-language explanation of one region's numbers.
// POST /api/outlook — reading of its last 12 months and the next 12.

import type { ExplainRequest, OutlookRequest, StreamEvent } from "../../../shared/protocol";
import { addUsage, claudeClient, fallbackParams, modelFor, usedFallback } from "../claude";
import type { Env } from "../env";
import type { RequestMetrics } from "../metrics";
import { complete, providerFor } from "../openai";
import { type Lang, inLang, tr } from "../i18n";
import { EXPLAIN_SYSTEM, OUTLOOK_SYSTEM } from "../prompts";
import type { RegionSummary } from "../regions";
import { DAYS_PER_MONTH, DEFAULTS } from "../../../shared/solar";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const SOURCE_LABEL = { nasa: "NASA POWER", gsa: "Global Solar Atlas", diff: "Selisih GSA − NASA" } as const;
const KIND_LABEL = {
  observed: "pengamatan",
  forecast: "prakiraan musiman",
  normal: "rata-rata jangka panjang",
} as const;

type Send = (event: StreamEvent) => Promise<void>;

const PR = DEFAULTS.performanceRatio;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** kWh per month from 1 kWp, computed here so the model only has to quote it. */
const kwhPerKwpMonth = (psh: number) => Math.round(psh * PR * DAYS_PER_MONTH);

export function explainPayload(region: RegionSummary, req: ExplainRequest) {
  return {
    wilayah: region,
    tampilan_peta: {
      sumber: SOURCE_LABEL[req.source],
      periode: req.period === 0 ? "rata-rata tahunan" : MONTHS[req.period - 1],
    },
    perkiraan_produksi_1_kwp_kwh_per_bulan: {
      nasa_power: kwhPerKwpMonth(region.nasa_power.psh_tahunan),
      global_solar_atlas: region.global_solar_atlas ? kwhPerKwpMonth(region.global_solar_atlas.psh_tahunan) : null,
      asumsi: `performance ratio ${PR}`,
    },
  };
}

/** The 24 months as PSH and 1 kWp output, with the anomalies applied to the region's long-term average. */
export function outlookPayload(region: RegionSummary, req: OutlookRequest) {
  const gsa = req.source === "gsa" ? region.global_solar_atlas : null;
  const normal = gsa ? gsa.psh_bulanan_estimasi : region.nasa_power.psh_bulanan;
  const rows = req.months.map((m) => {
    const [year, month] = m.month.split("-").map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const base = normal[month - 1];
    const psh = base * (1 + m.anomaly);
    return { m, label: `${MONTHS[month - 1]} ${year}`, psh, kwh: psh * PR * days, normalKwh: base * PR * days };
  });
  const table = (rs: typeof rows) =>
    rs.map((r) => ({
      bulan: r.label,
      jenis: KIND_LABEL[r.m.kind],
      psh_jam_per_hari: r2(r.psh),
      selisih_persen: Math.round(r.m.anomaly * 100),
      produksi_1_kwp_kwh: Math.round(r.kwh),
    }));
  const total = (rs: typeof rows, key: "kwh" | "normalKwh") => Math.round(rs.reduce((s, r) => s + r[key], 0));
  const past = rows.slice(0, 12);
  const next = rows.slice(12);
  return {
    wilayah: { nama: region.nama, kabupaten_kota: region.kabupaten_kota, provinsi: region.provinsi },
    rata_rata_jangka_panjang: gsa ? SOURCE_LABEL.gsa : SOURCE_LABEL.nasa,
    dua_belas_bulan_terakhir: table(past),
    dua_belas_bulan_ke_depan: table(next),
    produksi_1_kwp_kwh: {
      dua_belas_bulan_terakhir: total(past, "kwh"),
      normal_periode_yang_sama: total(past, "normalKwh"),
      dua_belas_bulan_ke_depan: total(next, "kwh"),
      normal_dua_belas_bulan_ke_depan: total(next, "normalKwh"),
    },
    asumsi: `performance ratio ${PR}; selisih persen diterapkan ke rata-rata jangka panjang ${gsa ? SOURCE_LABEL.gsa : SOURCE_LABEL.nasa}`,
  };
}

/** Streams one model answer about `payload` as text events. */
async function streamAnswer(env: Env, system: string, payload: unknown, refusal: string, m: RequestMetrics, send: Send) {
  const model = modelFor(env);
  m.model = model;
  const content = JSON.stringify(payload);
  const onText = async (text: string) => {
    m.markFirstText();
    await send({ type: "text", text });
  };

  if (providerFor(model) !== "anthropic") {
    const r = await complete(
      env,
      model,
      { messages: [{ role: "system", content: system }, { role: "user", content }], max_tokens: 1000 }, // ~200-word answer
      m.usage,
      onText,
    );
    m.llmCalls++;
    m.stopReason = r.finishReason;
    if (r.finishReason === "content_filter") return refused(m, send, refusal);
    await send({ type: "done", stopReason: m.stopReason || null });
    return;
  }

  const client = claudeClient(env);

  const stream = client.beta.messages.stream({
    model,
    max_tokens: 8000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
    ...fallbackParams(model),
  });
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") await onText(event.delta.text);
  }
  const message = await stream.finalMessage();
  m.llmCalls++;
  addUsage(m.usage, message.usage, model);
  m.stopReason = message.stop_reason ?? "";
  if (usedFallback(message.content)) m.fallbackUsed = true;
  if (message.stop_reason === "refusal") return refused(m, send, refusal);
  await send({ type: "done", stopReason: m.stopReason || null });
}

async function refused(m: RequestMetrics, send: Send, message: string) {
  m.fail("refusal");
  await send({ type: "error", message });
}

export function runExplain(env: Env, region: RegionSummary, req: ExplainRequest, m: RequestMetrics, send: Send, lang: Lang = "en") {
  m.level = req.region.level;
  const refusal = tr(lang, { en: "No explanation is available for this region.", id: "Penjelasan untuk wilayah ini tidak tersedia." });
  return streamAnswer(env, inLang(EXPLAIN_SYSTEM, lang), explainPayload(region, req), refusal, m, send);
}

export function runOutlook(env: Env, region: RegionSummary, req: OutlookRequest, m: RequestMetrics, send: Send, lang: Lang = "en") {
  m.level = req.region.level;
  const refusal = tr(lang, { en: "No analysis is available for this region.", id: "Analisa untuk wilayah ini tidak tersedia." });
  return streamAnswer(env, inLang(OUTLOOK_SYSTEM, lang), outlookPayload(region, req), refusal, m, send);
}
