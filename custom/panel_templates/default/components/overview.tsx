import { useQuery } from "@tanstack/react-query";
import { api } from "@wiki-client/api";
import { siteHref } from "@/data/live-wiki";
import { adminConfigQuery } from "./live-settings";
import { Notice } from "./ui";
import {useRef} from 'react';
import {Link} from '@tanstack/react-router';
import {ArrowUpRight,Plus,Layers,Settings,RefreshCw,LifeBuoy,CheckCircle2,ArrowRight,Activity,FileText,Users,Eye} from 'lucide-react';
import {toast} from 'sonner';
import {useAdmin} from '@/lib/admin/prefs';
import {formatDate} from '@/lib/prefs';
import {Heading,SiteLink} from './shell';
import {Button,Badge,Section} from './ui';
type OverviewData = {
  visibility: string; url: string; createdAt?: string; checkedAt?: string; version: string; timeZone: string; updatePermission: boolean;
  totals: { visitors: number | null; users: number; pages: number };
  health: Record<string,string>; recent: { actionKey: string; username: string; occurredAt: string }[];
  attention: Record<string, number | boolean | undefined>;
};

export function Overview() {
  const {t,lang}=useAdmin();
  const {data:config}=useQuery(adminConfigQuery);
  const checkHealth = useRef(false);
  const report=useQuery({ queryKey:["admin-overview"],
    queryFn:({signal})=>api<OverviewData>(checkHealth.current?"/api/admin/dashboard?check=1":"/api/admin/dashboard",{signal}),retry:false });
  function refresh() {
    checkHealth.current = true;
    void report.refetch().finally(() => { checkHealth.current = false; });
  }
  const data=report.data;
  const number=(value:number|null)=>value===null?"—":new Intl.NumberFormat(lang).format(value);
  const date=(value?:string)=>value?formatDate(value,lang,true,data?.timeZone):"—";
  const site=config?.site;
  const contact=site?.supportUrl;
  const support=siteHref(contact?.includes("@")&&!contact.includes(":")?"mailto:"+contact:contact,true);
  const names:Record<string,string>={database:"Base de datos",storage:"Almacenamiento",smtp:"Correo SMTP",reverseProxy:"Proxy inverso",jobs:"Trabajos",backups:"Copias de seguridad"};
  const health:Record<string,string>={operational:"Saludable",degraded:"Degradado",offline:"Sin conexión",notConfigured:"Sin configurar",unknown:"Sin información"};
  const visibility:Record<string,string>={public:"Público",private:"Privado",account:"Requiere cuenta",password:"Requiere contraseña"};
  const attention:Record<string,string>={errors:"Trabajos con error",backupErrors:"Copias de seguridad con error",backupMissing:"Todavía no hay copias de seguridad",
    backupsDisabled:"Copias de seguridad desactivadas",storage:"Almacenamiento no disponible",smtp:"Correo SMTP no disponible",reverseProxy:"Revisa el proxy inverso",insecure:"Revisa la conexión segura"};
  return <><Heading title="Overview" subtitle={site?.name}><SiteLink/></Heading>
    {report.error&&<><Notice error>{report.error.message}</Notice>{!data&&<Button variant="outline" disabled={report.isFetching} onClick={()=>void report.refetch()}>{t("Reintentar")}</Button>}</>}
    {report.isPending&&<div className="tx-skel h-64" role="status" aria-label={t("Cargando")}/>}
    {data&&<>
      <div className="admin-metrics">{[
        {label:"Visitantes únicos",value:data.totals.visitors, icon:Eye},
        {label:"Usuarios registrados",value:data.totals.users,icon:Users},
        {label:"Páginas",value:data.totals.pages,icon:FileText},
      ].map(item=><article key={item.label} className="admin-card">
        <div className="flex items-center justify-between admin-muted"><span>{t(item.label)}</span><item.icon className="size-4"/></div>
        <p className="admin-metric-value mt-2">{number(item.value)}</p>
      </article>)}</div>
      <div className="admin-grid">
        <Section title="Información del sitio">
          <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-4 text-sm">
            <dt className="admin-muted">{t("Visibilidad")}</dt><dd><Badge>{visibility[data.visibility]||"Sin información"}</Badge></dd>
            <dt className="admin-muted">URL</dt><dd className="break-all">{data.url||location.origin}</dd>
            <dt className="admin-muted">{t("Fecha de creación")}</dt><dd>{date(data.createdAt)}</dd>
            <dt className="admin-muted">{t("Versión instalada")}</dt><dd className="font-mono">{data.version}</dd>
          </dl>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild><Link to="/admin/pages/new" search={{space:"main"}}><Plus/>{t("Crear página")}</Link></Button>
            <Button variant="outline" size="sm" asChild><Link to="/admin/spaces"><Layers/>{t("Espacios")}</Link></Button>
            <Button variant="ghost" size="sm" asChild><Link to="/admin/settings"><Settings/>{t("Ajustes")}</Link></Button>
          </div>
        </Section>
        <Section title="Estado del sistema">
          <div className="space-y-4">{Object.entries(data.health || {}).map(([service,status])=>
            <div key={service} className="flex items-start justify-between gap-3"><span>{t(names[service]||service)}</span><Badge>{health[status]||"Sin información"}</Badge></div>)}</div>
          <p className="admin-muted mt-4">{date(data.checkedAt)}</p>
          <Button className="mt-5" variant="outline" size="sm" disabled={report.isFetching} onClick={refresh}><RefreshCw/>{t("Actualizar estados")}</Button>
        </Section>
      </div>
      <div className="admin-grid">
        <Section title="Actividad reciente"><ul className="space-y-4">{(data.recent || []).map((item,index)=>
          <li key={`${item.occurredAt}:${index}`} className="flex gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted"><Activity className="size-4 admin-muted"/></span>
            <div><p>{item.actionKey}</p><p className="admin-muted text-xs">{item.username} · {date(item.occurredAt)}</p></div>
          </li>)}</ul>
          <Button variant="link" className="mt-4 px-0" asChild><Link to="/admin/logs">{t("Ver todos los registros")}<ArrowRight/></Link></Button>
        </Section>
        <Section title="Requiere atención">
          {Object.entries(data.attention || {}).filter(([,value])=>value).map(([key,value])=><p key={key} className="admin-notice">{t(attention[key]||key)}{typeof value==="number"?" · "+number(value):""}</p>)}
        </Section>
      </div>
      <div className="admin-grid pt-6">
        <article className="admin-card"><LifeBuoy className="mb-3 size-5 text-primary"/><h2 className="font-semibold">{t("Estamos aquí para ayudarte")}</h2>
          <p className="admin-muted mt-2 mb-4">{t("Consulta con el equipo de soporte de tu instancia.")}</p>
          {support?<Button variant="outline" asChild><a href={support}>{t("Obtener soporte")}<ArrowUpRight/></a></Button>:<Button variant="outline" disabled>{t("Obtener soporte")}</Button>}
        </article>
        {data.updatePermission&&<article className="admin-card"><RefreshCw className="mb-3 size-5 text-primary"/><h2 className="font-semibold">{t("Actualizaciones")}</h2>
          <p className="admin-muted mt-2 mb-4">{t("Versión instalada")}: {data.version}</p>
          <Button variant="outline" asChild><Link to="/admin/updates">{t("Ver actualización")}<ArrowRight/></Link></Button></article>}
      </div>
    </>}
  </>;
}
