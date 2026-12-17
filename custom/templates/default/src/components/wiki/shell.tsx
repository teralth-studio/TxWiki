import { chooseCookies } from "./page-metrics";
import { SupportCard } from "./support-card";
import { socialIcon } from "./social-icons";
import { searchWiki } from "@wiki-client/endpoints";
import { wikiPath } from "@/data/live-wiki";
import { localize, siteHref, useLiveSpaces, wikiConfigQuery } from "@/data/live-wiki";
import { useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowUpRight, ChevronRight, CircleCheck, Info, TriangleAlert, ChevronsUpDown, Compass, Cookie, LogIn, LogOut, Menu, Search, Settings, Shield, User as UserIcon, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePrefs, useT } from "@/lib/prefs";
import { SITE } from "@/data/site";
import { type Space, type TreeNode } from "@/data/wiki";
import { Brand, LangMenu, PageLink, ScrollRegion, Spinner, ThemeToggle, UserAvatar } from "@/components/common/ui";
import { NamedIcon } from "@/components/common/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/* ---------- Search context ---------- */
type SearchState = { open: boolean; tag: string | null; openSearch: (tag?: string) => void; close: () => void; setTag: (t: string | null) => void };
const SearchCtx = createContext<SearchState | null>(null);
export function useOptionalSearchDialog() { return useContext(SearchCtx); }
export function useSearchDialog(): SearchState {
  const v = useOptionalSearchDialog();
  if (!v) throw new Error("useSearchDialog outside AppFrame");
  return v;
}

