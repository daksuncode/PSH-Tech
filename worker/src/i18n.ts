// Language of user-facing messages and AI answers, from the Accept-Language
// header the app sets (src/lib/ai.ts). English unless it asks for Indonesian.

export type Lang = "en" | "id";

export const langOf = (header: string | undefined): Lang =>
  header?.trim().toLowerCase().startsWith("id") ? "id" : "en";

export const tr = (lang: Lang, s: { en: string; id: string }) => s[lang];

// Always the selected language, whatever language the user writes in.
const LANGUAGE_RULE: Record<Lang, string> = {
  en: `

Language: always reply in English, even if the user writes in another language and even though these instructions are in Indonesian. Everything you write must be in English, including cari_produk card names (nama) and quantities (jumlah) and any note fields; only cari_produk kata_kunci stays in the Indonesian terms buyers type on marketplaces. Write rupiah like "Rp14 million" and decimals with a point. Keep Indonesian place names, PLN tariff codes and regulation names as they are.`,
  id: `

Bahasa: selalu jawab dalam Bahasa Indonesia, walaupun pengguna menulis dalam bahasa lain. Semua teks yang kamu tulis dalam Bahasa Indonesia, termasuk nama dan jumlah di cari_produk serta kolom catatan.`,
};

/** The system prompts are written in Indonesian; one fixed variant per language, so each still caches. */
export const inLang = (system: string, lang: Lang) => system + LANGUAGE_RULE[lang];
