import { useQuery } from "@tanstack/react-query";
import { readConfig, readWiki, readWikiNavigation } from "@wiki-client/endpoints";
import { usePrefs } from "@/lib/prefs";
import type { Language } from "@/lib/i18n";
import type { Page, Space, TreeNode } from "./wiki";

type Localized = Record<string, string>;
type SpaceRow = { slug: string; name: string; titles?: Localized; icon?: string; logo?: string };
type PageRow = {
  id: number; slug: string; titles: Localized; content?: Localized; tags?: string[];
  category_id?: number; icon?: string; is_wip?: number; page_type?: string; redirect_url?: string; publication_status?: string;
  updated_at?: string; updated_by?: number; updated_by_name?: string;
};
type CategoryRow = { id: number; parent_id?: number; names: Localized; icon?: string; is_open?:number };
type WikiNavigation = { pages?: PageRow[]; categories?: CategoryRow[]; homePageSlug?: string | null };
export type WikiResult = WikiNavigation & {
  page?: PageRow | null; reactions?: { mood: string; count: number }[]; myReaction?: string | null;
};
export type SiteLink = { url: string; titles?: Localized; icon?: string; id?: string; kind?: string; type?: string };
export type SiteSupport = { enabled?: boolean; background?: string; backgroundEnd?: string; buttonBackground?:string; buttonBackgroundEnd?:string; translations?: Record<string,{title:string;description:string;button:string}> };
export type SiteLayout = { pagination?: boolean; reactions?: boolean; announcement?:{enabled:boolean;style:string;message:string;url:string;label:string}; links?: SiteLink[]; social?: {network:string;url:string}[] };
export function siteHref(path: string | undefined, email = false) {
  if (!path || /[\u0000-\u0020\\]/.test(path)) return "";
  if (path.startsWith("/") && !path.startsWith("//")) return path;
  try {
    const url = new URL(path);
    if ((["http:", "https:"].includes(url.protocol) || email && url.protocol === "mailto:") && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}
export type PublicCaptcha = { enabled: boolean; provider: "turnstile" | "hcaptcha" | "recaptcha"; variant: string; siteKey: string };
export type SiteConfig = {
  captcha?: PublicCaptcha;
  theme?: {slug:string;stylesheet?:string;values?:Record<string,string>};
  headerLinks?: SiteLink[];
  site?: { name?: string; logo?:string; favicon?:string; appearance?:{logoLight?:string;logoDark?:string}; timeZone?: string; supportUrl?: string; sidebarLabel?: string; wipContent?: Localized; support?: SiteSupport; layout?: SiteLayout; seo?: Record<string, unknown>; analytics?: { enabled?: boolean; measurementId?: string }; robots?: string };
  spaces?: SpaceRow[]; languages?: string[]; languageCatalog?: Language[]; registrationEnabled?: boolean; registrationValidation?:{required:boolean;smtpAvailable:boolean};
};

export const wikiConfigQuery = {
  queryKey: ["wiki-config"],
  queryFn: ({ signal }: { signal: AbortSignal }) => readConfig<SiteConfig>({ signal }),
  staleTime: 60_000, retry: false,
};
export const localize = (text: Localized | undefined, lang: string) =>
  text?.[lang] || text?.[lang.split("-")[0] ?? lang] || text?.["en"] || Object.values(text || {})[0] || "";
export const wikiPath = (space: string, slug?: string, home?: string | null) =>
  [space === "main" ? "" : space, slug === home ? "" : slug].filter(Boolean).map(part => encodeURIComponent(part!)).join("/");
export const moods = ["happy", "neutral", "sad"] as const;
export function getCounts(reactions: WikiResult["reactions"]): Page["reactions"] {
  return moods.map(mood => Number(reactions?.find(item => item.mood === mood)?.count) || 0) as Page["reactions"];
}
export function useLiveSpaces() {
  const { lang } = usePrefs();
  const { data } = useQuery(wikiConfigQuery);
  return (data?.spaces || []).map<Space>(space => ({
    slug: space.slug, name: localize(space.titles, lang) || space.name, description: "",
    mark: space.logo ? "logo" : space.icon&&space.icon!=="none" ? "icon" : "none",
    ...(space.icon ? {icon:space.icon}:{}),...(space.logo?{logo:space.logo}:{}),home:wikiPath(space.slug),tree:[],
  }));
}
export function useLivePage(space: string, slug?: string, navigation = false, enabled = true) {
  return useQuery({
    queryKey: ["wiki-page", space, slug, navigation],
    queryFn: ({ signal }) => readWiki<WikiResult>(navigation, slug, { space, signal }),
    enabled, retry: false,
  });
}
export function useWikiNavigation(space: string, enabled: boolean) {
  return useQuery({
    queryKey: ["wiki-navigation", space],
    queryFn: ({ signal }) => readWikiNavigation<WikiNavigation>({ space, signal }),
    enabled, staleTime: 60_000, retry: false,
  });
}

function byParent<T>(items: T[], parentOf: (item: T) => number | undefined) {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const parent = Number(parentOf(item)) || 0;
    const siblings = groups.get(parent);
    if (siblings) siblings.push(item);
    else groups.set(parent, [item]);
  }
  return groups;
}

export function wikiTree(space: string, data: WikiNavigation, lang: string) {
  const pages = byParent((data.pages ?? []).filter(page => page.publication_status !== "draft"), page => page.category_id);
  const categories = byParent(data.categories ?? [], category => category.parent_id);
  function branch(parent: number, visited: ReadonlySet<number>): TreeNode[] {
    const leaves = (pages.get(parent) || []).map<TreeNode>(page => ({
      title: localize(page.titles, lang) || page.slug, ...(page.icon ? { icon: page.icon } : {}), path: wikiPath(space, page.slug, data.homePageSlug),
    }));
    const children = (categories.get(parent) || []).filter(category => !visited.has(category.id));
    return [...leaves, ...children.map(category => ({
      title: localize(category.names, lang), expanded:Number(category.is_open) === 1,
      ...(category.icon?.startsWith("/media/")?{logo:category.icon}:category.icon?{icon:category.icon}:{}),
      children: branch(category.id, new Set([...visited, category.id])),
    }))];
  }
  return branch(0, new Set());
}
function collectLinks(tree: TreeNode[]): { path: string; title: string }[] {
  return tree.flatMap(node => [
    ...(node.path === undefined ? [] : [{ path: node.path, title: node.title }]),
    ...collectLinks(node.children || []),
  ]);
}
export function toPage(space: string, data: WikiResult, lang: string, tree: TreeNode[], navigation?: string): Page | null {
  const page = data.page;
  if (!page) return null;
  const path = navigation ? "navigation/" + encodeURIComponent(navigation) : wikiPath(space, page.slug, data.homePageSlug);
  const links = collectLinks(tree);
  const position = links.findIndex(link => link.path === path);
  const trail: string[] = [];
  const visited = new Set<number>();
  let category = Number(page.category_id);
  while (category && !visited.has(category)) {
    visited.add(category);
    const entry = data.categories?.find(item => item.id === category);
    if (!entry) break;
    trail.unshift(localize(entry.names, lang));
    category = Number(entry.parent_id);
  }
  return {
    id: page.id, path, space, kind: navigation ? "flat" : page.slug === data.homePageSlug ? "cover" : "article",
    title: localize(page.titles, lang) || page.slug, summary: "", tags: page.tags || [],
    updatedBy: String(page.updated_by || ""), updatedAt: page.updated_at || "", authorName: page.updated_by_name,
    html: localize(page.content, lang), categoryTrail: trail, wip: Boolean(page.is_wip),
    blocks: [], reactions: getCounts(data.reactions), myReaction: data.myReaction,
    neighbours: position < 0 ? {} : { prev: links[position - 1], next: links[position + 1] },
    redirect: page.page_type === "redirect" ? siteHref(page.redirect_url)||undefined : undefined,
  };
}
