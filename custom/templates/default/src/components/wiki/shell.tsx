import { profileName } from "@/data/users";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, ChevronRight, ChevronsUpDown, CircleAlert, CircleCheck, Compass, Cookie, Info, LogIn, LogOut, Menu, Search, Settings, Shield, TriangleAlert, User as UserIcon, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePrefs, useT } from "@/lib/prefs";
import { useSite } from "@/data/site";
import { safeLink, translated } from "@/lib/presentation";
import { GoogleAnalytics } from "@/components/wiki/google-analytics";
import { searchWiki } from "@wiki-client/endpoints";
import { pagePath, useSpaces, type Space, type TreeNode } from "@/data/wiki";
import { Brand, LangMenu, PageLink, ScrollRegion, Spinner, ThemeToggle, UserAvatar } from "@/components/common/ui";
import { NamedIcon } from "@/components/common/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/* ---------- Search context ---------- */
type SearchState = { open: boolean; tag: string | null; openSearch: (tag?: string) => void; close: () => void; setTag: (t: string | null) => void };
const SearchCtx = createContext<SearchState | null>(null);
export function useSearchDialog(): SearchState {
  const v = useContext(SearchCtx);
  if (!v) throw new Error("useSearchDialog outside AppFrame");
  return v;
}

export function useGoToPage() {
  const navigate = useNavigate();
  return useCallback(
    (path: string) => {
      if (path === "") return void navigate({ to: "/" });
      if (path.startsWith("navigation/")) return void navigate({ to: "/navigation/$id", params: { id: path.slice(11) } });
      const [space = "", page] = path.split("/");
      if (page) return void navigate({ to: "/$space/$page", params: { space, page } });
      return void navigate({ to: "/$space", params: { space } });
    },
    [navigate],
  );
}

