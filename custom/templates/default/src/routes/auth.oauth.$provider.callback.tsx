import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AuthCard } from "@/components/auth/screens";
import { Spinner } from "@/components/common/ui";
import { useT } from "@/lib/prefs";

export const Route = createFileRoute("/auth/oauth/$provider/callback")({ component: Callback });
function Callback() {
  const { provider } = Route.useParams();
  const t = useT();
  useEffect(() => {
    if (/^[a-z0-9-]{1,40}$/.test(provider)) {
      location.replace(`/auth/oauth/${encodeURIComponent(provider)}/finish${location.search}`);
    }
  }, [provider]);
  return <AuthCard title={t("Iniciar sesión")}><Spinner /></AuthCard>;
}
