import { useState } from "react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Save, Send, X } from "lucide-react";
import { toast } from "sonner";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { localize } from "@/data/live-wiki";
import { type EditorBlock } from "@/data/admin/blocks";
import { EditorialTranslations, useT } from "@/lib/prefs";
import { Prose } from "@/components/blocks/basic";
import { EditorBlockView } from "@/components/blocks/editor-blocks";
import { encodeEditorBlock } from "@/components/blocks/article-content";
import { isRichText, readEditorDocument } from "./editor-document";
import { BlockEditor } from "./editor";
import { Heading } from "./shell";
import { adminConfigQuery } from "./live-settings";
import { Badge, Button, ConfirmDialog, Field, LeaveGuard, Notice, Section, Toggle } from "./ui";

type Details = {
  slug: string; titles: Record<string, string>; content: Record<string, string>; category_id?: number;
  icon?: string; page_type?: string; redirect_url?: string; publication_status?: string; tags?: string[]; is_wip?: number;
};
type Category = { id: number; names: Record<string, string> };

export function PageForm({ existing }: { existing: boolean }) {
  const { t, lang } = useAdmin();
  const { id } = useParams({ strict: false }) as { id?: string };
  const space = (useSearch({ strict: false }) as { space?: string }).space || "main";
  const config=useQuery(adminConfigQuery);
  const invalidId=existing&&(!id||!/^[1-9]\d{0,14}$/.test(id));
  const invalidSpace=config.data?.spaces&&!config.data.spaces.some(item=>item.slug===space);
  const pages = useQuery({
    queryKey: ["admin-pages", space],
    queryFn: ({ signal }) => api<{ pages: { id: number; slug: string }[]; categories: Category[] }>("/api/admin/pages", { space, signal }),
    enabled:!invalidId&&!invalidSpace&&!config.isPending,retry:false,
  });
  const routeSlug = pages.data?.pages.find(row => String(row.id) === id)?.slug;
  const page = useQuery({
    queryKey: ["admin-page", space, routeSlug],
    queryFn: ({ signal }) => api<{ page: Details }>(`/api/admin/pages/${encodeURIComponent(routeSlug || "")}`, { space, signal }),
    enabled: existing && pages.isSuccess && Boolean(routeSlug),
    retry: false,
  });
  if(invalidId||invalidSpace||existing&&pages.isSuccess&&!routeSlug)return <Notice error>{t("La página no existe.")}</Notice>;
  const error = config.error || pages.error || page.error;
  if (error) return <Notice error>{error.message}</Notice>;
  if (pages.isPending || (existing && page.isPending)) return <div className="tx-skel h-64" aria-label={t("Cargando")} />;
  return <Fields key={`${space}:${routeSlug || "new"}`} space={space} lang={lang} page={page.data?.page} categories={pages.data.categories} />;
}

