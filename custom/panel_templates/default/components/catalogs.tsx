import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Download, Save } from "lucide-react";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { viewTitle } from "@/data/admin/navigation";
import { Heading } from "./shell";
import { Badge, Button, ConfirmDialog, Field, LeaveGuard, Notice, SaveButton, Section, Toggle } from "./ui";
import { adminConfigQuery } from "./live-settings";
import { BlockEditor } from "./editor";
import { readEditorDocument } from "./editor-document";
import { useEditorDocumentRenderer } from "./editor-document-renderer";
import type { EditorBlock } from "@/data/admin/blocks";

type Role = {roleKey?:string; name:string; color:string; permissions:string[]; isSystem?:boolean};
type Language = {code:string; name:string; enabled:boolean; fallback?:boolean; previousCode?:string};
type HeaderLink = {id?:string; titles:Record<string,string>; url:string; icon?:string; external:boolean; type?:string; content?:Record<string,string>};
type Theme = {slug:string;name:string;version:string;author:string; values?:Record<string,unknown>};
type View = "roles"|"languages"|"header-links"|"themes";
type Catalog = {roles?:Role[];links?:HeaderLink[];themes?:Theme[];active?:string};

function useWrite() {
  const cache=useQueryClient();
  const {t}=useAdmin();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function write(operation:()=>Promise<unknown>, onSuccess?:()=>void) {
    if(busy)return;
    setBusy(true);setError("");
    try {
      await operation();
      await Promise.all(["admin-catalog","admin-config","wiki-config","admin-list","wiki-navigation","wiki-page"].map(key=>cache.invalidateQueries({queryKey:[key]})));
      onSuccess?.();toast.success(t("Cambios guardados"));
    } catch (reason) {setError(reason instanceof Error?reason.message:String(reason));}
    finally {setBusy(false);}
  }
  return {busy,error,write};
}

export function CatalogScreen({view}:{view:View}) {
  const config=useQuery(adminConfigQuery);
  const list=useQuery({queryKey:["admin-catalog",view],queryFn:({signal})=>api<Catalog>("/api/admin/"+view,{signal}),enabled:view!=="languages",retry:false});
  if(view==="languages")return <><Heading title={viewTitle(view)}/>{config.error?<Notice error>{config.error.message}</Notice>:config.data?<Languages entries={(config.data as {languageCatalog?:Language[]}).languageCatalog||[]}/>:<div className="tx-skel h-52"/>}</>;
  if(list.error)return <Notice error>{list.error.message}</Notice>;
  if(!list.data)return <div className="tx-skel h-52"/>;
  return <><Heading title={viewTitle(view)}/>{view==="roles"?<Roles entries={list.data.roles||[]}/>:view==="themes"?<Themes entries={list.data.themes||[]} active={list.data.active||""}/>:<Navigation entries={list.data.links||[]} locales={config.data?.languages||["en"]}/>}</>;
}

