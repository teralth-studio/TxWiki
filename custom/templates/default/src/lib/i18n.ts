import { EN, DE, FR, PT } from "./i18n-dict";

export type Lang = string;
export type Language = { code: Lang; name: string };
export const LANGS: Language[] = [
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "de", name: "Deutsch" },
  { code: "fr", name: "Français" },
  { code: "pt-BR", name: "Português (Brasil)" },
];

const DICTS = new Map<Lang, Record<string, string>>(Object.entries({ en: EN, de: DE, fr: FR, "pt-BR": PT }));

export function enabledLanguages(codes?: string[], catalog?: Language[]): Language[] {
  const configured = [...new Set(codes ?? [])].filter(code => code.length <= 64 && /^[a-z]{2,8}(?:-[a-z0-9]{2,8})*$/i.test(code));
  if (!configured.length) return LANGS;
  return configured.map(code => ({ code, name: catalog?.find(item => item.code === code)?.name || LANGS.find(item => item.code === code)?.name || code }));
}

/** Keys are the Spanish source strings. Missing keys fall back to English, then Spanish. */
export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let out = lang === "es" ? key : (DICTS.get(lang)?.[key] ?? EN[key] ?? key);
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
  return out;
}
