import { useAdmin } from "@/lib/admin/prefs";
import type { AdminView } from "@/data/admin/navigation";
import { ActivityScreen } from "./activity";
import { AppearanceSettings } from "./appearance";
import { CatalogScreen } from "./catalogs";
import { Connections } from "./connections";
import { UserForm, WipForm } from "./forms";
import { ListScreen } from "./lists";
import { LiveSettings } from "./live-settings";
import { Overview } from "./overview";
import { PageForm } from "./page-form";
import { SmtpScreen } from "./smtp";
import { Statistics } from "./statistics";
import { BackupsScreen, SystemUpdates } from "./system";

export function AdminScreen({view}:{view:AdminView}) {
  const {ready,t}=useAdmin();
  if(!ready)return <div aria-label={t("Cargando")} className="space-y-8">
    <div className="tx-skel w-64 h-8"/><div className="admin-metrics">{[1,2,3].map(item=><div key={item} className="tx-skel h-32"/>)}</div><div className="tx-skel h-64"/>
  </div>;
  switch(view) {
    case "overview": return <Overview/>;
    case "page-new":
    case "page-edit": return <PageForm existing={view==="page-edit"}/>;
    case "user-new": return <UserForm/>;
    case "statistics": return <Statistics/>;
    case "logs":
    case "jobs": return <ActivityScreen kind={view}/>;
    case "connections": return <Connections/>;
    case "smtp": return <SmtpScreen/>;
    case "wip": return <WipForm/>;
    case "updates": return <SystemUpdates/>;
    case "backups": return <BackupsScreen/>;
    case "settings":
    case "seo":
    case "analytics":
    case "captcha":
    case "proxy":
    case "sitemap":
    case "robots": return <LiveSettings view={view}/>;
    case "roles":
    case "languages":
    case "themes":
    case "header-links": return <CatalogScreen key={view} view={view}/>;
    case "spaces":
    case "pages":
    case "categories":
    case "users": return <ListScreen key={view} view={view}/>;
    case "personalization":
    case "layout":
    case "support-card": return <AppearanceSettings key={view} view={view}/>;
    default: return null;
  }
}