function Roles({entries}:{entries:Role[]}) {
  const {t}=useAdmin();
  const {busy,error,write}=useWrite();
  const [draft,setDraft]=useState<Role|null>(null);
  const [remove,setRemove]=useState<Role|null>(null);
  const options=entries.find(role=>role.roleKey==="administrator")?.permissions||[];
  const save=(roles:Role[],done?:()=>void)=>write(()=>api("/api/admin/roles",{method:"PUT",body:{roles}}),done);
  return <Section title="Roles">
    {error&&<Notice error>{error}</Notice>}
    {draft?<form className="space-y-3" onSubmit={event=>{
      event.preventDefault();
      void save(draft.roleKey?entries.map(role=>role.roleKey===draft.roleKey?draft:role):[...entries,draft],()=>setDraft(null));
    }}><fieldset disabled={busy} className="space-y-4">
      <Field label="Nombre" value={draft.name} onChange={name=>setDraft({...draft,name})} required/>
      <Field label="Color del badge" type="color" value={draft.color} onChange={color=>setDraft({...draft,color})}/>
      {!draft.isSystem&&<div className="admin-grid">{options.map(permission=><Toggle key={permission} label={permission} checked={draft.permissions.includes(permission)} onChange={enabled=>setDraft({...draft,permissions:enabled?[...draft.permissions,permission]:draft.permissions.filter(item=>item!==permission)})}/>)}</div>}
      <div className="admin-actions"><SaveButton disabled={busy}/><Button variant="outline" onClick={()=>setDraft(null)}>{t("Cancelar")}</Button></div>
    </fieldset></form>:<><div className="admin-actions"><Button onClick={()=>setDraft({name:"",color:"#7c8493",permissions:[]})}><Plus/>{t("Añadir rol")}</Button></div>
      {entries.map((role,index)=><div className="flex items-center justify-between gap-4 border-b py-3" key={role.roleKey||index}><span><span className="mr-2 inline-block size-2 rounded-full" style={{backgroundColor:role.color}}/>{role.name}</span><div className="flex gap-1">
        <Button variant="ghost" size="icon" aria-label={t("Editar")} onClick={()=>setDraft(role)}><Pencil/></Button>
        <Button variant="ghost" size="icon" aria-label={t("Eliminar")} disabled={role.isSystem} onClick={()=>setRemove(role)}><Trash2/></Button>
      </div></div>)}</>}
      <LeaveGuard dirty={Boolean(draft)}/>
      <ConfirmDialog open={Boolean(remove)} title="Confirmar eliminación" description={remove?.name||""} destructive onCancel={()=>setRemove(null)} onConfirm={()=>void save(entries.filter(role=>role.roleKey!==remove?.roleKey))}/>
  </Section>;
}

function Languages({entries}:{entries:Language[]}) {
  const {t}=useAdmin();
  const {busy,error,write}=useWrite();
  const [draft,setDraft]=useState<Language|null>(null);
  const [remove,setRemove]=useState<Language|null>(null);
  const [dictionary,setDictionary]=useState<{code:string;translations:Record<string,string>}|null>(null);
  const [search,setSearch]=useState("");
  const save=(languages:Language[],done?:()=>void)=>write(()=>api("/api/admin/languages",{method:"PUT",body:{languages}}),done);
  const editTranslations=(code:string)=>void api<{code:string;translations:Record<string,string>}>("/api/admin/languages/"+encodeURIComponent(code)+"/translations").then(value=>{setSearch("");setDictionary(value);}).catch(reason=>toast.error(reason.message));
  return <Section title="Idiomas">
    {error&&<Notice error>{error}</Notice>}
    {dictionary?<form className="space-y-4" onSubmit={event=>{
      event.preventDefault();
      void write(()=>api("/api/admin/languages/"+encodeURIComponent(dictionary.code)+"/translations",{method:"PUT",body:{translations:dictionary.translations}}),()=>setDictionary(null));
    }}><Field label="Buscar" value={search} onChange={setSearch}/>
    <div className="max-h-[55vh] overflow-auto">{Object.entries(dictionary.translations).filter(([key,value])=>(key+" "+value).toLowerCase().includes(search.toLowerCase())).map(([key,value])=><Field key={key} label={key} value={value} onChange={text=>setDictionary({...dictionary,translations:{...dictionary.translations,[key]:text}})}/>)}</div>
    <div className="admin-actions"><SaveButton disabled={busy}/><Button variant="outline" onClick={()=>setDictionary(null)}>{t("Cancelar")}</Button></div></form>:draft?<form className="space-y-4" onSubmit={event=>{
      event.preventDefault();
      const replace=draft.previousCode;
      const next=replace?entries.map(row=>row.code===replace?draft:row):[...entries,draft];
      void save(next.map(row=>draft.fallback?{...row,fallback:row.code===draft.code}:row),()=>setDraft(null));
    }}><Field label="Código de idioma" value={draft.code} onChange={code=>setDraft({...draft,code})} disabled={["en","es"].includes(draft.previousCode||"")} required/>
    <Field label="Nombre" value={draft.name} onChange={name=>setDraft({...draft,name})} required/>
    {draft.previousCode!=="en"&&<Toggle label="Habilitado" checked={draft.enabled} onChange={enabled=>setDraft({...draft,enabled,fallback:enabled&&Boolean(draft.fallback)})}/>}
    {draft.enabled&&<Toggle label="Predeterminado" checked={Boolean(draft.fallback)} onChange={fallback=>setDraft({...draft,fallback})}/>}
    <div className="admin-actions"><SaveButton disabled={busy}/><Button variant="outline" onClick={()=>setDraft(null)}>{t("Cancelar")}</Button></div>
    </form>:<><div className="admin-actions"><Button onClick={()=>setDraft({code:"",name:"",enabled:true})}><Plus/>{t("Añadir idioma")}</Button></div>
    {entries.map(row=><div className="flex flex-wrap items-center justify-between gap-4 border-b py-3" key={row.code}><span>{row.name} <span className="admin-muted">{row.code}</span> {row.fallback&&<Badge>Predeterminado</Badge>}</span><div className="flex gap-1">
    <Button variant="ghost" size="sm" onClick={()=>editTranslations(row.code)}>{t("Traducciones")}</Button>
    <Button variant="ghost" size="icon" aria-label={t("Editar")} onClick={()=>setDraft({...row,previousCode:row.code})}><Pencil/></Button>
    <Button variant="ghost" size="icon" aria-label={t("Eliminar")} disabled={["en","es"].includes(row.code)} onClick={()=>setRemove(row)}><Trash2/></Button></div></div>)}</>}
    <LeaveGuard dirty={Boolean(draft||dictionary)}/>
    <ConfirmDialog open={Boolean(remove)} title="Confirmar eliminación" description={remove?.name||""} destructive onCancel={()=>setRemove(null)} onConfirm={()=>void save(entries.filter(row=>row.code!==remove?.code))}/>
  </Section>;
}

