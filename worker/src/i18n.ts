// Language of user-facing messages and AI answers, from the Accept-Language
// header the app sets (src/lib/ai.ts). English unless it asks for Indonesian.

export type Lang = "en" | "id";

export const langOf = (header: string | undefined): Lang =>
  header?.trim().toLowerCase().startsWith("id") ? "id" : "en";

export const tr = (lang: Lang, s: { en: string; id: string }) => s[lang];

const ENGLISH = `

Language: reply in English (or in the user's language if they write in another one), even though these instructions are in Indonesian. Write rupiah like "Rp14 million" and decimals with a point. Keep Indonesian place names, PLN tariff codes and regulation names as they are.`;

/** The system prompts are written in Indonesian; one fixed variant per language, so each still caches. */
export const inLang = (system: string, lang: Lang) => (lang === "id" ? system : system + ENGLISH);
