import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { Heading } from "./shell";
import { Button, ConfirmDialog, Copy, Field, LeaveGuard, Notice, Section } from "./ui";

type Provider = { provider: string; name: string; redirectUri: string };
type Custom = {name:string;authorize:string;token:string;user:string;scope:string;subjectField:string;displayField:string;tokenAuth:string};
type Connection = Provider & { clientId: string; customConfig?: Custom };
type Catalog = { connections: Connection[]; providers: Provider[]; customAllowed: boolean };
const blank: Custom = {name:"",authorize:"",token:"",user:"",scope:"",subjectField:"sub",displayField:"name",tokenAuth:"client_secret_basic"};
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
        {data.connections.map(item=><tr key={item.provider}><td>{item.name}</td><td className="flex gap-2">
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
  const options=catalog.providers.filter(row=>existing
    ? row.provider===existing.provider
    : !row.provider.startsWith("custom-")&&!catalog.connections.some(item=>item.provider===row.provider));
  const [provider,setProvider]=useState(existing?.provider||options[0]?.provider||(catalog.customAllowed?"custom":""));
  const [slug,setSlug]=useState(existing?.provider.startsWith("custom-")?existing.provider.slice(7):"");
  const [fields,setFields]=useState(existing?.customConfig||blank);
  const [clientId,setClientId]=useState(existing?.clientId||"");
  const [clientSecret,setClientSecret]=useState("");
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const custom=provider==="custom"||provider.startsWith("custom-");
  const valid=/^[a-z0-9][a-z0-9-]{0,12}$/.test(slug);
  const base=catalog.providers[0]?.redirectUri||location.origin;
  const callback=existing?.redirectUri||(custom&&valid?new URL(`/auth/oauth/custom-${slug}/callback`,base).href:options.find(item=>item.provider===provider)?.redirectUri||"");
  return <Section title={existing?"Editar conexión":"Añadir conexión"}>
    <form className="space-y-4" onSubmit={event=>{
      event.preventDefault();
      if(busy||!provider||(custom&&!valid))return;
      setBusy(true);setError("");
      void api(`/api/admin/connections/${encodeURIComponent(custom?"custom-"+slug:provider)}`,{method:"PUT",body:{
        clientId,clientSecret,redirectUri:callback,...(custom?{...fields,create:!existing}:{}),
      }}).then(async()=>{setDirty(false);await onSave();}).catch(reason=>setError(reason.message)).finally(()=>setBusy(false));
    }}>
      <div className="admin-grid" onChange={()=>setDirty(true)}>
        <label className="admin-field"><span>{t("Proveedor")}</span><select className="admin-input" value={provider} disabled={Boolean(existing)} onChange={event=>{setProvider(event.target.value);setClientId("");setClientSecret("");setDirty(true);}}>
          {options.map(item=><option key={item.provider} value={item.provider}>{item.name}</option>)}
          {!existing&&catalog.customAllowed&&<option value="custom">{t("OAuth2 personalizado")}</option>}
        </select></label>
        <Field label="Client ID" value={clientId} onChange={setClientId} required/>
        <Field label="Client Secret" type="password" value={clientSecret} onChange={setClientSecret} required={!existing}/>
        <div className="admin-field"><span>Redirect URI</span><code className="break-all">{callback}</code>{callback&&<Copy text={callback}/>}</div>
        {custom&&<>
          <Field label="Slug" value={slug} onChange={setSlug} disabled={Boolean(existing)} required/>
          {([
            ["name","Nombre"],["authorize","URL de autorización"],["token","URL de token"],["user","URL de identidad"],
            ["scope","Ámbitos"],["subjectField","Campo del identificador estable"],["displayField","Campo del nombre visible"],
          ] as const).map(([key,label])=><Field key={key} label={label} value={fields[key]} onChange={value=>setFields({...fields,[key]:value})}/>)}
          <Field label="Autenticación del token" value={fields.tokenAuth} options={["client_secret_basic","client_secret_post"]} onChange={value=>setFields({...fields,tokenAuth:value})}/>
        </>}
      </div>
      {error&&<Notice error>{error}</Notice>}
      <div className="admin-actions"><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t("Cancelar")}</Button>
        <Button type="submit" disabled={busy||!provider||(custom&&!valid)}>{t("Guardar cambios")}</Button></div>
    </form>
    <LeaveGuard dirty={dirty}/>
  </Section>;
}
