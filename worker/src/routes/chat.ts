// POST /api/chat — consultation assistant with region-data and PV-calculator
// tools, streamed to the browser as server-sent events.

import Anthropic from "@anthropic-ai/sdk";
import type { ChatRequest, ProductSearch, StreamEvent } from "../../../shared/protocol";
import { DEFAULTS } from "../../../shared/solar";
import { addUsage, claudeClient, echoableContent, fallbackParams, modelFor, usedFallback } from "../claude";
import type { Env } from "../env";
import type { RequestMetrics } from "../metrics";
import { type ChatMessage, complete, parseJson, providerFor } from "../openai";
import { type Lang, inLang, tr } from "../i18n";
import { CHAT_SYSTEM } from "../prompts";
import { regionLabel } from "../regions";
import { TOOLS, TOOL_LABELS, type ToolOutcome, isToolName, runTool } from "../tools";

/** LLM requests per user message (tool round trips included). */
const MAX_LLM_CALLS = 4;
// ponytail: fixed token budget per request; raise MAX_TURNS / ANSWER_TOKENS if answers lose context or get cut off.
/** Only the latest turns are sent: every LLM call in the tool loop re-reads the whole history. */
const MAX_TURNS = 8;
/** Earlier answers are context only; their tables and long text are cut to this. */
const MAX_PAST_ANSWER_CHARS = 1500;
/** Output cap per call for GPT/Gemini/DeepSeek/OpenRouter (no thinking tokens there). */
const ANSWER_TOKENS = 1500;

type Send = (event: StreamEvent) => Promise<void>;
type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type Turn = ChatRequest["messages"][number];

const OPENAI_TOOLS = TOOLS.map((t) => ({
  type: "function",
  function: { name: t.name, description: t.description, parameters: t.input_schema },
}));

const STOPPED_TEXT = {
  en: "\n\n_(Stopped after too many steps. Try a narrower question.)_",
  id: "\n\n_(Dihentikan karena terlalu banyak langkah. Coba persempit pertanyaannya.)_",
};
const REFUSAL_TEXT = { en: "Sorry, I can't help with that request.", id: "Maaf, aku tidak bisa membantu permintaan itu." };

export async function runChat(env: Env, req: ChatRequest, m: RequestMetrics, send: Send, lang: Lang = "en"): Promise<void> {
  const model = modelFor(env);
  m.model = model;

  // The APIs need the first message to come from the user; drop a leading
  // assistant greeting the UI may keep in its history.
  const recent = req.messages.slice(-MAX_TURNS);
  const firstUser = recent.findIndex((t) => t.role === "user");
  const turns = recent
    .slice(firstUser)
    .map((t, i, all) => (t.role === "assistant" && i < all.length - 1 ? { ...t, content: t.content.slice(0, MAX_PAST_ANSWER_CHARS) } : t));

  let context: string | null = null;
  if (req.region) {
    m.level = req.region.level;
    const label = await regionLabel(env, req.region);
    if (label) {
      context = `Konteks aplikasi: pengguna sedang membuka ${label} di peta. Anggap pertanyaan merujuk ke wilayah ini bila tidak menyebut lokasi lain.`;
    }
  }

  /** The last successful hitung_plts result, for the shopping cards. */
  let plan: SizedPlan | null = null;
  const tool: ToolRunner = async (name, input) => {
    if (isToolName(name)) m.tools[name]++;
    await send({ type: "tool", name, label: isToolName(name) ? TOOL_LABELS[name] : name });
    const out = await runTool(env, name, input);
    if (out.products) await send({ type: "products", items: out.products });
    if (name === "hitung_plts" && !out.isError) {
      const wp = (input as { daya_panel_wp?: number } | null)?.daya_panel_wp ?? DEFAULTS.dayaPanelWp;
      plan = { ...(JSON.parse(out.content) as Omit<SizedPlan, "wp">), wp };
    }
    return out;
  };

  if (providerFor(model) === "anthropic") await claudeChat(env, model, turns, context, m, send, lang, tool);
  else await openaiChat(env, model, turns, context, m, send, lang, tool);
  // A refusal already sent its error event.
  if (m.outcome === "refusal") return;
  // A sized system always gets "where to buy" links, built here from the calculator's numbers rather
  // than left to the model, unless it already chose products itself.
  if (plan && m.tools.cari_produk === 0) await send({ type: "products", items: planProducts(plan, lang) });
  await send({ type: "done", stopReason: m.stopReason || null });
}

type ToolRunner = (name: string, input: unknown) => Promise<ToolOutcome>;

type SizedPlan = { jumlah_panel: number; inverter_on_grid_kw: number; jumlah_inverter: number; wp: number };

