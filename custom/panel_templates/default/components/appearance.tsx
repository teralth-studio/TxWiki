import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { hasAdminPermission, sessionQuery } from "@/lib/session";
import { SupportCard } from "@/components/wiki/support-card";
import { SITE } from "@/data/site";
import { enabledLanguages, translate } from "@/lib/i18n";
import { Heading } from "./shell";
import { Button, Field, LeaveGuard, Notice, SaveButton, Section, Toggle } from "./ui";
import { adminConfigQuery, SelectField } from "./live-settings";

type Copy = Record<string, string>;
type Announcement = {enabled:boolean; style:string; message:string; url:string; label:string};
type Layout = { pagination:boolean; reactions:boolean; announcement:Announcement; links:{url:string;titles:Copy}[]; social:{network:string;url:string}[] };
const appearanceDefaults = { logoLight:"", logoDark:"", defaultTheme:"dark", font:"system", codeFont:"monospace", primary:"", secondary:"" };
const layoutDefaults:Layout = { pagination:true, reactions:true, announcement:{enabled:false,style:"info",message:"",url:"",label:""},links:[],social:[] };
const colors={background:"",backgroundEnd:"",buttonBackground:"",buttonBackgroundEnd:""};
type Support = typeof colors & {enabled:boolean;translations:Record<string,{title:string;description:string;button:string}>};
const fonts={system:"Sistema",serif:"Serif",monospace:"Monoespaciada"};
const networks=["Discord","GitHub","YouTube","Facebook","Instagram","X","LinkedIn","Mastodon","Bluesky","Reddit","Twitch","Telegram","TikTok","Threads","RSS"];
const colorLabels={background:"Color del bloque",backgroundEnd:"Color final del bloque",buttonBackground:"Color del botón",buttonBackgroundEnd:"Color final del botón"} as const;

function SiteForm<T>({section, title, initial, fields, body}:{section:string;title:string;initial:T;fields:(value:T,set:(value:T)=>void)=>ReactNode;body?:(value:T)=>unknown}) {
  const {t}=useAdmin();
  const cache=useQueryClient();
  const [value,setValue]=useState(initial);
  const [saved,setSaved]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const dirty=JSON.stringify(value)!==JSON.stringify(saved);
  return <Section title={title}><form onSubmit={event=>{
    event.preventDefault();
    if(busy||!dirty)return;
    setBusy(true);
    setError("");
    void api("/api/admin/settings",{method:"PUT",body:body?body(value):{[section]:value}}).then(()=>{
      setSaved(value);
      void cache.invalidateQueries({queryKey:["wiki-config"]});
      void cache.invalidateQueries({queryKey:["admin-config"]});
      toast.success(t("Cambios guardados"));
    }).catch(reason=>setError(reason.message)).finally(()=>setBusy(false));
  }}><fieldset disabled={busy} className="space-y-4">
    {fields(value,setValue)}
    {error&&<Notice error>{error}</Notice>}
    <div className="admin-actions"><SaveButton disabled={busy||!dirty}/></div>
  </fieldset></form><LeaveGuard dirty={dirty}/></Section>;
}

function LogoUpload({label,purpose,value,onChange,defaultImage=""}:{label:string;purpose:string;value:string;onChange:(value:string)=>void;defaultImage?:string}) {
  const {t}=useAdmin();
  const [busy,setBusy]=useState(false);
  return <div className="admin-field"><label><span>{t(label)}</span><input type="file" className="admin-input" accept="image/png,image/jpeg,image/gif,image/webp" disabled={busy} onChange={event=>{
    const file=event.currentTarget.files?.[0];
    event.currentTarget.value="";
    if(!file)return;
    const body=new FormData();
    body.set("image",file);body.set("purpose",purpose);
    setBusy(true);
    void api<{url:string}>("/api/admin/uploads",{method:"POST",body}).then(result=>onChange(result.url)).catch(reason=>toast.error(reason.message)).finally(()=>setBusy(false));
  }}/></label>{value&&<div className="flex items-center gap-2"><img src={value} alt={t(label)} className="size-12 object-contain"/>{value!==defaultImage&&<Button type="button" variant="outline" size="sm" onClick={()=>onChange(defaultImage)}>{t("Quitar")}</Button>}</div>}</div>;
}

