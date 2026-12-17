import {type ReactNode} from 'react';
import {Save,ChevronLeft,ChevronRight,Copy as CopyIcon,CheckCircle2,AlertCircle} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Switch} from '@/components/ui/switch';
import {useBlocker} from '@tanstack/react-router';
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from '@/components/ui/alert-dialog';
import {useAdmin} from '@/lib/admin/prefs';
export {Button};
export function saved(){toast.success('✓');}
export function SaveButton({disabled=false,label='Guardar cambios'}:{disabled?:boolean;label?:string}){const {t}=useAdmin();return <Button type="submit" disabled={disabled}><Save/>{t(label)}</Button>}
export function Section({title,description,children}:{title:string;description?:string;children:ReactNode}){const {t}=useAdmin();return <section className="admin-section"><h2>{t(title)}</h2>{description&&<p className="admin-section-description">{t(description)}</p>}{children}</section>}
export function Field({ label, value, onChange, type = "text", placeholder, required = false, help, options, disabled = false, min, max, step }: {
  label: string;
  value?: string;
  onChange?: (value: string) => void;
  type?: string;
  placeholder?: string | undefined;
  required?: boolean;
  help?: string;
  options?: readonly string[];
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
}) {
  const { t } = useAdmin();
  const color=type==="color" && value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
  return <label className="admin-field">
    <span className="font-medium">{t(label)}{required?" *":""}</span>
    {options ? <select className="admin-input" value={value} onChange={event=>onChange?.(event.target.value)} disabled={disabled}>
      {options.map(option=><option key={option} value={option}>{t(option)}</option>)}
    </select> : type==="textarea" ? <textarea className="admin-input min-h-28" value={value}
      onChange={event=>onChange?.(event.target.value)} placeholder={placeholder} required={required} disabled={disabled}/>
    : type==="color" ? <span className="admin-color-picker">
      <span className="admin-color-swatch" style={{backgroundColor:color}} aria-hidden="true"/>
      <input type="color" value={color} disabled={disabled} onChange={event=>onChange?.(event.target.value)}/>
    </span> : <input className="admin-input" type={type} value={value} onChange={event=>onChange?.(event.target.value)}
      placeholder={placeholder} required={required} disabled={disabled} min={min} max={max} step={step}/>}
    {help&&<span className="admin-muted text-xs">{t(help)}</span>}
  </label>;
}
export function Toggle({label,checked,onChange}:{label:string;checked:boolean;onChange:(v:boolean)=>void}){const {t}=useAdmin();return <label className="admin-toggle"><Switch checked={checked} onCheckedChange={onChange}/><span>{t(label)}</span></label>}
export function Badge({children}:{children:string}){const {t}=useAdmin();const tone=['Success','Saludable','Publicada','Verificado','Configurado'].includes(children)?'success':['Running','Degradado','WIP','Borrador'].includes(children)?'warning':['Error','Fallido'].includes(children)?'danger':['Principal','Activo','Administrador','Predeterminado','Inicio'].includes(children)?'info':'';return <span className="admin-badge" data-tone={tone}>{t(children)}</span>}
export function Pagination({page,total,onChange,jump=false}:{page:number;total:number;onChange:(p:number)=>void;jump?:boolean}) {
  const {t} = useAdmin();
  return <div className="admin-pagination">
    <span className="admin-muted text-xs">{t('Página')} {page} {t('de')} {Math.max(total,1)}</span>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled={page===1} onClick={()=>onChange(page-1)}><ChevronLeft/>{t('Anterior')}</Button>
      {jump && total > 1 && <select className="admin-input h-8! min-w-16" aria-label={t('Ir a la página')}
        value={page} onChange={event=>onChange(Number(event.target.value))}>
        {Array.from({length:total}, (_, index) => <option key={index+1}>{index+1}</option>)}
      </select>}
      <Button variant="outline" size="sm" disabled={page>=total} onClick={()=>onChange(page+1)}>{t('Siguiente')}<ChevronRight/></Button>
    </div>
  </div>;
}
export function Copy({text}:{text:string}){const {t}=useAdmin();return <Button type="button" variant="outline" size="sm" onClick={()=>{navigator.clipboard.writeText(text).then(()=>toast.success(t('Copiado'))).catch(()=>toast.error(t('No se pudo copiar')))}}><CopyIcon/>{t('Copiar')}</Button>}
export function Notice({children,error=false}:{children:ReactNode;error?:boolean}){return <div className="admin-notice flex items-start gap-3" role={error?'alert':'status'}>{error?<AlertCircle className="size-4 shrink-0 mt-1"/>:<CheckCircle2 className="size-4 shrink-0 mt-1"/>}<div>{children}</div></div>}
export function download(name:string,content:string){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([content],{type:'text/plain'}));link.download=name;link.click();URL.revokeObjectURL(link.href);}
export function ConfirmDialog({open,title,description,confirm='Confirmar',cancel='Cancelar',destructive=false,onConfirm,onCancel}:{open:boolean;title:string;description:string;confirm?:string;cancel?:string;destructive?:boolean;onConfirm:()=>void;onCancel:()=>void}){const {t}=useAdmin();return <AlertDialog open={open} onOpenChange={o=>{if(!o)onCancel()}}><AlertDialogContent className="admin-modal"><AlertDialogHeader><AlertDialogTitle>{t(title)}</AlertDialogTitle><AlertDialogDescription>{t(description)}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t(cancel)}</AlertDialogCancel><AlertDialogAction className={destructive?'bg-destructive text-white hover:bg-destructive/90':''} onClick={onConfirm}>{t(confirm)}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}
export function LeaveGuard({dirty}:{dirty:boolean}){const blocker=useBlocker({shouldBlockFn:()=>dirty,enableBeforeUnload:dirty,withResolver:true});return <ConfirmDialog open={blocker.status==='blocked'} title="¿Salir sin guardar?" description="Hay cambios pendientes. Si sales de esta página, se perderán." confirm="Salir sin guardar" cancel="Continuar editando" destructive onConfirm={()=>blocker.proceed?.()} onCancel={()=>blocker.reset?.()}/>}
