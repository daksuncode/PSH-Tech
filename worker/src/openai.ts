// GPT, Gemini, DeepSeek, OpenRouter and Workers AI models through their
// OpenAI-compatible chat completions. The provider is picked from the model name
// (Workers AI ids start with "@cf/", OpenRouter ids are "vendor/model"); anything
// else goes to Claude (claude.ts).

import { ConfigError, type UsageTotals, addTokens } from "./claude";
import type { Env } from "./env";

export type Provider = "anthropic" | "openai" | "gemini" | "deepseek" | "openrouter" | "workers-ai";

const PROVIDERS = {
  openai: { url: "https://api.openai.com/v1", key: "OPENAI_API_KEY" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
  deepseek: { url: "https://api.deepseek.com", key: "DEEPSEEK_API_KEY" },
  openrouter: { url: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY" },
} as const;

export function providerFor(model: string): Provider {
  if (model.startsWith("@cf/")) return "workers-ai";
  if (model.includes("/")) return "openrouter";
  if (/^(gpt-|chatgpt-|o\d)/.test(model)) return "openai";
  if (model.startsWith("gemini-")) return "gemini";
  if (model.startsWith("deepseek-")) return "deepseek";
  return "anthropic";
}

export function apiKeyFor(env: Env, model: string): string | undefined {
  const p = providerFor(model);
  if (p === "workers-ai") return env.AI ? "binding" : undefined;
  return p === "anthropic" ? env.ANTHROPIC_API_KEY : env[PROVIDERS[p].key];
}

/** Non-2xx answer from an OpenAI-compatible API. */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
  /** Gemini's thought signature; must be sent back with the call. */
  extra_content?: unknown;
};

type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export type ChatMessage =
  | { role: "system" | "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; reasoning_content?: string }
  | { role: "tool"; tool_call_id: string; content: string };

export type Completion = { text: string; reasoning: string; toolCalls: ToolCall[]; finishReason: string };

type Request = {
  messages: ChatMessage[];
  max_tokens: number;
  tools?: unknown[];
  response_format?: { type: "json_object" };
};

/** One streamed completion; text deltas go to `onText` as they arrive. */
export async function complete(
  env: Env,
  model: string,
  { max_tokens, ...body }: Request,
  usage: UsageTotals,
  onText?: (text: string) => Promise<void>,
): Promise<Completion> {
  const provider = providerFor(model);
  if (provider === "anthropic") throw new Error(`${model} is a Claude model`);
  if (provider === "workers-ai") return workersAi(env, model, max_tokens, body, usage, onText);
  const { url, key } = PROVIDERS[provider];
  const apiKey = env[key];
  if (!apiKey) throw new ConfigError(`${key} is not set`);

  const res = await fetch(`${url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      ...body,
      // Newer OpenAI models reject max_tokens.
      [provider === "openai" ? "max_completion_tokens" : "max_tokens"]: max_tokens,
      stream: true,
      // Gemini sends usage on the last chunk without being asked.
      ...(provider === "gemini" ? {} : { stream_options: { include_usage: true } }),
      // No thinking tokens: the answers are short and the numbers come from tools.
      ...(provider === "openrouter" ? { reasoning: { enabled: false } } : {}),
    }),
  });
  if (!res.ok || !res.body) {
    throw new ProviderError(res.status, `${provider} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return readStream(res.body, model, usage, onText);
}

/** Workers AI through the AI binding (no API key); same request and stream shape as the others. */
async function workersAi(
  env: Env,
  model: string,
  maxTokens: number,
  body: Omit<Request, "max_tokens">,
  usage: UsageTotals,
  onText?: (text: string) => Promise<void>,
): Promise<Completion> {
  if (!env.AI) throw new ConfigError("AI binding is not set");
  let stream: unknown;
  try {
    stream = await (env.AI.run as (m: string, i: unknown) => Promise<unknown>)(model, {
      ...body,
      max_completion_tokens: maxTokens,
      stream: true,
      stream_options: { include_usage: true },
      // No thinking tokens: the answers are short and the numbers come from tools.
      reasoning_effort: "none",
    });
  } catch (err) {
    throw new ProviderError(502, `workers-ai: ${String(err).slice(0, 300)}`);
  }
  if (!(stream instanceof ReadableStream)) throw new ProviderError(502, "workers-ai: no stream returned");
  return readStream(stream, model, usage, onText);
}

/** Folds an SSE stream of chat.completion.chunk objects into one completion. */
export async function readStream(
  body: ReadableStream<Uint8Array>,
  model: string,
  usage: UsageTotals,
  onText?: (text: string) => Promise<void>,
): Promise<Completion> {
  const out: Completion = { text: "", reasoning: "", toolCalls: [], finishReason: "" };

  const handle = async (line: string) => {
    line = line.trim();
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (data === "[DONE]") return;
    const chunk = JSON.parse(data);
    if (chunk.usage) {
      const u = chunk.usage;
      // OpenAI and Gemini report cached tokens in details, DeepSeek as cache hits.
      const cached = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
      addTokens(
        usage,
        { input_tokens: (u.prompt_tokens ?? 0) - cached, output_tokens: u.completion_tokens ?? 0, cache_read_input_tokens: cached },
        model,
      );
      // OpenRouter reports the actual charge in USD; list prices are only kept for Claude.
      if (typeof u.cost === "number") usage.costUsd += u.cost;
    }
    const choice = chunk.choices?.[0];
    if (!choice) return;
    const d = choice.delta ?? {};
    if (d.reasoning_content) out.reasoning += d.reasoning_content;
    if (d.content) {
      out.text += d.content;
      await onText?.(d.content);
    }
    for (const tc of d.tool_calls ?? []) {
      // Gemini sends whole calls without an index; OpenAI streams fragments by index.
      const i = tc.index ?? out.toolCalls.length;
      const cur = (out.toolCalls[i] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.function.name = tc.function.name;
      if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
      if (tc.extra_content) cur.extra_content = tc.extra_content;
    }
    if (choice.finish_reason) out.finishReason = choice.finish_reason;
  };

  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) await handle(line);
  }
  await handle(buf);

  out.toolCalls = out.toolCalls.filter(Boolean);
  out.toolCalls.forEach((tc, i) => (tc.id ||= `call_${i}`));
  return out;
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
