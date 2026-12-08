// POST /api/bill — read kWh usage from a photo of a PLN bill or token receipt.
// The image is only forwarded to the model's API; nothing is stored.

import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { BillReading, BillRequest } from "../../../shared/protocol";
import { addUsage, claudeClient, fallbackParams, modelFor, usedFallback } from "../claude";
import type { Env } from "../env";
import type { RequestMetrics } from "../metrics";
import { complete, parseJson, providerFor } from "../openai";
import { type Lang, inLang, tr } from "../i18n";
import { BILL_SYSTEM } from "../prompts";
import { BillReadingSchema } from "../schemas";

export class UnreadableBillError extends Error {}

const BLOCKED = { en: "This image can't be processed.", id: "Gambar ini tidak bisa diproses." };
const UNREADABLE = { en: "The bill couldn't be read. Try a clearer photo.", id: "Isi tagihan tidak bisa dibaca. Coba foto yang lebih jelas." };

export async function readBill(env: Env, req: BillRequest, m: RequestMetrics, lang: Lang = "en"): Promise<BillReading> {
  const model = modelFor(env);
  m.model = model;
  if (providerFor(model) !== "anthropic") return readBillOpenai(env, model, req, m, lang);

  const client = claudeClient(env);

  const response = await client.beta.messages.parse({
    model,
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: betaZodOutputFormat(BillReadingSchema) },
    system: inLang(BILL_SYSTEM, lang),
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: req.mediaType, data: req.image } },
          { type: "text", text: "Baca dokumen listrik pada gambar ini." },
        ],
      },
    ],
    ...fallbackParams(model),
  });
  m.llmCalls++;
  addUsage(m.usage, response.usage, model);
  m.stopReason = response.stop_reason ?? "";
  if (usedFallback(response.content)) m.fallbackUsed = true;

  if (response.stop_reason === "refusal") {
    m.fail("refusal", undefined, 422);
    throw new UnreadableBillError(tr(lang, BLOCKED));
  }
  if (!response.parsed_output) {
    m.fail("upstream_error", undefined, 502);
    throw new UnreadableBillError(tr(lang, UNREADABLE));
  }
  return response.parsed_output;
}

const BILL_JSON_SYSTEM = `${BILL_SYSTEM}

Jawab hanya dengan satu objek JSON sesuai skema ini:
${JSON.stringify(z.toJSONSchema(BillReadingSchema))}`;

/** GPT and Gemini: JSON mode, then the same schema check as Claude's parsed output. */
async function readBillOpenai(env: Env, model: string, req: BillRequest, m: RequestMetrics, lang: Lang): Promise<BillReading> {
  // DeepSeek takes no image input through its own API or OpenRouter (Workers AI's V4.1 Flash does).
  if (model.includes("deepseek") && providerFor(model) !== "workers-ai") {
    m.fail("config_error", undefined, 422);
    throw new UnreadableBillError(tr(lang, { en: "The AI model in use can't read images.", id: "Model AI yang dipakai tidak bisa membaca gambar." }));
  }
  const r = await complete(
    env,
    model,
    {
      messages: [
        { role: "system", content: inLang(BILL_JSON_SYSTEM, lang) },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:${req.mediaType};base64,${req.image}` } },
            { type: "text", text: "Baca dokumen listrik pada gambar ini." },
          ],
        },
      ],
      max_tokens: 800,
      response_format: { type: "json_object" },
    },
    m.usage,
  );
  m.llmCalls++;
  m.stopReason = r.finishReason;
  if (r.finishReason === "content_filter") {
    m.fail("refusal", undefined, 422);
    throw new UnreadableBillError(tr(lang, BLOCKED));
  }
  const parsed = BillReadingSchema.safeParse(parseJson(r.text));
  if (!parsed.success) {
    m.fail("upstream_error", undefined, 502);
    throw new UnreadableBillError(tr(lang, UNREADABLE));
  }
  return parsed.data;
}
