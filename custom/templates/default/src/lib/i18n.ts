import { EN, DE, FR, PT } from "./i18n-dict";

export type Lang = "es" | "en" | "de" | "fr" | "pt-BR";
export const LANGS: { code: Lang; name: string }[] = [
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "de", name: "Deutsch" },
  { code: "fr", name: "Français" },
  { code: "pt-BR", name: "Português (Brasil)" },
];

const DICTS: Record<Lang, Record<string, string>> = { es: {}, en: EN, de: DE, fr: FR, "pt-BR": PT };

/** Keys are the Spanish source strings. Missing keys fall back to English, then Spanish. */
export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let out = lang === "es" ? key : (DICTS[lang][key] ?? EN[key] ?? key);
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
  return out;
}
