import {createFileRoute} from '@tanstack/react-router';
import {AdminScreen} from '@/components/admin/screens';
import {viewTitle} from '@/data/admin/navigation';
export const Route=createFileRoute('/admin/connections')({
 
 head:()=>{const title=viewTitle('connections')+' — Administración TxWiki';const description='Panel de TxWiki: '+viewTitle('connections')+'. Prototipo de administración de documentación.';return {meta:[{title},{name:'description',content:description},{property:'og:title',content:title},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex'}]};},
 component:()=> <AdminScreen view="connections"/>,
});
