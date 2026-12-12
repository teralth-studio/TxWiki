import { Fragment, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Construction, Languages, ListTree, Meh, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, usePrefs, useT, useViewState } from "@/lib/prefs";
import { useSite } from "@/data/site";
import { ApiError } from "@wiki-client/api";
import { reactToPage } from "@wiki-client/endpoints";
import { ErrorScreen } from "@/components/common/error-page";
import { PublishedHtml } from "@/content/published";
import { toast } from "react-toastify/unstyled";
import { moods, reactionCounts, slugify, useWiki, type Reaction, type Space, type Page } from "@/data/wiki";
import { AuthorPill, EmptyState, ErrorState, PageLink, RestrictedState, ScrollRegion } from "@/components/common/ui";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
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

function scrollToSection(scroller: HTMLElement, target: HTMLElement, focus: boolean) {
  let collapsed = target.parentElement?.closest<HTMLDetailsElement>("details:not([open])");
  while (collapsed) {
    collapsed.open = true;
    collapsed = collapsed.parentElement?.closest<HTMLDetailsElement>("details:not([open])");
  }
  if (focus) {
    if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) {
      target.tabIndex = -1;
      target.addEventListener("blur", () => target.removeAttribute("tabindex"), { once: true });
    }
    target.focus({ preventScroll: true });
  }
  const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop;
  const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 24;
  const smooth = focus && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollTo({ top: scroller.scrollTop + offset - margin, behavior: smooth ? "smooth" : "instant" });
}

