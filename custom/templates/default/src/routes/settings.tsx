import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { Bell, Globe, LayoutDashboard, Link2, Lock, UserCog } from "lucide-react";
import { usePrefs, useViewState } from "@/lib/prefs";
import { ErrorState, RestrictedState } from "@/components/common/ui";
import { AppFrame, PlainMain } from "@/components/wiki/shell";
import { SettingsSkeleton, useAccount } from "@/components/settings/sections";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Ajustes de la cuenta — TxWiki" },
      { name: "description", content: "Ajustes personales de tu cuenta de TxWiki." },
      { property: "og:title", content: "Ajustes de la cuenta — TxWiki" },
      { property: "og:description", content: "Ajustes personales de tu cuenta de TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsLayout,
});

const NAV = [
  { section: "summary", label: "Resumen", icon: LayoutDashboard },
  { section: "settings", label: "Cuenta", icon: UserCog },
  { section: "public", label: "Perfil público", icon: Globe },
  { section: "notifications", label: "Notificaciones", icon: Bell },
  { section: "connections", label: "Conexiones", icon: Link2 },
  { section: "security", label: "Seguridad", icon: Lock },
  { section: "password", label: "Contraseña", icon: PasswordIcon },
];

function PasswordIcon({ className }: { className?: string }) {
  return <i className={`fa-solid fa-key ${className ?? ""}`} aria-hidden="true" />;
}

function SettingsLayout() {
  const { t, me } = usePrefs();
  const state = useViewState();
  return me ? <SignedSettings /> : <AppFrame><PlainMain>{state === "loading" ? <SettingsSkeleton /> : state === "error" ? <ErrorState /> : <RestrictedState text={t("Inicia sesión para gestionar los ajustes de tu cuenta.")} />}</PlainMain></AppFrame>;
}
function SignedSettings() {
  const { t } = usePrefs();
  const account = useAccount();
  return (
    <AppFrame>
      <PlainMain>
        <link rel="stylesheet" href="/vendor/fontawesome/css/all.min.css" precedence="default" />
        <p className="tx-label">{t("Cuenta")}</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">{t("Ajustes de la cuenta")}</h1>
        <div className="mt-6 grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
          <nav aria-label={t("Secciones de ajustes")} className="tx-scroll-x -mx-4 flex gap-1 border-b px-4 pb-2 md:mx-0 md:flex-col md:border-0 md:p-0">
            {NAV.map((n) => (
              <Link key={n.section} to="/settings/$section" params={{ section: n.section }}
                className="flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                activeProps={{ className: "bg-accent font-semibold text-foreground", "aria-current": "page" }}>
                <n.icon className="size-4" aria-hidden />{t(n.label)}
              </Link>
            ))}
          </nav>
          <div className="min-w-0 space-y-4">
            {account.isPending ? <SettingsSkeleton /> : account.isError ? <ErrorState /> : <Outlet />}
          </div>
        </div>
      </PlainMain>
    </AppFrame>
  );
}
