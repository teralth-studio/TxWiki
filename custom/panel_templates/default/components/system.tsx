import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Plus, RefreshCw, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { Heading } from "./shell";
import { Badge, Button, ConfirmDialog, Field, LeaveGuard, Notice, Pagination, SaveButton, Section } from "./ui";

type BackupInfo = {
  cron: string; retention: number; timeZone: string; nextRunAt?: string; creating: boolean;
  backups: { name: string; createdAt: string }[];
  permissions: { import: boolean; export: boolean; schedule: boolean };
};

export function BackupsScreen() {
  const { t } = useAdmin();
  const query = useQuery({
    queryKey: ["admin-backups"], queryFn: ({ signal }) => api<BackupInfo>("/api/admin/backups", { signal }),
    refetchInterval: current => current.state.data?.creating ? 3000 : false, retry: false,
  });
  return <><Heading title="Copias de seguridad"/>
    {query.error ? <Notice error>{query.error.message}</Notice> : query.data ? <BackupActions data={query.data} refresh={query.refetch} /> : <div className="tx-skel h-64" aria-label={t("Cargando")} />}
  </>;
}
function BackupActions({ data, refresh }: { data: BackupInfo; refresh: () => Promise<unknown> }) {
  const { t, lang } = useAdmin();
  const [cron, setCron] = useState(data.cron);
  const [retention, setRetention] = useState(String(data.retention));
  const [page, setPage] = useState(1);
  const [file, setFile] = useState<File>();
  const [restore, setRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: "create" | "save" | "restore") {
    if (busy) return;
    setRestore(false); setError(""); setBusy(true);
    try {
      if (action === "create") await api("/api/admin/backups/create", { method: "POST" });
      if (action === "save") await api("/api/admin/backups/schedule", { method: "PUT", body: { cron, retention: Number(retention) } });
      if (action === "restore" && file) {
        const body = new FormData(); body.set("backup", file);
        await api("/api/admin/backups/import", { method: "POST", body });
        setFile(undefined);
      }
      await refresh();
      toast.success(t(action === "create" ? "Copia programada" : "Cambios guardados"));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  const format = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: data.timeZone });
  return <>
    <Section title="Programación">
      <form onSubmit={event => {event.preventDefault();void act("save");}}>
        <div className="admin-grid">
          <Field label="Expresión CRON" value={cron} onChange={setCron} disabled={!data.permissions.schedule || busy} />
          <Field label="Retención (días)" type="number" value={retention} onChange={setRetention} disabled={!data.permissions.schedule || busy} />
        </div>
        <p className="admin-muted mb-4">{data.timeZone}{data.nextRunAt ? " · " + format.format(new Date(data.nextRunAt)) : ""}</p>
        <SaveButton disabled={!data.permissions.schedule || busy} />
      </form>
    </Section>
    <Section title="Historial">
      <div className="admin-toolbar"><span>{data.backups.length}</span>
        <Button disabled={busy || data.creating || !data.permissions.export || !data.retention} onClick={() => void act("create")}><Plus />{t("Crear copia")}</Button>
      </div>
      <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th scope="col">{t("Nombre")}</th><th scope="col">{t("Fecha y hora")}</th><th scope="col">{t("Acciones")}</th></tr></thead><tbody>
        {data.backups.slice((page-1)*10,page*10).map(row => <tr key={row.name}><td>{row.name}</td><td>{format.format(new Date(row.createdAt))}</td>
          <td>{data.permissions.export && <Button variant="ghost" size="icon" asChild><a href={`/api/admin/backups/${encodeURIComponent(row.name)}/export`} aria-label={t("Descargar")}><Download /></a></Button>}</td></tr>)}
      </tbody></table></div>
      <Pagination page={page} total={Math.ceil(data.backups.length/10)} onChange={setPage} />
    </Section>
    {data.permissions.import && <Section title="Importar copia de seguridad">
      <label className="admin-field"><span>{t("Archivo ZIP")}</span><input className="admin-input" type="file" accept=".zip,application/zip" onChange={event => setFile(event.target.files?.[0])}/></label>
      <Button variant="outline" disabled={busy || !file} onClick={() => setRestore(true)}><Upload />{t("Validar e importar")}</Button>
    </Section>}
    {error && <Notice error>{error}</Notice>}
    <ConfirmDialog open={restore} title="¿Restaurar esta copia de seguridad?" description="La restauración sustituye el contenido del sitio." confirm="Restaurar"
      destructive onConfirm={() => void act("restore")} onCancel={() => setRestore(false)} />
    <LeaveGuard dirty={cron !== data.cron || Number(retention) !== data.retention} />
  </>;
}

type Updates = { configured: boolean; currentVersion: string; page: number; totalPages: number; updates: { update_id: string; release_version: string; applied_at: string }[] };
type Release = { available: boolean; assetAvailable: boolean; latestVersion: string; publishedAt?: string };
type Progress = {active:boolean;progress:number;stage?:string};
type InstallPhase = "idle"|"installing"|"failed"|"complete";

