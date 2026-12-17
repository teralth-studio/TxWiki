import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { clearDrafts } from "./page-drafts";
import { EN } from "./i18n-dict";
import { enabledLanguages, translate, type Lang, type Language } from "./i18n";
import type { User } from "@/data/users";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { readConfig, readLanguage, signOut } from "@wiki-client/endpoints";
import { canEnterAdmin, sessionQuery, sessionUser } from "./session";

export type Theme = "light" | "dark";
export type Session = "visitor" | "user" | "admin";

type Prefs = {
  /** false during server render and first paint: surfaces show their skeleton. */
  ready: boolean;
  theme: Theme;
  setTheme: (t: Theme) => void;
  lang: Lang;
  languages: Language[];
  timeZone: string;
  setLang: (l: Lang) => void;
  session: Session;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
  sessionError: boolean;
  /** Signed-in demo user, or null for visitors. */
  me: User | null;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

const Ctx = createContext<Prefs | null>(null);
const K = { theme: "txwiki.theme", lang: "txwiki.lang", session: "txwiki.session" } as const;

/** Runs before first paint so the stored theme never flashes. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${K.theme}");if(!t){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}if(t==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [theme, setThemeState] = useState<Theme>("light");
  const [preferredLang, setLangState] = useState<Lang | null>(null);
  const [browserLang, setBrowserLang] = useState("");
  const client = useQueryClient();
  const current = useQuery(sessionQuery);
  const user = current.data?.user;
  const config=useQuery({
    queryKey:["wiki-config"],queryFn:({signal})=>readConfig<{site?:{timeZone?:string}; languages?:string[]; languageCatalog?:Language[]}>({signal}),staleTime:60000,retry:false,
  });
  const languages = useMemo(() => enabledLanguages(config.data?.languages, config.data?.languageCatalog), [config.data]);
  const accountLang = typeof user?.["preferredLanguage"] === "string" ? user["preferredLanguage"] : "";
  const lang = languages.find(item => item.code === preferredLang)?.code
    ?? languages.find(item => item.code === accountLang)?.code
    ?? languages.find(item => item.code === browserLang)?.code
    ?? languages.find(item => item.code === browserLang.split("-")[0])?.code
    ?? languages[0]?.code ?? "es";
  const locale = useQuery({queryKey:["ui-translations",lang],queryFn:({signal})=>readLanguage(lang,signal),staleTime:60000,retry:false});
  const zone=typeof user?.["timeZone"]==="string"?user["timeZone"]:config.data?.site?.timeZone;
  const timeZone=zone||"UTC";
  const session: Session = user ? canEnterAdmin(user) ? "admin" : "user" : "visitor";

  useEffect(() => {
    const th = localStorage.getItem(K.theme);
    setThemeState(
      th === "dark" || th === "light"
        ? th
        : document.documentElement.classList.contains("dark")
          ? "dark"
          : "light",
    );
    const l = localStorage.getItem(K.lang);
    if (l) setLangState(l);
    setBrowserLang(navigator.language);
    setReady(true);
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    localStorage.setItem(K.theme, t);
    document.documentElement.classList.toggle("dark", t === "dark");
  }, []);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem(K.lang, l);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<Prefs>(() => {
    return {
      ready: ready && !current.isPending && !config.isPending,
      theme,
      setTheme,
      lang,
      languages,
      timeZone,
      setLang,
      session,
      me: user ? sessionUser(user) : null,
      sessionError: current.isError,
      refreshSession: async () => { await client.fetchQuery({ ...sessionQuery, staleTime: 0 }); },
      signOut: async () => {
        await signOut();
        clearDrafts();
        client.clear();
        window.location.assign("/");
      },
      t: (key, vars) => {
        const custom=locale.data?.[key]??locale.data?.[EN[key]||""];
        if(typeof custom!=="string"||!custom)return translate(lang,key,vars);
        return Object.entries(vars||{}).reduce((text,[name,value])=>text.replaceAll("{"+name+"}",String(value)),custom);
      },
    };
  }, [ready, theme, lang, languages, timeZone, session, setTheme, setLang, user, current.isPending, current.isError, config.isPending, client, locale.data]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOptionalPrefs() {return useContext(Ctx);}

export function usePrefs(): Prefs {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePrefs must be used inside PrefsProvider");
  return v;
}

const TranslationContext = createContext<Prefs["t"] | null>(null);
export const EditorialTranslations = TranslationContext.Provider;

export function useT() {
  const global = useContext(Ctx);
  const editorial = useContext(TranslationContext);
  if (editorial) return editorial;
  if (!global) throw new Error("Preferences unavailable");
  return global.t;
}

/** Demo view state from ?state=…; "loading" until preferences are ready. */
export function useViewState(): string {
  const { ready } = usePrefs();
  if (!ready) return "loading";
  return "default";
}

export function formatDate(iso: string, lang: Lang, withTime = false, timeZone = "UTC"): string {
  const utcTimestamp = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(iso)
    ? `${iso.replace(" ", "T")}Z` : iso;
  const date=new Date(utcTimestamp);
  if(!Number.isFinite(date.getTime()))return "—";
  const opts: Intl.DateTimeFormatOptions = withTime
    ? { dateStyle: "medium", timeStyle: "short" }
    : { dateStyle: "long" };
  try {return new Intl.DateTimeFormat(lang,{...opts,timeZone}).format(date);}
  catch {return new Intl.DateTimeFormat(lang,{...opts,timeZone:"UTC"}).format(date);}
}
