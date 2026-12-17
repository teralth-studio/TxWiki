import { useEffect, useState } from "react";
import katex from "katex";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOptionalPrefs, useT } from "@/lib/prefs";
import { CopyButton } from "@/components/common/ui";
import { CodeBlock } from "./code";

const METHOD: Record<string, string> = {
  GET: "border-info/40 bg-info-soft text-info",
  POST: "border-success/40 bg-success-soft text-success",
  PUT: "border-warning/40 bg-warning-soft text-warning",
  PATCH: "border-warning/40 bg-warning-soft text-warning",
  DELETE: "border-danger/40 bg-danger-soft text-danger",
};
export type EndpointDef = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  params?: { name: string; in: "path" | "query" | "header"; type: string; required?: boolean; text: string }[];
  body?: string;
  responses?: { status: number; text: string; body?: string }[];
};
export function Endpoint({ def, defaultOpen }: { def: EndpointDef; defaultOpen?: boolean }) {
  const t = useT();
  const [status, setStatus] = useState(def.responses?.[0]?.status);
  const res = def.responses?.find((r) => r.status === status);
  const hasDetail = def.params || def.body || def.responses;
  const head = (
    <>
      <span className={cn("w-16 shrink-0 rounded border py-0.5 text-center font-mono text-xs font-semibold", METHOD[def.method])}>{def.method}</span>
      <span className="min-w-0 flex-1"><span className="block font-mono text-[0.84rem] break-all">{def.path}</span><span className="block text-sm text-muted-foreground">{def.summary}</span></span>
    </>
  );
  if (!hasDetail) return <div className="flex items-start gap-3 rounded-md border bg-card px-3.5 py-3">{head}<CopyButton text={def.path} /></div>;
  return (
    <details open={defaultOpen} className="group rounded-md border bg-card">
      <summary className="flex cursor-pointer list-none items-start gap-3 rounded-md px-3.5 py-3 [&::-webkit-details-marker]:hidden">
        {head}
        <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="space-y-4 border-t px-3.5 py-4">
        {def.params ? (
          <div>
            <p className="tx-label mb-2">{t("Parámetros")}</p>
            <div className="tx-scroll-x">
              <table>
                <thead><tr><th>{t("Nombre")}</th><th>{t("En")}</th><th>{t("Tipo")}</th><th>{t("Descripción")}</th></tr></thead>
                <tbody>
                  {def.params.map((p) => (
                    <tr key={p.name}><td><code>{p.name}</code>{p.required ? <span className="ml-1 text-danger" title={t("Obligatorio")}>*</span> : null}</td><td>{p.in}</td><td><code>{p.type}</code></td><td>{p.text}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        {def.body ? (<div><p className="tx-label mb-2">{t("Cuerpo")}</p><CodeBlock lang="json" code={def.body} /></div>) : null}
        {def.responses ? (
          <div>
            <p className="tx-label mb-2">{t("Respuestas")}</p>
            <div role="tablist" className="mb-2 flex flex-wrap gap-1.5">
              {def.responses.map((r) => (
                <button key={r.status} role="tab" type="button" aria-selected={r.status === status} onClick={() => setStatus(r.status)}
                  className={cn("rounded border px-2 py-0.5 font-mono text-xs", r.status === status ? "border-primary bg-tint font-semibold text-link" : "text-muted-foreground hover:text-foreground")}>
                  {r.status}
                </button>
              ))}
            </div>
            {res ? (<><p className="mb-2 text-sm text-muted-foreground">{res.text}</p>{res.body ? <CodeBlock lang="json" code={res.body} /> : null}</>) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
export function OpenApiGroup({ title, source, endpoints }: { title: string; source: string; endpoints: EndpointDef[] }) {
  const t = useT();
  return (
    <section className="rounded-md border">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b bg-muted/50 px-3.5 py-2.5">
        <span className="font-semibold">{title}</span>
        <span className="font-mono text-xs text-muted-foreground">{t("Generado desde")} {source}</span>
      </header>
      <div className="space-y-2 p-2.5">{endpoints.map((e) => <Endpoint key={e.method + e.path} def={e} />)}</div>
    </section>
  );
}

export function Diagram({engine,state,source}:{engine:"Mermaid"|"PlantUML";state?:"ready"|"loading"|"error";source:string}) {
  const theme=useOptionalPrefs()?.theme;
  const t=useT();
  const [svg,setSvg]=useState("");
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(state==="error"||state==="loading")return;
    let active=true;
    setSvg("");setFailed(false);
    void import("./diagram-render").then(({renderDiagram})=>renderDiagram(engine,source,theme==="dark"))
      .then(result=>{if(active)setSvg(result);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[engine,source,theme,state]);
  return <figure className="rounded-md border bg-card">
    <div className="flex items-center justify-between border-b px-3.5 py-2"><span className="tx-label">{engine}</span><CopyButton text={source} label={t("Copiar código del diagrama")} className="size-6"/></div>
    {failed||state==="error"?<div role="alert" className="space-y-2 p-4"><p className="flex gap-2 text-sm text-danger"><AlertTriangle className="size-4" aria-hidden/>{t("No se pudo generar el diagrama. Se muestra el código fuente.")}</p><pre className="tx-scroll-x rounded bg-code p-3 font-mono text-xs">{source}</pre></div>:
    svg?<div className="tx-scroll-x p-5" data-diagram-engine={engine} role="img" aria-label={engine} dangerouslySetInnerHTML={{__html:svg}}/>:
    <div className="tx-skel m-5 h-24" role="status" aria-label={t("Cargando diagrama")}/>}
  </figure>;
}

export function MathInline({ tex }: { tex: string }) {
  return <span dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false, trust: false }) }} />;
}
export function MathBlock({ tex, align = "center" }: { tex: string; align?: "center" | "left" }) {
  const t = useT();
  return (
    <div className="flex items-center gap-3 rounded-md border bg-card px-4 py-3">
      <div className={cn("tx-scroll-x min-w-0 flex-1", align === "center" ? "text-center" : "text-left [&_.katex-display>.katex]:text-left")} dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false, displayMode: true }) }} />
      <CopyButton text={tex} label={t("Copiar fórmula")} />
    </div>
  );
}
