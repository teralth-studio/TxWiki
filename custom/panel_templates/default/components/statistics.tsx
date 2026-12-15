import { useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownUp } from "lucide-react";
import { api } from "@wiki-client/api";
import { localize } from "@/data/live-wiki";
import { useAdmin } from "@/lib/admin/prefs";
import { Heading } from "./shell";
import { Button, Field, Notice, Section } from "./ui";

type PageRank = { id: number; title: string; titles?: Record<string, string>; total: number; rate?: number };
type SearchRank = { term: string; total: number; empty: number };
type Report = {
  totals: Record<string, number | null>;
  history: { day: string; visitors: number; views: number; users: number; publications: number }[];
  workspaces: { name: string; pages: number; published: number; views: number }[];
  moods: Record<string, number>;
  pages: PageRank[]; best: PageRank[]; worst: PageRank[]; searches: SearchRank[]; emptySearches: SearchRank[];
};
const periods = { "Últimos 7 días": 7, "Últimos 30 días": 30, "Últimos 90 días": 90 } as const;

function Chart({ title, points }: { title: string; points: { day: string; value: number }[] }) {
  const { t } = useAdmin();
  const max = Math.max(1, ...points.map(point => point.value));
  return <div className="admin-chart" role="img" aria-label={t(title)}>
    {points.map(point => <div key={point.day} className="admin-chart-bar" title={`${point.day}: ${point.value}`}
      style={{ "--bar-height": `${(point.value / max) * 100}%` } as CSSProperties} />)}
  </div>;
}
export function Statistics() {
  const { t, lang } = useAdmin();
  const [period, setPeriod] = useState<keyof typeof periods>("Últimos 30 días");
  const [sort, setSort] = useState(false);
  const query = useQuery({
    queryKey: ["admin-statistics", period],
    queryFn: ({ signal }) => api<Report>(`/api/admin/statistics?days=${periods[period]}`, { signal }),
    retry: false,
  });
  const data = query.data;
  const number = (value: number | undefined | null) => value == null ? "—" : new Intl.NumberFormat(lang).format(value);
  const ranks = (items: PageRank[]) => items.length
    ? <ul className="mt-3 space-y-2">{items.map(item => <li key={item.id}>{localize(item.titles, lang) || item.title} · {item.rate === undefined ? number(item.total) : `${number(item.rate)}%`}</li>)}</ul>
    : <p className="admin-muted">{t("No hay datos para este periodo")}</p>;
  const searches = (items: SearchRank[], key: "empty" | "total") => items.length
    ? <ul className="mt-3 space-y-2">{items.map(item => <li key={item.term}>{item.term} · {number(item[key])}</li>)}</ul>
    : <p className="admin-muted">{t("No hay datos para este periodo")}</p>;
  return <><Heading title="Estadísticas" subtitle="Una visión clara del uso y el crecimiento de tu sitio." />
    <div className="max-w-xs"><Field label="Periodo" value={period} onChange={value => setPeriod(value as keyof typeof periods)} options={Object.keys(periods)} /></div>
    {query.isPending && <div className="tx-skel h-64" aria-label={t("Cargando")} />}
    {query.error && <Notice error>{query.error.message}</Notice>}
    {data && <>
      <div className="admin-metrics">{[
        ["Visitantes únicos", "visitors"], ["Usuarios registrados", "users"], ["Páginas publicadas", "published"], ["Reacciones", "reactions"],
      ].map(([title, key]) => <article className="admin-card" key={key}><p className="admin-muted">{t(title || "")}</p><p className="admin-metric-value">{number(data.totals[key || ""])}</p></article>)}</div>
      <Section title="Visitantes y vistas">
        <Chart title="Visitantes y vistas" points={data.history.map(item => ({ day: item.day, value: item.visitors }))} />
        <p className="admin-muted mt-4">{t("Vistas de página")} · {number(data.totals["views"])}</p>
      </Section>
      <div className="admin-grid">
        <Section title="Registros y usuarios activos"><Chart title="Registros" points={data.history.map(item => ({ day: item.day, value: item.users }))} />
          <p className="admin-muted mt-3">{t("Usuarios activos")}: {number(data.totals["activeUsers"])} · {t("Registros")}: {number(data.totals["newUsers"])}</p>
        </Section>
        <Section title="Crecimiento de contenido"><Chart title="Páginas publicadas" points={data.history.map(item => ({ day: item.day, value: item.publications }))} />
          <p className="admin-muted mt-3">{t("Páginas publicadas")}: {number(data.totals["published"])}</p>
        </Section>
      </div>
      <Section title="Páginas más vistas">{ranks(data.pages)}</Section>
      <Section title="Rendimiento por espacio">
        <Button variant="outline" size="sm" className="mb-4" onClick={() => setSort(value => !value)}><ArrowDownUp />{t("Ordenar por vistas")}</Button>
        <div className="admin-table-scroll"><table className="admin-table">
          <thead><tr><th scope="col">{t("Espacio")}</th><th scope="col">{t("Vistas")}</th><th scope="col">{t("Páginas")}</th><th scope="col">{t("Publicadas")}</th></tr></thead>
          <tbody>{[...data.workspaces].sort((a,b) => sort ? b.views - a.views : a.name.localeCompare(b.name, lang)).map(item =>
            <tr key={item.name}><td>{item.name}</td><td>{number(item.views)}</td><td>{number(item.pages)}</td><td>{number(item.published)}</td></tr>)}</tbody>
        </table></div>
      </Section>
      <div className="admin-grid">
        <Section title="Distribución de reacciones">
          <div className="flex flex-wrap gap-4">{[["Positivas","happy"],["Neutras","neutral"],["Negativas","sad"]].map(([label,key]) =>
            <span key={key}>{t(label || "")} · {number(data.moods[key || ""] || 0)}</span>)}</div>
          <h3 className="mt-4">{t("Mejor valorada")}</h3>{ranks(data.best)}
          <h3 className="mt-4">{t("Peor valorada")}</h3>{ranks(data.worst)}
        </Section>
        <Section title="Búsquedas">
          <p className="admin-metric-value">{number(data.totals["searches"])}</p><p className="admin-muted">{t("Total de búsquedas")}</p>
          <div className="admin-grid mt-6">
            <article className="admin-card"><h3>{t("Búsquedas populares")}</h3>{searches(data.searches, "total")}</article>
            <article className="admin-card"><h3>{t("Sin resultados")}</h3>{searches(data.emptySearches, "empty")}</article>
          </div>
        </Section>
      </div>
    </>}
  </>;
}
