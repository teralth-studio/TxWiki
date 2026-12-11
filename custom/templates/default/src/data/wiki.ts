import { useQuery } from "@tanstack/react-query";
import { api, safeLink, translated, localImage } from "@/lib/api";
import { useSite } from "./site";
import type { User } from "./users";

export type Block =
  | { t: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { t: "p"; text: string }
  | { t: "ul" | "ol"; items: string[] }
  | { t: "code"; lang: string; code: string; name?: string }
  | { t: "callout"; kind: "info" | "success" | "warning" | "error"; title: string; text: string }
  | { t: "steps"; items: { title: string; text: string }[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "cards"; items: { title: string; text: string; to: string }[] }
  | { t: "endpoint"; method: "GET" | "POST" | "PUT" | "DELETE"; path: string; summary: string };

export type Attachment = { name: string; size: string; url?: string; kind: "pdf" | "zip" | "file" };
export type Page = {
  path: string;
  id?: number;
  html?: string;
  language?: string;
  myReaction?: string | null;
  redirect?: string;
  author?: Pick<User, "id" | "name" | "avatar">;
  neighbours?: { prev?: Page; next?: Page };
  space: string;
  kind: "article" | "cover" | "flat";
  title: string;
  categoryTrail?: { id: number; title: string }[];
  summary: string;
  tags: string[];
  updatedBy: string;
  updatedAt: string;
  wip?: boolean;
  attachments?: Attachment[];
  reactions: [number, number, number];
  /** Special body rendered by a component instead of blocks. */
  body?: "catalog";
  blocks: Block[];
};

export type TreeNode = { title: string; path?: string; icon?: string; expanded?: boolean; children?: TreeNode[] };
export type Space = {
  slug: string;
  name: string;
  description: string;
  /** "logo" = uploaded logo, "icon" = picked icon, "none" = initials fallback */
  mark: "logo" | "icon" | "none";
  icon?: string;
  logo?: string;
  home: string;
  tree: TreeNode[];
};

export type SpaceRecord = { slug: string; name: string; titles?: Record<string,string>; logo?: string; icon?: string };
type PageRecord = {
  id: number; slug: string; titles: Record<string,string>; content?: Record<string,string>;
  page_type?: string; publication_status?: string; redirect_url?: string; category_id?: number; icon?: string; tags?: string[];
  updated_at?: string; updated_by?: number; updated_by_name?: string; updated_by_avatar?: string; is_wip?: number;
};
type Category = { id: number; parent_id?: number; names: Record<string,string>; icon?: string; is_open?: number };
export type Reaction = { mood: string; count: number };
type Collection = {
  pages?: PageRecord[]; page?: PageRecord | null; categories?: Category[];
  homePageSlug?: string; myReaction?: string | null; reactions?: Reaction[];
};
export const moods = ["happy", "neutral", "sad"];
export function reactionCounts(items: Reaction[] = []): Page["reactions"] {
  const count = (mood: string) => Number(items.find(item => item.mood === mood)?.count) || 0;
  return [count("happy"), count("neutral"), count("sad")];
}

export function pagePath(space: string, slug = "", home?: string) {
  return [space === "main" ? "" : space, slug === home ? "" : slug].filter(Boolean).join("/");
}

function toSpace(row: SpaceRecord, lang: string): Space {
  const logo = localImage(row.logo);
  return {
    slug: row.slug, name: translated(row.titles, lang) || row.name, description: "",
    mark: logo ? "logo" : row.icon && row.icon !== "none" ? "icon" : "none",
    ...(row.icon ? { icon: row.icon } : {}), logo, home: pagePath(row.slug), tree: [],
  };
}
export function useSpaces(lang: string) {
  return useSite(lang).spaces.map(row => toSpace(row, lang));
}

export function useWiki(space: string, slug: string | undefined, lang: string, navigation = false) {
  const query = useQuery({
    queryKey: ["wiki-article", space, slug, navigation],
    queryFn: ({ signal }) => api<Collection>(navigation
      ? "/api/navigation/" + encodeURIComponent(slug || "")
      : "/api/pages" + (slug ? "?slug=" + encodeURIComponent(slug) : ""), { space, signal }),
    staleTime: 20_000,
    retry: false,
  });
  const data = query.data;
  const pages = (data?.pages || []).filter(row => row.publication_status !== "draft");
  const cats = data?.categories || [];
  const buildPage = (row: PageRecord): Page => {
    const language = [lang, lang.split("-")[0] || lang, "en", ...Object.keys(row.content || {})].find(key => row.content?.[key]) || lang;
    return {
      id: row.id, path: navigation ? "navigation/" + slug : pagePath(space, row.slug, data?.homePageSlug), space,
      kind: navigation ? "flat" : row.slug === data?.homePageSlug ? "cover" : "article",
      title: translated(row.titles, lang) || row.slug, summary: "",
      html: row.content?.[language] || "", language,
      tags: row.tags || [], updatedBy: String(row.updated_by ?? ""), updatedAt: row.updated_at || "",
      ...(row.updated_by_name ? { author: { id: String(row.updated_by || ""), name: row.updated_by_name, avatar: localImage(row.updated_by_avatar) } } : {}),
      wip: Boolean(row.is_wip), reactions: reactionCounts(data?.reactions), myReaction: data?.myReaction || null, blocks: [],
      redirect: row.page_type === "redirect" ? safeLink(row.redirect_url) : "",
    };
  };
  function leaves(parent?: number): TreeNode[] {
    return pages.filter(row => Number(row.category_id || 0) === (parent || 0)).map(row => ({
      title: translated(row.titles, lang) || row.slug, path: pagePath(space, row.slug, data?.homePageSlug),
      ...(row.icon ? { icon: row.icon } : {}),
    }));
  }
  function branches(parent: number, ancestors = new Set<number>()): TreeNode[] {
    return cats.filter(row => Number(row.parent_id || 0) === parent && !ancestors.has(row.id)).map(row => ({
      title: translated(row.names, lang), ...(row.icon ? { icon: row.icon } : {}),
      expanded: Number(row.is_open) === 1, children: [...leaves(row.id), ...branches(row.id, new Set([...ancestors, row.id]))],
    }));
  }
  const page = data?.page && data.page.publication_status !== "draft" ? buildPage(data.page) : null;
  if (page && data?.page && !navigation) {
    const byId = new Map(cats.map(category => [Number(category.id), category]));
    const seen = new Set<number>();
    const trail: NonNullable<Page["categoryTrail"]> = [];
    let categoryId = Number(data.page.category_id);
    while (categoryId && !seen.has(categoryId)) {
      const category = byId.get(categoryId);
      if (!category) break;
      seen.add(categoryId);
      const title = translated(category.names, lang);
      if (title) trail.push({ id: categoryId, title });
      categoryId = Number(category.parent_id);
    }
    page.categoryTrail = trail.reverse();
    const i = pages.findIndex(row => row.id === page.id);
    const prev = pages[i-1], next = i >= 0 ? pages[i+1] : undefined;
    page.neighbours = { ...(prev ? { prev: buildPage(prev) } : {}), ...(next ? { next: buildPage(next) } : {}) };
  }
  return { ...query, page, tree: [...leaves(), ...branches(0)] };
}

export function flattenTree(nodes: TreeNode[]): string[] {
  return nodes.flatMap(node => [...(node.path === undefined ? [] : [node.path]), ...flattenTree(node.children || [])]);
}
export const slugify = (text: string) => text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
