import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AuthCard } from "@/components/auth/screens";
import { Spinner } from "@/components/common/ui";
import { useT } from "@/lib/prefs";
import { ErrorScreen } from "@/components/common/error-page";

export const Route = createFileRoute("/auth/oauth/$provider/callback")({ component: Callback });

function Callback() {
  const { provider } = Route.useParams();
  const t = useT();
  const valid = ["google", "discord", "github"].includes(provider) || /^custom-[a-z0-9][a-z0-9-]{0,12}$/.test(provider);
  useEffect(() => {
    if (valid) location.replace(`/auth/oauth/${encodeURIComponent(provider)}/finish${location.search}`);
  }, [provider, valid]);
  return valid ? <AuthCard title={t("Completando el inicio de sesión…")}><Spinner /></AuthCard> : <ErrorScreen code="404" />;
}
