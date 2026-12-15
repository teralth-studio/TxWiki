import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { readUpdateProgress } from "@wiki-client/endpoints";
import { ArrowLeft } from "lucide-react";
import { useT } from "@/lib/prefs";
import { LogoMark } from "./ui";
import { SITE } from "@/data/site";

const COPY: Record<string, { title: string; text: string; line: string }> = {
  "401": { title: "Necesitas iniciar sesión", text: "Esta página requiere una cuenta. Inicia sesión y vuelve a intentarlo.", line: "GET /pagina → 401 no autenticado" },
  "403": { title: "No tienes acceso", text: "Tu cuenta no tiene permiso para ver esta página.", line: "GET /pagina → 403 acceso denegado" },
  "404": { title: "Página no encontrada", text: "La página que buscas no existe o se ha movido.", line: "GET /pagina → 404 no encontrada" },
  "429": { title: "Demasiadas peticiones", text: "Has hecho muchas peticiones en poco tiempo. Espera un momento antes de continuar.", line: "GET /pagina → 429 espera un momento" },
  "500": { title: "Algo ha fallado", text: "El servidor no ha podido completar la petición. Ya estamos avisados.", line: "GET /pagina → 5xx error del servidor" },
  maintenance: { title: "Sitio en mantenimiento", text: "El sitio está temporalmente indisponible mientras aplicamos mejoras. Vuelve en unos minutos.", line: "estado: mantenimiento programado…" },
};

/** Types the line, pauses, erases and repeats. Static when the reader prefers reduced motion. */
function Typed({ text }: { text: string }) {
  const [n, setN] = useState(text.length);
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setAnimate(true);
    let i = 0;
    let dir = 1;
    let id: number;
    const tick = () => {
      i += dir;
      setN(i);
      let wait = dir > 0 ? 55 : 25;
      if (i >= text.length) { dir = -1; wait = 2600; }
      else if (i <= 0) { dir = 1; wait = 500; }
      id = window.setTimeout(tick, wait);
    };
    setN(0);
    id = window.setTimeout(tick, 400);
    return () => window.clearTimeout(id);
  }, [text]);
  return (
    <p className="font-mono text-sm text-muted-foreground" aria-hidden>
      <span className="text-link">$</span> {text.slice(0, n)}
      {animate ? <span className="ml-0.5 inline-block h-4 w-2 translate-y-0.5 bg-foreground" style={{ animation: "tx-caret 1s steps(1) infinite" }} /> : null}
    </p>
  );
}

/** Full-page public screens, independent from the wiki shell. */
function MaintenanceStatus(){
  const t=useT();
  const progress=useQuery({queryKey:["maintenance-progress"],queryFn:({signal})=>readUpdateProgress<{active:boolean;progress:number;stage?:string}>({signal}),retry:false,refetchInterval:1200});
  const data=progress.data;
  const ready=data?.active===false||data?.stage==="complete"||data?.stage==="failed";
  const value=data&&Number.isFinite(data.progress)?Math.max(0,Math.min(100,Math.round(data.progress))):undefined;
  return <div className="space-y-3">
    {data?.active&&<progress className="w-full accent-primary" max={100} value={value} aria-label={t("Progreso de la actualización")}/>}
    {ready&&<button className="rounded-md border px-3 py-1.5 text-sm" type="button" onClick={()=>location.reload()}>{t("Recargar")}</button>}
  </div>;
}

export function ErrorScreen({ code }: { code: string }) {
  const t = useT();
  const c = COPY[code] ?? COPY["500"];
  if (!c) return null;
  const maintenance = code === "maintenance";
  return (
    <main className="flex min-h-dvh flex-col bg-background px-6 py-8">
      <div className="flex items-center gap-2.5"><LogoMark /><span className="text-[0.95rem] font-semibold tracking-tight">{SITE.name}</span></div>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-5 py-12">
        <p className="font-mono text-6xl font-semibold tracking-tighter text-border-strong sm:text-7xl">{maintenance ? "503" : code === "500" ? "5xx" : code}</p>
        <Typed text={t(c.line)} />
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{t(c.title)}</h1>
          <p className="text-muted-foreground">{t(c.text)}</p>
        </div>
        {maintenance ? <MaintenanceStatus/> : (
          <p><Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-link underline underline-offset-4"><ArrowLeft className="size-4" aria-hidden />{t("Volver")}</Link></p>
        )}
      </div>
    </main>
  );
}
