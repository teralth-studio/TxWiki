import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { useAdmin } from "@/lib/admin/prefs";
import { canSaveSmtp } from "@/data/admin/fixtures";
import { Heading } from "./shell";
import { Badge, Button, Field, LeaveGuard, Notice, SaveButton, Section, Toggle } from "./ui";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Smtp = { enabled: boolean; host: string; port: number; secure: boolean; user: string; from: string; passwordConfigured: boolean };
type Template = { id: string; subject: string; html?: string; variables?: { name: string; description?: string; bodyOnly?: boolean }[] };

export function SmtpScreen() {
  const { t } = useAdmin();
  const config = useQuery({ queryKey: ["admin-smtp"], queryFn: ({ signal }) => api<{ smtp: Smtp }>("/api/admin/smtp", { signal }), retry: false });
  return <><Heading title="Correo (SMTP)" />
    {config.error ? <Notice error>{config.error.message}</Notice> : config.data ? <SmtpForm initial={config.data.smtp} /> : <div className="tx-skel h-64" aria-label={t("Cargando")} />}
    {config.data ? <Templates /> : null}
  </>;
}

function SmtpForm({ initial }: { initial: Smtp }) {
  const { t } = useAdmin();
  const [data, setData] = useState(initial);
  const [password, setPassword] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [proof, setProof] = useState("");
  const [test, setTest] = useState<"pending" | "success" | "error">("pending");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");

  function edit(values: Partial<Smtp>) {
    setData(old => ({ ...old, ...values }));
    setProof("");
    setTest("pending");
    setDirty(true);
  }

  async function submit(testing: boolean) {
    if (busy || (!testing && !canSaveSmtp(data.enabled, test))) return;
    setBusy(true);
    setError("");
    const { enabled, host, port, secure, user, from } = data;
    const fields = { enabled, host, port, secure, user, from, password, testEmail };
    try {
      if (testing) {
        const result = await api<{ proof: string }>("/api/admin/smtp/test", { method: "POST", body: fields });
        setProof(result.proof);
        setTest("success");
      } else {
        await api("/api/admin/smtp", { method: "PUT", body: enabled ? { ...fields, proof } : { enabled: false } });
        setPassword("");
        setProof("");
        setTest("pending");
        setDirty(false);
      }
      toast.success(t(testing ? "Aprobado" : "Cambios guardados"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setProof("");
      setTest("error");
    } finally { setBusy(false); }
  }

  return <Section title="Configuración de correo SMTP">
    <form onSubmit={event => { event.preventDefault(); void submit(false); }}>
      <Toggle label="Activar SMTP" checked={data.enabled} onChange={enabled => edit({ enabled })} />
      {data.enabled ? <>
        <div className="admin-grid">
          <Field label="Servidor" value={data.host || ""} onChange={host => edit({ host })} disabled={busy} required />
          <Field label="Puerto" type="number" value={String(data.port || 587)} onChange={port => edit({ port: Number(port) })} disabled={busy} required />
          <Field label="Usuario" value={data.user || ""} onChange={user => edit({ user })} disabled={busy} />
          <Field label="Contraseña" type="password" value={password} onChange={value => { setPassword(value); edit({}); }} disabled={busy}
            placeholder={data.passwordConfigured ? t("Dejar vacío para conservar") : ""} />
          <Field label="Remitente" value={data.from || ""} onChange={from => edit({ from })} disabled={busy} required />
          <Toggle label="Conexión segura" checked={data.secure} onChange={secure => edit({ secure })} />
        </div>
        <div className="mb-5 border-t pt-5">
          <h3 className="mb-4 font-medium">{t("Correo de prueba")}</h3>
          <Field label="Destinatario" type="email" value={testEmail} onChange={value => { setTestEmail(value); edit({}); }} disabled={busy} />
          <Button variant="outline" disabled={busy || !testEmail.includes("@")} onClick={() => void submit(true)}><Send />{t("Enviar prueba")}</Button>
          <div className="mt-3"><Badge>{test === "success" ? "Aprobado" : test === "error" ? "Fallido" : "Pendiente"}</Badge></div>
        </div>
      </> : null}
      {error && <Notice error>{error}</Notice>}
      <SaveButton disabled={busy || !canSaveSmtp(data.enabled, test) || (data.enabled && !proof)} />
    </form>
    <LeaveGuard dirty={dirty} />
  </Section>;
}

function Templates() {
  const { t } = useAdmin();
  const [template, setTemplate] = useState<Template>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useQuery({
    queryKey: ["smtp-templates"], queryFn: ({ signal }) => api<{ messages: Template[] }>("/api/admin/smtp/messages", { signal }), retry: false,
  });
  async function select(id: string) {
    setError("");
    try { setTemplate(await api<Template>(`/api/admin/smtp/messages/${encodeURIComponent(id)}`)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function save() {
    if (!template || busy) return;
    setBusy(true);
    try {
      await api(`/api/admin/smtp/messages/${encodeURIComponent(template.id)}`, { method: "PUT", body: { subject: template.subject, html: template.html } });
      setTemplate(undefined);
      await list.refetch();
      toast.success(t("Cambios guardados"));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }
  return <Section title="Plantillas de correo">
    {list.error && <Notice error>{list.error.message}</Notice>}
    {!template && error && <Notice error>{error}</Notice>}
    {list.data?.messages.map(item => <div className="admin-toolbar" key={item.id}>
      <strong>{item.subject}</strong><Button variant="outline" onClick={() => void select(item.id)}>{t("Editar")}</Button>
    </div>)}
    <Dialog open={Boolean(template)} onOpenChange={open => { if (!open && !busy) setTemplate(undefined); }}>
      <DialogContent className="admin-modal">
        <DialogTitle>{t("Plantilla de correo")}</DialogTitle>
        <DialogDescription>{template?.id}</DialogDescription>
        {template && <>
          <Field label="Asunto" value={template.subject} onChange={subject => setTemplate({ ...template, subject })} />
          <Field label="Cuerpo HTML" type="textarea" value={template.html || ""} onChange={html => setTemplate({ ...template, html })} />
          <p className="admin-muted">{t("Variables permitidas")}: {template.variables?.map(variable => `{{${variable.name}}}`).join(", ")}</p>
          {error && <Notice error>{error}</Notice>}
          <div className="admin-actions justify-end">
            <Button variant="outline" disabled={busy} onClick={() => setTemplate(undefined)}>{t("Cancelar")}</Button>
            <Button disabled={busy} onClick={() => void save()}>{t("Guardar cambios")}</Button>
          </div>
        </>}
      </DialogContent>
    </Dialog>
  </Section>;
}
