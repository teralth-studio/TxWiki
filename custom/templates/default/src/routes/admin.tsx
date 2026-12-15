import {createFileRoute} from "@tanstack/react-router";
import {AdminShell} from "@/components/admin/shell";
import { usePrefs } from "@/lib/prefs";
import { ErrorScreen } from "@/components/common/error-page";
import { Navigate } from "@tanstack/react-router";
function AdminRoute() {
  const { ready, session, sessionError } = usePrefs();
  if (!ready) return <div className="tx-skel h-20" role="status" aria-label="Loading"/>;
  if (sessionError) return <ErrorScreen code="500"/>;
  if (session === "visitor") return <Navigate to="/login"/>;
  return session === "admin" ? <AdminShell/> : <ErrorScreen code="403"/>;
}
export const Route=createFileRoute("/admin")({component:AdminRoute});
