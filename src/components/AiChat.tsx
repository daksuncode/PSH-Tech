import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { LIMITS, type ChatTurn, type ProductSearch, type RegionRef } from "../../shared/protocol";
import { streamAi } from "../lib/ai";
import { pick } from "../lib/i18n";
import MarkdownText from "./MarkdownText";

const S = pick({
  en: {
    searchIn: (item: string, shop: string) => `Search ${item} on ${shop} (opens in a new tab)`,
    whereToBuy: "Where to buy",
    searches: "Searches",
    buyTip:
      "Prices vary by seller. Compare the specs and warranty, and have a certified installer do the installation and the PLN connection (SLO).",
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
    savedNote: "This chat is saved on this device only, for 7 days.",
    clear: "Clear chat",
  },
  id: {
    searchIn: (item: string, shop: string) => `Cari ${item} di ${shop} (buka tab baru)`,
    whereToBuy: "Tempat membeli",
    searches: "Kata kunci",
    buyTip:
      "Harga beda-beda tiap penjual. Bandingkan spesifikasi dan garansinya, lalu pasang dan sambungkan ke PLN (SLO) lewat installer bersertifikat.",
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
    savedNote: "Percakapan ini hanya disimpan di perangkat ini, selama 7 hari.",
    clear: "Hapus percakapan",
  },
});

type Message = ChatTurn & { tools: string[]; products?: ProductSearch[]; error?: string };

/** Marketplace search pages (the product's keywords are appended) and a brand colour for their dot. */
const SHOPS = [
  { name: "Tokopedia", url: "https://www.tokopedia.com/search?st=product&q=", color: "#03ac0e" },
  { name: "Shopee", url: "https://shopee.co.id/search?keyword=", color: "#ee4d2d" },
  { name: "Google", url: "https://www.google.com/search?udm=28&gl=id&q=", color: "#4285f4" },
] as const;

/**
 * 24×24 line icons per kind of equipment, picked from the card's name and keywords. Panel comes last:
 * accessories are searched as "mounting panel surya", "kabel panel surya" and so on.
 */
const ICONS = [
  { match: /inverter/i, d: "M5 4h14v16H5zM8 12c1-2 2-2 3 0s2 2 3 0M8 8h8" },
  { match: /bat(t)?er|lifepo|aki/i, d: "M6 7h12v13H6zM10 4h4v3M12 11v5M9.5 13.5h5" },
  { match: /kabel|cable|mc4|connector|konektor/i, d: "M4 18c4 0 4-12 8-12s4 12 8 12M4 18h2M18 18h2" },
  { match: /mount|rel|rail|bracket|rangka|clamp/i, d: "M3 9h18M3 15h18M7 9v6M17 9v6" },
  { match: /panel|modul/i, d: "M3 6h18l-2 12H5zM4 12h16M9 6l-1 12M15 6l1 12" },
];
const BOX = "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8";

function ProductIcon({ text }: { text: string }) {
  const d = ICONS.find((i) => i.match.test(text))?.d ?? BOX;
  return (
    <span className="shop-icon" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        <path d={d} />
      </svg>
    </span>
  );
}

function ProductCards({ items }: { items: ProductSearch[] }) {
  return (
    <section className="shop" aria-label={S.whereToBuy}>
      <h4 className="shop-title">{S.whereToBuy}</h4>
      <ul className="shop-list">
        {items.map((it, i) => (
          <li key={i} className="shop-item">
            <div className="shop-item-head">
              <ProductIcon text={`${it.nama} ${it.kata_kunci}`} />
              <div className="shop-name">
                <strong>{it.nama}</strong>
                <span className="muted small">
                  {S.searches}: “{it.kata_kunci}”
                </span>
              </div>
              {it.jumlah && <span className="shop-qty">{it.jumlah}</span>}
            </div>
            <div className="shop-links">
              {SHOPS.map((s) => (
                <a
                  key={s.name}
                  href={s.url + encodeURIComponent(it.kata_kunci)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={S.searchIn(it.nama, s.name)}
                  style={{ "--brand": s.color } as React.CSSProperties}
                >
                  {s.name}
                  <span aria-hidden="true">↗</span>
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="shop-tip muted small">{S.buyTip}</p>
    </section>
  );
}

type Props = {
  region: RegionRef | null;
  regionName: string | null;
  onClose: () => void;
};

/** Text-only history for the API: last turns that fit the limit, errors dropped. */
// The conversation is cached in this browser only (never on the server) so it survives a reload or a
// return visit. Text, tool labels and product cards only; bill photos never pass through the chat.
const STORE_KEY = "psh-chat";
const STORE_DAYS = 7;

function loadChat(): Message[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as { savedAt: number; messages: Message[] } | null;
    if (!saved || Date.now() - saved.savedAt > STORE_DAYS * 864e5 || !Array.isArray(saved.messages)) {
      localStorage.removeItem(STORE_KEY);
      return [];
    }
    return saved.messages;
  } catch {
    return []; // storage blocked (private mode) or unreadable: start fresh
  }
}

function saveChat(messages: Message[]) {
  try {
    // Finished turns only, the same window the API accepts.
    const keep = messages.filter((m) => m.content.trim() || m.products?.length).slice(-LIMITS.maxTurns);
    if (keep.length === 0) localStorage.removeItem(STORE_KEY);
    else localStorage.setItem(STORE_KEY, JSON.stringify({ savedAt: Date.now(), messages: keep }));
  } catch {
    // Full or blocked storage only means the chat isn't remembered.
  }
}

function history(messages: Message[]): ChatTurn[] {
  return messages
    .filter((m) => m.content.trim() && !m.error)
    .map(({ role, content }) => ({ role, content: content.slice(0, LIMITS.maxAssistantChars) }))
    .slice(-LIMITS.maxTurns);
}

export default function AiChat({ region, regionName, onClose }: Props) {
  const [messages, setMessages] = useState<Message[]>(loadChat);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  // Save once an answer has finished streaming, not on every token.
  useEffect(() => {
    if (!busy) saveChat(messages);
  }, [messages, busy]);

  function clearChat() {
    abortRef.current?.abort();
    setMessages([]);
    saveChat([]);
  }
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
        <div className="ai-chat-actions">
          {messages.length > 0 && (
            <button type="button" className="icon-button" onClick={clearChat} aria-label={S.clear} title={S.clear}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
              </svg>
            </button>
          )}
          <button type="button" className="icon-button" onClick={onClose} aria-label={S.close} title={S.close}>
            ×
          </button>
        </div>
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
        <button type="submit" disabled={busy || !input.trim()} aria-label={S.send} title={S.send}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </button>
      </form>
      <p className="muted small ai-disclaimer">
        {S.disclaimer} {S.savedNote}
      </p>
    </section>
  );
}
