import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Download, Eye } from "lucide-react";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { wikiConfigQuery, type SiteConfig } from "@/data/live-wiki";
import { hasAdminPermission, sessionQuery } from "@/lib/session";

export const adminConfigQuery = {
  ...wikiConfigQuery, queryKey: ["admin-config"],
  queryFn: ({signal}: {signal: AbortSignal}) => api<SiteConfig>("/api/config", {signal, adminView: true}),
};
import type { AdminView } from "@/data/admin/navigation";
import { viewTitle } from "@/data/admin/navigation";
import { useAdmin } from "@/lib/admin/prefs";
import { Heading } from "./shell";
import { Badge, Button, Copy, Field, LeaveGuard, Notice, SaveButton, Section, Toggle, download } from "./ui";

const str = (value: unknown) => typeof value === "string" ? value : "";
const modes = { public: "Público", password: "Requiere contraseña", account: "Requiere cuenta", private: "Privado" } as const;
const proxyModes = { disabled: "Desactivado", hops: "Por saltos", addresses: "Por IP/subred" } as const;
const captchas = {
  recaptcha: { label: "reCAPTCHA", variants: ["v2_checkbox", "v2_invisible", "v3"] },
  hcaptcha: { label: "hCaptcha", variants: ["checkbox", "invisible"] },
  turnstile: { label: "Cloudflare Turnstile", variants: ["managed"] },
} as const;

type Values = Record<string, string | number | boolean>;
export function ConfigForm({ title, initial, endpoint, body, children, onSaved }: {
  title: string; initial: Values; endpoint: string; body?: (values: Values) => unknown;
  children: (values: Values, change: (key: string, value: Values[string]) => void) => ReactNode;
  onSaved?: () => unknown;
}) {
  const {t} = useAdmin();
  const [values,setValues] = useState(initial);
  const [saved,setSaved] = useState(initial);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const dirty = Object.keys(values).some(key=>values[key]!==saved[key]);
  return <Section title={title}>
    <form onSubmit={event=>{
      event.preventDefault();if(busy||!dirty)return;
      setBusy(true);setError("");
      void api(endpoint,{method:"PUT",body:body?body(values):values}).then(()=>{
        const safe={...values};
        if("password" in safe)safe["password"]="";
        if("secret" in safe)safe["secret"]="";
        setValues(safe);setSaved(safe);
        onSaved?.();toast.success(t("Cambios guardados"));
      }).catch(reason=>setError(reason instanceof Error?reason.message:String(reason))).finally(()=>setBusy(false));
    }}>
      <fieldset className="space-y-4" disabled={busy}>{children(values,(key,value)=>setValues(previous=>({...previous,[key]:value})))}
        {error&&<Notice error>{error}</Notice>}
        <div className="admin-actions"><SaveButton disabled={!dirty||busy}/></div>
      </fieldset>
    </form>
    <LeaveGuard dirty={dirty}/>
  </Section>;
}
export function SelectField({ label, value, values, onChange, disabled }: { label: string; value: string; values: Record<string,string>; onChange: (value: string) => void; disabled?: boolean }) {
  const {t}=useAdmin();
  return <label className="admin-field"><span>{t(label)}</span><select className="admin-input" value={value} disabled={disabled} onChange={event=>onChange(event.target.value)}>
    {Object.entries(values).map(([id,name])=><option key={id} value={id}>{t(name)}</option>)}
  </select></label>;
}
const shared = "/api/admin/settings";
export function LiveSettings({view}:{view:AdminView}) {
  return <><Heading title={viewTitle(view)}/>{view==="captcha"?<CaptchaSettings/>:view==="proxy"?<ProxySettings/>:
    view==="sitemap"||view==="robots"?<Discovery view={view}/>:<SiteSettings view={view}/>}</>;
}

