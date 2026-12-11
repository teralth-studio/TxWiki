import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { translate, type Lang, LANGS, validLang } from "./i18n";
import { api, getSession } from "./api";
import { configQuery } from "@/data/site";
import { toUser, type User } from "@/data/users";

type Theme = "light" | "dark";
type Prefs = {
  ready: boolean;
  failed: boolean;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  lang: Lang;
  setLang: (lang: Lang) => void;
  me: User | null;
  timeZone: string;
  admin: boolean;
  pendingVerification: { email: string } | null;
  pendingTwoFactor: boolean;
  mustChangePassword: boolean;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

const Ctx = createContext<Prefs | null>(null);
const initialLang = () => {
  const stored = localStorage.getItem("wiki-language") || localStorage.getItem("txwiki.lang");
  return validLang(stored) ? stored : "en";
};
export const sessionQuery = { queryKey: ["account-session"], queryFn: getSession, staleTime: 60_000 };

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => document.documentElement.classList.contains("dark") ? "dark" : "light");
  const [lang, setLangState] = useState<Lang>(initialLang);
  const query = useQuery(sessionQuery);
  const { data: config } = useQuery(configQuery);
  const customLanguage = useQuery({
    queryKey: ["language", lang],
    queryFn: async ({ signal }) => {
      const response = await fetch("/languages/language_" + encodeURIComponent(lang) + ".json", {
        signal, credentials: "same-origin", redirect: "error", headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Could not load the language file.");
      const dictionary: unknown = await response.json();
      if (!dictionary || typeof dictionary !== "object" || Array.isArray(dictionary)) return {};
      return dictionary as Record<string, unknown>;
    },
    enabled: validLang(lang) && !LANGS.some(language => language.code === lang),
    staleTime: 60_000,
    retry: false,
  });
  const client = useQueryClient();
  const setTheme = useCallback((next: Theme) => {
    localStorage.setItem("wiki-theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
    setThemeState(next);
  }, []);
  const setLang = useCallback((next: Lang) => {
    localStorage.setItem("wiki-language", next);
    setLangState(next);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const user = query.data?.user;
  const perms = user?.["permissions"];
  const personalZone = user?.["timeZone"];
  const siteZone = config?.site?.["timeZone"];
  const timeZone = typeof personalZone === "string" && personalZone
    ? personalZone : typeof siteZone === "string" && siteZone ? siteZone : "UTC";
  const refreshSession = async () => { await client.fetchQuery({ ...sessionQuery, staleTime: 0 }); };
  return (
    <Ctx.Provider value={{
      ready: !query.isPending, failed: query.isError, theme, setTheme, lang, setLang,
      me: user ? toUser(user) : null, timeZone,
      admin: user?.["isPrimaryAdmin"] === true || user?.["role"] === "administrator" || (Array.isArray(perms) && perms.includes("admin.view")),
      pendingVerification: query.data?.pendingVerification || null, pendingTwoFactor: Boolean(query.data?.pendingTwoFactor),
      mustChangePassword: user?.["mustChangePassword"] === true, refreshSession,
      signOut: async () => {
        await api("/api/auth/logout", { method: "POST" });
        window.location.assign("/");
      },
      t: (key, vars) => translate(lang, key, vars, customLanguage.data),
    }}>{children}</Ctx.Provider>
  );
}
export function usePrefs() {
  const prefs = useContext(Ctx);
  if (!prefs) throw new Error("Preferences unavailable");
  return prefs;
}
export function useT() { return usePrefs().t; }
export function useViewState() {
  const { ready, failed } = usePrefs();
  return !ready ? "loading" : failed ? "error" : "default";
}
export function formatDate(iso: string, lang: Lang, withTime = false, timeZone = "UTC") {
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(iso) ? iso.replace(" ", "T") + "Z" : iso;
  const date = new Date(normalized);
  if (!Number.isFinite(date.getTime())) return "";
  const options: Intl.DateTimeFormatOptions = withTime ? { dateStyle: "medium", timeStyle: "short", timeZone } : { dateStyle: "long", timeZone };
  try { return new Intl.DateTimeFormat(lang, options).format(date); }
  catch { return new Intl.DateTimeFormat("en", options).format(date); }
}
