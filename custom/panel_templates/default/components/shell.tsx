import { usePrefs } from "@/lib/prefs";
import { hasAdminPermission, sessionQuery } from "@/lib/session";
import { useQuery } from "@tanstack/react-query";
import { siteHref } from "@/data/live-wiki";
import { adminConfigQuery } from "./live-settings";
import { toast } from "sonner";
import {useRef,useState,type ReactNode} from 'react';
import {Link,Outlet,useLocation} from '@tanstack/react-router';
import {LayoutDashboard,Layers,FileText,FolderTree,Palette,SlidersHorizontal,PanelsTopLeft,Construction,Settings,Users,Shield,Languages,KeyRound,Mail,Plug,ScrollText,ListTodo,Network,Database,RefreshCw,ChartNoAxesCombined,Search,Map,Bot,ChartColumn,ChevronDown,Menu,ExternalLink,Sun,Moon,LogOut,UserRound,ArrowUpRight,Check} from 'lucide-react';
import {ADMIN_GROUPS,ADMIN_ITEMS,ADMIN_NAVIGATION_PERMISSIONS} from '@/data/admin/navigation';
import {AdminPrefsProvider,useAdmin} from '@/lib/admin/prefs';
import {Button,ConfirmDialog} from './ui';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator} from '@/components/ui/dropdown-menu';
import './admin.css';
const icons={overview:LayoutDashboard,spaces:Layers,pages:FileText,categories:FolderTree,themes:Palette,personalization:SlidersHorizontal,layout:PanelsTopLeft,wip:Construction,settings:Settings,users:Users,roles:Shield,languages:Languages,captcha:KeyRound,smtp:Mail,connections:Plug,logs:ScrollText,jobs:ListTodo,proxy:Network,backups:Database,updates:RefreshCw,analytics:ChartNoAxesCombined,seo:Search,sitemap:Map,robots:Bot,statistics:ChartColumn};
function Sidebar({close}: {close?: () => void}) {
  const {t} = useAdmin();
  const {me, signOut} = usePrefs();
  const {data: config} = useQuery(adminConfigQuery);
  const user = useQuery(sessionQuery).data?.user;
  const {pathname} = useLocation();
  const [logout, setLogout] = useState(false);
  const profileTrigger = useRef<HTMLButtonElement>(null);
  const [profileContainer, setProfileContainer] = useState<HTMLElement>();
  const groups = ADMIN_GROUPS.map(group => ({
    title: group.title,
    items: group.items.filter(item => user && (item.icon === 'smtp'
      ? user['isPrimaryAdmin'] === true
      : ADMIN_NAVIGATION_PERMISSIONS[item.icon].some(permission => hasAdminPermission(user, permission)))),
  })).filter(group => group.items.length);

  return <aside className="admin-sidebar">
    <Link to="/admin" onClick={close} className="admin-brand">
      <span className="admin-brand-mark">tx</span>
      <span><strong className="block text-base">{config?.site?.name || 'TxWiki'}</strong><span className="admin-muted text-xs">{t('Administración')}</span></span>
    </Link>
    <nav className="admin-nav" aria-label={t('Administración')}>
      {groups.map(group => <div className="admin-nav-group" key={group.title}>
        <h2 className="admin-nav-section">{t(group.title)}</h2>
        {group.items.map(item => {
          const Icon = icons[item.icon];
          const active = item.path === '/admin' ? pathname === '/admin' : pathname === item.path ||
            pathname.startsWith(item.path + '/') || (item.icon === 'layout' && ['/admin/header-links','/admin/support-card'].includes(pathname));
          return <Link key={item.path} to={item.path} {...(['pages','categories'].includes(item.icon) ? {search:{space:'main'}} : {})}
            className="admin-nav-link" activeOptions={{exact:true,includeSearch:false}} activeProps={{}} aria-current={active?'page':undefined} onClick={close}>
            <Icon/>{t(item.title)}{active&&<span className="ml-auto size-1.5 rounded-full bg-primary"/>}
          </Link>;
        })}
      </div>)}
    </nav>
    <div className="admin-profile"><DropdownMenu modal={!close} onOpenChange={open=>{if(open&&close)setProfileContainer(profileTrigger.current?.closest<HTMLElement>('[role="dialog"]')??undefined)}}><DropdownMenuTrigger asChild><Button ref={profileTrigger} variant="ghost" className="h-auto w-full justify-start px-2 py-2"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-tint text-primary font-semibold">{me?.name.split(' ').slice(0,2).map(part=>part.charAt(0)).join('').toUpperCase()}</span><span className="text-left min-w-0 flex-1"><span className="block">{me?.name}</span><span className="text-xs admin-muted">{t(me?.role || 'Miembro')}</span></span><ChevronDown/></Button></DropdownMenuTrigger><DropdownMenuContent side="top" align="start" className="w-60" container={profileContainer}><DropdownMenuItem asChild><Link to="/settings"><Settings/>{t('Ajustes')}</Link></DropdownMenuItem><DropdownMenuItem asChild><Link to="/admin"><Shield/>{t('Administración')}</Link></DropdownMenuItem><DropdownMenuSeparator/><DropdownMenuItem asChild><Link to="/profile/$id" params={{id:me?.id || ''}}><UserRound/>{t('Ver perfil')}</Link></DropdownMenuItem><DropdownMenuSeparator/><DropdownMenuItem className="text-destructive" onSelect={()=>setLogout(true)}><LogOut/>{t('Cerrar sesión')}</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div><ConfirmDialog open={logout} title="¿Cerrar sesión?" description="Saldrás del panel de administración y volverás a la pantalla de acceso." confirm="Cerrar sesión" destructive onConfirm={()=>{setLogout(false);void signOut().catch(reason=>toast.error(reason.message))}} onCancel={()=>setLogout(false)}/></aside>}
function Frame(){const {t,theme,setTheme,lang,setLang}=useAdmin();const {data:config}=useQuery(adminConfigQuery);const support=config?.site?.supportUrl;const contact=siteHref(support?.includes("@")&&!support.includes(":")?"mailto:"+support:support,true);const {pathname}=useLocation();const [mobile,setMobile]=useState(false);const title=ADMIN_ITEMS.find(i=>i.path===pathname)?.title??'Contenido';return <div className="tx-admin"><Sidebar/><div className="admin-main"><header className="admin-topbar"><div className="flex items-center gap-3 min-w-0"><Button variant="ghost" size="icon" className="admin-mobile-toggle" aria-label={t('Abrir menú')} onClick={()=>setMobile(true)}><Menu/></Button><span className="admin-muted text-xs">{t('Administración')} <span className="mx-2">/</span> <span className="text-foreground">{t(title)}</span></span></div><div className="flex items-center gap-2 shrink-0"><span className="admin-site-status admin-badge" data-tone="success">● {t('Sitio operativo')}</span><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="gap-2" aria-label={t('Idioma')}><Languages/><span>{lang==='en'?'English':'Español'}</span><ChevronDown className="opacity-60"/></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-40">{([['es','Español'],['en','English']] as const).map(([code,label])=><DropdownMenuItem key={code} onSelect={()=>setLang(code)} className="justify-between">{label}{lang===code&&<Check className="text-primary"/>}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu><Button variant="ghost" size="icon" title={t(theme==='dark'?'Tema claro':'Tema oscuro')} aria-label={t(theme==='dark'?'Tema claro':'Tema oscuro')} onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?<Sun/>:<Moon/>}</Button></div></header><main className="admin-content"><Outlet/></main><footer className="admin-footer"><span>© {new Date().getFullYear()} {config?.site?.name||'TxWiki'}</span><div className="flex gap-5"><Link to="/">{t('Ver sitio')}</Link>{contact&&<a href={contact}>{t('Contacto')}</a>}</div></footer></div><Dialog open={mobile} onOpenChange={setMobile}><DialogContent className="left-0 top-0 translate-x-0 translate-y-0 h-dvh max-w-[280px] p-0 border-0 rounded-none gap-0"><DialogTitle className="sr-only">{t('Administración')}</DialogTitle><DialogDescription className="sr-only">{t('Navegación del panel')}</DialogDescription><div className="admin-mobile-sidebar"><Sidebar close={()=>setMobile(false)}/></div></DialogContent></Dialog></div>}
function ReadyFrame() {
  const { ready, t } = useAdmin();
  return ready ? <Frame/> : <div className="tx-skel h-20" role="status" aria-label={t("Cargando")}/>;
}
export function AdminShell(){return <AdminPrefsProvider><ReadyFrame/></AdminPrefsProvider>}
export function Heading({title,subtitle,children}:{title:string;subtitle?:string|undefined;children?:ReactNode}){const {t}=useAdmin();return <div className="admin-heading"><div className="min-w-0"><h1>{t(title)}</h1>{subtitle&&<p>{t(subtitle)}</p>}</div>{children}</div>}
export function SiteLink(){const {t}=useAdmin();return <Button variant="outline" asChild><Link to="/"><ExternalLink/>{t('Ver sitio')}</Link></Button>}
