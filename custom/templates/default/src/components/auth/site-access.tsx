import { useState } from "react";
import { unlockSite } from "@wiki-client/endpoints";
import { useT } from "@/lib/prefs";
import { AuthCard } from "./screens";
import { PasswordField } from "@/components/common/ui";
import { Button } from "@/components/ui/button";

export function SiteAccess() {
  const t = useT();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <AuthCard title={t("Requiere contraseña")}>
    <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      setBusy(true);
      setError("");
      void unlockSite(password).then(() => location.reload()).catch(reason => {
        setError(reason instanceof Error ? reason.message : String(reason));
        setBusy(false);
      });
    }}>
      <PasswordField label={t("Contraseña")} value={password} onChange={event => setPassword(event.target.value)} />
      {error && <p role="alert" className="text-danger">{error}</p>}
      <Button type="submit" disabled={!password || busy} className="w-full">{t("Continuar")}</Button>
    </form>
  </AuthCard>;
}
