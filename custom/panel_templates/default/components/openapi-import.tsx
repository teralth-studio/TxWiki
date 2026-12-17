import { useState } from "react";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { Button, Notice } from "./ui";

type Endpoint = {
  method: string;
  path: string;
  title: string;
  description: string;
  parameters: { name: string; location: string; description: string }[];
  schema: string;
  example: string;
  responses: { status: string; description: string; example: string }[];
};

function renderEndpoints(endpoints: Endpoint[], translate: (key: string) => string) {
  const add = (parent: Element, tag: string, value: string, className?: string) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value;
    parent.append(node);
    return node;
  };
  const code = (parent: Element, value: string) => {
    if (value) add(add(parent, "pre", ""), "code", value, "language-json");
  };
  return endpoints.map(endpoint => {
    const wrapper = document.createElement("details");
    wrapper.className = "wiki-api";
    wrapper.dataset["method"] = endpoint.method;
    wrapper.dataset["path"] = endpoint.path;
    wrapper.dataset["open"] = "true";
    wrapper.open = true;
    const summary = add(wrapper, "summary", "");
    add(summary, "span", endpoint.method, "wiki-api-method");
    add(summary, "code", endpoint.path, "wiki-api-path");
    if (endpoint.title) add(summary, "strong", endpoint.title, "wiki-api-title");
    const body = add(wrapper, "div", "", "wiki-api-body");
    if (endpoint.description) add(body, "p", endpoint.description);
    if (endpoint.parameters.length) {
      add(body, "h3", translate("Parámetros"));
      const list = add(body, "ul", "");
      for (const parameter of endpoint.parameters) {
        const item = add(list, "li", "");
        add(item, "code", parameter.name);
        item.append(" (" + parameter.location + ")" + (parameter.description ? " — " + parameter.description : ""));
      }
    }
    if (endpoint.schema || endpoint.example) {
      add(body, "h3", translate("Cuerpo de la solicitud"));
      code(body, endpoint.schema);
      code(body, endpoint.example);
    }
    for (const response of endpoint.responses) {
      add(body, "h3", response.status);
      if (response.description) add(body, "p", response.description);
      code(body, response.example);
    }
    return wrapper.outerHTML;
  }).join("");
}

export function OpenApiImport({ space, onCancel, onImport }: { space: string | undefined; onCancel: () => void; onImport: (html: string) => void }) {
  const { t } = useAdmin();
  const [source, setSource] = useState("");
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function preview() {
    if (!source.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ endpoints: Endpoint[] }>("/api/admin/editor/import/openapi", {
        method: "POST", ...(space ? { space } : {}), body: { source },
      });
      setEndpoints(result.endpoints);
      setSelected(new Set(result.endpoints.map((_, index) => index)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  return <section className="admin-editor-task" aria-label="OpenAPI">
    <h3>OpenAPI</h3>
    {endpoints.length ? <>
      <p className="font-medium">{t("Seleccionar endpoints")}</p>
      <div className="max-h-72 space-y-2 overflow-auto">
        {endpoints.map((endpoint, index) => <label key={endpoint.method + endpoint.path} className="flex items-start gap-2">
          <input type="checkbox" checked={selected.has(index)} onChange={event => {
            const next = new Set(selected);
            if (event.target.checked) next.add(index);
            else next.delete(index);
            setSelected(next);
          }}/>
          <span>{endpoint.method} {endpoint.path}{endpoint.title && " — " + endpoint.title}</span>
        </label>)}
      </div>
    </> : <label className="admin-field">
      <span>{t("JSON o YAML")}</span>
      <textarea className="admin-input min-h-44 font-mono" value={source} disabled={busy} onChange={event => setSource(event.target.value)}/>
    </label>}
    {error && <Notice error>{error}</Notice>}
    <div className="admin-actions">
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{t("Cancelar")}</Button>
      {endpoints.length
        ? <Button type="button" disabled={!selected.size} onClick={() => onImport(renderEndpoints(endpoints.filter((_, index) => selected.has(index)), t))}>{t("Importar")}</Button>
        : <Button type="button" disabled={busy || !source.trim()} onClick={() => void preview()}>{t("Continuar")}</Button>}
    </div>
  </section>;
}