/** Panel, inverter and mounting cards for a hitung_plts result; names in the UI language, keywords Indonesian. */
export function planProducts(p: SizedPlan, lang: Lang): ProductSearch[] {
  const kw = String(p.inverter_on_grid_kw);
  const kwLabel = lang === "id" ? kw.replace(".", ",") : kw;
  return [
    {
      nama: tr(lang, { en: `Solar panel ${p.wp} Wp`, id: `Panel surya ${p.wp} Wp` }),
      jumlah: tr(lang, { en: `${p.jumlah_panel} panels`, id: `${p.jumlah_panel} keping` }),
      kata_kunci: `panel surya ${p.wp}wp`,
    },
    {
      nama: tr(lang, { en: `On-grid inverter ${kwLabel} kW`, id: `Inverter on-grid ${kwLabel} kW` }),
      jumlah: tr(lang, { en: p.jumlah_inverter === 1 ? "1 unit" : `${p.jumlah_inverter} units`, id: `${p.jumlah_inverter} unit` }),
      kata_kunci: `inverter on grid ${kw} kw`,
    },
    {
      nama: tr(lang, { en: "Roof mounting rails & clamps", id: "Rel & klem mounting atap" }),
      jumlah: tr(lang, { en: `for ${p.jumlah_panel} panels`, id: `untuk ${p.jumlah_panel} panel` }),
      kata_kunci: "mounting panel surya atap",
    },
  ];
}

async function claudeChat(env: Env, model: string, turns: Turn[], context: string | null, m: RequestMetrics, send: Send, lang: Lang, tool: ToolRunner) {
  const client = claudeClient(env);
  const messages: BetaMessageParam[] = turns.map((t) => ({ role: t.role, content: t.content }));
  // Mid-conversation system message: app context without touching the cached
  // system prompt.
  if (context) messages.push({ role: "system", content: context });

  for (let call = 0; call < MAX_LLM_CALLS; call++) {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      system: [{ type: "text", text: inLang(CHAT_SYSTEM, lang), cache_control: { type: "ephemeral" } }],
      tools: TOOLS,
      messages,
      ...fallbackParams(model),
    });

    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        m.markFirstText();
        await send({ type: "text", text: event.delta.text });
      }
    }
    // Text already reached the browser, so a failed turn is not re-issued
    // (that would duplicate it); errors propagate to the route handler.
    const message = await stream.finalMessage();
    m.llmCalls++;
    addUsage(m.usage, message.usage, model);
    m.stopReason = message.stop_reason ?? "";
    if (usedFallback(message.content)) m.fallbackUsed = true;

    // A refusal can cut a tool call off mid-input: never run that turn's tools.
    if (message.stop_reason === "refusal") {
      m.fail("refusal");
      await send({ type: "error", message: tr(lang, REFUSAL_TEXT) });
      return;
    }

    const content = echoableContent(message.content);
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content });
      continue;
    }

    const toolUses = content.filter(
      (b): b is Anthropic.Beta.Messages.BetaToolUseBlockParam => b.type === "tool_use",
    );
    if (toolUses.length === 0) break;
    // A tool input cut off at max_tokens can still look valid; don't run it.
    if (message.stop_reason === "max_tokens") throw new Error("tool input truncated at max_tokens");

    messages.push({ role: "assistant", content });
    // Parallel calls are answered together in one user message.
    const results = await Promise.all(
      toolUses.map(async (tu): Promise<Anthropic.Beta.Messages.BetaToolResultBlockParam> => {
        const out = await tool(tu.name, tu.input);
        return { type: "tool_result", tool_use_id: tu.id, content: out.content, is_error: out.isError };
      }),
    );
    messages.push({ role: "user", content: results });

    if (call === MAX_LLM_CALLS - 1) {
      m.stopReason = "max_llm_calls";
      await send({ type: "text", text: tr(lang, STOPPED_TEXT) });
    }
  }
}

/** Same loop for GPT, Gemini, DeepSeek and OpenRouter over /chat/completions. */
async function openaiChat(env: Env, model: string, turns: Turn[], context: string | null, m: RequestMetrics, send: Send, lang: Lang, tool: ToolRunner) {
  const system = inLang(CHAT_SYSTEM, lang);
  const messages: ChatMessage[] = [
    // Region context in its own message so the system prompt stays a cacheable prefix.
    { role: "system", content: system },
    ...(context ? [{ role: "system" as const, content: context }] : []),
    ...turns.map((t) => ({ role: t.role, content: t.content })),
  ];
  const onText = async (text: string) => {
    m.markFirstText();
    await send({ type: "text", text });
  };

  for (let call = 0; call < MAX_LLM_CALLS; call++) {
    const r = await complete(env, model, { messages, tools: OPENAI_TOOLS, max_tokens: ANSWER_TOKENS }, m.usage, onText);
    m.llmCalls++;
    m.stopReason = r.finishReason;

    if (r.finishReason === "content_filter") {
      m.fail("refusal");
      await send({ type: "error", message: tr(lang, REFUSAL_TEXT) });
      return;
    }
    if (r.toolCalls.length === 0) break;
    if (r.finishReason === "length") throw new Error("tool input truncated at max_tokens");

    messages.push({
      role: "assistant",
      content: r.text || null,
      tool_calls: r.toolCalls,
      // DeepSeek thinking mode needs its reasoning back within a tool loop.
      ...(providerFor(model) === "deepseek" && r.reasoning ? { reasoning_content: r.reasoning } : {}),
    });
    const results = await Promise.all(
      r.toolCalls.map(async (tc): Promise<ChatMessage> => {
        const out = await tool(tc.function.name, parseJson(tc.function.arguments));
        return { role: "tool", tool_call_id: tc.id, content: out.content };
      }),
    );
    messages.push(...results);

    if (call === MAX_LLM_CALLS - 1) {
      m.stopReason = "max_llm_calls";
      await send({ type: "text", text: tr(lang, STOPPED_TEXT) });
    }
  }
}