export function UpdateProgress({phase,progress,error,onReload}:{
  phase:Exclude<InstallPhase,"idle">;progress:number;error?:string;onReload:()=>void;
}) {
  const {t}=useAdmin();
  const value=phase==="complete"?100:Math.min(100,Math.max(0,Math.round(progress)));
  const title=phase==="complete"?"Actualización finalizada":phase==="failed"?"Error al actualizar":"Instalando actualización...";
  const text=phase==="complete"?"Recarga la página para ver los cambios.":phase==="failed"?
    "Ha ocurrido un error. Si eres el administrador, revisa más información en la consola.":"Por favor, espera unos minutos hasta que termine la actualización.";
  return <section className="admin-update-progress" data-phase={phase} aria-labelledby="admin-update-title">
    <div className="admin-update-meter" role="progressbar" aria-label={t(title)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <svg viewBox="0 0 112 112" aria-hidden="true">
        <circle className="admin-update-meter-track" cx="56" cy="56" r="48"/>
        <circle className="admin-update-meter-value" cx="56" cy="56" r="48" pathLength="100" strokeDasharray={value+" 100"}/>
      </svg><span aria-hidden="true">{value}%</span>
    </div>
    <div aria-live={phase==="failed"?"assertive":"polite"}><h2 id="admin-update-title">{t(title)}</h2><p>{t(text)}</p></div>
    {error&&<Notice error>{error}</Notice>}
    {phase!=="installing"&&<Button variant={phase==="failed"?"outline":"default"} onClick={onReload}><RotateCcw/>{t("Recargar")}</Button>}
  </section>;
}

export function SystemUpdates() {
  const {t,lang}=useAdmin();
  const [page,setPage]=useState(1);
  const [verify,setVerify]=useState(false);
  const [phase,setPhase]=useState<InstallPhase>("idle");
  const [error,setError]=useState("");
  const [previousProgress,setPreviousProgress]=useState(0);
  const history=useQuery({queryKey:["admin-updates",page],queryFn:({signal})=>api<Updates>(`/api/admin/updates?page=${page}`,{signal}),retry:false});
  const latest=useQuery({queryKey:["update-release"],queryFn:({signal})=>api<Release>("/api/admin/updates/latest",{signal}),enabled:false,retry:false});
  const status=useQuery({
    queryKey:["admin-update-progress"],
    queryFn:({signal})=>api<Progress>("/api/updates/progress",{signal}),
    enabled:phase==="installing",refetchInterval:phase==="installing"?900:false,retry:false,
  });
  const current=history.data;
  const release=latest.data;
  const canInstall=Boolean(!latest.isFetching&&!latest.error&&current?.configured&&release?.available&&release.assetAvailable);
  const progress=status.data?.active?Number(status.data.progress)||0:0;

  async function install() {
    if(phase!=="idle"||!canInstall||!release)return;
    setVerify(false);setError("");setPreviousProgress(0);setPhase("installing");
    try {
      const verified=await api<{token:string;version:string}>("/api/admin/updates/automatic/validate",{method:"POST"});
      if(!verified.token||verified.version!==release.latestVersion)throw new Error(t("Vuelve a comprobar las actualizaciones."));
      const result=await api<{ok?:boolean;version?:string}>("/api/admin/updates/install",{method:"POST",body:{token:verified.token}});
      if(result.ok!==true||result.version!==verified.version)throw new Error(t("No se pudo completar la solicitud."));
      setPhase("complete");
    }catch(reason){
      const last=await status.refetch().catch(()=>undefined);
      setPreviousProgress(last?.data?.progress||0);
      setError(reason instanceof Error?reason.message:String(reason));
      setPhase("failed");
    }
  }

  return <><Heading title="Actualizaciones"/>
    {phase!=="idle"?<UpdateProgress phase={phase} progress={phase==="failed"?previousProgress:progress} error={error} onReload={()=>location.reload()}/>:<>
      <Section title="Instalar actualización" description="Consulta e instala actualizaciones del sistema.">
        {release&&!latest.error&&<div role="status" className="admin-update-callout" data-tone={release.available?"warning":"success"}>
          {release.available?t("Hay actualizaciones disponibles. Última versión:")+" "+release.latestVersion:t("Tu sistema se encuentra actualizado.")}
        </div>}
        {release?.available&&!release.assetAvailable&&<Notice error>{t("La versión disponible no incluye el paquete oficial.")}</Notice>}
        <div className="admin-actions mt-5">
          <Badge>{t("Versión instalada")+" "+(current?.currentVersion||"—")}</Badge>
          <Button variant="outline" disabled={latest.isFetching} onClick={()=>void latest.refetch()}><RefreshCw/>{t("Comprobar actualizaciones")}</Button>
          <Button disabled={!canInstall} onClick={()=>setVerify(true)}><Download/>{t("Instalar actualización")}</Button>
        </div>
        {history.error&&<Notice error>{history.error.message}</Notice>}
        {latest.error&&<Notice error>{latest.error.message}</Notice>}
      </Section>
      <Section title="Historial de actualizaciones">
        <div className="admin-table-scroll"><table className="admin-table">
          <thead><tr><th scope="col">{t("Versión")}</th><th scope="col">{t("Fecha")}</th><th scope="col">{t("Estado")}</th></tr></thead>
          <tbody>{current?.updates.map(row=><tr key={row.update_id}><td>{row.release_version}</td><td>{new Date(row.applied_at).toLocaleString(lang)}</td><td><Badge>Success</Badge></td></tr>)}</tbody>
        </table></div>
        <Pagination page={current?.page||page} total={current?.totalPages||1} onChange={setPage}/>
      </Section>
      <ConfirmDialog open={verify} title="¿Instalar la actualización?" description="El sitio entrará en mantenimiento durante la instalación." confirm="Instalar actualización"
        onConfirm={()=>void install()} onCancel={()=>setVerify(false)}/>
    </>}
  </>;
}
