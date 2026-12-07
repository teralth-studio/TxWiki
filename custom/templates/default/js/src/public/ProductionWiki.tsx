import React, { useEffect, useMemo, useRef, useState } from "react";
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { WikiNavigation } from './WikiNavigation';
import { documentMarkup } from './content';
import {
  BookOpen,
  Search,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  FileText,
  LifeBuoy,
  Home,
  Globe,
  List,
  ThumbsUp,
  ThumbsDown,
  Minus,
  Copy,
} from "lucide-react";
import {
  api,
  send,
  setSpace,
  useClient,
  safeHref,
  localized,
  pageUrl,
  cleanHTML,
  dateText,
  Data,
  assetUrl,
} from "../shared/client";
import {
  Avatar,
  Button,
  Loading,
  Empty,
  Footer,
  Modal,
  Callout,
  ContentIcon,
} from "../shared/production-components";
const loaded = new Map<string, Promise<void>>();
function supportStyle(start: unknown, end: unknown): React.CSSProperties {
  if (typeof start !== 'string' || !/^#[\da-f]{6}$/i.test(start)) return {};
  const finish = typeof end === 'string' && /^#[\da-f]{6}$/i.test(end) ? end : start;
  const luminance = (hex: string) => {
    const rgb = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  };
  const levels = [luminance(start), luminance(finish)];
  const black = Math.min(...levels.map(v => (v + .05) / .05));
  const white = Math.min(...levels.map(v => 1.05 / (v + .05)));
  return { background: `linear-gradient(100deg, ${start}, ${finish}) ${start}`, color: black > white ? '#111111' : '#ffffff' };
}
export function script(url: string) {
  if (!loaded.has(url))
    loaded.set(
      url,
      new Promise((resolve, reject) => {
        const tag = document.createElement("script");
        tag.src = assetUrl(url);
        tag.onload = () => resolve();
        tag.onerror = () => {
          loaded.delete(url);
          reject(new Error("Could not load the document tools."));
        };
        document.head.append(tag);
      }),
    );
  return loaded.get(url)!;
}
export default function Wiki() {
  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.has('tab') || url.searchParams.has('new')) {
      url.searchParams.delete('tab'); url.searchParams.delete('new');
      history.replaceState({},'',url.pathname+url.search+url.hash);
    }
  }, []);
  const { config, lang, translations, t, notify, menuOpen, setMenuOpen } = useClient();
  const spaces = config.spaces || [];
  let parts: string[];
  try {
    parts = location.pathname
      .split("/")
      .filter(Boolean)
      .map(decodeURIComponent);
  } catch {
    parts = ["__invalid_path__", "invalid"];
  }
  const matched = spaces.find(
    (space: any) =>
      String(space.slug).toLowerCase() === parts[0]?.toLowerCase(),
  );
  const space = matched?.slug || "main",
    slug = matched ? parts.slice(1).join("/") : parts.join("/");
  const invalid =
    (!matched && parts.length > 1) ||
    ["profile", "settings", "user"].includes(parts[0]);
  const browse =
    new URLSearchParams(location.search).get("browse") === "spaces";
  setSpace(space);
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [search, setSearch] = useState(false),
    [query, setQuery] = useState(""),
    [tag, setTag] = useState(""),
    [results, setResults] = useState<Data | null>(null),
    [spaceOpen, setSpaceOpen] = useState(false),
    [tocOpen, setTocOpen] = useState(false);
  const [headings, setHeadings] = useState<
      { id: string; label: string; level: number }[]
    >([]),
    [active, setActive] = useState(""),
    [reactionBusy, setReactionBusy] = useState(false);
  const reading = useRef<HTMLElement>(null),
    content = useRef<HTMLDivElement>(null);
  const pendingSearchEnter = useRef(false);
  const [searchIndex, setSearchIndex] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    api("/api/pages" + (slug ? "?slug=" + encodeURIComponent(slug) : ""))
      .then(async (result) => {
        if (!result.page && !invalid) {
          const selected = slug
            ? (result.pages || []).find((p: any) => p.slug === slug)
            : (result.pages || []).find(
                (p: any) => p.slug === result.homePageSlug,
              ) || result.pages?.[0];
          if (selected) {
            const detail = await api(
              "/api/pages/" + encodeURIComponent(selected.slug),
            );
            result = { ...result, ...detail };
          }
        }
        if (live) setData(result);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [space, slug]);
  useEffect(() => {
    const open = () => setSearch(true);
    document.addEventListener("txwiki-search", open);
    return () => document.removeEventListener("txwiki-search", open);
  }, []);
  useEffect(() => {
    if (!search) return;
    let live = true;
    setResults(null);
    const timer = setTimeout(
      () =>
        api(
          "/api/search?q=" +
            encodeURIComponent(query.trim()) +
            "&tag=" +
            encodeURIComponent(tag) +
            "&lang=" +
            encodeURIComponent(lang),
        )
          .then((value) => {
            if (live) {
              setResults(value);
              if (pendingSearchEnter.current && (query.trim() || tag) && value.results?.[0]) {
                pendingSearchEnter.current = false;
                location.assign(pageUrl(space, value.results[0].slug));
              }
            }
          })
          .catch((e) => {
            if (live) {
              setResults({ results: [], tags: [] });
              notify(e.message, true);
            }
          }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [search, query, tag, lang]);
  const page = invalid ? null : data?.page,
    title = String(localized(page?.titles, lang, page?.slug || ""));
  const html = useMemo(
    () => cleanHTML(documentMarkup(localized(page?.content, lang, ""))),
    [page?.content, lang],
  );
  useEffect(() => {
    if (page) document.title = title + " · " + config.site.name;
  }, [title, config.site.name]);
  useEffect(() => {
    if (!content.current || !page) return;
    let disposed = false;
    const root = content.current;
    // Enhancers add controls and replace source nodes. Rebuild from the saved
    // document before changing language instead of enhancing generated UI twice.
    root.innerHTML = html;
    root.querySelectorAll('.wiki-code-tabs').forEach(group => {
      if (group.querySelector(':scope > .wiki-code-file') && !group.closest('.wiki-code-group'))
        group.classList.replace('wiki-code-tabs','wiki-code-group');
    });
    root.querySelectorAll<HTMLElement>('p,h1,h2,h3,h4,h5,h6,ul,ol').forEach(node => {
      const indent = node.style.paddingLeft;
      if (/^(?:0|40|80|120|160|200|240|280|320)px$/.test(indent)) {
        node.classList.add('wiki-indented');
        node.style.setProperty('--wiki-indent', indent);
      }
    });
    root.querySelectorAll('table').forEach(table => {
      if (table.parentElement?.classList.contains('table-scroll')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'table-scroll';
      table.before(wrapper);
      wrapper.append(table);
    });
    const cleanups: Function[] = [];
    (async () => {
      for (const url of [
        "/wiki-block-schema.js",
        "/wiki-editor-config.js",
        "/wiki-editor-settings.js",
        "/wiki-blocks-extra.js",
        "/wiki-blocks.js",
      ])
        await script(url);
      if (disposed) return;
      root.querySelectorAll("[data-wiki-folded]").forEach((node) => {
        (node as HTMLElement).hidden = false;
        node.removeAttribute("data-wiki-folded");
      });
      root
        .querySelectorAll("[data-wiki-fold-control]")
        .forEach((node) => node.remove());
      const elements = Array.from(
        root.querySelectorAll("h1,h2,h3,h4,h5,h6"),
      ) as HTMLElement[];
      (window as any).TxWikiBlockSchema?.assignHeadingIds(elements);
      const used = new Set<string>();
      elements.forEach((heading, index) => {
        let id = heading.id || "section-" + index;
        if (used.has(id)) id += "-" + index;
        heading.id = id;
        used.add(id);
      });
      setHeadings(
        elements
          .filter((el) => !el.closest("[data-internal]"))
          .map((el) => ({
            id: el.id,
            label: el.textContent || "",
            level: Number(el.tagName[1]),
          })),
      );
      setActive(elements[0]?.id || "");
      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort(
              (a, b) => a.boundingClientRect.top - b.boundingClientRect.top,
            );
          if (visible[0]) setActive(visible[0].target.id);
        },
        { root: reading.current, rootMargin: "-8% 0px -66% 0px" },
      );
      elements.forEach((el) => observer.observe(el));
      cleanups.push(() => observer.disconnect());
      const highlight = async () => {
        await script("/vendor/prism/prism.js");
        if (!disposed) (window as any).Prism?.highlightAllUnder(root);
        return (window as any).Prism;
      };
      const dispose = (window as any).TxWikiBlocks?.enhance(root, {
        t: (es: string, en: string) => t(en || es),
        space,
        language: lang,
        publicContent: true,
        request: api,
        assetUrl,
        pageHref: (p: any) => pageUrl(space, p.slug),
        highlight,
        codeBlock: (window as any).TxWikiEditorConfig?.codeBlock,
      });
      if (typeof dispose === "function") cleanups.push(dispose);
      root.querySelectorAll("pre").forEach((pre) => {
        if (pre.closest('.wiki-code-group') || pre.matches('[data-diagram]')) return;
        const existing = pre.querySelector<HTMLButtonElement>("[data-copy-document-code]");
        const button = existing || document.createElement("button");
        button.type = "button";
        button.dataset.copyDocumentCode = "true";
        button.className = "document-copy";
        button.textContent = t("Copy");
        button.setAttribute("aria-label", t("Copy code"));
        button.onclick = () => {
          const source = (pre.querySelector('code') || pre).cloneNode(true) as HTMLElement;
          source.querySelectorAll('button,[data-wiki-ui]').forEach(control => control.remove());
          navigator.clipboard
            ?.writeText(source.textContent || "")
            .then(() => notify(t("Copied")))
            .catch(() => notify(t("Could not copy the code."), true));
        };
        pre.append(button);
      });
      if (root.querySelector('pre code,.wiki-code-group')) await highlight();
    })().catch((e) => {
      if (!disposed) notify(e.message, true);
    });
    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
      (window as any).TxWikiBlocks?.dispose(root);
    };
  }, [html, page?.id, lang, translations]);
  const goSection = (id: string) => {
    const node = document.getElementById(id);
    for (let p = node?.parentElement; p; p = p.parentElement) {
      if (p.tagName === "DETAILS") (p as HTMLDetailsElement).open = true;
      (p as any).wikiActivate?.();
    }
    node?.scrollIntoView({
      block: "start",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    setActive(id);
    setTocOpen(false);
  };
  const pageTitle = (p: any) => String(localized(p.titles, lang, p.slug));
  const selectedSpace = spaces.find((item: any) => item.slug === space);
  const spaceTitle = (item: any) => String(localized(item?.titles, lang, item?.name || config.site.name));
  const support = config.site?.support || {},
    supportText = support.translations?.[lang] || {};
  const supportUrl = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    config.site?.supportUrl || "",
  )
    ? "mailto:" + config.site.supportUrl
    : safeHref(config.site?.supportUrl);
  const Sidebar = (
    <aside
      className={`sidebar scroll-panel ${menuOpen ? "drawer" : ""}`}
      aria-label={t("Documentation navigation")}
    >
      <DropdownMenu.Root open={spaceOpen} onOpenChange={setSpaceOpen}>
        <DropdownMenu.Trigger asChild>
        <Button
          variant="outline"
          className="space-selector"
          id="spaceDropdownButton"
        >
          <span className="space-icon">
            <ContentIcon value={selectedSpace?.icon} fallback={<BookOpen size={16} />} />
          </span>
          <span className="text-left">
            <strong>
              {spaceTitle(selectedSpace)}
            </strong>
            <small>{t("Public workspace")}</small>
          </span>
          <ChevronDown size={13} className="ml-auto" />
        </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="space-dropdown" id="spaceDropdownMenu" align="start" sideOffset={8} collisionPadding={12} aria-label={t('Documentation spaces')}>
            {spaces.map((s: any) => <DropdownMenu.Item key={s.slug} asChild>
              <a className="space-dropdown-item" href={pageUrl(s.slug)}><ContentIcon value={s.icon} fallback={<BookOpen size={16} />} /><span>{spaceTitle(s)}</span></a>
            </DropdownMenu.Item>)}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Button
        variant="outline"
        className="search-button"
        title={t("Search documentation")}
        onClick={() => setSearch(true)}
      >
        <Search size={16} />
        <span>{t("Search…")}</span>
        <kbd aria-hidden="true">⌘ K</kbd>
      </Button>
      <WikiNavigation pages={data?.pages || []} categories={data?.categories || []} currentSlug={page?.slug}
        currentCategory={page?.category_id} space={space} lang={lang} label={t('Sections')} emptyLabel={data ? t('No pages yet.') : ''} />
      {support.enabled !== false && (
        <div className="support-card" id="supportCard" style={supportStyle(support.background || '#171b2b', support.background ? support.backgroundEnd : '#15161b')}>
          <LifeBuoy size={17} />
          <h4 id="supportTitle">{supportText.title || t("Need a hand?")}</h4>
          <p>
            {supportText.description ||
              t("Find answers and guidance in the documentation.")}
          </p>
          <Button
            variant="outline"
            id="supportLink"
            style={supportStyle(support.buttonBackground || '#813cf0', support.buttonBackground ? support.buttonBackgroundEnd : '#514ee4')}
            onClick={() =>
              supportUrl
                ? window.open(supportUrl, "_blank", "noopener,noreferrer")
                : notify(t("The support contact has not been configured yet."))
            }
          >
            {supportText.button || t("Visit the help page")}
            <ArrowUpRight size={12} />
          </Button>
        </div>
      )}
    </aside>
  );
  const list = (data?.pages || []).filter(
      (p: any) => p.page_type !== "redirect" && p.publication_status !== 'draft',
    ),
    index = list.findIndex((p: any) => p.id === page?.id),
    previous = list[index - 1],
    next = list[index + 1];
  const jump =
    page?.page_type === "redirect" ? safeHref(page.redirect_url) : "";
  useEffect(() => {
    if (jump && new URL(jump).origin === location.origin)
      location.replace(jump);
  }, [jump]);
  const counts = data?.reactions || [],
    mine = data?.myReaction;
  const react = async (mood: string) => {
    if (reactionBusy || !page) return;
    setReactionBusy(true);
    try {
      const result = await send("/api/pages/" + page.id + "/reactions", {
        mood,
      });
      setData((old) => ({
        ...old,
        ...result,
        myReaction: result.myReaction || mood,
      }));
      notify(t("Reaction submitted."));
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setReactionBusy(false);
    }
  };
  return (
    <>
      <div className="mobile-wiki-bar">
        <Button variant="ghost" onClick={() => setMenuOpen(!menuOpen)}>
          <BookOpen size={14} />
          {t("Documentation")}
          <ChevronDown size={12} />
        </Button>
        <Button variant="ghost" onClick={() => setTocOpen(!tocOpen)}>
          <List size={14} />
          {t("On this page")}
        </Button>
      </div>
      {(menuOpen || tocOpen) && (
        <div
          className="drawer-backdrop"
          onClick={() => {
            setMenuOpen(false);
            setTocOpen(false);
          }}
        />
      )}
      <div className="wiki-grid">
        {Sidebar}
        <main
          ref={reading}
          className="reading-panel scroll-panel"
          id="main-content"
          tabIndex={-1}
        >
          <article className="article">
            <div className="breadcrumb">
              <a href="/" aria-label={t("Home")}>
                <Home size={12} />
              </a>
              <ChevronRight />
              <span>{spaceTitle(selectedSpace)}</span>
              <ChevronRight />
              <span className="current">{title || t("Documentation")}</span>
            </div>
            {error ? (
              <Callout title={t("Could not load the page")} error>
                {t(error)}
              </Callout>
            ) : !data ? (
              <Loading />
            ) : browse ? (
              <>
                <h1>{t("Documentation spaces")}</h1>
                <div className="quick-links">
                  {spaces.map((s: any) => (
                    <a key={s.slug} className="doc-card" href={pageUrl(s.slug)}>
                      <div className="card-icon">
                        <BookOpen size={16} />
                      </div>
                      <h3>
                        {spaceTitle(s)}
                        <ArrowUpRight />
                      </h3>
                      <p>{s.description || ""}</p>
                    </a>
                  ))}
                </div>
              </>
            ) : !page ? (
              <section id="pageErrorScreen"><Empty
                title={t("Page not found")}
                description={t("There is no page at this route in this space.")}
              /></section>
            ) : jump ? (
              <Callout title={t("External link")}>
                <a href={jump} rel="noopener noreferrer">
                  {t("Continue to")} {new URL(jump).hostname}
                </a>
              </Callout>
            ) : (
              <>
                {!/<h1[\s>]/i.test(html) && <h1>{title}</h1>}
                <div
                  id="article"
                  className="document-content"
                  ref={content}
                  dangerouslySetInnerHTML={{ __html: html }}
                />
                {!Number(page.is_wip) && (
                  <section
                    className={`feedback${previous || next ? "" : " feedback-without-nav"}`}
                    aria-label={t("Page feedback")}
                  >
                    <span>{t("Was this page helpful?")}</span>
                    <div className="flex gap-2">
                      {[
                        ["happy", "Yes", ThumbsUp],
                        ["neutral", "Somewhat", Minus],
                        ["sad", "No", ThumbsDown],
                      ].map(([mood, label, Icon]: any) => {
                        const count =
                          Number(
                            counts.find((r: any) => r.mood === mood)?.count,
                          ) || 0;
                        return (
                          <Button
                            key={mood}
                            variant="outline"
                            size="sm"
                            data-mood={mood}
                            aria-pressed={mine === mood}
                            disabled={reactionBusy}
                            onClick={() => react(mood)}
                          >
                            <Icon />
                            {t(label)}
                            <span>{count}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </section>
                )}
                {(previous || next) && (
                  <nav className="page-nav" aria-label={t("Page navigation")}>
                    {previous ? (
                      <a href={pageUrl(space, previous.slug)}>
                        <ArrowLeft />
                        <span>
                          <small>{t("Previous")}</small>
                          <strong>{pageTitle(previous)}</strong>
                        </span>
                      </a>
                    ) : (
                      <span />
                    )}
                    {next && (
                      <a href={pageUrl(space, next.slug)}>
                        <span>
                          <small>{t("Next")}</small>
                          <strong>{pageTitle(next)}</strong>
                        </span>
                        <ArrowRight />
                      </a>
                    )}
                  </nav>
                )}
              </>
            )}
            <Footer />
          </article>
        </main>
        <aside
          className={`toc scroll-panel ${tocOpen ? "drawer" : ""}`}
          aria-label={t("On this page")}
        >
          <h2>{t("On this page")}</h2>
          <nav className="toc-list">
            {headings.map((h) => (
              <button
                key={h.id}
                className={`${active === h.id ? "current" : ""} ${h.level === 3 ? "sub" : h.level > 3 ? "deep" : ""}`}
                aria-current={active === h.id ? "location" : undefined}
                onClick={() => goSection(h.id)}
              >
                {h.label}
              </button>
            ))}
          </nav>
          {page?.updated_at && (
            <div className="toc-info" id="lastEdited">
              <h2>{t("Last updated")}</h2>
              <p>{dateText(page.updated_at, lang, config.site.timeZone)}</p>
              {Number(page.updated_by) > 0 ? (
                <a
                  className="author-pill"
                  href={`/profile/${Number(page.updated_by)}`}
                >
                  <Avatar
                    name={page.updated_by_name}
                    src={page.updated_by_avatar}
                  />
                  {page.updated_by_name}
                </a>
              ) : (
                <span className="author-pill">
                  <Avatar />
                  {page.updated_by_name || t("System")}
                </span>
              )}
            </div>
          )}
          {page?.tags?.length > 0 && (
            <div className="toc-info" id="articleTags">
              <h2>{t("Tags")}</h2>
              {page.tags.map((value: string) => (
                <button
                  className="tag"
                  data-article-tag={value}
                  key={value}
                  onClick={() => {
                    setTag(value);
                    setSearch(true);
                  }}
                >
                  {value}
                </button>
              ))}
            </div>
          )}
          <div className="toc-info">
            <p className="flex items-center gap-2">
              <Globe size={12} />
              {t("Public documentation")}
            </p>
          </div>
        </aside>
      </div>
      {search && (
        <Modal
          id="searchDialog"
          title={t("Search documentation")}
          onClose={() => setSearch(false)}
        >
          <label className="field">
            <span className="field-label">{t("Search documentation")}</span>
            <input
              id="searchInput"
              autoFocus
              value={query}
              onChange={(e) => { setQuery(e.target.value); setResults(null); setSearchIndex(0); pendingSearchEnter.current = false; }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  setSearchIndex(index => Math.max(0, Math.min((results?.results?.length || 1) - 1, index + (event.key === 'ArrowDown' ? 1 : -1))));
                }
                if (event.key === 'Enter' && (query.trim() || tag)) {
                  event.preventDefault();
                  const selected = results?.results?.[searchIndex];
                  if (selected) location.assign(pageUrl(space, selected.slug));
                  else if (!results) pendingSearchEnter.current = true;
                }
              }}
              placeholder={t("Search docs…")}
            />
          </label>
          <div className="search-filters">
            {(results?.tags || []).map((value: string) => (
              <Button
                key={value}
                variant={tag === value ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={tag === value}
                data-search-tag={value}
                onClick={() => setTag(tag === value ? "" : value)}
              >
                {value}
              </Button>
            ))}
          </div>
          <div className="search-results" id="searchSuggestions" aria-live="polite">
            {!results ? (
              <Loading />
            ) : !query && !tag ? (
              <p>{t("Start typing to search.")}</p>
            ) : !results.results?.length ? (
              <Empty title={t("No results.")} />
            ) : (
              results.results.map((item: any, index: number) => (
                <a
                  key={item.slug}
                  className={`search-result ${index === searchIndex ? 'highlighted' : ''}`}
                  href={pageUrl(space, item.slug)}
                >
                  <FileText size={17} />
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.excerpt || item.description || ""}</p>
                  </div>
                  <ArrowRight size={15} />
                </a>
              ))
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