function LayoutFields({value,set,lang,languages}:{value:Layout;set:(value:Layout)=>void;lang:string;languages:ReturnType<typeof enabledLanguages>}) {
  const {t}=useAdmin();
  const [footerLocale,setFooterLocale]=useState(languages.find(item=>item.code===lang)?.code ?? languages[0]?.code ?? lang);
  const announcement=(patch:Partial<Announcement>)=>set({...value,announcement:{...value.announcement,...patch}});
  const draft=value.announcement;
  return <>
    <Toggle label="Navegación entre páginas" checked={value.pagination} onChange={pagination=>set({...value,pagination})}/>
    <Toggle label="Reacciones" checked={value.reactions} onChange={reactions=>set({...value,reactions})}/>
    <div className="space-y-4 border-t pt-4"><h3>{t("Anuncios")}</h3>
      <Toggle label="Habilitar anuncio" checked={draft.enabled} onChange={enabled=>announcement({enabled})}/>
      {draft.enabled&&<><SelectField label="Tipo" value={draft.style} values={{info:"Información",warning:"Advertencia",success:"Éxito",error:"Error"}} onChange={style=>announcement({style})}/>
      <Field label="Mensaje" value={draft.message} onChange={message=>announcement({message})} required/>
      <div className="admin-grid"><Field label="URL" value={draft.url} onChange={url=>announcement({url})}/><Field label="Texto del enlace" value={draft.label} onChange={label=>announcement({label})}/></div></>}
    </div>
    <div className="space-y-4 border-t pt-4"><h3>{t("Enlaces del pie de página")}</h3>
      {value.links.length>0&&<SelectField label="Idioma de los enlaces" value={footerLocale} values={Object.fromEntries(languages.map(item=>[item.code,item.name]))} onChange={setFooterLocale}/>}
      {value.links.map((row,index)=><div className="admin-grid" key={index}>
        <Field label="URL" value={row.url} required onChange={url=>set({...value,links:value.links.map((item,i)=>i===index?{...item,url}:item)})}/>
        <Field label="Título" value={row.titles[footerLocale]??""} onChange={title=>set({...value,links:value.links.map((item,i)=>i===index?{...item,titles:{...item.titles,[footerLocale]:title}}:item)})}/>
        <Button type="button" variant="outline" size="icon" aria-label={t("Eliminar")} onClick={()=>set({...value,links:value.links.filter((_,i)=>i!==index)})}><Trash2/></Button>
      </div>)}
      <Button type="button" variant="outline" disabled={value.links.length>=3} onClick={()=>set({...value,links:[...value.links,{url:"",titles:{}}]})}><Plus/>{t("Añadir enlace")}</Button>
    </div>
    <div className="space-y-4 border-t pt-4"><h3>{t("Redes sociales")}</h3>
      {value.social.map((row,index)=><div className="admin-grid" key={index}>
        <Field label="Red social" value={row.network} options={networks.filter(network=>network===row.network||!value.social.some(item=>item.network===network))} onChange={network=>set({...value,social:value.social.map((item,i)=>i===index?{...item,network}:item)})}/>
        <Field label="URL" value={row.url} required onChange={url=>set({...value,social:value.social.map((item,i)=>i===index?{...item,url}:item)})}/>
        <Button type="button" variant="outline" size="icon" aria-label={t("Eliminar")} onClick={()=>set({...value,social:value.social.filter((_,i)=>i!==index)})}><Trash2/></Button>
      </div>)}
      <Button type="button" variant="outline" disabled={value.social.length>=networks.length} onClick={()=>{
        const network=networks.find(candidate=>!value.social.some(item=>item.network===candidate));
        if(network)set({...value,social:[...value.social,{network,url:""}]});
      }}><Plus/>{t("Añadir red social")}</Button>
    </div>
  </>;
}

