import {createFileRoute,Outlet,useLocation} from '@tanstack/react-router';
import {AdminScreen} from '@/components/admin/screens';
import {viewTitle} from '@/data/admin/navigation';
export const Route=createFileRoute('/admin/updates')({
 
 head:()=>{const title=viewTitle('updates')+' — Administración TxWiki';const description='Panel de TxWiki: '+viewTitle('updates')+'. Prototipo de administración de documentación.';return {meta:[{title},{name:'description',content:description},{property:'og:title',content:title},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex'}]};},
 component:Updates,
});

function Updates(){const {pathname}=useLocation();return pathname.endsWith("/progress")?<Outlet/>:<AdminScreen view="updates"/>;}
