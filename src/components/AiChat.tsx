import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LIMITS, type ChatTurn, type ProductSearch, type RegionRef } from "../../shared/protocol";
import { streamAi } from "../lib/ai";
import { pick } from "../lib/i18n";
import MarkdownText from "./MarkdownText";

const S = pick({
  en: {
    searchIn: (item: string, shop: string) => `Search ${item} on ${shop}`,
    suggestions: [
      "My electricity bill is Rp600k a month in Coblong, Bandung. What size system in kWp suits me?",
      "Compare PSH in Kupang and Medan for rooftop solar PV.",
      "Why do NASA and Global Solar Atlas give different numbers?",
      "My bill is Rp1 million a month. Which panels and inverter should I look for?",
    ],
    tools: {
      cari_wilayah: "Looking up region data",
      hitung_plts: "Calculating the PV system",
      cari_produk: "Finding products",
    } as Record<string, string>,
    title: "Solar PV assistant",
    context: (name: string) => `Context: ${name}`,
    tagline: "Ask about solar panels where you live",
    close: "Close assistant",
    intro:
      "I can look up your area's PSH, work out the size, cost and payback of a rooftop solar PV system, and find the equipment on marketplaces.",
    thinking: "Thinking…",
    placeholder: "Type a question…",
    inputLabel: "Question for the assistant",
    send: "Send",
    disclaimer: "AI answers can be wrong. PSH figures and solar PV calculations come from this app's data and calculator.",
  },
  id: {
    searchIn: (item: string, shop: string) => `Cari ${item} di ${shop}`,
    suggestions: [
      "Tagihan listrikku Rp600 ribu per bulan di Coblong, Bandung. Cocoknya berapa kWp?",
      "Bandingkan PSH Kupang dan Medan untuk PLTS atap.",
      "Kenapa angka NASA dan Global Solar Atlas bisa berbeda?",
      "Tagihanku Rp1 juta per bulan. Panel dan inverter apa yang perlu kucari?",
    ],
    tools: {
      cari_wilayah: "Mencari data wilayah",
      hitung_plts: "Menghitung kebutuhan PLTS",
      cari_produk: "Mencari produk",
    },
    title: "Asisten PLTS",
    context: (name: string) => `Konteks: ${name}`,
    tagline: "Tanya soal panel surya di lokasimu",
    close: "Tutup asisten",
    intro:
      "Aku bisa mencari PSH wilayahmu, menghitung kapasitas, biaya, serta balik modal PLTS atap, dan mencarikan perangkatnya di marketplace.",
    thinking: "Sedang berpikir…",
    placeholder: "Tulis pertanyaan…",
    inputLabel: "Pertanyaan untuk asisten",
    send: "Kirim",
    disclaimer: "Jawaban AI bisa keliru. Angka PSH dan hitungan PLTS diambil dari data dan kalkulator aplikasi ini.",
  },
});

type Message = ChatTurn & { tools: string[]; products?: ProductSearch[]; error?: string };

/** Marketplace search pages; the product's keywords are appended. */
const SHOPS = [
  { name: "Tokopedia", url: "https://www.tokopedia.com/search?st=product&q=" },
  { name: "Shopee", url: "https://shopee.co.id/search?keyword=" },
  { name: "Google", url: "https://www.google.com/search?udm=28&gl=id&q=" },
] as const;

function ProductCards({ items }: { items: ProductSearch[] }) {
  return (
    <ul className="shop-list">
      {items.map((it, i) => (
        <li key={i} className="card">
          <div>
            <strong>{it.nama}</strong>
            {it.jumlah && <div className="muted small">{it.jumlah}</div>}
          </div>
          <div className="shop-links">
            {SHOPS.map((s) => (
              <a
                key={s.name}
                href={s.url + encodeURIComponent(it.kata_kunci)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={S.searchIn(it.nama, s.name)}
              >
                {s.name}
              </a>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

type Props = {
  region: RegionRef | null;
  regionName: string | null;
  onClose: () => void;
};

/** Text-only history for the API: last turns that fit the limit, errors dropped. */
function history(messages: Message[]): ChatTurn[] {
  return messages
    .filter((m) => m.content.trim() && !m.error)
    .map(({ role, content }) => ({ role, content: content.slice(0, LIMITS.maxAssistantChars) }))
    .slice(-LIMITS.maxTurns);
}

export default function AiChat({ region, regionName, onClose }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  // Updates the assistant message being streamed (always the last one).
  const patchLast = (fn: (m: Message) => Message) =>
    setMessages((ms) => [...ms.slice(0, -1), fn(ms[ms.length - 1])]);

  async function send(text: string) {
    const question = text.trim().slice(0, LIMITS.maxUserChars);
    if (!question || busy) return;
    const next: Message[] = [...messages, { role: "user", content: question, tools: [] }];
    setMessages([...next, { role: "assistant", content: "", tools: [] }]);
    setInput("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let breakBeforeText = false;
    try {
      await streamAi(
        "chat",
        { messages: history(next), region },
        (event) => {
          if (event.type === "text") {
            const sep = breakBeforeText ? "\n\n" : "";
            breakBeforeText = false;
            patchLast((m) => ({ ...m, content: m.content + (m.content ? sep : "") + event.text }));
          } else if (event.type === "tool") {
            // Text after a tool call starts a new paragraph.
            breakBeforeText = true;
            patchLast((m) => ({ ...m, tools: [...m.tools, S.tools[event.name] ?? event.label] }));
          } else if (event.type === "products") {
            patchLast((m) => ({ ...m, products: [...(m.products ?? []), ...event.items] }));
          } else if (event.type === "error") {
            patchLast((m) => ({ ...m, error: event.message }));
          }
        },
        ctrl.signal,
      );
    } catch {
      // Aborted (drawer closed or a new question): keep what arrived.
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  }

  return (
    <section className="ai-chat" aria-label={S.title}>
      <header className="ai-chat-header">
        <div>
          <h2>{S.title}</h2>
          <span className="muted small">
            {regionName ? S.context(regionName) : S.tagline}
          </span>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label={S.close}>
          ×
        </button>
      </header>

      <div className="ai-chat-messages" ref={listRef} aria-live="polite">
        {messages.length === 0 && (
          <div className="ai-suggestions">
            <p className="muted">{S.intro}</p>
            {S.suggestions.map((s) => (
              <button key={s} type="button" onClick={() => void send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`ai-msg ai-msg-${m.role}`}>
            {m.tools.length > 0 && (
              <ul className="ai-tools">
                {m.tools.map((t, k) => (
                  <li key={k}>{t}</li>
                ))}
              </ul>
            )}
            {m.role === "assistant" ? (
              m.content ? (
                <MarkdownText text={m.content} />
              ) : (
                !m.error && busy && i === messages.length - 1 && <span className="muted">{S.thinking}</span>
              )
            ) : (
              <p>{m.content}</p>
            )}
            {m.products && <ProductCards items={m.products} />}
            {m.error && <p className="ai-error">{m.error}</p>}
          </div>
        ))}
      </div>

      <form className="ai-chat-input" onSubmit={onSubmit}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={S.placeholder}
          rows={2}
          maxLength={LIMITS.maxUserChars}
          aria-label={S.inputLabel}
        />
        <button type="submit" disabled={busy || !input.trim()}>
          {S.send}
        </button>
      </form>
      <p className="muted small ai-disclaimer">
        {S.disclaimer}
      </p>
    </section>
  );
}
