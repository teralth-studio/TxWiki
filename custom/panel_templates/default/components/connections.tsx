import { useId, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { ProviderIcon, type OAuthBrand } from "@/components/common/icons";
import { Heading } from "./shell";
import { SelectField } from "./live-settings";
import { Button, ConfirmDialog, Copy, Field, LeaveGuard, Notice, Section } from "./ui";

type Provider = { provider: string; name: string; redirectUri: string };
type Custom = OAuthBrand & {name:string;authorize:string;token:string;user:string;scope:string;subjectField:string;displayField:string;tokenAuth:string};
type Connection = Provider & { clientId: string; customConfig?: Custom };
type Catalog = { connections: Connection[]; providers: Provider[]; customAllowed: boolean };
const blank: Custom = {name:"",authorize:"",token:"",user:"",scope:"",subjectField:"sub",displayField:"name",tokenAuth:"client_secret_basic"};
const iconOptions = {
  globe: "Globo", shield: "Escudo", key: "Llave", book: "Libro", blocks: "Bloques", home: "Inicio",
};
const slugFromName = (name: string) => name.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 13).replace(/-$/, "");

export function Connections() {
  const {t}=useAdmin();
  const catalog=useQuery({queryKey:["admin-connections"],queryFn:({signal})=>api<Catalog>("/api/admin/connections",{signal}),retry:false});
  const [form,setForm]=useState<Connection | "new">();
  const [selected,setSelected]=useState<Connection>();
  const [error,setError]=useState("");
  if(catalog.error)return <Notice error>{catalog.error.message}</Notice>;
  if(!catalog.data)return <div className="tx-skel h-48" role="status"/>;
  const data=catalog.data;
  return <><Heading title="Conexiones"/>
    {form?<ConnectionForm catalog={data} existing={form==="new"?undefined:form} onCancel={()=>setForm(undefined)}
      onSave={async()=>{await catalog.refetch();setForm(undefined);}}/>:<Section title="Listado">
      <div className="admin-toolbar"><span>{data.connections.length}</span><Button onClick={()=>setForm("new")}><Plus/>{t("Añadir conexión")}</Button></div>
      <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th scope="col">{t("Proveedor")}</th><th scope="col">{t("Acciones")}</th></tr></thead><tbody>
        {data.connections.map(item=><tr key={item.provider}><td><div className="flex items-center gap-2">
          <ProviderIcon id={item.provider} logo={item.customConfig?.logo ?? ""} icon={item.customConfig?.icon ?? ""} className="size-5 shrink-0"/>
          <span>{item.name}</span>
        </div></td><td className="flex gap-2">
          <Button variant="ghost" size="icon" aria-label={t("Editar")} onClick={()=>setForm(item)}><Pencil/></Button>
          <Button variant="ghost" size="icon" aria-label={t("Eliminar")} onClick={()=>setSelected(item)}><Trash2 className="text-danger"/></Button>
        </td></tr>)}
      </tbody></table></div>
      {error&&<Notice error>{error}</Notice>}
    </Section>}
    <ConfirmDialog open={Boolean(selected)} title="¿Eliminar conexión?" description="Se deshabilitará el acceso mediante este proveedor." confirm="Eliminar" destructive
      onConfirm={()=>{const item=selected;setSelected(undefined);if(item)void api(`/api/admin/connections/${encodeURIComponent(item.provider)}`,{method:"DELETE"}).then(()=>catalog.refetch()).catch(reason=>setError(reason.message));}} onCancel={()=>setSelected(undefined)}/>
  </>;
}
function ConnectionForm({catalog,existing,onCancel,onSave}:{catalog:Catalog;existing:Connection|undefined;onCancel:()=>void;onSave:()=>Promise<void>}) {
  const {t}=useAdmin();
  const slugId=useId();
  const options=catalog.providers.filter(row=>existing
    ? row.provider===existing.provider
    : !row.provider.startsWith("custom-")&&!catalog.connections.some(item=>item.provider===row.provider));
  const [provider,setProvider]=useState(existing?.provider||options[0]?.provider||(catalog.customAllowed?"custom":""));
  const [fields,setFields]=useState(existing?.customConfig||blank);
  const [clientId,setClientId]=useState(existing?.clientId||"");
  const [clientSecret,setClientSecret]=useState("");
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [brandType,setBrandType]=useState(existing?.customConfig?.logo?"logo":"icon");
  const [error,setError]=useState("");
  const custom=provider==="custom"||provider.startsWith("custom-");
  const slug=custom?(existing?existing.provider.slice(7):slugFromName(fields.name)):"";
  const customId="custom-"+slug;
  const duplicate=!existing&&catalog.connections.some(item=>item.provider===customId);
  const base=catalog.providers[0]?.redirectUri||location.origin;
  const callback=existing?.redirectUri||(custom&&slug?new URL(`/auth/oauth/${customId}/callback`,base).href:options.find(item=>item.provider===provider)?.redirectUri||"");
  const brand=brandType==="logo"?{logo:fields.logo??""}:{icon:fields.icon||"globe"};
  const disabled=busy||uploading;
  const cannotSave=disabled||!provider||(custom&&(!slug||duplicate||brandType==="logo"&&!fields.logo));

  async function uploadLogo(file: File) {
    const body=new FormData();
    body.set("purpose","oauth-logos");
    body.set("image",file);
    setUploading(true);
    setError("");
    try {
      const result=await api<{url:string}>("/api/admin/uploads",{method:"POST",body});
      setFields(previous=>({...previous,logo:result.url}));
    } catch (reason) {
      setError(reason instanceof Error?reason.message:String(reason));
    } finally {
      setUploading(false);
    }
  }

  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(cannotSave)return;
    setBusy(true);setError("");
    try {
      const {logo,icon,...config}=fields;
      await api(`/api/admin/connections/${encodeURIComponent(custom?customId:provider)}`,{method:"PUT",body:{
        clientId,clientSecret,redirectUri:callback,...(custom?{...config,...brand,create:!existing}:{}),
      }});
      setDirty(false);
      await onSave();
    } catch (reason) {
      setError(reason instanceof Error?reason.message:String(reason));
    } finally {
      setBusy(false);
    }
  }

  const redirect=<div className="admin-field">
    <span>{t("URI de redirección")}</span>
    {callback&&<div className="flex items-center gap-2"><code className="min-w-0 break-all">{callback}</code><Copy text={callback}/></div>}
  </div>;
  const actions=<div className="admin-actions">
    <Button type="button" variant="outline" disabled={disabled} onClick={onCancel}>{t("Cancelar")}</Button>
    <Button type="submit" disabled={cannotSave}>{t("Guardar cambios")}</Button>
  </div>;

  return <>
    <form className="space-y-4" onSubmit={event=>void save(event)} onChange={()=>setDirty(true)}>
      <Section title={custom?"Identidad del proveedor":existing?"Editar conexión":"Añadir conexión"}>
        <fieldset disabled={disabled} className="admin-grid">
          <Field label="Client ID" value={clientId} onChange={setClientId} required/>
          <Field label="Client Secret" type="password" value={clientSecret} onChange={setClientSecret} required={!existing}/>
          <label className="admin-field"><span>{t("Proveedor")}</span><select className="admin-input" value={provider} disabled={Boolean(existing)} onChange={event=>{setProvider(event.target.value);setClientId("");setClientSecret("");}}>
            {options.map(item=><option key={item.provider} value={item.provider}>{item.name}</option>)}
            {!existing&&catalog.customAllowed&&<option value="custom">{t("OAuth2 personalizado")}</option>}
          </select></label>
          {custom?<Field label="Nombre" value={fields.name} onChange={name=>setFields(previous=>({...previous,name}))} required/>:redirect}
          {custom&&<>
            <div className="admin-field">
              <label htmlFor={slugId}>{t("Slug")}</label>
              <input id={slugId} className="admin-input" value={slug} readOnly aria-describedby={slugId+"-help"}/>
              <span id={slugId+"-help"} className="admin-muted">{t(existing?"El slug se conserva para mantener la URL de redirección.":"El slug se genera automáticamente a partir del nombre.")}</span>
            </div>
            <SelectField label="Tipo de marca" value={brandType} values={{logo:"Logo",icon:"Icono"}} onChange={setBrandType}/>
            {brandType==="logo"&&<label className="admin-field"><span>{t("Logo")}</span>
              <input className="admin-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event=>{
                const file=event.currentTarget.files?.[0];
                if(file)void uploadLogo(file);
              }}/>
            </label>}
            {brandType==="icon"&&<SelectField label="Icono" value={fields.icon||"globe"} values={iconOptions} onChange={icon=>setFields(previous=>({...previous,icon}))}/>}
            <div className="admin-field"><span>{t("Vista previa")}</span>
              <ProviderIcon id={customId} {...brand} className="size-8"/>
            </div>
          </>}
        </fieldset>
        {custom&&duplicate&&<Notice error>{t("Ya existe una conexión con el slug generado.")}</Notice>}
        {custom&&!slug&&fields.name.trim()&&<Notice error>{t("El nombre debe incluir letras latinas o números para generar el slug.")}</Notice>}
        {!custom&&<>{error&&<Notice error>{error}</Notice>}{actions}</>}
      </Section>
      {custom&&<Section title="Configuración de OAuth2">
        <fieldset disabled={disabled} className="admin-grid">
          {redirect}
          {([
            ["authorize","URL de autorización"],["token","URL de token"],["user","URL de identidad"],
            ["scope","Ámbitos"],["subjectField","Campo de identificador estable"],["displayField","Campo de nombre visible"],
          ] as const).map(([key,label])=><Field key={key} label={label} value={fields[key]} onChange={value=>setFields(previous=>({...previous,[key]:value}))}/>)}
          <Field label="Método de autenticación del token" value={fields.tokenAuth} options={["client_secret_basic","client_secret_post"]} onChange={tokenAuth=>setFields(previous=>({...previous,tokenAuth}))}/>
        </fieldset>
        {error&&<Notice error>{error}</Notice>}
        {actions}
      </Section>}
    </form>
    <LeaveGuard dirty={dirty}/>
  </>;
}
