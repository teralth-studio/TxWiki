import {createFileRoute} from '@tanstack/react-router';
import {AdminScreen} from '@/components/admin/screens';
import {viewTitle} from '@/data/admin/navigation';
export const Route=createFileRoute('/admin/proxy')({
 
 head:()=>{const title=viewTitle('proxy')+' — Administración TxWiki';const description='Panel de TxWiki: '+viewTitle('proxy')+'. Prototipo de administración de documentación.';return {meta:[{title},{name:'description',content:description},{property:'og:title',content:title},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex'}]};},
 component:()=> <AdminScreen view="proxy"/>,
});
