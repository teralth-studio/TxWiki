import { useState, type FormEvent } from "react";
import type { BlockSpec } from "@/data/admin/blocks";
import { useAdmin } from "@/lib/admin/prefs";
import { Button, Field, Notice, Toggle } from "./ui";

export const hintTones = {
  info: "Información",
  warning: "Advertencia",
  error: "Peligro",
  success: "Éxito",
};
const fileTypes: Record<string, string> = {
  "Importar Markdown": ".md",
  "Importar HTML": ".html,.htm",
  "Importar ZIP": ".zip",
};
const toggles = new Set(["Autorización", "Restringir incrustación", "Números de línea", "Resaltado", "Ajustar líneas", "Ajustar líneas del segundo archivo"]);
const numbers = new Set(["Filas", "Columnas", "Número de columnas", "Grosor"]);

type Props = {
  spec: BlockSpec;
  initial?: Record<string, string>;
  submitLabel: string;
  onSubmit: (values: Record<string, string>, file: File | null) => void | Promise<void>;
  onCancel?: () => void;
};

export function BlockFields({ spec, initial, submitLabel, onSubmit, onCancel }: Props) {
  const { t } = useAdmin();
  const [draft, setDraft] = useState<Record<string, string>>(initial ?? {});
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const values = draft;

  function update(field: string, value: string) {
    setDraft(current => ({ ...current, [field]: value }));
  }

  async function run(action: () => void | Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (spec.name === "Importar sitio web" && values["Autorización"] !== "true") {
        throw new Error(t("Confirma que tienes autorización para importar el contenido."));
      }
      await onSubmit(values, file);
    });
  }

  return <div>
    <div className="admin-block-fields">
      {spec.fields.map(field => {
        const value = values[field] ?? "";
        if (field === "Archivo" || field === "Archivo .md") return <label className="admin-field" key={field}>
          <span>{t(field)}</span>
          <input className="admin-input" type="file" disabled={busy}
            accept={fileTypes[spec.name] ?? (spec.name === "Adjunto" ? undefined : "image/*")}
            onChange={event => {
              const selected = event.target.files?.[0];
              if (!selected) return;
              setFile(selected);
            }} />
          {values["Archivo"] && <span className="admin-muted">{values["Archivo"]}</span>}
        </label>;
        if (toggles.has(field)) return <Toggle key={field} label={field} checked={value === "true"}
          onChange={checked => update(field, String(checked))} />;
        if (field === "Variante") return <label className="admin-field" key={field}>
          <span>{t(field)}</span>
          <select className="admin-input" value={value || "info"} onChange={event => update(field, event.target.value)}>
            {Object.entries(hintTones).map(([tone, label]) => <option key={tone} value={tone}>{t(label)}</option>)}
          </select>
        </label>;
        if (field === "Icono" && (spec.name === "Aviso" || spec.name.startsWith("Callout "))) return <label className="admin-field" key={field}>
          <span>{t(field)}</span>
          <select className="admin-input" value={value} onChange={event => update(field, event.target.value)}>
            <option value="">{t("Automático")}</option>
            {Object.entries(hintTones).map(([icon, label]) => <option key={icon} value={icon}>{t(label)}</option>)}
          </select>
        </label>;
        const options = field.startsWith("Lenguaje") ? ["", "TypeScript", "JavaScript", "Python", "bash", "JSON", "YAML", "HTML", "CSS"]
          : field === "Método" ? ["GET", "POST", "PUT", "PATCH", "DELETE"]
          : field === "Modo" ? ["grid", "carousel"]
          : field === "Alineación" ? ["Izquierda", "Centro", "Derecha"] : undefined;
        const multiline = field.startsWith("Contenido") || field.startsWith("Fuente")
          || field === "Elementos" || (field === "URL" && spec.name === "Galería");
        const type = multiline ? "textarea" : field === "Color" ? "color" : field === "Fecha" ? "date"
          : numbers.has(field) ? "number" : "text";
        return <Field key={field} label={field} value={value || options?.[0] || ""} onChange={text => update(field, text)}
          type={type} {...(options ? { options } : {})} />;
      })}
    </div>
    {error && <Notice error>{error}</Notice>}
    <div className="admin-actions justify-end">
      {onCancel && <Button variant="outline" disabled={busy} onClick={onCancel}>{t("Cancelar")}</Button>}
      <Button disabled={busy} onClick={submit}>{t(submitLabel)}</Button>
    </div>
  </div>;

}