function SiteSettings({view}:{view:AdminView}) {
  const {t}=useAdmin();
  const config=useQuery(adminConfigQuery);
  const user=useQuery(sessionQuery).data?.user;
  const identity=Boolean(user && hasAdminPermission(user,"settings.identity"));
  const support=Boolean(user && hasAdminPermission(user,"settings.support"));
  const site=config.data?.site;
  if (config.error) return <Notice error>{config.error.message}</Notice>;
  if (!site) return <div className="tx-skel h-52" role="status"/>;
  if (view==="settings") {
    if (!identity && !support) return <Notice error>{t("No tienes permiso para esta acción.")}</Notice>;
    return <>
    {identity&&<><ConfigForm title="Zona horaria del sitio" initial={{timeZone:site.timeZone||"UTC"}} endpoint={shared} onSaved={config.refetch}>
      {(value,change)=><Field label="Zona horaria" value={str(value["timeZone"])} onChange={next=>change("timeZone",next)}
        options={["UTC",...Intl.supportedValuesOf("timeZone")]}/>}
    </ConfigForm><SiteVisibility/></>}
    {support&&<ConfigForm title="Soporte" initial={{supportUrl:site.supportUrl||""}} endpoint={shared} onSaved={config.refetch}>
      {(value,change)=><Field label="URL de soporte" type="url" value={str(value["supportUrl"])} onChange={next=>change("supportUrl",next)}/>}
    </ConfigForm>}
  </>;
  }
  if (!user || !hasAdminPermission(user,"settings.seo")) return <Notice error>{t("No tienes permiso para esta acción.")}</Notice>;
  if(view==="analytics") return <ConfigForm title="Google Analytics" initial={{enabled:site.analytics?.enabled===true,measurementId:site.analytics?.measurementId||""}} endpoint={shared} body={analytics=>({analytics})}>
    {(value,change)=><><Toggle label="Activar Google Analytics" checked={Boolean(value["enabled"])} onChange={next=>change("enabled",next)}/><Field label="ID de medición" value={str(value["measurementId"])} onChange={next=>change("measurementId",next)}/></>}
  </ConfigForm>;
  const seo=site.seo||{};
  return <ConfigForm title="Metadatos del sitio" initial={{description:str(seo["description"]),socialTitle:str(seo["socialTitle"]),socialDescription:str(seo["socialDescription"]),
    socialImage:str(seo["socialImage"]),canonicalBase:str(seo["canonicalBase"]),indexable:seo["indexable"]!==false}} endpoint={shared} body={value=>({seo:value})}>
    {(value,change)=><><div className="admin-grid">{[
      ["description","Descripción del sitio","textarea"],["socialTitle","Título social","text"],["socialDescription","Descripción social","textarea"],
      ["socialImage","Imagen social (URL)","text"],["canonicalBase","URL canónica","url"],
    ].map(([key,label,type])=>key&&label&&type?<Field key={key} label={label} type={type} value={str(value[key])} onChange={next=>change(key,next)}/>:null)}</div>
    <Toggle label="Permitir indexación" checked={Boolean(value["indexable"])} onChange={next=>change("indexable",next)}/></>}
  </ConfigForm>;
}

function SiteVisibility() {
  const access=useQuery({queryKey:["site-visibility"],queryFn:({signal})=>api<{mode:keyof typeof modes}>("/api/admin/site-access",{signal}),retry:false});
  if(access.error)return <Notice error>{access.error.message}</Notice>;
  if(!access.data)return <div className="tx-skel h-24" role="status"/>;
  return <ConfigForm title="Privacidad del sitio" initial={{mode:access.data.mode,password:""}} endpoint="/api/admin/site-access">
    {(value,change)=><><SelectField label="Visibilidad" values={modes} value={str(value["mode"])} onChange={next=>change("mode",next)}/>
      {value["mode"]==="password"&&<Field label="Contraseña" type="password" value={str(value["password"])} onChange={next=>change("password",next)}/>}</>}
  </ConfigForm>;
}

