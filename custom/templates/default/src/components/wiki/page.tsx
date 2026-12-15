import { useQuery } from "@tanstack/react-query";
import { wikiConfigQuery } from "@/data/live-wiki";
import { WikiPageMetrics } from "./page-metrics";
import { ArticleContent } from "@/components/blocks/article-content";
import { useQueryClient } from "@tanstack/react-query";
import { reactToPage } from "@wiki-client/endpoints";
import { moods, useLiveSpaces } from "@/data/live-wiki";
import { toast } from "sonner";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeft, ArrowRight, Construction, Languages, ListTree, Meh, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, usePrefs, useT, useViewState } from "@/lib/prefs";
import { LANGS } from "@/lib/i18n";
import { neighbours, type Page, type TreeNode } from "@/data/wiki";
import { AuthorPill, EmptyState, ErrorState, PageLink, RestrictedState, ScrollRegion } from "@/components/common/ui";
import { Heading, Prose } from "@/components/blocks/basic";
import { Attachments } from "@/components/blocks/media";
import { Blocks } from "@/content/render";
import { AppFrame, SidebarNav, SidebarSkeleton, SiteFooter, useSearchDialog } from "./shell";

type TocItem = { id: string; text: string; level: number };

function useToc(bodyRef: RefObject<HTMLElement | null>, scrollRef: RefObject<HTMLElement | null>, deps: unknown[]) {
  const [items, setItems] = useState<TocItem[]>([]);
  const [active, setActive] = useState<string>("");
  useEffect(() => {
    const body = bodyRef.current;
    const scroller = scrollRef.current;
    if (!body || !scroller) {
      setItems([]);
      return;
    }
    const hs = Array.from(body.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")).filter((h) => h.id);
    setItems(hs.map((h) => ({ id: h.id, text: h.dataset["title"] ?? h.textContent ?? "", level: Number(h.tagName[1]) })));
    const onScroll = () => {
      const top = scroller.getBoundingClientRect().top + 96;
      let cur = hs[0]?.id ?? "";
      for (const h of hs) if (h.getBoundingClientRect().top <= top) cur = h.id;
      setActive(cur);
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { items, active };
}

function fragmentId(hash: string) {
  try { return decodeURIComponent(hash.slice(1)); }
  catch { return ""; }
}
function scrollWithin(target: HTMLElement, container: HTMLElement, behavior: ScrollBehavior) {
  container.scrollTo({top:container.scrollTop+target.getBoundingClientRect().top-container.getBoundingClientRect().top-16,behavior});
}
function jump(e: MouseEvent, id: string) {
  const region=document.getElementById("contenido");
  const target=document.getElementById(id);
  if(!target||!region?.contains(target))return;
  e.preventDefault();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  scrollWithin(target,region,reduced?"auto":"smooth");
  window.history.replaceState(window.history.state, "", "#"+encodeURIComponent(id));
}

function TocList({ items, active, onPick, follow }: { items: TocItem[]; active: string; onPick?: () => void; follow?: boolean }) {
  const t = useT();
  const navRef = useRef<HTMLElement>(null);
  // Keep the active entry visible inside the side column (never used inside the article itself).
  useEffect(() => {
    const link=navRef.current?.querySelector<HTMLElement>('[aria-current="location"]');
    const panel=navRef.current?.closest<HTMLElement>("[data-section-scroll]");
    if(follow&&link&&panel){
      const entry=link.getBoundingClientRect(), viewport=panel.getBoundingClientRect();
      if(entry.top<viewport.top||entry.bottom>viewport.bottom)scrollWithin(link,panel,"auto");
    }
  }, [active, follow]);
  const min = Math.min(...items.map((i) => i.level), 6);
  return (
    <nav ref={navRef} aria-label={t("En esta página")}>
      <ul className="space-y-0.5">
        {items.map((it) => {
          const on = it.id === active;
          return (
            <li key={it.id} style={{ paddingLeft: `${(it.level - min) * 0.75}rem` }}>
              <a href={`#${it.id}`} onClick={(e) => { jump(e, it.id); onPick?.(); }} aria-current={on ? "location" : undefined}
                className={cn("flex items-baseline gap-2 rounded-sm py-1 text-[0.82rem] leading-snug", on ? "font-bold text-foreground" : "text-muted-foreground hover:text-foreground")}>
                <span aria-hidden className={cn("size-1.5 shrink-0 -translate-y-px rounded-full", on ? "bg-primary" : "bg-transparent")} />
                <span className="min-w-0 [overflow-wrap:anywhere]">{it.text}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Meta({ page }: { page: Page }) {
  const { t, lang,timeZone } = usePrefs();
  const { openSearch } = useSearchDialog();
  const author = page.authorName && page.updatedBy ? { username: page.authorName, name: page.authorName, id: page.updatedBy } : null;
  return (
    <div className="space-y-5">
      <div>
        <p className="tx-label mb-2">{t("Última edición por")}</p>
        {author ? <AuthorPill user={author} /> : null}
        <p className="mt-2 text-xs text-muted-foreground"><time dateTime={page.updatedAt}>{page.updatedAt ? formatDate(page.updatedAt,lang,true,timeZone) : ""}</time><span className="block font-mono text-[0.68rem]">{timeZone}</span></p>
      </div>
      {page.tags.length ? (
        <div>
          <p className="tx-label mb-2">{t("Etiquetas")}</p>
          <ul className="flex flex-wrap gap-1.5">
            {page.tags.map((tg) => (
              <li key={tg}><button type="button" onClick={() => openSearch(tg)} aria-label={`${t("Buscar páginas con la etiqueta")} ${tg}`} className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:border-border-strong hover:text-foreground">{tg}</button></li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Reactions({ page }: { page: Page }) {
  const t = useT();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const mine = moods.findIndex(mood => mood === page.myReaction);
  async function react(index: number) {
    if (!page.id || pending) return;
    setPending(true);
    try {
      await reactToPage(page.id, { space: page.space, body: { mood: moods[index] } });
      await client.invalidateQueries({ queryKey: ["wiki-page", page.space] });
      toast.success(t("Gracias, hemos registrado tu opinión."));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(false);
    }
  }
  if (!page.id) return null;
  const opts = [
    { icon: ThumbsUp, label: "Me ha sido útil" },
    { icon: Meh, label: "Regular" },
    { icon: ThumbsDown, label: "No me ha ayudado" },
  ];
  return (
    <section aria-labelledby="tx-react" className="mt-12 border-t pt-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <p id="tx-react" className="text-sm font-medium">{t("¿Te ha resultado útil esta página?")}</p>
        <div role="group" aria-labelledby="tx-react" className="flex gap-2">
          {opts.map((o, i) => {
            const on = mine === i;
            return (
              <button key={o.label} type="button" aria-pressed={on} aria-label={t(o.label)} disabled={pending} onClick={() => void react(i)}
                className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3 font-mono text-sm tabular-nums transition-colors", on ? "border-primary bg-tint font-semibold text-link" : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground")}>
                <o.icon className="size-4" aria-hidden />
                {page.reactions[i] ?? 0}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function PrevNext({ page }: { page: Page }) {
  const t = useT();
  const { prev, next } = page.neighbours ?? neighbours(page);
  if (!prev && !next) return null;
  const card = "tx-plain group flex min-w-0 flex-col gap-0.5 rounded-md border bg-card px-4 py-3 hover:border-primary";
  return (
    <nav aria-label={t("Página anterior y siguiente")} className="mt-6 grid gap-3 sm:grid-cols-2">
      {prev ? <PageLink path={prev.path} className={card}><span className="tx-label flex items-center gap-1"><ArrowLeft className="size-3" aria-hidden />{t("Anterior")}</span><span className="font-medium break-words">{prev.title}</span></PageLink> : <span className="hidden sm:block" />}
      {next ? <PageLink path={next.path} className={cn(card, "sm:items-end sm:text-right")}><span className="tx-label flex items-center gap-1">{t("Siguiente")}<ArrowRight className="size-3" aria-hidden /></span><span className="font-medium break-words">{next.title}</span></PageLink> : null}
    </nav>
  );
}

export function ArticleSkeleton() {
  return (
    <div role="status" aria-label="Cargando" className="space-y-4">
      <div className="tx-skel h-3 w-28" />
      <div className="tx-skel h-9 w-3/4" />
      <div className="tx-skel h-4 w-11/12" />
      <div className="space-y-2.5 pt-5">{[100, 96, 88, 60].map((w) => <div key={w} className="tx-skel h-4" style={{ width: `${w}%` }} />)}</div>
      <div className="tx-skel h-28" />
      <div className="tx-skel mt-6 h-6 w-2/5" />
      <div className="space-y-2.5">{[98, 92, 97, 45].map((w) => <div key={w} className="tx-skel h-4" style={{ width: `${w}%` }} />)}</div>
    </div>
  );
}

/** Three independently scrolling regions under the header. */
export function WikiShell({ spaceSlug, activePath, aside, children, scrollRef, bare, tree }: { spaceSlug: string; activePath?: string | undefined; aside?: ReactNode; children: ReactNode; scrollRef?: RefObject<HTMLDivElement | null>; bare?: boolean; tree?: TreeNode[] | undefined }) {
  const { ready } = usePrefs();
  const spaces = useLiveSpaces();
  const active = spaces.find(row => row.slug === spaceSlug);
  const space = active ? { ...active, tree: tree || active.tree } : undefined;
  return (
    <AppFrame spaceSlug={spaceSlug} activePath={activePath} tree={tree}>
      {bare ? null : (
        <aside className="hidden w-72 shrink-0 border-r bg-rail lg:block">
          <ScrollRegion className="h-full p-4">{ready && space ? <SidebarNav space={space} active={activePath} /> : <SidebarSkeleton />}</ScrollRegion>
        </aside>
      )}
      <ScrollRegion ref={scrollRef} id="contenido" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-hidden">
        <main className="mx-auto w-full max-w-[50rem] px-5 py-8 sm:px-8 lg:py-10">{children}</main>
        <SiteFooter />
      </ScrollRegion>
      {aside !== undefined && !bare ? (
        <aside className="hidden w-64 shrink-0 border-l xl:block">
          <ScrollRegion data-section-scroll className="h-full px-5 py-10">{aside}</ScrollRegion>
        </aside>
      ) : null}
    </AppFrame>
  );
}

export function WikiPage({ page, tree }: { page: Page; tree?: TreeNode[] | undefined }) {
  const { t, lang, ready } = usePrefs();
  const state = useViewState();
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const {data:config}=useQuery(wikiConfigQuery);
  const layout=config?.site?.layout;
  const flat = page.kind === "flat";
  const space = useLiveSpaces().find(row => row.slug === page.space);
  const emptySpace = page.kind === "cover" && !page.html && !page.blocks.length;
  const { items, active } = useToc(bodyRef, scrollRef, [page.path, state, lang, ready]);
  const [tocOpen, setTocOpen] = useState(false);

  useEffect(() => {
    const hash = fragmentId(window.location.hash);
    const target = hash ? document.getElementById(hash) : null;
    if (target&&scrollRef.current?.contains(target)) scrollWithin(target,scrollRef.current,"auto");
    else scrollRef.current?.scrollTo({ top: 0 });
    setTocOpen(false);
  }, [page.path, ready]);

  const loading = state === "loading";
  const showContent = !loading && state !== "error" && state !== "restricted";
  const langName = LANGS.find((l) => l.code === lang)?.name ?? "";

  const aside = flat ? undefined : loading ? (
    <div className="space-y-3" aria-hidden><div className="tx-skel h-2.5 w-24" />{[80, 60, 70, 50, 65].map((w) => <div key={w} className="tx-skel h-3.5" style={{ width: `${w}%` }} />)}<div className="tx-skel mt-6 h-8 w-36 rounded-full!" /></div>
  ) : showContent ? (
    <div className="space-y-6">
      {items.length > 1 ? (<div><p className="tx-label mb-2">{t("En esta página")}</p><TocList items={items} active={active} follow /></div>) : null}
      <Meta page={page} />
    </div>
  ) : null;

  return (
    <WikiShell spaceSlug={page.space} activePath={flat ? undefined : page.path} aside={aside} scrollRef={scrollRef} bare={flat} tree={tree}>
      <WikiPageMetrics measurement={config?.site?.analytics?.enabled?config.site.analytics.measurementId:undefined}/>
      {loading ? <ArticleSkeleton /> : state === "error" ? <ErrorState /> : state === "restricted" ? <RestrictedState text={t("Esta página pertenece a un espacio privado. Inicia sesión con una cuenta que tenga acceso.")} /> : (
        <article onClick={event=>{
          if(event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
          const link=event.target instanceof Element?event.target.closest("a[href^='#']"):null;
          if(link){const id=fragmentId(link.getAttribute("href")||"");if(id)jump(event,id);}
        }}>
          {!page.id && lang !== "es" ? (
            <p className="mb-5 flex items-start gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm text-muted-foreground"><Languages className="mt-0.5 size-4 shrink-0" aria-hidden />{t("Esta página aún no está traducida a {lang}. Se muestra la versión en español.", { lang: langName })}</p>
          ) : null}
          {page.wip ? (
            <p role="note" className="mb-5 flex items-start gap-2 rounded-md border border-warning/35 bg-warning-soft px-3 py-2 text-sm text-warning"><Construction className="mt-0.5 size-4 shrink-0" aria-hidden /><span><strong>{t("Trabajo en curso.")}</strong> {t("Esta página se está redactando y puede cambiar.")}</span></p>
          ) : null}
          <div ref={bodyRef} lang={lang}>
            <Prose>
              {!flat && space ? <p className="tx-label">{[space.name, ...(page.categoryTrail || []), page.title].join(" › ")}</p> : null}
              <div className="mt-2!"><Heading level={1}>{page.title}</Heading></div>
              <p className="mt-3! text-lg leading-relaxed text-muted-foreground">{page.summary}</p>

              {!flat ? (
                <details open={tocOpen} onToggle={(e) => setTocOpen(e.currentTarget.open)} className="group rounded-md border bg-card xl:hidden">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-3.5 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden"><ListTree className="size-4 text-muted-foreground" aria-hidden />{t("En esta página")}<span className="ml-auto text-xs font-normal text-muted-foreground">{t("índice, autor y etiquetas")}</span></summary>
                  <div className="space-y-5 border-t px-3.5 py-3.5">
                    {items.length > 1 ? <TocList items={items} active={active} onPick={() => setTocOpen(false)} /> : null}
                    <Meta page={page} />
                  </div>
                </details>
              ) : null}

              {emptySpace ? (
                <EmptyState title={t("Este espacio aún no tiene páginas.")} text={t("Cuando se publique la primera página aparecerá aquí y en el árbol de navegación.")} />
              ) : page.html !== undefined ? <ArticleContent html={page.html}/> : <Blocks blocks={page.blocks} />}
            </Prose>
            {page.attachments?.length ? (
              <section aria-labelledby="tx-att" className="tx-prose mt-10"><p id="tx-att" className="tx-label mb-2">{t("Adjuntos")} · {page.attachments.length}</p><Attachments items={page.attachments} /></section>
            ) : null}
          </div>
          {!flat ? (<>{layout?.reactions !== false && <Reactions page={page} />}{layout?.pagination !== false && <PrevNext page={page} />}</>) : null}
        </article>
      )}
    </WikiShell>
  );
}
