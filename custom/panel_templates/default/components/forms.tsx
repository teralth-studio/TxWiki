import { wikiConfigQuery } from "@/data/live-wiki";
import { readEditorDocument } from "./editor-document";
import { useEditorDocumentRenderer } from "./editor-document-renderer";
import type { EditorBlock } from "@/data/admin/blocks";
import { api } from "@wiki-client/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {useEffect,useState} from 'react';
import {Link,useSearch,useNavigate} from '@tanstack/react-router';
import {ArrowLeft,Save,Send,Eye,EyeOff,RefreshCw,X,Plus} from 'lucide-react';
import {toast} from 'sonner';
import {useAdmin} from '@/lib/admin/prefs';
import {Button,Field,Toggle,Section,Notice,Badge,LeaveGuard,ConfirmDialog} from './ui';
import {Heading} from './shell';
import {SelectField} from './live-settings';
import {BlockEditor} from './editor';
import {WIP_BLOCKS} from '@/data/admin/blocks';
export function PageForm({existing=false}:{existing?:boolean}){const {t}=useAdmin();const search=useSearch({strict:false}) as {space?:string};const [title,setTitle]=useState(existing?'Instalación':'');const [type,setType]=useState('Contenido');const [wip,setWip]=useState(false);const [dirty,setDirty]=useState(false);const [publish,setPublish]=useState(false);const [tags,setTags]=useState(['TxWiki']);const [tag,setTag]=useState('');const [status,setStatus]=useState(existing?'Publicada':'Nueva');const [error,setError]=useState('');const [mark,setMark]=useState('Sin marca');function save(next:string){if(!title.trim()){setError(t('El título es obligatorio.'));return;}setStatus(next);setDirty(false);setError('');toast.success(t(next==='Publicada'?'Página publicada en la demostración':'Borrador guardado'));}return <><Heading title={existing?'Editar página':'Crear página'}><Badge>{dirty?'Cambios pendientes':status}</Badge></Heading><Section title="Ajustes de página"><div className="admin-grid"><Field label="Idioma" options={['Español','English']}/><Field label="Título" value={title} onChange={v=>{setTitle(v);setDirty(true)}} required/><Field label="Tipo de marca" value={mark} onChange={setMark} options={['Sin marca','Icono Font Awesome','Imagen']}/><Field label="Tipo de página" value={type} onChange={setType} options={['Contenido','Redirección']}/>{mark==='Icono Font Awesome'&&<Field label="Icono" placeholder="fa-file-lines"/>}{mark==='Imagen'&&<Field label="Imagen" type="file"/>}{type==='Contenido'?<Field label="Categoría" options={['Sin categoría','Primeros pasos','Referencia de API','Guías']}/>:<Field label="URL de destino" type="url" required/>}</div>{type==='Contenido'&&<><label className="admin-field"><span className="font-medium">{t('Etiquetas')}</span><div className="flex gap-2 flex-wrap">{tags.map(v=><span key={v} className="admin-badge gap-1">{v}<Button variant="ghost" size="icon" className="size-5" aria-label={`${t('Eliminar etiqueta')} ${v}`} onClick={()=>setTags(s=>s.filter(x=>x!==v))}><X/></Button></span>)}</div><div className="flex gap-2"><input className="admin-input" value={tag} onChange={e=>setTag(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(tag.trim())setTags(s=>[...s,tag.trim()]);setTag('')}}}/><Button variant="outline" disabled={!tag.trim()} aria-label={t('Añadir etiqueta')} onClick={()=>{setTags(s=>[...s,tag]);setTag('')}}><Plus/></Button></div></label><Toggle label="WIP (muestra un aviso de mantenimiento)" checked={wip} onChange={setWip}/></>}</Section>{type==='Contenido'&&<div className="pb-7"><BlockEditor onChange={()=>setDirty(true)}/></div>}{error&&<p className="text-danger mb-4" role="alert">{error}</p>}<div className="admin-actions border-t pt-6"><Button variant="ghost" asChild><Link to="/admin/pages" search={{space:search.space??'main'}}><ArrowLeft/>{t('Atrás')}</Link></Button><Button variant="outline" asChild><Link to="/admin/pages" search={{space:search.space??'main'}}>{t('Cancelar')}</Link></Button><span className="flex-1"/><Button variant="outline" onClick={()=>save('Borrador')}><Save/>{t('Guardar borrador')}</Button><Button onClick={()=>{if(!title.trim()){save('Publicada');return;}setPublish(true)}}><Send/>{t('Publicar')}</Button></div><LeaveGuard dirty={dirty}/><ConfirmDialog open={publish} title="¿Publicar la página?" description="La página quedará visible para los lectores del espacio." confirm="Publicar" onConfirm={()=>{setPublish(false);save('Publicada')}} onCancel={()=>setPublish(false)}/></>}
function generateInitialPassword() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!?";
  while (true) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const password = Array.from(bytes, byte => alphabet[byte & 63]).join("");
    if (/[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password) && /[!?]/.test(password)) return password;
  }
}

