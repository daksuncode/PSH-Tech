// Wire format between the frontend (src/) and the AI backend (worker/).

export type Level = "kabupaten" | "kecamatan";
export type DataSource = "nasa" | "gsa" | "diff";

/** A region as the map knows it: feature id within its level's data file. */
export type RegionRef = { level: Level; id: number };

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  /** Text-only history, oldest first, ending with the new user message. */
  messages: ChatTurn[];
  /** Region currently open in the app, if any. */
  region?: RegionRef | null;
};

export type ExplainRequest = {
  region: RegionRef;
  source: DataSource;
  /** 0 = annual average, 1..12 = month. */
  period: number;
};

/** One month of the 24-month trend, as an anomaly vs the long-term average for that calendar month. */
export type TrendMonth = {
  /** "YYYY-MM" */
  month: string;
  /** observed = NASA POWER daily data; forecast = ECMWF SEAS5; normal = neither, long-term average. */
  kind: "observed" | "forecast" | "normal";
  /** Relative anomaly: 0.06 = 6 % above the long-term average. */
  anomaly: number;
};

export type OutlookRequest = {
  region: RegionRef;
  /** Long-term average the anomalies are applied to. */
  source: "nasa" | "gsa";
  /** The 12 months before this one, then this month and the next 11. */
  months: TrendMonth[];
};

export type BillMediaType = "image/jpeg" | "image/png" | "image/webp";

export type BillRequest = {
  /** Base64 image data without the data: URL prefix. */
  image: string;
  mediaType: BillMediaType;
};

/** What the AI could read from a PLN bill or token receipt. Null = not visible. */
export type BillReading = {
  terbaca: boolean;
  jenis_dokumen: "tagihan_pascabayar" | "struk_token_prabayar" | "lainnya";
  pemakaian_kwh: number | null;
  periode: string | null;
  daya_va: number | null;
  golongan_tarif: string | null;
  total_tagihan_rp: number | null;
  catatan: string;
};

export type BillResponse = { reading: BillReading } | { error: string };

/** A product the assistant suggests looking up; the browser turns it into marketplace search links. */
export type ProductSearch = { nama: string; jumlah: string | null; kata_kunci: string };

/** One server-sent event on /api/chat, /api/explain and /api/outlook (JSON in the data field). */
export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; label: string }
  | { type: "products"; items: ProductSearch[] }
  | { type: "done"; stopReason: string | null }
  | { type: "error"; message: string };

export const LIMITS = {
  maxTurns: 20,
  maxUserChars: 2000,
  maxAssistantChars: 12000,
  /** ~5 MB of image data once decoded. */
  maxImageBase64Chars: 7_000_000,
} as const;
