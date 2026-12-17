import { api } from "@wiki-client/api";
import { localize } from "@/data/live-wiki";
import type { AdminView } from "./navigation";
import type { AdminRow } from "./fixtures";

type Texts = Record<string, string>;
type Page = { id: number; slug: string; titles: Texts; category_id?: number; is_wip?: number; publication_status?: string };
type Category = { id: number; names: Texts; parent_id?: number; icon?: string; is_open?: number };
type User = { id: number; username: string; email: string; role: string; verified_at?: string; isPrimaryAdmin?: boolean };
type Space = { slug: string; name: string; titles?: Texts; icon?: string; logo?: string };
type RouteLink = { id: string; labels?: Texts; names?: Texts; title?: string; url?: string; href?: string };
type AccountProvider = { provider: string; name?: string; redirectUri?: string };
type Role = { roleKey: string; name: string; protected?: boolean };
type Result = {
  pages?: Page[]; categories?: Category[]; homePageSlug?: string; users?: User[]; roles?: Role[];
  spaces?: Space[]; languages?: string[]; languageCatalog?: Record<string, string>; registrationEnabled?: boolean;
  links?: RouteLink[]; connections?: AccountProvider[]; providers?: AccountProvider[];
};

export const liveLists = new Set<AdminView>(["spaces", "pages", "categories", "users", "roles", "languages", "connections", "header-links"]);

export async function loadAdminList(view: AdminView, space: string, lang: string, signal: AbortSignal) {
  const config = view === "spaces" || view === "languages";
  const data = await api<Result>(config ? "/api/config" : `/api/admin/${view}`, { space, signal, adminView: true });
  const rows: AdminRow[] = [];
  const names = data.categories || [];
  if (view === "pages") for (const row of data.pages || []) {
    const category = names.find(item => item.id === row.category_id);
    const home = row.slug === data.homePageSlug;
    rows.push({
      id: String(row.id), slug: row.slug, name: localize(row.titles, lang) || row.slug,
      detail: category ? localize(category.names, lang) : "Sin categoría",
      status: home ? "Inicio" : row.publication_status === "draft" ? "Borrador" : "Publicada",
      wip: Boolean(row.is_wip),
      protected: home,
    });
  }
  if (view === "categories") for (const row of names) {
    const parent = names.find(item => item.id === row.parent_id);
    rows.push({
      id: String(row.id), name: localize(row.names, lang), detail: parent ? localize(parent.names, lang) : "Sin categoría superior",
      status: "", names: row.names, parentId: String(row.parent_id || ""), icon: row.icon || "fa-folder", isOpen: Boolean(row.is_open),
    });
  }
  if (view === "spaces") for (const row of data.spaces || []) rows.push({
    id: row.slug, name: localize(row.titles, lang) || row.name, detail: row.slug, status: row.slug === "main" ? "Principal" : "",
    protected: row.slug === "main", names: row.titles || {}, icon: row.icon || "none", logo: row.logo || "",
  });
  if (view === "users") for (const row of data.users || []) rows.push({
    id: String(row.id), name: row.username, detail: row.email, status: data.roles?.find(role => role.roleKey === row.role)?.name || row.role,
    protected: Boolean(row.isPrimaryAdmin), verified: Boolean(row.verified_at),
  });
  if (view === "roles") for (const row of data.roles || []) rows.push({ id: row.roleKey, name: row.name, detail: "", status: "", protected: Boolean(row.protected) });
  if (view === "languages") for (const code of data.languages || []) rows.push({
    id: code, name: new Intl.DisplayNames([code], { type: "language" }).of(code) || code, detail: code, status: "Instalado",
  });
  if (view === "header-links") for (const row of data.links || []) rows.push({
    id: row.id, name: localize(row.labels || row.names, lang) || row.title || row.id, detail: row.url || row.href || "", status: "",
  });
  if (view === "connections") for (const row of data.connections || []) rows.push({
    id: row.provider, name: row.name || data.providers?.find(item => item.provider === row.provider)?.name || row.provider,
    detail: row.provider, status: "Configurado",
  });
  return { rows, roles: data.roles || [] };
}