export function UserForm(){
  const {t}=useAdmin();
  const cache=useQueryClient();
  const navigate=useNavigate();
  const options=useQuery({
    queryKey:["user-creation-options"],
    queryFn:({signal})=>api<{roles:{name:string;roleKey:string}[];canEnableUser:boolean}>("/api/admin/users/creation-options",{signal}),
    retry:false,
  });
  const [values,setValues]=useState<Record<string,string>>({});
  const [enabled,setEnabled]=useState(false);
  const [forced,setForced]=useState(true);
  const [show,setShow]=useState(false);
  const [done,setDone]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [role,setRole]=useState("");
  const selected=options.data?.roles.find(item=>item.roleKey===role)||options.data?.roles[0];
  useEffect(() => { if (done) void navigate({to:"/admin/users"}); }, [done,navigate]);
  const val=(key:string)=>values[key]||"";
  const change=(key:string,value:string)=>setValues(old=>({...old,[key]:value}));
  async function submit(event:React.FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/admin/users",{method:"POST",body:{
        username:val("Nombre de usuario"),fullName:val("Nombre completo"),email:val("Correo"),
        password:val("Contraseña"),roleKey:selected.roleKey,mustChangePassword:forced,enableUser:enabled&&options.data?.canEnableUser===true,
      }});
      setDone(true);
      setValues({});
      await cache.invalidateQueries({queryKey:["admin-list","users"]});
      toast.success(t("Cambios guardados"));
    } catch(reason) {
      setError(reason instanceof Error?reason.message:String(reason));
    } finally {setBusy(false);}
  }
  return <><Heading title="Agregar usuario"/>
    {options.error&&<Notice error>{options.error.message}</Notice>}
    <form onSubmit={submit}>
      <Section title="Datos del usuario"><div className="admin-grid">
        {["Nombre de usuario","Nombre completo","Correo"].map(key=><Field key={key} label={key} value={val(key)} onChange={value=>change(key,value)} required={key!=="Nombre completo"} type={key==="Correo"?"email":"text"}/>)}
      </div></Section>
      <Section title="Contraseña"><div className="flex items-start gap-2">
        <div className="flex-1"><Field label="Contraseña" value={val("Contraseña")} onChange={value=>change("Contraseña",value)} type={show?"text":"password"} required help="Al menos 8 caracteres."/></div>
        <Button type="button" variant="outline" size="icon" className="mt-6" aria-label={t(show?"Ocultar contraseña":"Mostrar contraseña")} onClick={()=>setShow(value=>!value)}>{show?<EyeOff/>:<Eye/>}</Button>
        <Button type="button" variant="outline" className="mt-6" onClick={()=>{change("Contraseña",generateInitialPassword());setShow(true);}}><RefreshCw/>{t("Generar")}</Button>
      </div><Toggle label="Exigir cambio de contraseña en el primer inicio de sesión" checked={forced} onChange={setForced}/></Section>
      <Section title="Acceso">
        <SelectField label="Rol" values={Object.fromEntries((options.data?.roles ?? []).map(item=>[item.roleKey,item.name]))} value={selected?.roleKey||""} onChange={setRole}/>
        {options.data?.canEnableUser?<Toggle label="Usuario habilitado" checked={enabled} onChange={setEnabled}/>:null}
        {(!enabled||options.data?.canEnableUser===false)&&<Notice>{t("Requiere aprobación por correo.")}</Notice>}
      </Section>
      {error&&<Notice error>{error}</Notice>}
      <div className="admin-actions mt-6">
        <Button type="submit" disabled={busy||done||!selected}><Plus/>{t("Crear usuario")}</Button>
        <Button variant="outline" asChild><Link to="/admin/users">{t(done?"Usuarios":"Cancelar")}</Link></Button>
      </div>
    </form>
    <LeaveGuard dirty={!done&&Object.values(values).some(Boolean)}/>
  </>;
}
export function WipForm() {
  const { t, lang } = useAdmin();
  const {data, isPending, error} = useQuery({
    queryKey: ["admin-wip"],
    queryFn: ({signal}) => api<{languages:string[];wipContent:Record<string,string>}>("/api/admin/settings/wip",{signal}),
    retry: false,
  });
  if(error)return <Notice error>{error.message}</Notice>;
  if(isPending)return <div className="tx-skel h-52" role="status" aria-label={t("Cargando")}/>;
  return <WipEditor languages={data.languages} language={lang} initial={data.wipContent} />;
}