function Navigation({entries,locales}:{entries:HeaderLink[];locales:string[]}) {
  const {t,lang}=useAdmin();
  const {busy,error,write}=useWrite();
  const formId=useId();
  const renderDocument=useEditorDocumentRenderer();
  const [draft,setDraft]=useState<HeaderLink|null>(null);
  const [documents,setDocuments]=useState<Record<string,EditorBlock[]>>({});
  const [editorPending,setEditorPending]=useState(false);
  function edit(link:HeaderLink) {
    setDocuments(Object.fromEntries(Object.entries(link.content||{}).map(([code,html])=>[code,readEditorDocument(html)])));
    setDraft(link);
  }
  const [remove,setRemove]=useState<HeaderLink|null>(null);
  const [locale,setLocale]=useState(locales.includes(lang)?lang:locales[0]||"en");
  const endpoint="/api/admin/header-links";
  const path=(id:string|undefined)=>id?endpoint+"/"+encodeURIComponent(id):endpoint;
  return <Section title="Navegación">
    {error&&<Notice error>{error}</Notice>}
    {draft?<div className="space-y-4"><form id={formId} onSubmit={event=>{
      event.preventDefault();
      if(editorPending)return;
      const content=draft.type==="page" ? Object.fromEntries(Object.entries(documents).map(([code,blocks])=>[code,renderDocument(blocks)])) : {};
      void write(()=>api(path(draft.id),{method:draft.id?"PUT":"POST",body:{...draft,content}}),()=>setDraft(null));
    }}><fieldset disabled={busy||editorPending} className="space-y-4">
    <Field label="Idioma" value={locale} options={locales} onChange={setLocale}/>
    <Field label="Título" value={draft.titles[locale]||""} onChange={title=>setDraft({...draft,titles:{...draft.titles,[locale]:title}})}/>
    <Field label="Tipo" value={draft.type==="page"?"Página":draft.external?"Enlace externo":"Enlace interno"} options={["Página","Enlace externo","Enlace interno"]} onChange={type=>setDraft({...draft,type:type==="Página"?"page":"link",external:type==="Enlace externo"})}/>
    {draft.type!=="page"&&<Field label="Destino" value={draft.url} onChange={url=>setDraft({...draft,url})} required/>}
    <Field label="Icono" value={draft.icon||""} onChange={icon=>setDraft({...draft,icon})}/>
    </fieldset></form>
    {draft.type==="page"&&<div inert={busy}>
      <BlockEditor key={locale} initial={documents[locale]??[]} renderDocument={renderDocument} onPendingChange={setEditorPending}
        onBlocksChange={blocks=>setDocuments(previous=>({...previous,[locale]:blocks}))}/>
    </div>}
    <div className="admin-actions">
      <Button type="submit" form={formId} disabled={busy||editorPending}><Save/>{t("Guardar cambios")}</Button>
      <Button variant="outline" disabled={busy||editorPending} onClick={()=>setDraft(null)}>{t("Cancelar")}</Button>
    </div></div>:<><div className="admin-actions"><Button disabled={entries.length>=5} onClick={()=>edit({titles:{},url:"",external:false})}><Plus/>{t("Añadir enlace")}</Button></div>
    {entries.map(row=><div className="flex justify-between gap-4 border-b py-3" key={row.id}><div>{row.titles[lang]||Object.values(row.titles)[0]}<p className="admin-muted">{row.url}</p></div><div className="flex gap-1">
    <Button variant="ghost" size="icon" aria-label={t("Editar")} onClick={()=>edit(row)}><Pencil/></Button>
    <Button variant="ghost" size="icon" aria-label={t("Eliminar")} onClick={()=>setRemove(row)}><Trash2/></Button></div></div>)}</>}
    <LeaveGuard dirty={Boolean(draft)}/>
    <ConfirmDialog open={Boolean(remove)} title="Confirmar eliminación" description={remove?.url||""} destructive onCancel={()=>setRemove(null)} onConfirm={()=>{if(remove?.id)void write(()=>api(path(remove.id),{method:"DELETE"}));}}/>
  </Section>;
}