/* ---------- Space mark: uploaded logo, icon, or initials ---------- */
export function SpaceMark({ space, size = 28 }: { space: Space; size?: number }) {
  const box = { width: size, height: size };
  if (space.logo)
    return <img src={space.logo} alt="" style={box} className="shrink-0 rounded-md object-contain" />;
  return (
    <span style={box} aria-hidden className="flex shrink-0 items-center justify-center rounded-md border bg-card text-[0.7rem] font-semibold text-muted-foreground">
      {space.mark === "icon" ? <NamedIcon name={space.icon} className="size-3.5" /> : space.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/* ---------- Left navigation ---------- */
function hasPath(n: TreeNode, path: string | undefined): boolean {
  return path !== undefined && (n.path === path || (n.children ?? []).some((c) => hasPath(c, path)));
}
function TreeItem({ node, active, depth, onNavigate }: { node: TreeNode; active: string | undefined; depth: number; onNavigate?: (() => void) | undefined }) {
  const t = useT();
  const [open, setOpen] = useState(() => node.expanded || hasPath(node, active));
  useEffect(() => {
    if (hasPath(node, active)) setOpen(true);
  }, [active]);
  const isActive = node.path !== undefined && node.path === active;
  const row = cn("flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1.5 text-[0.875rem] leading-snug wrap-anywhere", isActive ? "bg-accent font-semibold text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground");
  const label = (
    <>
      {node.icon ? <NamedIcon name={node.icon} className={cn("mt-0.5 size-3.5 shrink-0", isActive && "text-link")} /> : null}
      <span className="min-w-0">{node.title}</span>
    </>
  );
  return (
    <li>
      <div className="flex items-start gap-0.5">
        {node.path !== undefined ? (
          <PageLink path={node.path} className={row} current={isActive} {...(onNavigate ? { onClick: onNavigate } : {})}>{label}</PageLink>
        ) : (
          <button type="button" className={cn(row, "text-left")} onClick={() => setOpen((o) => !o)} aria-expanded={open}>{label}</button>
        )}
        {node.children ? (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`${open ? t("Plegar") : t("Desplegar")}: ${node.title}`} className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
            <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} aria-hidden />
          </button>
        ) : null}
      </div>
      {node.children && open ? (
        <ul className="mt-0.5 ml-3.5 space-y-0.5 border-l pl-1.5">
          {node.children.map((c) => <TreeItem key={c.title} node={c} active={active} depth={depth + 1} onNavigate={onNavigate} />)}
        </ul>
      ) : null}
    </li>
  );
}

export function SidebarNav({ space, active, onNavigate }: { space: Space; active?: string | undefined; onNavigate?: () => void }) {
  const { t, lang } = usePrefs();
  const { support } = useSite(lang);
  const spaces = useSpaces(lang);
  const { openSearch } = useSearchDialog();
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return (
    <div className="flex min-h-full flex-col gap-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex w-full items-center gap-2.5 rounded-md border bg-card px-2.5 py-2 text-left hover:border-border-strong">
            <span className="sr-only">{t("Cambiar de espacio")}: </span>
            <SpaceMark space={space} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{space.name}</span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-60">
          {spaces.map((s) => (
            <DropdownMenuItem key={s.slug} asChild>
              <PageLink path={s.home} className="flex items-center gap-2.5" {...(onNavigate ? { onClick: onNavigate } : {})}>
                <SpaceMark space={s} size={24} />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {s.slug === space.slug ? <span className="size-1.5 rounded-full bg-primary" aria-label={t("Espacio actual")} /> : null}
              </PageLink>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/spaces" {...(onNavigate ? { onClick: onNavigate } : {})}><Compass aria-hidden />{t("Explorar espacios")}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <button type="button" onClick={() => { onNavigate?.(); openSearch(); }} className="flex w-full items-center gap-2 rounded-md border bg-background px-2.5 py-2 text-sm text-muted-foreground hover:border-border-strong hover:text-foreground">
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 text-left">{t("Buscar…")}</span>
        <kbd className="tx-kbd" aria-hidden>{mac ? "⌘ K" : "Ctrl K"}</kbd>
      </button>

      <nav aria-label={t("Páginas del espacio")} className="space-y-5">
        {space.tree.length === 0 ? (
          <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">{t("Este espacio aún no tiene páginas.")}</p>
        ) : (
          space.tree.map((cat) => (
            <div key={cat.title}>
              {cat.path === undefined && cat.expanded ? <p className="tx-label mb-1.5 px-2">{cat.title}</p> : null}
              <ul className="space-y-0.5">
                {(cat.path !== undefined || !cat.expanded ? [cat] : cat.children ?? []).map((n) => <TreeItem key={n.path ?? n.title} node={n} active={active} depth={0} onNavigate={onNavigate} />)}
              </ul>
            </div>
          ))
        )}
      </nav>

      {support ? <section aria-label={support.title || t("¿Necesitas ayuda?")} className="tx-support-card mt-auto rounded-[9px] border border-[#343443] p-3" style={{
        "--tx-support-background": support.palette.card.background, "--tx-support-background-image": support.palette.card.image, "--tx-support-foreground": support.palette.card.foreground,
        "--tx-support-button": support.palette.button.background, "--tx-support-button-image": support.palette.button.image, "--tx-support-button-text": support.palette.button.foreground,
      } as React.CSSProperties}>
        <div className="flex items-center gap-2 text-xs">
          <span className="size-[7px] shrink-0 rounded-full bg-success" aria-hidden />
          <strong className="font-semibold">{support.title || t("¿Necesitas ayuda?")}</strong>
        </div>
        <p className="mt-[7px] mb-2.5 text-xs leading-relaxed">{support.text || t("Nuestro equipo de soporte está disponible 24/7 para ayudarte con cualquier pregunta.")}</p>
        {support.href ? <a href={support.href} target={support.href.startsWith("mailto:") ? undefined : "_blank"} rel="noopener noreferrer" className="tx-support-action">{support.label || t("Contactar con soporte")}</a> :
          <button type="button" className="tx-support-action" onClick={() => toast.info(t("El contacto de soporte todavía no está configurado."))}>{support.label || t("Contactar con soporte")}</button>}
      </section> : null}
    </div>
  );
}

/* ---------- Account menu ---------- */
export function AccountMenu() {
  const { me, admin, signOut, t, ready } = usePrefs();
  if (!ready) return <span className="tx-skel size-8 rounded-full!" aria-hidden />;
  if (!me)
    return (
      <Button asChild size="sm" className="px-2.5 sm:px-3">
        <Link to="/login" aria-label={t("Iniciar sesión")}><LogIn aria-hidden className="sm:hidden" /><span className="hidden sm:inline">{t("Iniciar sesión")}</span></Link>
      </Button>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`${t("Menú de cuenta")}: ${me.name}`} className="rounded-full"><UserAvatar user={me} size={32} /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="flex items-center gap-2.5 font-normal">
          <UserAvatar user={me} size={36} />
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{me.name}</span><span className="block truncate text-xs text-muted-foreground">@{me.username}</span></span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/settings/$section" params={{ section: "summary" }}><Settings aria-hidden />{t("Ajustes")}</Link></DropdownMenuItem>
        {admin ? (
          <DropdownMenuItem asChild>
            <a href="/admin"><Shield aria-hidden />{t("Administración")}</a>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/profile/$id" params={{ id: profileName(me.username, me.id) }}><UserIcon aria-hidden />{t("Ver perfil")}</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-danger focus:bg-danger-soft focus:text-danger"
          onSelect={() => {
            void signOut().catch(() => toast.error(t("No se pudo completar la solicitud.")));
          }}
        >
          <LogOut aria-hidden />{t("Cerrar sesión")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeaderLinks({ vertical, onNavigate }: { vertical?: boolean; onNavigate?: () => void }) {
  const { t, lang } = usePrefs();
  const { links } = useSite(lang);
  const cls = cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground", vertical && "w-full");
  return <>{links.map(link => {
    const external = !link.href.startsWith("/");
    return <a key={link.href} href={link.href} onClick={onNavigate} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined} className={cls}><NamedIcon name={link.icon} className="size-3.5" />{link.label}{external ? <><ArrowUpRight className="size-3 opacity-60" aria-hidden /><span className="sr-only">({t("se abre en una pestaña nueva")})</span></> : null}</a>;
  })}</>;
}

/* ---------- Cookie notice: part of the frame flow, never over content ---------- */
function CookieNotice() {
  const { ready, t } = usePrefs();
  const { measurementId } = useSite();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const cookies = document.cookie.split("; ");
    setShow(!cookies.includes("teralth_cookie_consent=accepted") ||
      (!!measurementId && !cookies.some(cookie => cookie.startsWith("txwiki_analytics="))));
  }, [measurementId]);
  if (!ready || !show) return null;
  const choose = (analytics: boolean) => {
    const flags = "; Path=/; SameSite=Lax; Max-Age=31536000" + (location.protocol === "https:" ? "; Secure" : "");
    document.cookie = "teralth_cookie_consent=accepted" + flags;
    if (measurementId) document.cookie = "txwiki_analytics=" + (analytics ? "yes" : "no") + flags;
    window.dispatchEvent(new Event("wiki-cookie-consent"));
    setShow(false);
  };
  return (
    <section aria-label={t("Aviso de cookies")} className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card px-4 py-2 text-xs sm:text-[0.8rem]">
      <Cookie className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden />
      <p className="min-w-0 flex-1 basis-56 text-muted-foreground">{t("Usamos cookies técnicas para recordar tu idioma, tema y sesión.")} {measurementId ? t("Si aceptas, también usamos Google Analytics para medir las visitas.") : ""}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => choose(false)}>{t("Solo necesarias")}</Button>
        <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => choose(true)}>{t("Aceptar")}</Button>
      </div>
    </section>
  );
}

/* ---------- Footer ---------- */
const socialIcons: Readonly<Record<string, string>> = {
  Discord: "fa-brands fa-discord",
  GitHub: "fa-brands fa-github",
  YouTube: "fa-brands fa-youtube",
  Facebook: "fa-brands fa-facebook",
  Instagram: "fa-brands fa-instagram",
  X: "fa-brands fa-x-twitter",
  LinkedIn: "fa-brands fa-linkedin",
  Mastodon: "fa-brands fa-mastodon",
  Bluesky: "fa-brands fa-bluesky",
  Reddit: "fa-brands fa-reddit",
  Twitch: "fa-brands fa-twitch",
  Telegram: "fa-brands fa-telegram",
  TikTok: "fa-brands fa-tiktok",
  Threads: "fa-brands fa-threads",
  RSS: "fa-solid fa-rss",
};

export function SiteFooter() {
  const { lang } = usePrefs();
  const site = useSite(lang);
  const links = site.layout.links || [];
  const social = (site.layout.social || []).filter(link => Object.hasOwn(socialIcons, link.network) && safeLink(link.url));
  return (
    <footer className="mt-auto border-t px-5 py-6 text-sm text-muted-foreground sm:px-8">
      <div className="mx-auto max-w-[46rem]">
        <div className={cn("grid items-start gap-4", links.length > 0 && "grid-cols-2")}>
          <div className="min-w-0 space-y-1 break-words">
            <p className="font-medium text-foreground">© {new Date().getFullYear()} {site.name}</p>
            {site.sidebarLabel ? <p>{site.sidebarLabel}</p> : null}
          </div>
          {links.length ? <ul className="flex min-w-0 flex-wrap justify-end gap-x-5 gap-y-1 text-end">
            {links.map((link, index) => <li key={index} className="min-w-0"><a className="tx-footer-link" href={safeLink(link.url)}>{translated(link.titles, lang)}</a></li>)}
          </ul> : null}
        </div>
        {social.length ? <>
          <link rel="stylesheet" href="/vendor/fontawesome/css/all.min.css" precedence="default" />
          <ul className="mt-5 flex flex-wrap justify-center gap-2">
            {social.map(link => <li key={link.network}>
              <Button asChild variant="outline" size="icon" className="size-10">
                <a href={safeLink(link.url)} rel="noopener noreferrer" target="_blank" aria-label={link.network}>
                  <i className={socialIcons[link.network]} aria-hidden="true" />
                </a>
              </Button>
            </li>)}
          </ul>
        </> : null}
      </div>
    </footer>
  );
}

/* ---------- Search dialog ---------- */
function SearchDialog({ space }: { space: string }) {
  const { open, close, tag, setTag } = useSearchDialog();
  const { t, lang } = usePrefs();
  const go = useGoToPage();
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const queued = useRef(false);
  const [failed, setFailed] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [results, setResults] = useState<{ path: string; title: string; summary: string }[]>([]);
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const query = q.trim().slice(0, 200);
    setLoading(true);
    setResults([]);
    setFailed(false);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query, tag: tag || "", lang });
      void searchWiki<{ results: { slug: string; title: string; excerpt: string }[]; tags: string[] }>(params, { space, signal: controller.signal })
        .then(data => {
          if (controller.signal.aborted) return;
          setTags(Array.isArray(data.tags) ? data.tags : []);
          const hits = (query || tag) && Array.isArray(data.results) ? data.results.map(hit => ({ path: pagePath(space, hit.slug), title: hit.title, summary: hit.excerpt })) : [];
          setResults(hits);
          if (queued.current) {
            queued.current = false;
            const first = hits[0];
            pick(first);
          }
          setSel(0);
        }).catch(() => { if (!controller.signal.aborted) { setResults([]); setFailed(true); } })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [q, tag, open, space, lang]);
  useEffect(() => {
    if (!open) { setQ(""); queued.current = false; }
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const pick = (p: { path: string } | undefined) => {
    const term = q.trim().slice(0, 200);
    if (term) void searchWiki(new URLSearchParams({ q: term, tag: tag || "", lang }), {
      space, commitSearch: true,
    }).catch(() => {});
    if (!p) return;
    close();
    go(p.path);
  };
  const idle = !q.trim() && !tag;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="top-[10%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
        <DialogTitle className="sr-only">{t("Buscar en la documentación")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Escribe para buscar. Usa las flechas para moverte y Enter para abrir.")}</DialogDescription>
        <div className="flex items-center gap-2.5 border-b px-4">
          {loading ? <Spinner className="shrink-0 text-muted-foreground" /> : <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="tx-search-results"
            aria-activedescendant={results[sel] ? `tx-hit-${sel}` : undefined}
            aria-label={t("Buscar en la documentación")}
            placeholder={t("Buscar…")}
            className="h-12 min-w-0 flex-1 bg-transparent text-[0.95rem] outline-hidden placeholder:text-muted-foreground"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, Math.max(results.length - 1, 0))); }
              if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              if (e.key === "Enter") { e.preventDefault(); if (loading) queued.current = Boolean(q.trim() || tag); else pick(results[sel]); }
            }}
          />
          <button type="button" onClick={close} aria-label={t("Cerrar búsqueda")} className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-4" aria-hidden /></button>
        </div>
        <div className="tx-scroll-x flex items-center gap-1.5 border-b px-4 py-2" role="group" aria-label={t("Filtrar por etiqueta")}>
          <span className="tx-label shrink-0">{t("Etiqueta")}</span>
          {tags.map((tg) => (
            <button key={tg} type="button" aria-pressed={tag === tg} onClick={() => setTag(tag === tg ? null : tg)} className={cn("shrink-0 rounded-full border px-2 py-0.5 text-xs", tag === tg ? "border-primary bg-tint font-medium text-link" : "text-muted-foreground hover:text-foreground")}>{tg}</button>
          ))}
        </div>
        <div className="tx-scroll max-h-[min(24rem,55dvh)] p-2" data-scrolling="true" aria-live="polite" aria-busy={loading}>
          {failed ? <p role="alert" className="px-3 py-8 text-center text-sm text-danger">{t("No se pudo completar la solicitud.")}</p> : idle ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("Escribe para buscar por título, contenido o etiqueta.")}</p>
          ) : loading && results.length === 0 ? (
            <div className="space-y-2 p-2" role="status" aria-label={t("Buscando…")}>{[0, 1, 2].map((i) => <div key={i} className="space-y-1.5 py-1"><div className="tx-skel h-3.5 w-2/5" /><div className="tx-skel h-3 w-4/5" /></div>)}</div>
          ) : results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("Sin resultados para esta búsqueda.")}</p>
          ) : (
            <ul id="tx-search-results" role="listbox" ref={listRef} aria-label={t("Resultados")}>
              {results.map((p, i) => (
                <li key={p.path} id={`tx-hit-${i}`} role="option" aria-selected={i === sel} onMouseMove={() => setSel(i)} onClick={() => pick(p)} className={cn("cursor-pointer rounded-md px-3 py-2", i === sel && "bg-accent")}>
                  <p className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate text-sm font-medium">{p.title}</span></p>
                  <p className="truncate text-xs text-muted-foreground">{p.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 border-t bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
          <span><kbd className="tx-kbd">↑</kbd> <kbd className="tx-kbd">↓</kbd> {t("moverse")}</span>
          <span><kbd className="tx-kbd">Enter</kbd> {t("abrir")}</span>
          <span><kbd className="tx-kbd">Esc</kbd> {t("cerrar")}</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Frame: header + regions + cookie notice ---------- */
function Announcement({ value }: { value?: ReturnType<typeof useSite>["layout"]["announcement"] }) {
  const t = useT();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem("txwiki-dismissed-announcement"));
  if (!value?.enabled || !value.message) return null;
  const key = JSON.stringify(value);
  if (key === dismissed) return null;
  const url = safeLink(value.url);
  const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert };
  const Icon = icons[value.style as keyof typeof icons] || Info;
  return <div className="tx-announcement" data-style={value.style}>
    <Icon className="tx-announcement-icon" aria-hidden />
    <span className="tx-announcement-copy">{value.message} {url && value.label ? <a href={url}>{value.label}<ArrowUpRight className="ml-1 inline size-3" aria-hidden /></a> : null}</span>
    <button type="button" aria-label={t("Cerrar anuncio")} onClick={() => { localStorage.setItem("txwiki-dismissed-announcement", key); setDismissed(key); }}><X className="size-4" aria-hidden /></button>
  </div>;
}

export function AppFrame({ children, spaceSlug = "main", space: selectedSpace, activePath }: { children: ReactNode; spaceSlug?: string; space?: Space | undefined; activePath?: string | undefined }) {
  const { t, ready, lang } = usePrefs();
  const site = useSite(lang);
  const entries = useSpaces(lang);
  const [open, setOpen] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const space = selectedSpace || entries.find(item => item.slug === spaceSlug) || entries[0];
  const search = useMemo<SearchState>(
    () => ({ open, tag, setTag, close: () => setOpen(false), openSearch: (tg) => { setTag(tg ?? null); setOpen(true); } }),
    [open, tag],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <SearchCtx.Provider value={search}>
      <div data-app-frame className="fixed inset-x-0 top-0 flex h-dvh flex-col overflow-clip">
        <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-md">{t("Saltar al contenido")}</a>
        <Announcement value={site.layout.announcement} />
        {activePath !== undefined && site.measurementId ? <GoogleAnalytics measurementId={site.measurementId} /> : null}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 sm:px-4">
          <Sheet open={sheet} onOpenChange={setSheet}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8 lg:hidden" aria-label={t("Abrir navegación")}><Menu aria-hidden /></Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-[min(20rem,88vw)] flex-col gap-0 bg-rail p-0">
              <SheetTitle className="border-b px-4 py-3.5 text-sm font-semibold">{t("Navegación")}</SheetTitle>
              <SheetDescription className="sr-only">{t("Espacios, páginas y enlaces del sitio")}</SheetDescription>
              <ScrollRegion className="min-h-0 flex-1 p-4">
                {space ? <SidebarNav space={space} active={activePath} onNavigate={() => setSheet(false)} /> : null}
                <nav aria-label={t("Enlaces del sitio")} className="mt-4 flex flex-col border-t pt-3"><HeaderLinks vertical onNavigate={() => setSheet(false)} /></nav>
              </ScrollRegion>
            </SheetContent>
          </Sheet>
          <Brand />
          <nav aria-label={t("Enlaces del sitio")} className="ml-4 hidden min-w-0 items-center gap-0.5 lg:flex"><HeaderLinks /></nav>
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
            {ready ? (<><LangMenu /><ThemeToggle /></>) : (<><span className="tx-skel size-8" aria-hidden /><span className="tx-skel size-8" aria-hidden /></>)}
            <span className="ml-1 flex"><AccountMenu /></span>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">{children}</div>
        <CookieNotice />
        <SearchDialog space={spaceSlug || "main"} />
      </div>
    </SearchCtx.Provider>
  );
}

/** Single scrolling column for settings, profile and other non-wiki pages. */
export function PlainMain({ children, width = "max-w-5xl", scrollRef }: { children: ReactNode; width?: string; scrollRef?: RefObject<HTMLDivElement | null> }) {
  return (
    <ScrollRegion ref={scrollRef} id="contenido" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-hidden">
      <main className={cn("mx-auto w-full px-4 py-6 sm:px-8 sm:py-8", width)}>{children}</main>
      <SiteFooter />
    </ScrollRegion>
  );
}

export function SidebarSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="tx-skel h-11" />
      <div className="tx-skel h-9" />
      {[0, 1].map((g) => (
        <div key={g} className="space-y-2.5 px-2 pt-2">
          <div className="tx-skel h-2.5 w-20" />
          {[70, 55, 80, 62].map((w) => <div key={w} className="tx-skel h-4" style={{ width: `${w}%` }} />)}
        </div>
      ))}
    </div>
  );
}
