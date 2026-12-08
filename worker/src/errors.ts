import Anthropic from "@anthropic-ai/sdk";
import { ConfigError } from "./claude";
import { type Lang, tr } from "./i18n";
import type { Outcome } from "./metrics";
import { ProviderError } from "./openai";

export type ClassifiedError = { outcome: Outcome; status: number; message: string };

/** Maps a failure to a metrics outcome, an HTTP status and a message for the user. */
export function classifyError(err: unknown, lang: Lang = "en"): ClassifiedError {
  if (err instanceof ConfigError) {
    return { outcome: "config_error", status: 503, message: tr(lang, { en: "The AI service isn't configured.", id: "Layanan AI belum dikonfigurasi." }) };
  }
  if (err instanceof ProviderError) {
    if (err.status === 429) return { outcome: "upstream_error", status: 503, message: tr(lang, { en: "The AI service is busy. Please try again shortly.", id: "Layanan AI sedang sibuk. Coba lagi sebentar lagi." }) };
    if (err.status === 401 || err.status === 403) return { outcome: "config_error", status: 503, message: tr(lang, { en: "The AI service isn't configured correctly.", id: "Layanan AI belum dikonfigurasi dengan benar." }) };
    if (err.status === 400) return { outcome: "error", status: 500, message: tr(lang, { en: "The request to the AI service was invalid.", id: "Permintaan ke layanan AI tidak valid." }) };
    return { outcome: "upstream_error", status: 502, message: tr(lang, { en: "The AI service is having problems. Please try again later.", id: "Layanan AI sedang gangguan. Coba lagi nanti." }) };
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { outcome: "upstream_error", status: 503, message: tr(lang, { en: "The AI service is busy. Please try again shortly.", id: "Layanan AI sedang sibuk. Coba lagi sebentar lagi." }) };
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return { outcome: "config_error", status: 503, message: tr(lang, { en: "The AI service isn't configured correctly.", id: "Layanan AI belum dikonfigurasi dengan benar." }) };
  }
  if (err instanceof Anthropic.BadRequestError) {
    return { outcome: "error", status: 500, message: tr(lang, { en: "The request to the AI service was invalid.", id: "Permintaan ke layanan AI tidak valid." }) };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { outcome: "upstream_error", status: 502, message: tr(lang, { en: "Can't reach the AI service.", id: "Tidak bisa menghubungi layanan AI." }) };
  }
  if (err instanceof Anthropic.APIError) {
    return { outcome: "upstream_error", status: 502, message: tr(lang, { en: "The AI service is having problems. Please try again later.", id: "Layanan AI sedang gangguan. Coba lagi nanti." }) };
  }
  return { outcome: "error", status: 500, message: tr(lang, { en: "Something went wrong on the server.", id: "Terjadi kesalahan di server." }) };
}