export function useGoToPage() {
  const navigate = useNavigate();
  return useCallback(
    (path: string) => {
      if (path === "") return void navigate({ to: "/" });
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
  if (space.mark==="logo" && space.logo && /^\/media\/[a-z0-9_-]+\.(png|jpg|webp|gif)$/i.test(space.logo))
    return <img src={space.logo} style={box} className="shrink-0 rounded-md object-contain" alt=""/>;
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
  const containsActive = hasPath(node, active);
  const [open, setOpen] = useState(() => containsActive || Boolean(node.expanded));
  useEffect(() => {
    if (containsActive) setOpen(true);
  }, [containsActive, active]);
  const isActive = node.path !== undefined && node.path === active;
  const row = cn("flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1.5 text-[0.875rem] leading-snug break-words", isActive ? "bg-accent font-semibold text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground");
  const label = (
    <>
      {node.logo&&/^\/media\/[a-z0-9_-]+\.(png|jpg|webp|gif)$/i.test(node.logo)?<img src={node.logo} alt="" className="mt-0.5 size-3.5 shrink-0 object-contain"/>:node.icon ? <NamedIcon name={node.icon} className={cn("mt-0.5 size-3.5 shrink-0", isActive && "text-link")} /> : null}
      <span className="min-w-0 [overflow-wrap:anywhere]">{node.title}</span>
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
  const { t, lang, theme } = usePrefs();
  const { openSearch } = useSearchDialog();
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  const { data: config } = useQuery(wikiConfigQuery);
  const support = config?.site?.support;
  const destination = config?.site?.supportUrl;
  const supportUrl = siteHref(destination?.includes("@") && !destination.includes(":") ? "mailto:" + destination : destination, true);
  const copy = support?.translations?.[lang] || support?.translations?.["en"] || Object.values(support?.translations || {})[0];
  const fields = copy || supportUrl ? {
    title: copy?.title || t(SITE.support.title),
    description: copy?.description || t(SITE.support.text),
    button: copy?.button || t(SITE.support.cta),
  } : null;
  const spaces = useLiveSpaces();
  return (
    <div className="flex min-h-full flex-col gap-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`${t("Cambiar de espacio")}: ${space.name}`} className="flex w-full items-center gap-2.5 rounded-md border bg-card px-2.5 py-2 text-left hover:border-border-strong">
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
          space.tree.map((cat) => cat.path !== undefined || cat.expanded !== undefined ? (
            <ul key={cat.path ?? cat.title}><TreeItem node={cat} active={active} depth={0} onNavigate={onNavigate} /></ul>
          ) : (
            <div key={cat.title}>
              <p className="tx-label mb-1.5 px-2">{t(cat.title)}</p>
              <ul className="space-y-0.5">
                {(cat.children ?? []).map((n) => <TreeItem key={n.title} node={n} active={active} depth={0} onNavigate={onNavigate} />)}
              </ul>
            </div>
          ))
        )}
      </nav>

      {fields && support?.enabled !== false && <SupportCard {...fields} support={support} theme={theme} url={supportUrl} className="mt-auto"/>}
    </div>
  );
}

/* ---------- Account menu ---------- */
export function AccountMenu() {
  const { me, session, signOut, t, ready } = usePrefs();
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
        {session === "admin" ? (
          <DropdownMenuItem asChild>
            <Link to="/admin"><Shield aria-hidden />{t("Administración")}</Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/profile/$id" params={{ id: me.id }}><UserIcon aria-hidden />{t("Ver perfil")}</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-danger focus:bg-danger-soft focus:text-danger"
          onSelect={() => {
            void signOut().catch(error => toast.error(error.message));
          }}
        >
          <LogOut aria-hidden />{t("Cerrar sesión")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeaderLinks({ vertical, onNavigate }: { vertical?: boolean; onNavigate?: () => void }) {
  const { lang, t } = usePrefs();
  const { data } = useQuery(wikiConfigQuery);
  const cls = cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground", vertical && "w-full");
  return <>{data?.headerLinks?.map(link => {
    const destination = siteHref(link.url) || (link.id ? "/navigation/" + encodeURIComponent(link.id) : "");
    if (!destination) return null;
    const outside = !destination.startsWith("/");
    return <a key={link.id || destination} href={destination} onClick={onNavigate} className={cls}
      {...(outside ? { target: "_blank", rel: "noreferrer" } : {})}>
      <NamedIcon name={link.icon || "file"} className="size-3.5" />
      {localize(link.titles, lang)}
      {outside ? <><ArrowUpRight className="size-3 opacity-60" aria-hidden /><span className="sr-only">{t("se abre en una pestaña nueva")}</span></> : null}
    </a>;
  })}</>;
}

/* ---------- Cookie notice: part of the frame flow, never over content ---------- */
function CookieNotice() {
  const { ready, t } = usePrefs();
  const [show, setShow] = useState(false);
  useEffect(() => setShow(localStorage.getItem("txwiki.cookies") === null), []);
  if (!ready || !show) return null;
  const choose = (v: string) => {
    chooseCookies(v);
    setShow(false);
  };
  return (
    <section aria-label={t("Aviso de cookies")} className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card px-4 py-2 text-xs sm:text-[0.8rem]">
      <Cookie className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden />
      <p className="min-w-0 flex-1 basis-56 text-muted-foreground">{t("Usamos cookies técnicas para recordar tu idioma, tema y sesión.")} <PageLink path="acerca" className="underline underline-offset-2">{t("Más información")}</PageLink></p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => choose("necessary")}>{t("Solo necesarias")}</Button>
        <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => choose("all")}>{t("Aceptar")}</Button>
      </div>
    </section>
  );
}

/* ---------- Footer ---------- */
export function SiteFooter() {
  const { t, lang } = usePrefs();
  const { data } = useQuery(wikiConfigQuery);
  const site = data?.site;
  return <footer className="mt-auto border-t px-5 py-6 text-sm text-muted-foreground sm:px-8">
    <div className="mx-auto flex max-w-[46rem] flex-wrap items-start justify-between gap-x-8 gap-y-3">
      <div className="min-w-0"><p className="font-medium text-foreground">© {new Date().getFullYear()} {site?.name || "TxWiki"}</p><p>{site?.sidebarLabel}</p></div>
      <nav aria-label={t("Enlaces del pie")} className="flex flex-wrap gap-x-4 gap-y-1">
        {site?.layout?.links?.map(link => {
          const href=siteHref(link.url);
          return href ? <a key={href} href={href} className="hover:text-foreground hover:underline">{localize(link.titles,lang)}</a> : null;
        })}
      </nav>
    </div>
    {site?.layout?.social?.length ? <nav aria-label={t("Redes sociales")} className="mx-auto mt-4 flex max-w-[46rem] flex-wrap justify-center gap-2">
      {site.layout.social.map(link=>{
        const href=siteHref(link.url);
        const icon=socialIcon(link.network);
        return href&&icon?<a key={link.network} className="grid size-9 place-items-center rounded-md border hover:text-foreground" href={href} target="_blank" rel="noreferrer" aria-label={link.network}>
          <span aria-hidden className="size-4 bg-current" style={{mask:`url("${icon}") center / contain no-repeat`}}/>
        </a>:null;
      })}
    </nav>:null}
  </footer>;
}

/* ---------- Search dialog ---------- */
function SearchDialog({ space }: { space: string }) {
  const { open, close, tag, setTag } = useSearchDialog();
  const { lang, t } = usePrefs();
  const [tags, setTags] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const go = useGoToPage();
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<{ path: string; title: string; summary: string }[]>([]);
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const queuedEnter = useRef("");
  const queryKey = JSON.stringify([space, lang, tag, q]);
  const [resolvedKey, setResolvedKey] = useState("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: q.trim().slice(0, 200), tag: tag || "", lang });
    setLoading(true);
    setFailed(false);
    setResults([]);
    const timer = window.setTimeout(() => {
      void searchWiki<{ results: { slug: string; title: string; excerpt: string }[]; tags: string[] }>(
        params, { space, signal: controller.signal },
      ).then(data => {
        if (controller.signal.aborted) return;
        setTags(data.tags || []);
        setResults(q.trim() || tag ? (data.results || []).map(hit => ({
          path: wikiPath(space, hit.slug), title: hit.title, summary: hit.excerpt,
        })) : []);
        setSel(0);
        setResolvedKey(queryKey);
      }).catch(() => {
        if (!controller.signal.aborted) {
          if (queuedEnter.current === queryKey) queuedEnter.current = "";
          setFailed(true);
        }
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [q, tag, open, space, lang, queryKey]);
  useEffect(() => {
    if (!open) {
      setQ("");
      setResolvedKey("");
      queuedEnter.current = "";
    }
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const pick = useCallback((p: { path: string } | undefined) => {
    if (!p) return;
    queuedEnter.current = "";
    close();
    go(p.path);
    if (q.trim() || tag) void searchWiki(new URLSearchParams({ q: q.trim().slice(0, 200), tag: tag || "", lang }), { space, commitSearch: true }).catch(() => {});
  }, [close, go, q, tag, lang, space]);
  useEffect(() => {
    if (open && !loading && resolvedKey === queryKey && queuedEnter.current === queryKey) {
      queuedEnter.current = "";
      pick(results[0]);
    }
  }, [loading, open, pick, queryKey, resolvedKey, results]);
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
            onChange={(e) => { queuedEnter.current = ""; setQ(e.target.value); }}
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
              if (e.key === "Enter") {
                e.preventDefault();
                if (idle) return;
                if (resolvedKey === queryKey && !loading) pick(results[sel]);
                else if (!failed) queuedEnter.current = queryKey;
              }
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
          {idle ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("Escribe para buscar por título, contenido o etiqueta.")}</p>
          ) : loading && results.length === 0 ? (
            <div className="space-y-2 p-2" role="status" aria-label={t("Buscando…")}>{[0, 1, 2].map((i) => <div key={i} className="space-y-1.5 py-1"><div className="tx-skel h-3.5 w-2/5" /><div className="tx-skel h-3 w-4/5" /></div>)}</div>
          ) : failed ? <p role="alert" className="px-3 py-8 text-center text-sm text-danger">{t("No se pudo cargar el contenido")}</p> : results.length === 0 ? (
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

function AnnouncementBanner(){
  const {t}=usePrefs();
  const {data}=useQuery(wikiConfigQuery);
  const announcement=data?.site?.layout?.announcement;
  const key="txwiki.dismissed-announcement";
  const [dismissed,setDismissed]=useState(()=>{
    try { return sessionStorage.getItem(key); } catch { return null; }
  });
  if(!announcement?.enabled||!announcement.message)return null;
  const signature=JSON.stringify([announcement.style,announcement.message,announcement.url,announcement.label]);
  if(signature===dismissed)return null;
  const variants={success:[CircleCheck,"bg-success-soft text-success"],warning:[TriangleAlert,"bg-warning-soft text-warning"],error:[AlertCircle,"bg-danger-soft text-danger"],info:[Info,""]} as const;
  const style=Object.hasOwn(variants,announcement.style)?announcement.style as keyof typeof variants:"info";
  const [Icon,tone]=variants[style];
  const href=siteHref(announcement.url);
  return <div className={cn("tx-announcement flex shrink-0 items-center gap-2 px-4 py-2 text-sm",tone)} data-style={style}><Icon className="size-4 shrink-0" aria-hidden/><p className="min-w-0 flex-1 break-words">{announcement.message} {href&&<a href={href} className="font-semibold underline" rel="noreferrer">{announcement.label}</a>}</p><button type="button" aria-label={t("Cerrar")} onClick={()=>{
    setDismissed(signature);
    try { sessionStorage.setItem(key,signature); } catch {}
  }}><X className="size-4"/></button></div>;
}

/* ---------- Frame: header + regions + cookie notice ---------- */
export function AppFrame({ children, spaceSlug = "", activePath, tree }: { children: ReactNode; spaceSlug?: string; activePath?: string | undefined; tree?: TreeNode[] | undefined }) {
  const { t, ready } = usePrefs();
  const {data:configuration}=useQuery(wikiConfigQuery);
  const theme=configuration?.theme;
  useEffect(()=>{
    if(!theme||theme.slug==="default"||!theme.stylesheet||!/^\/theme-assets\/[a-z0-9-]+\/theme\.css$/.test(theme.stylesheet))return;
    const node=document.createElement("link");
    node.rel="stylesheet";
    node.href=theme.stylesheet;
    const body=document.body;
    body.classList.add("theme-mode");
    const names:string[]=[];
    for(const [name,value] of Object.entries(theme.values||{})){
      if(/^[a-z0-9-]+$/.test(name)&&["string","number","boolean"].includes(typeof value)&&String(value).length<=200){
        const variable="--theme-setting-"+name; body.style.setProperty(variable,String(value));names.push(variable);
      }
    }
    document.head.append(node);
    return ()=>{node.remove();body.classList.remove("theme-mode");names.forEach(name=>body.style.removeProperty(name));};
  },[theme]);
  const [open, setOpen] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const spaces = useLiveSpaces();
  const active = spaces.find(row => row.slug === spaceSlug) || spaces[0];
  const space = active ? { ...active, tree: tree || active.tree } : undefined;
  const search = useMemo<SearchState>(
    () => ({ open, tag, setTag, close: () => setOpen(false), openSearch: (tg) => { setTag(tg ?? null); setOpen(true); } }),
    [open, tag],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <SearchCtx.Provider value={search}>
      <div className="tx-wiki-viewport flex h-dvh flex-col overflow-clip">
        <AnnouncementBanner/>
        <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-md">{t("Saltar al contenido")}</a>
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
        <SearchDialog space={space?.slug || "main"} />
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