function fragmentId(hash: string) {
  try { return decodeURIComponent(hash.replace(/^#/, "")); }
  catch { return ""; }
}

function TocList({ items, active, onPick, follow }: { items: TocItem[]; active: string; onPick: (id: string) => void; follow?: boolean }) {
  const t = useT();
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!follow) return;
    const scroller = navRef.current?.closest<HTMLElement>(".tx-scroll");
    const entry = navRef.current?.querySelector('[aria-current="location"]');
    if (!scroller || !entry) return;
    const panel = scroller.getBoundingClientRect();
    const bounds = entry.getBoundingClientRect();
    if (bounds.top < panel.top) scroller.scrollTop += bounds.top - panel.top;
    else if (bounds.bottom > panel.bottom) scroller.scrollTop += bounds.bottom - panel.bottom;
  }, [active, follow]);
  const min = Math.min(...items.map((i) => i.level), 6);
  return (
    <nav ref={navRef} aria-label={t("En esta página")}>
      <ul className="space-y-0.5">
        {items.map((it) => {
          const on = it.id === active;
          return (
            <li key={it.id} style={{ paddingLeft: `${(it.level - min) * 0.75}rem` }}>
              <a href={"#" + encodeURIComponent(it.id)} onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                onPick(it.id);
              }} aria-current={on ? "location" : undefined}
                className={cn("flex items-baseline gap-2 rounded-sm py-1 text-[0.82rem] leading-snug", on ? "font-bold text-foreground" : "text-muted-foreground hover:text-foreground")}>
                <span aria-hidden className={cn("size-1.5 shrink-0 -translate-y-px rounded-full", on ? "bg-primary" : "bg-transparent")} />
                <span className="min-w-0">{it.text}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Meta({ page }: { page: Page }) {
  const { t, lang, timeZone } = usePrefs();
  const { openSearch } = useSearchDialog();
  const author = page.author;
  return (
    <div className="space-y-5">
      <div>
        <p className="tx-label mb-2">{t("Última edición por")}</p>
        {author?.id ? <AuthorPill user={author} /> : author ? <span>{author.name}</span> : null}
        <p className="mt-2 text-xs text-muted-foreground"><time dateTime={page.updatedAt}>{formatDate(page.updatedAt, lang, true, timeZone)}</time><span className="block font-mono text-[0.68rem]">{timeZone}</span></p>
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
  const [mine, setMine] = useState(page.myReaction);
  const [counts, setCounts] = useState(page.reactions);
  const [busy, setBusy] = useState(false);
  async function react(mood: string) {
    if (!page.id || busy) return;
    setBusy(true);
    try {
      const result = await reactToPage<{ reactions: Reaction[]; myReaction: string | null }>(page.id, {
        space: page.space, body: { mood },
      });
      setMine(result.myReaction);
      setCounts(reactionCounts(result.reactions));
      if (result.myReaction) toast.success(t("Gracias, hemos registrado tu opinión."));
    } catch (error) { toast.error(t(error instanceof Error ? error.message : "No se pudo completar la solicitud.")); }
    finally { setBusy(false); }
  }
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
            const mood = moods[i] || "";
            const on = mine === mood;
            return (
              <button key={o.label} type="button" aria-pressed={on} disabled={busy} onClick={() => void react(mood)}
                className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3 font-mono text-sm tabular-nums transition-colors", on ? "border-primary bg-tint font-semibold text-link" : "bg-card text-muted-foreground hover:border-border-strong hover:text-foreground")}>
                <o.icon className="size-4" aria-hidden />
                <span className="sr-only">{t(o.label)}: </span><span>{counts[i] ?? 0}</span>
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
  const { prev, next } = page.neighbours || {};
  if (!prev && !next) return null;
  const card = "tx-plain group flex min-w-0 flex-col gap-0.5 rounded-md border bg-card px-4 py-3 hover:border-primary";
  const title = "w-full wrap-anywhere font-medium";
  return (
    <nav aria-label={t("Página anterior y siguiente")} className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {prev ? <PageLink path={prev.path} className={card}><span className="tx-label flex items-center gap-1"><ArrowLeft className="size-3" aria-hidden />{t("Anterior")}</span><span className={title}>{prev.title}</span></PageLink> : <span className="hidden sm:block" />}
      {next ? <PageLink path={next.path} className={cn(card, "sm:items-end sm:text-right")}><span className="tx-label flex items-center gap-1">{t("Siguiente")}<ArrowRight className="size-3" aria-hidden /></span><span className={title}>{next.title}</span></PageLink> : null}
    </nav>
  );
}

export function ArticleSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-label={t("Cargando")} className="space-y-4">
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
export function WikiShell({ spaceSlug, space, activePath, aside, children, scrollRef, bare }: { spaceSlug: string; space?: Space | undefined; activePath?: string | undefined; aside?: ReactNode; children: ReactNode; scrollRef?: RefObject<HTMLDivElement | null>; bare?: boolean }) {
  const { ready, t } = usePrefs();
  return (
    <AppFrame spaceSlug={spaceSlug} space={space} activePath={activePath}>
      {bare ? null : (
        <aside aria-label={t("Navegación")} className="hidden w-72 shrink-0 border-r bg-rail lg:block">
          <ScrollRegion data-testid="wiki-navigation-scroll" className="h-full p-4">{ready && space ? <SidebarNav space={space} active={activePath} /> : <SidebarSkeleton />}</ScrollRegion>
        </aside>
      )}
      <ScrollRegion ref={scrollRef} data-testid="wiki-reading-scroll" id="contenido" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-hidden">
        <main className="mx-auto w-full max-w-[50rem] px-5 py-8 sm:px-8 lg:py-10">{children}</main>
        <SiteFooter />
      </ScrollRegion>
      {aside !== undefined && !bare ? (
        <aside aria-label={t("En esta página")} className="hidden w-64 shrink-0 border-l xl:block">
          <ScrollRegion data-testid="wiki-outline-scroll" className="h-full px-5 py-10">{aside}</ScrollRegion>
        </aside>
      ) : null}
    </AppFrame>
  );
}

function ArticleBreadcrumb({ page, space }: { page: Page; space: Space }) {
  const t = useT();
  return (
    <Breadcrumb aria-label={t("Ruta de navegación")} className="mb-2">
      <BreadcrumbList className="gap-x-1.5 gap-y-1 text-xs sm:gap-x-2">
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbLink href={"/" + encodeURIComponent(space.home)} className="min-w-0 font-medium wrap-anywhere hover:underline">{space.name}</BreadcrumbLink>
        </BreadcrumbItem>
        {page.categoryTrail?.map(({ id, title }) => (
          <Fragment key={id}>
            <BreadcrumbSeparator className="shrink-0" />
            <BreadcrumbItem className="min-w-0"><span className="min-w-0 wrap-anywhere">{title}</span></BreadcrumbItem>
          </Fragment>
        ))}
        <BreadcrumbSeparator className="shrink-0" />
        <BreadcrumbItem className="min-w-0">
          <span aria-current="page" className="min-w-0 font-medium text-foreground wrap-anywhere">{page.title}</span>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function WikiPage({ page, space }: { page: Page; space?: Space | undefined }) {
  const { layout } = useSite();
  const { t, lang, ready } = usePrefs();
  const state = useViewState();
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const flat = page.kind === "flat";

  const { items, active } = useToc(bodyRef, scrollRef, [page.path, state, lang, ready]);
  const [tocOpen, setTocOpen] = useState(false);

  const hash = useLocation({ select: location => location.hash });
  const navigate = useNavigate();
  const anchorFocus = useRef(false);

  const jumpTo = (id: string) => {
    const scroller = scrollRef.current;
    const target = document.getElementById(id);
    if (!scroller || !target || !scroller.contains(target)) return;
    setTocOpen(false);
    if (fragmentId(hash) === id) {
      requestAnimationFrame(() => scrollToSection(scroller, target, true));
    } else {
      anchorFocus.current = true;
      void navigate({ hash: encodeURIComponent(id), search: true, resetScroll: false, hashScrollIntoView: false });
    }
  };

  const handleArticleLink = (event: MouseEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link?.hash || link.hasAttribute("download") || (link.target && link.target !== "_self") ||
        link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search) return;
    event.preventDefault();
    const id = fragmentId(link.hash);
    if (id) jumpTo(id);
  };

  useEffect(() => { setTocOpen(false); }, [page.path]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || state === "loading") return;
    const focus = anchorFocus.current;
    anchorFocus.current = false;
    if (!hash) {
      scroller.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    const target = document.getElementById(fragmentId(hash));
    if (!target || !scroller.contains(target)) return;
    const frame = requestAnimationFrame(() => scrollToSection(scroller, target, focus));
    return () => cancelAnimationFrame(frame);
  }, [hash, page.path, page.html, state, ready]);

  const loading = state === "loading";
  const showContent = !loading && state !== "error";


  const aside = flat ? undefined : loading ? (
    <div className="space-y-3" aria-hidden><div className="tx-skel h-2.5 w-24" />{[80, 60, 70, 50, 65].map((w) => <div key={w} className="tx-skel h-3.5" style={{ width: `${w}%` }} />)}<div className="tx-skel mt-6 h-8 w-36 rounded-full!" /></div>
  ) : showContent ? (
    <div className="space-y-6">
      {items.length > 1 ? (<div><p className="tx-label mb-2">{t("En esta página")}</p><TocList items={items} active={active} onPick={jumpTo} follow /></div>) : null}
      <Meta page={page} />
    </div>
  ) : null;

  return (
    <WikiShell space={space} spaceSlug={page.space} activePath={flat ? undefined : page.path} aside={aside} scrollRef={scrollRef} bare={flat}>
      {loading ? <ArticleSkeleton /> : state === "error" ? <ErrorState /> : (
        <article aria-label={page.title} onClick={handleArticleLink}>
          {page.wip ? (
            <p role="note" className="mb-5 flex items-start gap-2 rounded-md border border-warning/35 bg-warning-soft px-3 py-2 text-sm text-warning"><Construction className="mt-0.5 size-4 shrink-0" aria-hidden /><span><strong>{t("Trabajo en curso.")}</strong> {t("Esta página se está redactando y puede cambiar.")}</span></p>
          ) : null}
          {!flat && space ? <ArticleBreadcrumb page={page} space={space} /> : null}
          <div ref={bodyRef} lang={page.language || lang}>
            <Prose>
              <div className="mt-2!"><Heading level={1} id={slugify(page.title) || "article-title"}>{page.title}</Heading></div>
              {page.summary ? <p className="mt-3! text-lg leading-relaxed text-muted-foreground">{page.summary}</p> : null}

              {!flat ? (
                <details open={tocOpen} onToggle={(e) => setTocOpen(e.currentTarget.open)} className="group rounded-md border bg-card xl:hidden">
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-3.5 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden"><ListTree className="size-4 text-muted-foreground" aria-hidden />{t("En esta página")}<span className="ml-auto text-xs font-normal text-muted-foreground">{t("índice, autor y etiquetas")}</span></summary>
                  <div className="space-y-5 border-t px-3.5 py-3.5">
                    {items.length > 1 ? <TocList items={items} active={active} onPick={jumpTo} /> : null}
                    <Meta page={page} />
                  </div>
                </details>
              ) : null}

              {page.html ? <PublishedHtml html={page.html} title={page.title} space={page.space} /> : <Blocks blocks={page.blocks} />}
            </Prose>
            {page.attachments?.length ? (
              <section aria-labelledby="tx-att" className="tx-prose mt-10"><p id="tx-att" className="tx-label mb-2">{t("Adjuntos")} · {page.attachments.length}</p><Attachments items={page.attachments} /></section>
            ) : null}
          </div>
          {!flat ? (<>{!page.wip && layout.reactions !== false ? <Reactions key={page.path + ":" + page.myReaction} page={page} /> : null}{layout.pagination !== false ? <PrevNext page={page} /> : null}</>) : null}
        </article>
      )}
    </WikiShell>
  );
}

export function LiveArticle({ segment, slug, navigation = false }: { segment?: string; slug?: string; navigation?: boolean }) {
  const { lang, t } = usePrefs();
  const site = useSite(lang);
  const known = site.spaces.find(row => row.slug === segment);
  if (site.loading) return <WikiShell spaceSlug="main"><ArticleSkeleton /></WikiShell>;
  if (site.failed) return <ErrorScreen code="500" />;
  if (slug && !known && !navigation) return <ErrorScreen code="404" />;
  return <LoadArticle spaceRecord={known} slug={slug || (known ? undefined : segment)} navigation={navigation} t={t} lang={lang} />;
}

function LoadArticle({ spaceRecord, slug, navigation, lang, t }: {
  spaceRecord?: ReturnType<typeof useSite>["spaces"][number] | undefined; slug?: string | undefined;
  navigation: boolean; lang: string; t: ReturnType<typeof useT>;
}) {
  const spaceSlug = spaceRecord?.slug || "main";
  const site = useSite(lang);
  const row = spaceRecord || site.spaces.find(item => item.slug === spaceSlug);
  const wiki = useWiki(spaceSlug, slug, lang, navigation);
  const space: Space | undefined = row ? {
    slug: row.slug, name: row.titles?.[lang] || row.name, description: "",
    mark: row.logo ? "logo" : row.icon && row.icon !== "none" ? "icon" : "none",
    ...(row.logo ? { logo: row.logo } : {}), ...(row.icon ? { icon: row.icon } : {}),
    home: row.slug === "main" ? "" : row.slug, tree: wiki.tree,
  } : undefined;
  useEffect(() => {
    if (!wiki.page) return;
    if (wiki.page.redirect?.startsWith("/")) window.location.replace(wiki.page.redirect);
    else document.title = wiki.page.title + " — " + site.name;
  }, [wiki.page?.redirect, wiki.page?.title, site.name]);
  if (wiki.isPending || wiki.page?.redirect?.startsWith("/")) return <WikiShell space={space} spaceSlug={spaceSlug}><ArticleSkeleton /></WikiShell>;
  if (wiki.error) return <ErrorScreen code={wiki.error instanceof ApiError ? String(wiki.error.status) : "500"} />;
  if (wiki.page?.redirect) return <WikiShell space={space} spaceSlug={spaceSlug}>
    <h1 className="text-xl font-semibold">{wiki.page.title}</h1>
    <a href={wiki.page.redirect} rel="noopener noreferrer" className="mt-4 inline-flex text-link underline">{t("Abrir página")}</a>
  </WikiShell>;
  if (wiki.page) return <WikiPage page={wiki.page} space={space} />;
  if (slug || navigation) return <ErrorScreen code="404" />;
  return <WikiShell space={space} spaceSlug={spaceSlug}><EmptyState title={t("Este espacio aún no tiene páginas.")} text={t("Cuando se publique la primera página aparecerá aquí y en el árbol de navegación.")} /></WikiShell>;
}
