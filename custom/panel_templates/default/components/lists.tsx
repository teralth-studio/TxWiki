import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, FileText, Home, KeyRound, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { loadAdminList } from "@/data/admin/live-lists";
import { validSlug, mayDelete, type AdminRow } from "@/data/admin/fixtures";
import { viewTitle } from "@/data/admin/navigation";
import { useAdmin } from "@/lib/admin/prefs";
import { hasAdminPermission, sessionQuery } from "@/lib/session";
import { adminConfigQuery, ConfigForm } from "./live-settings";
import { Heading } from "./shell";
import { Badge, Button, ConfirmDialog, Field, LeaveGuard, Notice, Pagination, SaveButton, Section, Toggle } from "./ui";

type View = "pages"|"categories"|"spaces"|"users";
type Draft = { row?:AdminRow; titles:Record<string,string>; slug:string; brand:string; mark:string; parent:string; expanded:boolean; role:string };
const title = {pages:"Árbol de páginas",categories:"Categorías",spaces:"Espacios del sitio",users:"Usuarios registrados"};
const add = {pages:"Crear página",categories:"Añadir categoría",spaces:"Añadir espacio",users:"Agregar usuario"};

export function ListScreen({view}:{view:View}) {
  const {lang,t}=useAdmin();
  const cache=useQueryClient();
  const nav=useNavigate();
  const search=useSearch({strict:false}) as {space?:string};
  const space=search.space||"main";
  const config=useQuery(adminConfigQuery);
  const user = useQuery(sessionQuery).data?.user;
  const canEditPages = user ? hasAdminPermission(user, "pages.create_edit") : false;
  const canDeletePages = user ? hasAdminPermission(user, "pages.delete") : false;
  const list=useQuery({queryKey:["admin-list",view,space,lang],queryFn:({signal})=>loadAdminList(view,space,lang,signal),retry:false});
  const [q,setQ]=useState("");
  const [page,setPage]=useState(1);
  const [locale,setLocale]=useState<string>(lang);
  const [draft,setDraft]=useState<Draft|null>(null);
  const [pending,setPending]=useState<{row:AdminRow;reset:boolean}|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{setPage(1);},[space,q]);
  const rows=list.data?.rows||[];
  const roles=list.data?.roles||[];
  const languages=config.data?.languages||[lang];
  async function write(operation:()=>Promise<unknown>,finished?:()=>void) {
    if(busy)return;
    setBusy(true);setError("");
    try {
      await operation();
      await Promise.all([cache.invalidateQueries({queryKey:["admin-list",view]}),cache.invalidateQueries({queryKey:["wiki-config"]}),cache.invalidateQueries({queryKey:["admin-config"]}),cache.invalidateQueries({queryKey:["wiki-page"]}),cache.invalidateQueries({queryKey:["wiki-navigation"]})]);
      finished?.();toast.success(t("Cambios guardados"));
    } catch(reason) {setError(reason instanceof Error?reason.message:String(reason));}
    finally{setBusy(false);}
  }
  function start(row?:AdminRow){
    setError("");
    setLocale(languages.includes(lang)?lang:languages[0]||"en");
    const brand=row?.logo||row?.icon||"";
    setDraft({...(row?{row}:{}),titles:row?.names||{},slug:row?.id||"",brand,mark:brand.startsWith("/media/")?"Imagen":brand&&brand!=="none"?"Icono Font Awesome":"Sin marca",parent:row?.parentId||"",expanded:row?.isOpen??true,role:roles.find(role=>role.name===row?.status)?.roleKey||""});
  }
  function save(){
    if(!draft)return;
    const id=draft.row?.id;
    if(view==="users"){
      if(!id||!draft.role)return;
      return write(()=>api("/api/admin/users/"+encodeURIComponent(id)+"/role",{method:"PATCH",body:{roleKey:draft.role}}),()=>setDraft(null));
    }
    if(view==="spaces"&&!validSlug(draft.slug,rows.map(row=>row.id),id)){setError(t("El slug es inválido o ya existe."));return;}
    const name=Object.values(draft.titles).find(value=>value.trim());
    if(!name){setError(t("Este campo es obligatorio."));return;}
    const titles=Object.fromEntries(languages.filter(code=>view==="categories"||draft.titles[code]?.trim()).map(code=>[code,draft.titles[code]?.trim()||name]));
    const icon=draft.mark==="Icono Font Awesome"?draft.brand:draft.mark==="Imagen"&&view==="categories"?draft.brand:"none";
    const body=view==="spaces"?{slug:draft.slug,titles,icon,logo:draft.mark==="Imagen"?draft.brand:""}:
      {names:titles,parentId:draft.parent||null,isOpen:draft.expanded,icon};
    return write(()=>api("/api/admin/"+view+(id?"/"+encodeURIComponent(id):""),{space,method:id?"PUT":"POST",body}),()=>setDraft(null));
  }
  function move(index:number,offset:number){
    if(view!=="spaces"&&view!=="categories")return;
    const ids=rows.map(row=>row.id);
    const item=ids[index],neighbor=ids[index+offset];
    if(!item||!neighbor)return;
    ids[index]=neighbor;ids[index+offset]=item;
    void write(()=>api("/api/admin/"+view+"/order",{space,method:view==="spaces"?"PATCH":"PUT",body:view==="spaces"?{ids}:{categoryIds:ids.map(Number)}}));
  }
  const filtered=rows.filter(row=>[row.name,row.detail,row.status].some(value=>value.toLowerCase().includes(q.toLowerCase())));
  const pageSize = view === "users" ? 15 : 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const scope=view==="pages"||view==="categories";
  const missingSpace=scope&&config.data?.spaces&&!config.data.spaces.some(row=>row.slug===space);
  return <><Heading title={viewTitle(view)}/>
    {error&&<Notice error>{error}</Notice>}
    {list.error&&<Notice error>{list.error.message}</Notice>}
    {view==="users"&&!draft&&config.data?.registrationValidation&&<ConfigForm title="Configuración de registro" initial={{enabled:config.data.registrationEnabled===true,requireValidation:config.data.registrationValidation.required}} endpoint="/api/admin/settings/registration" onSaved={config.refetch}>
      {(value,change)=><><Toggle label="Permitir registro de usuarios" checked={value["enabled"]===true} onChange={checked=>change("enabled",checked)}/>
      <Toggle label="Requiere aprobación por correo." checked={value["requireValidation"]===true} onChange={checked=>change("requireValidation",checked)}/></>}
    </ConfigForm>}
    {scope&&!draft&&<div className="admin-filter"><label className="admin-field"><span>{t("Espacio")}</span><select className="admin-input" value={space} onChange={event=>void nav({to:view==="pages"?"/admin/pages":"/admin/categories",search:{space:event.target.value}})}>
      {(config.data?.spaces||[{slug:space,name:space}]).map(item=><option key={item.slug} value={item.slug}>{item.name}</option>)}
    </select></label></div>}
    {draft?<Section title={draft.row?"Editar":add[view]}>
      <form onSubmit={event=>{event.preventDefault();void save();}}><fieldset disabled={busy} className="space-y-4">
      {view==="users"?<label className="admin-field"><span>{t("Rol")}</span><select className="admin-input" value={draft.role} onChange={event=>setDraft({...draft,role:event.target.value})}>
        <option value="" disabled>{t("Selecciona un rol")}</option>{roles.map(role=><option key={role.roleKey} value={role.roleKey}>{role.name}</option>)}
      </select></label>:<>
      <div className="admin-grid">
        <Field label="Idioma" value={locale} options={languages} onChange={setLocale}/>
        <Field label={view==="categories"?"Nombre":"Título"} value={draft.titles[locale]||""} onChange={value=>setDraft({...draft,titles:{...draft.titles,[locale]:value}})}/>
        {view==="spaces"&&<Field label="Slug" value={draft.slug} onChange={slug=>setDraft({...draft,slug})} disabled={draft.row?.id==="main"} required/>}
        <Field label="Tipo de marca" value={draft.mark} options={["Sin marca","Icono Font Awesome","Imagen"]} onChange={mark=>setDraft({...draft,mark,brand:""})}/>
        {draft.mark==="Icono Font Awesome"&&<Field label="Icono" value={draft.brand} onChange={brand=>setDraft({...draft,brand})} placeholder="fa-book"/>}
        {draft.mark==="Imagen"&&<label className="admin-field"><span>{t("Imagen")}</span><input className="admin-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event=>{
          const file=event.currentTarget.files?.[0];if(!file)return;
          const body=new FormData();body.set("image",file);body.set("purpose",view==="categories"?"categories":"docs-spaces");body.set("name",Object.values(draft.titles).find(value=>value.trim())||"");
          setBusy(true);setError("");
          void api<{url:string}>("/api/admin/uploads",{method:"POST",body}).then(result=>setDraft(current=>current?{...current,brand:result.url}:null)).catch(reason=>setError(reason.message)).finally(()=>setBusy(false));
        }}/>{draft.brand&&<img src={draft.brand} alt="" className="size-12 object-contain"/>}</label>}
      </div>
      {view==="categories"&&<><label className="admin-field"><span>{t("Categoría superior")}</span><select className="admin-input" value={draft.parent} onChange={event=>setDraft({...draft,parent:event.target.value})}>
        <option value="">{t("Sin categoría superior")}</option>{rows.filter(row=>row.id!==draft.row?.id).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label><Toggle label="Mantener abierta la subcategoría al ingresar a la página" checked={draft.expanded} onChange={expanded=>setDraft({...draft,expanded})}/></>}
      </>}
      <div className="admin-actions"><SaveButton disabled={busy}/><Button variant="outline" onClick={()=>setDraft(null)}>{t("Cancelar")}</Button></div>
      </fieldset></form><LeaveGuard dirty={Boolean(draft)}/>
    </Section>:list.isPending?<div className="tx-skel h-64" role="status"/>:!list.error&&!missingSpace&&<Section title={title[view]}>
      <div className="admin-toolbar"><div className="admin-search"><Search aria-hidden/><input aria-label={t("Buscar")} className="admin-input" value={q} onChange={event=>setQ(event.target.value)}/></div>
      {view==="pages"?(canEditPages&&<Button asChild><Link to="/admin/pages/new" search={{space}}><Plus/>{t(add[view])}</Link></Button>):view==="users"?<Button asChild><Link to="/admin/users/new"><Plus/>{t(add[view])}</Link></Button>:<Button onClick={()=>start()}><Plus/>{t(add[view])}</Button>}</div>
      <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>{t("Nombre")}</th><th>{t("Estado")}</th><th className="text-right">{t("Acciones")}</th></tr></thead><tbody>
      {filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(row=>{
        const index=rows.indexOf(row);
        return <tr key={row.id}><td><div className="flex items-center gap-2">{view==="pages"&&<FileText className="size-4 shrink-0"/>}
          <div className="min-w-0"><div className="admin-table-title break-words">{row.name}</div>{view!=="pages"&&<div className="admin-table-detail">{row.detail}</div>}</div>
        </div></td><td><div className="flex flex-wrap gap-1">{row.status&&<Badge>{row.status}</Badge>}{row.wip&&<Badge>WIP</Badge>}{view==="users"&&<Badge>{row.verified?"Verificado":"Pendiente"}</Badge>}</div></td><td><div className="flex justify-end gap-1">
          {(view==="spaces"||view==="categories")&&<><Button variant="ghost" size="icon" disabled={!index||busy} aria-label={t("Mover arriba")} onClick={()=>move(index,-1)}><ArrowUp/></Button><Button variant="ghost" size="icon" disabled={index===rows.length-1||busy} aria-label={t("Mover abajo")} onClick={()=>move(index,1)}><ArrowDown/></Button></>}
          {view==="pages"&&canEditPages&&<Button variant="ghost" size="icon" disabled={row.protected||busy} aria-label={t("Marcar como inicio")} onClick={()=>void write(()=>api("/api/admin/home-page",{method:"PUT",space,body:{pageSlug:row.slug}}))}><Home/></Button>}
          {view==="users"&&<Button variant="ghost" size="icon" disabled={row.protected||busy} aria-label={t("Restablecer contraseña")} onClick={()=>setPending({row,reset:true})}><KeyRound/></Button>}
          {view==="pages"?(canEditPages&&<Button variant="ghost" size="icon" asChild aria-label={t("Editar")}><Link to="/admin/pages/edit/$id" params={{id:row.id}} search={{space}}><Pencil/></Link></Button>):
            <Button variant="ghost" size="icon" disabled={busy||(view==="users"&&row.protected)} aria-label={t("Editar")} onClick={()=>start(row)}><Pencil/></Button>}
          {(view!=="pages"||canDeletePages)&&<Button variant="ghost" size="icon" disabled={busy||!mayDelete(row)} aria-label={t("Eliminar")} onClick={()=>setPending({row,reset:false})}><Trash2 className="text-danger"/></Button>}
        </div></td></tr>;
      })}</tbody></table></div>
      {!filtered.length&&<p className="admin-muted py-4">{t(q?"Sin resultados":"Todavía no hay elementos")}</p>}
      <Pagination page={currentPage} total={totalPages} onChange={setPage} jump={view === "users"}/>
    </Section>}
    {missingSpace&&<Notice error>{t("Espacio no encontrado.")}</Notice>}
    <ConfirmDialog open={Boolean(pending)} title={pending?.reset?"Restablecer contraseña":"Confirmar eliminación"} description={pending?.reset?"Se enviará una contraseña temporal por correo.":"Esta acción no se puede deshacer."} destructive onCancel={()=>setPending(null)} onConfirm={()=>{
      if(!pending)return;
      const path="/api/admin/"+view+"/"+encodeURIComponent(pending.row.slug||pending.row.id);
      void write(()=>api(path+(pending.reset?"/reset-password":""),{space,method:pending.reset?"POST":"DELETE"}));
    }}/>
  </>;
}
