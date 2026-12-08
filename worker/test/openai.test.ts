import { describe, expect, it } from "vitest";
import { emptyUsage } from "../src/claude";
import { apiKeyFor, providerFor, readStream } from "../src/openai";
import { testEnv } from "./helpers";

/** SSE body split at awkward places, like a real network stream. */
function sse(chunks: unknown[], cut = 7): ReadableStream<Uint8Array> {
  const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(ctrl) {
      for (let i = 0; i < bytes.length; i += cut) ctrl.enqueue(bytes.slice(i, i + cut));
      ctrl.close();
    },
  });
}

describe("providerFor", () => {
  it("routes by model prefix", () => {
    expect(providerFor("claude-opus-5-5")).toBe("anthropic");
    expect(providerFor("gpt-5")).toBe("openai");
    expect(providerFor("o4-mini")).toBe("openai");
    expect(providerFor("gemini-2.5-flash")).toBe("gemini");
    expect(providerFor("deepseek-chat")).toBe("deepseek");
    expect(providerFor("deepseek/deepseek-v4.1-flash")).toBe("openrouter");
    expect(providerFor("@cf/deepseek-ai/deepseek-v4.1-flash-1017")).toBe("workers-ai");
  });

  it("reads the matching key", () => {
    const env = testEnv({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" });
    expect(apiKeyFor(env, "gemini-2.5-pro")).toBe("g");
    expect(apiKeyFor(env, "gpt-5")).toBeUndefined();
  });
});

describe("readStream", () => {
  it("joins text, fragmented tool calls and usage", async () => {
    const texts: string[] = [];
    const usage = emptyUsage();
    const out = await readStream(
      sse([
        { choices: [{ delta: { content: "Sebentar, " } }] },
        { choices: [{ delta: { content: "aku cek." } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "cari_wilayah", arguments: '{"na' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ma":"Coblong"}' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 1, id: "c2", function: { name: "hitung_plts", arguments: '{"psh":4.5}' } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 40 } } },
      ]),
      "gpt-5",
      usage,
      async (t) => void texts.push(t),
    );
    expect(texts.join("")).toBe("Sebentar, aku cek.");
    expect(out.finishReason).toBe("tool_calls");
    expect(out.toolCalls.map((t) => [t.id, t.function.name, JSON.parse(t.function.arguments)])).toEqual([
      ["c1", "cari_wilayah", { nama: "Coblong" }],
      ["c2", "hitung_plts", { psh: 4.5 }],
    ]);
    expect(usage).toMatchObject({ input: 60, output: 20, cacheRead: 40 });
  });

  it("keeps Gemini's whole tool calls without index, with their signature", async () => {
    const out = await readStream(
      sse([
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { id: "", function: { name: "cari_wilayah", arguments: '{"nama":"Bogor"}' }, extra_content: { google: { thought_signature: "sig" } } },
                ],
              },
              finish_reason: "stop",
            },
          ],
        },
      ]),
      "gemini-2.5-flash",
      emptyUsage(),
    );
    expect(out.toolCalls).toEqual([
      { id: "call_0", type: "function", function: { name: "cari_wilayah", arguments: '{"nama":"Bogor"}' }, extra_content: { google: { thought_signature: "sig" } } },
    ]);
  });
});
