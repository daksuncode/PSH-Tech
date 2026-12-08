// UI language: English by default, Indonesian on request. Strings are picked
// once at module load, so switching saves the choice and reloads the page.

export type Lang = "en" | "id";

const stored = typeof localStorage !== "undefined" ? localStorage.getItem("lang") : null;
export const lang: Lang = stored === "id" ? "id" : "en";

/** For toLocaleString / Intl number and date formatting. */
export const locale = lang === "id" ? "id-ID" : "en-US";

if (typeof document !== "undefined") document.documentElement.lang = lang;

// ponytail: reload on switch loses the map selection and calculator inputs; move to a React context if users switch often.
export function setLang(next: Lang) {
  localStorage.setItem("lang", next);
  location.reload();
}

/** This language's strings; `id` must have the same shape as `en`. */
export function pick<T>(s: { en: T; id: NoInfer<T> }): T {
  return s[lang];
}