function Themes({entries,active}:{entries:Theme[];active:string}) {
  const {t}=useAdmin();
  const {busy,error,write}=useWrite();
  const [file,setFile]=useState<File|null>(null);
  const [remove,setRemove]=useState<Theme|null>(null);
  const endpoint="/api/admin/themes";
  return <>
    {error&&<Notice error>{error}</Notice>}
    <Section title="Instalar tema"><form onSubmit={event=>{
      event.preventDefault();if(!file)return;
      const body=new FormData();body.set("theme",file);
      void write(()=>api(endpoint+"/install",{method:"POST",body}),()=>setFile(null));
    }}><label className="admin-field"><span>{t("Archivo ZIP")}</span><input type="file" accept=".zip" className="admin-input" onChange={event=>setFile(event.currentTarget.files?.[0]||null)} required/></label><SaveButton label="Instalar tema" disabled={busy||!file}/></form></Section>
    <div className="admin-metrics">{entries.map(theme=><article className="admin-card" key={theme.slug}>
      <div className="admin-theme-preview"><aside/><div>{Array.from({length:7},(_,index)=><span key={index}/>)}</div></div>
      <div className="flex justify-between gap-2"><h2>{theme.name}</h2><Badge>{theme.slug===active?"Activo":"Instalado"}</Badge></div>
      <p className="admin-muted mb-4">{theme.version} · {theme.author}</p>
      <div className="admin-actions"><Button disabled={theme.slug===active||busy} onClick={()=>void write(()=>api(endpoint+"/active",{method:"PUT",body:{slug:theme.slug}}))}>{t("Activar")}</Button>
      {theme.slug==="default"?<Button asChild variant="ghost" size="icon" aria-label={t("Descargar plantilla")}><a href={endpoint+"/source.zip"}><Download/></a></Button>:<Button variant="ghost" size="icon" disabled={theme.slug===active||busy} aria-label={t("Eliminar")} onClick={()=>setRemove(theme)}><Trash2/></Button>}</div>
    </article>)}</div>
    <ConfirmDialog open={Boolean(remove)} title="Confirmar eliminación" description={remove?.name||""} destructive onCancel={()=>setRemove(null)} onConfirm={()=>{if(remove)void write(()=>api(endpoint+"/"+encodeURIComponent(remove.slug),{method:"DELETE"}));}}/>
  </>;
}