function WipEditor({languages,language,initial}:{languages:string[];language:string;initial:Record<string,string>}) {
  const {t}=useAdmin();
  const cache=useQueryClient();
  const [locale,setLocale]=useState(languages.includes(language)?language:languages[0]||"en");
  const renderDocument=useEditorDocumentRenderer();
  const [draft,setDraft]=useState(() => Object.fromEntries(Object.entries(initial).map(([code,html]) => [code,readEditorDocument(html)])));
  const [editorPending,setEditorPending]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function save(){
    if(busy||editorPending)return;
    setConfirm(false);setBusy(true);setError("");
    try {
      const wipContent=Object.fromEntries(Object.entries(draft).map(([code,blocks])=>[code,renderDocument(blocks)]));
      await api("/api/admin/settings",{method:"PUT",body:{wipContent}});
      setDirty(false);
      await Promise.all([cache.invalidateQueries({queryKey:["admin-wip"]}),cache.invalidateQueries({queryKey:wikiConfigQuery.queryKey}),cache.invalidateQueries({queryKey:["wiki-page"]})]);
      toast.success(t("Cambios guardados"));
    }catch(reason){setError(reason instanceof Error?reason.message:String(reason));}
    finally{setBusy(false);}
  }
  return <><Heading title="Página de mantenimiento" subtitle="El aviso sustituye temporalmente el contenido de los artículos marcados WIP."/>
    <Section title="Ajustes del aviso"><div className="admin-filter">
      <label className="admin-field"><span>{t("Idioma")}</span><select className="admin-input" value={locale} disabled={busy||editorPending} onChange={event=>setLocale(event.target.value)}>
        {languages.map(code=><option value={code} key={code}>{new Intl.DisplayNames([code],{type:"language"}).of(code)||code}</option>)}
      </select></label>
    </div></Section>
    <div className="pb-7" inert={busy}>
      <BlockEditor key={locale} initial={draft[locale]??[]} renderDocument={renderDocument} onPendingChange={setEditorPending}
        onBlocksChange={(blocks:EditorBlock[])=>{setDraft(previous=>({...previous,[locale]:blocks}));setDirty(true);}}/>
    </div>
    {error&&<Notice error>{error}</Notice>}
    <div className="admin-actions border-t pt-6"><span className="flex-1"/>
      <Button disabled={!dirty||busy||editorPending} onClick={()=>setConfirm(true)}><Send/>{t("Publicar")}</Button></div>
    <LeaveGuard dirty={dirty}/>
    <ConfirmDialog open={confirm} title="¿Publicar el aviso?" description="El aviso sustituirá el contenido de los artículos marcados WIP."
      confirm="Publicar" onConfirm={()=>void save()} onCancel={()=>setConfirm(false)}/>
  </>;
}
