import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Globe,
  Sun,
  Moon,
  ChevronDown,
  UserRound,
  Settings,
  Menu,
  Search,
  LogOut,
  ArrowUpRight,
  Check,
  Cookie,
  X,
} from "lucide-react";
import {
  api,
  ClientContext,
  DialogHost,
  localeName,
  safeHref,
  localized,
  Data,
} from "./client";
import { Avatar, Button, Loading, Empty, ContentIcon } from "./production-components";
const dictionaries = new Map<string, Promise<Data>>();
function loadDictionary(code: string) {
  if (!dictionaries.has(code)) dictionaries.set(code, fetch('/languages/language_' + encodeURIComponent(code) + '.json')
    .then(response => response.ok ? response.json() : {}).catch(() => { dictionaries.delete(code); return {}; }));
  return dictionaries.get(code)!;
}
const Wiki = lazy(() => import("../public/ProductionWiki"));
const Profile = lazy(() => import("../public_profile/ProductionProfile"));
const SettingsPage = lazy(
  () => import("../profile_settings/ProductionSettings"),
);
function App() {
  const [config, setConfig] = useState<Data | null>(null),
    [user, setUser] = useState<Data | null>(null),
    [error, setError] = useState("");
  const [lang, setLang] = useState(
      localStorage.getItem("wiki-language") || "en",
    ),
    [dictionary, setDictionary] = useState<Data>({}),
    [dictionaryLanguage, setDictionaryLanguage] = useState(""),
    [keys, setKeys] = useState<Data>({});
  const [theme, setTheme] = useState(
      localStorage.getItem("wiki-theme") === "light" ? "light" : "dark",
    ),
    [popover, setPopover] = useState(""),
    [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState<{
      message: string;
      error: boolean;
    } | null>(null),
    [dialogOptions, setDialogOptions] = useState<any>(null);
  const dialogResolve = useRef<(value: any) => void>(() => {}),
    menuRef = useRef<HTMLElement>(null);
  const [cookies, setCookies] = useState(
    !document.cookie
      .split(";")
      .some((value) => value.trim().startsWith("teralth_cookie_consent=")),
  );
  const parts = location.pathname.split("/").filter(Boolean),
    surface =
      parts[0] === "profile" && /^[1-9]\d{0,14}$/.test(parts[1] || "")
        ? "profile"
        : parts[0] === "settings"
          ? "settings"
          : "wiki";
  useEffect(() => {
    let live = true;
    (async () => {
      const me = await api("/api/auth/me");
      if (me.pendingTwoFactor) {
        location.replace("/two-factor");
        return;
      }
      if (me.pendingVerification) {
        location.replace("/login");
        return;
      }
      if (me.user?.mustChangePassword) {
        location.replace("/change-password");
        return;
      }
      if (surface === "settings" && !me.user) {
        location.replace(
          "/login?next=" +
            encodeURIComponent(location.pathname + location.search),
        );
        return;
      }
      const configuration = await api("/api/config");
      if (!live) return;
      setUser(me.user || null);
      setConfig(configuration);
      const available = configuration.languages || ["en"];
      if (!available.includes(lang))
        setLang(available.includes("en") ? "en" : available[0]);
    })().catch((e) => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    (async () => {
      const [english, translation] = await Promise.all([
        loadDictionary("en"),
        lang === "en" ? Promise.resolve({}) : loadDictionary(lang),
      ]);
      if (live) {
        setDictionary({ ...english, ...translation });
        setDictionaryLanguage(lang);
        setKeys(
          Object.fromEntries(
            Object.entries(english)
              .filter(([, value]) => typeof value === "string")
              .map(([key, value]) => [value, key]),
          ),
        );
      }
    })();
    return () => {
      live = false;
    };
  }, [lang]);
  useEffect(() => {
    document.body.dataset.txFrontend = surface;
    document.body.classList.toggle("light", theme === "light");
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.classList.toggle("theme-light", theme === "light");
    localStorage.setItem("wiki-theme", theme);
  }, [theme, surface]);
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem("wiki-language", lang);
  }, [lang]);
  useEffect(() => {
    const theme = config?.theme;
    const keys: string[] = [];
    for (const [key, value] of Object.entries(theme?.values || {})) {
      if (!/^[a-z][a-z0-9-]{0,47}$/.test(key)) continue;
      const type = theme.settingTypes?.[key];
      let safe = '';
      if (type === 'color' && typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) safe = value;
      else if (type === 'number' && typeof value === 'number' && Number.isFinite(value)) safe = String(value);
      else if (type === 'boolean' && typeof value === 'boolean') safe = value ? '1' : '0';
      else if (typeof value === 'string' && value.length <= 500) safe = JSON.stringify(value);
      if (safe) { const name = '--theme-setting-' + key; document.body.style.setProperty(name,safe); keys.push(name); }
    }
    let link: HTMLLinkElement | null = null;
    if (/^\/theme-assets\/(?!default\/)[a-z0-9][a-z0-9_-]{0,47}\/theme\.css$/.test(theme?.stylesheet || '')) {
      link = document.createElement('link'); link.rel = 'stylesheet'; link.id = 'active-public-theme';
      link.href = theme.stylesheet + '?v=' + encodeURIComponent(String(theme.version || '1'));
      document.body.classList.add('theme-mode'); document.head.append(link);
    }
    return () => { link?.remove(); document.body.classList.remove('theme-mode'); keys.forEach(key=>document.body.style.removeProperty(key)); };
  }, [config?.theme]);
  useEffect(() => {
    const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
    const scroll = (event: Event) => {
      const panel = event.target;
      if (!(panel instanceof HTMLElement) || !panel.classList.contains('scroll-panel')) return;
      clearTimeout(timers.get(panel));
      panel.classList.add('is-scrolling');
      timers.set(panel, setTimeout(() => { panel.classList.remove('is-scrolling'); timers.delete(panel); }, 900));
    };
    document.addEventListener('scroll', scroll, true);
    return () => { document.removeEventListener('scroll', scroll, true); timers.forEach(clearTimeout); };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 2000);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    const close = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) setPopover("");
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPopover("");
        setMenuOpen(false);
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k" &&
        surface === "wiki"
      ) {
        event.preventDefault();
        document.dispatchEvent(new Event("txwiki-search"));
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", keyboard);
    };
  }, [surface]);
  const t = (english: string, spanish?: string) =>
    String(
      dictionary[english] ||
        dictionary[keys[english]] ||
        (spanish && dictionary[spanish]) ||
        english,
    );
  const notify = (message: string, error = false) =>
    setNotice({ message: t(message), error });
  const dialog = (options: any) =>
    new Promise((resolve) => {
      dialogResolve.current = resolve;
      setDialogOptions({...options, previousFocus: document.activeElement});
    });
  const settle = (value: any) => {
    setDialogOptions(null);
    dialogResolve.current(value);
  };
  if (error)
    return (
      <div className="app">
        <main className="profile-panel scroll-panel">
          <Empty title={t("Could not load the site")} description={t(error)} />
          <Button onClick={() => location.reload()}>{t("Try again")}</Button>
        </main>
      </div>
    );
  if (!config)
    return (
      <div className="app">
        <div className="topbar" />
        <main className="reading-panel">
          <Loading />
        </main>
      </div>
    );
  const accept = (value: string) => {
    document.cookie = `teralth_cookie_consent=${value};path=/;max-age=31536000;SameSite=Lax${location.protocol === "https:" ? ";Secure" : ""}`;
    setCookies(false);
  };
  const browsingSpaces = surface === 'wiki' && new URLSearchParams(location.search).get('browse') === 'spaces';
  const site = config.site || {},
    section = parts[1] || "summary";
  return (
    <ClientContext.Provider
      value={{
        config,
        user,
        setUser,
        lang,
        translations: dictionary,
        languageReady: dictionaryLanguage === lang,
        setLang,
        t,
        notify,
        dialog,
        menuOpen,
        setMenuOpen,
      }}
    >
      <div className="app" id="lovable-app">
        <a className="skip-link" href="#main-content">
          {t("Skip to content")}
        </a>
        <header className="topbar" ref={menuRef}>
          <a className="brand" href="/" aria-label={site.name || "TxWiki"}>
            <span className="brand-mark">
              {site.logo && safeHref(site.logo) ? (
                <img src={safeHref(site.logo)} alt="" />
              ) : (
                <BookOpen strokeWidth={2} />
              )}
            </span>
            <span>
              {site.name || "TxWiki"}
              <span className="text-muted-foreground">.</span>
            </span>
          </a>
          <nav className="top-links" id="headerLinks" aria-label={t("Main navigation")}>
            <button
              className={surface === "wiki" && !browsingSpaces ? "active" : ""}
              onClick={() => location.assign("/")}
            >
              {t("Documentation")}
            </button>
            <button className={browsingSpaces ? 'active' : ''} onClick={() => location.assign("/?browse=spaces")}>
              {t("Spaces")}
            </button>
            {(config.headerLinks || site.headerLinks || []).map(
              (link: any, index: number) =>
                safeHref(link.url || link.href) && (
                  <a
                    key={index}
                    href={safeHref(link.url || link.href)}
                    rel="noopener noreferrer"
                  >
                    {link.icon && <ContentIcon value={link.icon} fallback={null} />}
                    {localized(link.titles || link.title || link.label, lang, link.url)}
                  </a>
                ),
            )}
          </nav>
          <div className="header-actions">
            {surface !== "profile" && (
              <Button
                variant="ghost"
                size="icon"
                className="mobile-menu-button"
                aria-label={t("Open navigation")}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <Menu size={17} />
              </Button>
            )}
            {surface === "wiki" && (
              <Button
                variant="ghost"
                size="icon"
                className="mobile-search-button"
                aria-label={t("Search documentation")}
                onClick={() =>
                  document.dispatchEvent(new Event("txwiki-search"))
                }
              >
                <Search size={17} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              id="languageButton"
              className="language-trigger"
              aria-label={t("Select language")}
              aria-expanded={popover === "language"}
              onClick={() =>
                setPopover(popover === "language" ? "" : "language")
              }
            >
              <Globe size={17} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              id="themeToggle"
              aria-label={t(
                theme === "light"
                  ? "Switch to dark theme"
                  : "Switch to light theme",
              )}
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
            </Button>
            <span className="header-divider" />
            {user ? (
              <Button
                variant="ghost"
                className="account-button"
                id="accountLink"
                aria-label={`${user.username.slice(0, 2).toUpperCase()} ${user.username} ${t("account menu")}`}
                aria-expanded={popover === "account"}
                onClick={() =>
                  setPopover(popover === "account" ? "" : "account")
                }
              >
                <span aria-hidden="true"><Avatar name={user.username} src={user.avatar} /></span>
                {" "}
                <span className="account-name">{user.username}</span>
                <ChevronDown size={12} />
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="signin-button"
                id="accountLink"
                onClick={() => location.assign('/login?next=' + encodeURIComponent(location.pathname + location.search))}
              >
                {t("Sign in")}
              </Button>
            )}
          </div>
          {popover === "account" && user && (
            <div className="popover" id="userMenu">
              <div className="popover-heading">
                {user.username}
                <small>{user.email || ""}</small>
              </div>
              <div className="border-t border-border my-1" />
              <a href={`/profile/${user.id}`}>
                <UserRound />
                {t("Public profile")}
                <ArrowUpRight className="ml-auto" />
              </a>
              <a href="/settings/settings">
                <Settings />
                {t("Profile settings")}
              </a>
              {(user.isPrimaryAdmin ||
                user.role === "administrator" ||
                user.permissions?.includes("admin.view")) && (
                <a href="/admin">
                  <Settings />
                  {t("Administration")}
                </a>
              )}
              <button
                className="account-signout"
                onClick={async () => {
                  try {
                    await sendLogout();
                    location.assign("/");
                  } catch (e: any) {
                    notify(e.message, true);
                  }
                }}
              >
                <LogOut />
                {t("Sign out")}
              </button>
            </div>
          )}
          {popover === "language" && (
            <div className="popover" id="languageMenu" role="menu">
              {(config.languages || ["en"]).map((code: string) => (
                <button
                  key={code}
                  data-lang={code}
                  role="menuitemradio"
                  aria-checked={lang === code}
                  onClick={() => {
                    setLang(code);
                    setPopover("");
                  }}
                >
                  {localeName(code, lang, config.languageCatalog)}
                  {lang === code && <Check className="ml-auto" />}
                </button>
              ))}
            </div>
          )}
        </header>
        <Suspense
          fallback={
            <main className="reading-panel">
              <Loading />
            </main>
          }
        >
          {surface === "profile" ? (
            <Profile
              id={parts[1]}
              section={parts[2] || "profile"}
              invalid={parts.length > 3}
            />
          ) : surface === "settings" ? (
            <SettingsPage section={section} invalid={parts.length > 2} />
          ) : (
            <Wiki />
          )}
        </Suspense>
        {cookies && (
          <aside className="cookie-notice" aria-label={t("Cookies")}>
            <Cookie size={19} />
            <div>
              <strong>{t("Cookie preferences")}</strong>
              <p>{t("We use cookies to keep your session and preferences.")}</p>
            </div>
            <Button
              size="sm"
              id="acceptCookies"
              onClick={() => accept("accepted")}
            >
              {t("Accept")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              id="rejectCookies"
              onClick={() => accept("rejected")}
            >
              {t("Reject")}
            </Button>
          </aside>
        )}
        {notice && (
          <div
            className={`production-toast callout ${notice.error ? "error" : "success"}`}
            role={notice.error ? "alert" : "status"}
          >
            {notice.message}
          </div>
        )}
        <DialogHost options={dialogOptions} settle={settle} />
      </div>
    </ClientContext.Provider>
  );
}
async function sendLogout() {
  return api("/api/auth/logout", { method: "POST", body: "{}" });
}
document.body.dataset.txFrontend = "wiki";
createRoot(document.getElementById("app")!).render(<App />);
