import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, Search } from "lucide-react";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Heading } from "./shell";
import { adminConfigQuery } from "./live-settings";
import { Badge, Button, Notice, Pagination } from "./ui";

type Log = { id: number; username: string; actionKey: string; occurredAt: string; detail?: string };
type Job = {
  id: number; status: "success" | "queued" | "error" | "running"; createdAt: string;
  category: string; action: string; attempts: number; errorCode?: string | null;
};
type Result = { page: number; totalPages: number; total: number; logs?: Log[]; jobs?: Job[]; timeZone?: string };
const statusLabel = { success: "Success", queued: "Queued", error: "Error", running: "Running" } as const;

export function ActivityScreen({ kind }: { kind: "logs" | "jobs" }) {
  const { t, lang } = useAdmin();
  const config=useQuery(adminConfigQuery);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [detail, setDetail] = useState<Job>();
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const result = useQuery({
    queryKey: [kind, page, filter],
    queryFn: ({ signal }) => api<Result>(`/api/admin/${kind}?${new URLSearchParams({ page: String(page), search: filter })}`, { signal }),
    retry: false,
  });
  const jobs = kind === "jobs";
  const date = (value: string) => {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime())
      ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone:result.data?.timeZone||config.data?.site?.timeZone||"UTC" }).format(parsed)
      : "—";
  };
  return <>
    <Heading title={jobs ? "Trabajos" : "Registros"} />
    <form className="admin-toolbar" onSubmit={event => { event.preventDefault(); setPage(1); setFilter(search.trim()); }}>
      <label className="admin-search">
        <Search aria-hidden />
        <input className="admin-input" type="search" aria-label={t("Buscar")} value={search} onChange={event => setSearch(event.target.value)} maxLength={100} />
      </label>
      <Button type="submit">{t("Buscar")}</Button>
    </form>
    {result.isPending ? <div className="tx-skel h-64" aria-label={t("Cargando")} /> : null}
    {result.error ? <Notice error>{result.error.message}</Notice> : null}
    {result.data ? <>
      <div className="admin-table-scroll">
        <table className="admin-table admin-table-plain">
          <thead><tr>
            <th scope="col">ID</th>
            {jobs ? <><th scope="col">{t("Fecha y hora")}</th><th scope="col">{t("Estado")}</th><th scope="col">{t("Categoría")}</th></> : <th scope="col">{t("Usuario")}</th>}
            <th scope="col">{t("Acción")}</th>
            {jobs ? <><th scope="col">{t("Intentos")}</th><th scope="col">{t("Acciones")}</th></> : <th scope="col">{t("Fecha y hora")}</th>}
          </tr></thead>
          <tbody>
            {result.data.logs?.map(log => <tr key={log.id}><td>{log.id}</td><td>{log.username}</td><td>{log.actionKey}{log.detail ? <p className="admin-muted">{log.detail}</p> : null}</td><td>{date(log.occurredAt)}</td></tr>)}
            {result.data.jobs?.map(job => <tr key={job.id}>
              <td>{job.id}</td><td>{date(job.createdAt)}</td><td><Badge>{statusLabel[job.status]}</Badge></td>
              <td>{job.category}</td><td>{job.action}</td><td>{job.attempts}</td>
              <td>{job.status === "error" ? <Button variant="outline" size="icon" aria-label={t("Detalle del trabajo")} onClick={event => {
                detailTrigger.current = event.currentTarget;
                setDetail(job);
              }}><Eye /></Button> : null}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {!result.data.total ? <p className="admin-empty">{t("Todavía no hay elementos")}</p> : null}
      <Pagination page={result.data.page} total={result.data.totalPages} onChange={setPage} />
    </> : null}
    <Dialog open={Boolean(detail)} onOpenChange={open => { if (!open) setDetail(undefined); }}>
      <DialogContent className="admin-modal" onCloseAutoFocus={event => {
        if (!detailTrigger.current?.isConnected) return;
        event.preventDefault();
        detailTrigger.current.focus();
      }}>
        <DialogTitle>{t("Detalle del trabajo")}</DialogTitle>
        <DialogDescription>{detail?.action}</DialogDescription>
        <p className="font-mono">{detail?.errorCode || "—"}</p>
        <Button variant="outline" onClick={() => setDetail(undefined)}>{t("Cerrar")}</Button>
      </DialogContent>
    </Dialog>
  </>;
}