export function AppearanceSettings({view}:{view:"personalization"|"layout"|"support-card"}) {
  const {t,lang,theme}=useAdmin();
  const config=useQuery(adminConfigQuery);
  const user=useQuery(sessionQuery).data?.user;
  const [supportLocale,setSupportLocale]=useState("");
  const can=(permission:string)=>Boolean(user && hasAdminPermission(user,permission));
  const canEditLayout=can("settings.sidebar_label");
  const canEditSupport=can("settings.support");
  const canEditNavigation=can("header_links.create_edit")||can("header_links.delete");
  if(config.error)return <Notice error>{config.error.message}</Notice>;
  if(!config.data?.site)return <div className="tx-skel h-64" role="status"/>;
  if (view==="personalization"&&!can("settings.identity") || view==="support-card"&&!canEditSupport ||
      view==="layout"&&!canEditLayout&&!canEditSupport&&!canEditNavigation) return <Notice error>{t("No tienes permiso para esta acción.")}</Notice>;
  const site = config.data.site as typeof config.data.site & { appearance?:Partial<typeof appearanceDefaults>; layout?:Partial<Layout>;support?:Partial<Support> };
  const languages=enabledLanguages(config.data.languages,config.data.languageCatalog);
  const locale=languages.find(item=>item.code===(supportLocale||lang))?.code ?? languages[0]?.code ?? lang;
  if(view==="personalization")return <><Heading title="Personalización"/><SiteForm section="appearance" title="Identidad visual"
    initial={{name:site.name||"TxWiki",favicon:site.favicon||"/assets/favicon.svg",...appearanceDefaults,...site.appearance}}
    body={({name,favicon,...appearance})=>({name,favicon,appearance})} fields={(value,set)=><>
    <Field label="Nombre del sitio" value={value.name} onChange={name=>set({...value,name})} required/>
    <div className="admin-grid">
      <LogoUpload label="Logo para tema claro" purpose="logo-light" value={value.logoLight} onChange={logoLight=>set({...value,logoLight})}/>
      <LogoUpload label="Logo para tema oscuro" purpose="logo-dark" value={value.logoDark} onChange={logoDark=>set({...value,logoDark})}/>
      <LogoUpload label="Favicon" purpose="favicon" value={value.favicon} defaultImage="/assets/favicon.svg" onChange={favicon=>set({...value,favicon})}/>
      <SelectField label="Tema predeterminado" value={value.defaultTheme} values={{light:"Claro",dark:"Oscuro"}} onChange={defaultTheme=>set({...value,defaultTheme})}/>
      <SelectField label="Tipografía" value={value.font} values={fonts} onChange={font=>set({...value,font})}/>
      <SelectField label="Tipografía de código" value={value.codeFont} values={fonts} onChange={codeFont=>set({...value,codeFont})}/>
      <Field label="Color primario" value={value.primary} onChange={primary=>set({...value,primary})} placeholder="#000000"/>
      <Field label="Color secundario" value={value.secondary} onChange={secondary=>set({...value,secondary})} placeholder="#000000"/>
    </div>
  </>}/></>;
  if(view==="layout")return <><Heading title="Diseño"/><div className="admin-grid mb-8">
    {canEditNavigation&&<Button variant="outline" className="h-16 justify-between" asChild><Link to="/admin/header-links">{t("Navegación")}<ArrowRight/></Link></Button>}
    {canEditSupport&&<Button variant="outline" className="h-16 justify-between" asChild><Link to="/admin/support-card">{t("Bloque de soporte")}<ArrowRight/></Link></Button>}
  </div>{canEditLayout&&<SiteForm section="layout" title="Diseño" initial={{...layoutDefaults,...site.layout,sidebarLabel:site.sidebarLabel||"",announcement:{...layoutDefaults.announcement,...site.layout?.announcement}}}
    body={({sidebarLabel,...layout})=>({sidebarLabel,layout})} fields={(value,set)=><>
      <Field label="Texto del pie de página" value={value.sidebarLabel} onChange={sidebarLabel=>set({...value,sidebarLabel})}/>
      <LayoutFields value={value} set={layout=>set({...layout,sidebarLabel:value.sidebarLabel})} lang={lang} languages={languages}/>
    </>}/>}</>;
  return <><Heading title="Bloque de soporte"/><SiteForm section="support" title="Bloque de soporte" initial={{...colors,enabled:true,translations:{},...site.support}} fields={(value,set)=>{
    const copy=value.translations[locale]??{title:"",description:"",button:""};
    const update=(patch:Partial<typeof copy>)=>set({...value,translations:{...value.translations,[locale]:{...copy,...patch}}});
    return <><Toggle label="Mostrar bloque de soporte" checked={value.enabled} onChange={enabled=>set({...value,enabled})}/>
    {value.enabled&&<><SelectField label="Idioma" value={locale} values={Object.fromEntries(languages.map(item=>[item.code,item.name]))} onChange={setSupportLocale}/>
    <div className="admin-grid"><Field label="Título" value={copy.title} onChange={title=>update({title})}/>
    <Field label="Descripción" value={copy.description} onChange={description=>update({description})}/><Field label="Texto del botón" value={copy.button} onChange={button=>update({button})}/>
    {Object.entries(colorLabels).map(([key,label])=><Field key={key} label={label} value={value[key as keyof typeof colors]} onChange={color=>set({...value,[key]:color})} placeholder="#000000"/>)}</div>
    <SupportCard title={copy.title||translate(locale,SITE.support.title)} description={copy.description||translate(locale,SITE.support.text)}
      button={copy.button||translate(locale,SITE.support.cta)} support={value} theme={theme} preview className="max-w-sm"/>
    <Link className="inline-flex gap-2 text-primary" to="/admin/settings">{t("Configurar destino de soporte")}<ArrowRight className="size-4"/></Link></>}
    </>;
  }}/></>;
}