function CaptchaSettings() {
  const captcha=useQuery({queryKey:["admin-captcha"],queryFn:({signal})=>api<{captcha:{provider:keyof typeof captchas;variant:string;enabled:boolean;siteKey:string;minScore:number}}>("/api/admin/captcha",{signal}),retry:false});
  if(captcha.error)return <Notice error>{captcha.error.message}</Notice>;
  if(!captcha.data)return <div className="tx-skel h-32" role="status"/>;
  const data=captcha.data.captcha;
  return <ConfigForm title="Captcha" initial={{enabled:data.enabled,provider:data.provider||"turnstile",variant:data.variant||"managed",siteKey:data.siteKey,secret:"",minScore:String(data.minScore ?? 0.5)}} endpoint="/api/admin/captcha"
    body={values=>{const kind=values["provider"] as keyof typeof captchas;const variants:readonly string[]=captchas[kind].variants;return {...values,minScore:Number(values["minScore"] || data.minScore || 0.5),variant:variants.includes(str(values["variant"]))?values["variant"]:variants[0]};}}>
    {(value,change)=>{
      const provider=value["provider"] as keyof typeof captchas;
      return <><Toggle label="Activar captcha" checked={Boolean(value["enabled"])} onChange={next=>change("enabled",next)}/>
        {value["enabled"]&&<div className="admin-grid">
          <SelectField label="Proveedor" value={provider} values={Object.fromEntries(Object.entries(captchas).map(([key,item])=>[key,item.label]))} onChange={kind=>{change("provider",kind);change("variant",captchas[kind as keyof typeof captchas].variants[0]);}}/>
          <Field label="Versión" value={str(value["variant"])} options={captchas[provider].variants} onChange={next=>change("variant",next)}/>
          <Field label="Clave pública" value={str(value["siteKey"])} onChange={next=>change("siteKey",next)}/>
          <Field label="Secreto" type="password" value={str(value["secret"])} onChange={next=>change("secret",next)}/>
          {provider==="recaptcha"&&value["variant"]==="v3"&&<Field label="Puntuación mínima" type="number" min={0.1} max={0.9} step={0.01} required value={str(value["minScore"])} onChange={next=>change("minScore",next)}/>}
        </div>}</>;
    }}
  </ConfigForm>;
}

function ProxySettings() {
  const { t }=useAdmin();
  const query=useQuery({queryKey:["admin-proxy"],queryFn:({signal})=>api<{config:{mode:string;hops:number;addresses:string;upstream:string}}>("/api/admin/reverse-proxy",{signal}),retry:false});
  const check=useQuery({queryKey:["admin-proxy-status"],queryFn:({signal})=>api<{protocol:string;host:string;trustMode:string}>("/api/admin/reverse-proxy/status",{signal}),enabled:false,retry:false});
  if(query.error)return <Notice error>{query.error.message}</Notice>;
  if(!query.data)return <div className="tx-skel h-32" role="status"/>;
  const {mode,hops,addresses,upstream}=query.data.config;
  return <ConfigForm title="Confianza del proxy" initial={{mode,hops,addresses,upstream}} endpoint="/api/admin/reverse-proxy">
    {(value,change)=><><div className="admin-grid">
      <SelectField label="Modo de confianza" value={str(value["mode"])} values={proxyModes} onChange={next=>change("mode",next)}/>
      {value["mode"]==="hops"&&<Field label="Número de saltos" type="number" value={String(value["hops"])} onChange={next=>change("hops",Number(next))}/>}
      {value["mode"]==="addresses"&&<Field label="IP o subred" value={str(value["addresses"])} onChange={next=>change("addresses",next)}/>}
      <Field label="Dirección upstream" value={str(value["upstream"])} onChange={next=>change("upstream",next)}/>
    </div><Button variant="outline" disabled={check.isFetching} onClick={()=>void check.refetch()}><Check/>{t("Comprobar cabeceras")}</Button>
    {check.data&&<Notice>{check.data.protocol} · {check.data.host} · {check.data.trustMode}</Notice>}
    {check.error&&<Notice error>{check.error.message}</Notice>}</>}
  </ConfigForm>;
}

function Discovery({view}:{view:"sitemap"|"robots"}) {
  const {t}=useAdmin();
  const path=view==="sitemap"?"/sitemap.xml":"/robots.txt";
  const [preview,setPreview]=useState(true);
  const query=useQuery({queryKey:["discovery",view],queryFn:async({signal})=>{
    const response=await fetch(path,{signal,credentials:"same-origin"});
    return {available:response.ok,text:response.ok?await response.text():""};
  },retry:false});
  return <Section title="Estado">
    <Badge>{query.data?.available?"Disponible":query.isPending?"Cargando":"Restringido"}</Badge>
    <p className="font-mono my-5">{path}</p>
    {query.error&&<Notice error>{query.error.message}</Notice>}
    {query.data?.available&&<>
      <div className="admin-actions"><Copy text={query.data.text}/>
        <Button variant="outline" onClick={()=>setPreview(value=>!value)}><Eye/>{t("Vista previa")}</Button>
        <Button variant="outline" onClick={()=>download(path.slice(1),query.data.text)}><Download/>{t("Descargar")}</Button>
      </div>
      {preview&&<pre className="admin-code">{query.data.text}</pre>}
    </>}
  </Section>;
}