function Fields({ space, lang, page, categories }: { space: string; lang: string; page?: Details | undefined; categories: Category[] }) {
  const { t } = useAdmin();
  const cache = useQueryClient();
  const translate = useT();
  const [language, setLanguage] = useState(lang);
  const [titles, setTitles] = useState(page?.titles || {});
  const [allBlocks,setAllBlocks] = useState<Record<string,EditorBlock[]>>(() =>
    Object.fromEntries(Object.entries(page?.content || {}).map(([locale, html]) => [locale, readEditorDocument(html)])));
  const blocks=allBlocks[language]||[];
  const [kind, setKind] = useState(page?.page_type === "redirect" ? "Redirección" : "Contenido");
  const [url, setUrl] = useState(page?.redirect_url || "");
  const [icon, setIcon] = useState(page?.icon || "");
  const [category, setCategory] = useState(String(page?.category_id || ""));
  const [wip, setWip] = useState(Boolean(page?.is_wip));
  const [tags, setTags] = useState(page?.tags || []);
  const [tag, setTag] = useState("");
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editorPending, setEditorPending] = useState(false);
  const [slug, setSlug] = useState(page?.slug);
  const [status, setStatus] = useState(page?.publication_status === "draft" ? "Borrador" : page ? "Publicada" : "Nueva");
  const [error, setError] = useState("");
  const title = titles[language] || "";
  const categoryOptions = [{ id: "", label: "Sin categoría" }, ...categories.map(row => ({ id: String(row.id), label: localize(row.names, language) }))];

  function renderDocument(document: EditorBlock[]) {
    function renderBlock(block: EditorBlock): string {
      return encodeEditorBlock(block, renderToStaticMarkup(
        <QueryClientProvider client={cache}><EditorialTranslations value={translate}>
          <Prose><EditorBlockView blockId={block.id} name={block.name} values={block.values}/></Prose>
        </EditorialTranslations></QueryClientProvider>
      ), renderBlock);
    }
    return document.map(block => isRichText(block) ? block.values["HTML"] || "" : renderBlock(block)).join("");
  }

  async function save(draft: boolean) {
    if (busy || editorPending) return;
    const target = slug || title.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    if (!title.trim() || !target) { setError(t("El título es obligatorio.")); return; }
    setConfirm(false);
    setError("");
    setBusy(true);
    try {
      const nextContent = Object.fromEntries(Object.entries(allBlocks).map(([locale, document]) => [locale, renderDocument(document)]));
      await api(`/api/admin/pages/${encodeURIComponent(target)}`, {
        method: "PUT", space,
        body: { titles, content: nextContent, categoryId: category || null, icon, redirectUrl: url, tags,
          pageType: kind === "Redirección" ? "redirect" : "content", publicationStatus: draft ? "draft" : "published", isWip: wip },
      });
      setSlug(target);
      setStatus(draft ? "Borrador" : "Publicada");
      setDirty(false);
      await cache.invalidateQueries({ queryKey: ["admin-pages", space] });
      toast.success(t(draft ? "Borrador guardado" : "Cambios guardados"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  function addTag() {
    const value = tag.trim();
    if (value && !tags.includes(value) && tags.length < 20) { setTags([...tags, value]); setDirty(true); }
    setTag("");
  }

  return <>
    <Heading title={page ? "Editar página" : "Crear página"}><Badge>{dirty ? "Cambios pendientes" : status}</Badge></Heading>
    <Section title="Ajustes de página">
      <div className="admin-grid">
        <Field label="Idioma" disabled={busy || editorPending} value={language === "es" ? "Español" : language === "en" ? "English" : language}
          options={[...new Set(["Español", "English", ...Object.keys(titles).filter(code => code !== "en" && code !== "es")])]}
          onChange={value => { setLanguage(value === "Español" ? "es" : value === "English" ? "en" : value); }} />
        <Field label="Título" value={title} onChange={value => { setTitles({ ...titles, [language]: value }); setDirty(true); }} required />
        <Field label="Icono" value={icon} onChange={value => { setIcon(value); setDirty(true); }} />
        <Field label="Tipo de página" disabled={busy || editorPending} value={kind} options={["Contenido", "Redirección"]} onChange={value => { setKind(value); setDirty(true); }} />
        {kind === "Contenido" ? <Field label="Categoría" options={categoryOptions.map(option => option.label)}
          value={categoryOptions.find(option => option.id === category)?.label || "Sin categoría"}
          onChange={value => { setCategory(categoryOptions.find(option => option.label === value)?.id || ""); setDirty(true); }} />
          : <Field label="URL de destino" type="url" value={url} onChange={value => { setUrl(value); setDirty(true); }} required />}
      </div>
      {kind === "Contenido" ? <>
        <div className="admin-field">
          <span className="font-medium">{t("Etiquetas")}</span>
          <div className="flex flex-wrap gap-2">{tags.map(value => <span key={value} className="admin-badge gap-1">{value}<Button variant="ghost" size="icon" className="size-5" aria-label={t("Eliminar etiqueta")} onClick={() => { setTags(tags.filter(item => item !== value)); setDirty(true); }}><X /></Button></span>)}</div>
          <div className="flex gap-2"><input className="admin-input" aria-label={t("Etiquetas")} maxLength={50} value={tag} onChange={event => setTag(event.target.value)} /><Button variant="outline" disabled={!tag.trim()} onClick={addTag} aria-label={t("Añadir etiqueta")}><Plus /></Button></div>
        </div>
        <Toggle label="WIP (muestra un aviso de mantenimiento)" checked={wip} onChange={value => { setWip(value); setDirty(true); }} />
      </> : null}
    </Section>
    {kind === "Contenido" ? <div className="pb-7"><BlockEditor key={language} initial={blocks} renderDocument={renderDocument}
      onPendingChange={setEditorPending}
      onBlocksChange={next => { setAllBlocks(previous=>({...previous,[language]:next})); setDirty(true); }} /></div> : null}
    {error ? <Notice error>{error}</Notice> : null}
    <div className="admin-actions border-t pt-6">
      <Button variant="ghost" asChild><Link to="/admin/pages" search={{ space }}><ArrowLeft />{t("Atrás")}</Link></Button>
      <Button variant="outline" asChild><Link to="/admin/pages" search={{ space }}>{t("Cancelar")}</Link></Button>
      <span className="flex-1" />
      <Button variant="outline" disabled={busy || editorPending} onClick={() => void save(true)}><Save />{t("Guardar borrador")}</Button>
      <Button disabled={busy || editorPending} onClick={() => setConfirm(true)}><Send />{t("Publicar")}</Button>
    </div>
    <LeaveGuard dirty={dirty} />
    <ConfirmDialog open={confirm} title="¿Publicar la página?" description="La página quedará visible para los lectores del espacio." confirm="Publicar"
      onConfirm={() => void save(false)} onCancel={() => setConfirm(false)} />
  </>;
}
