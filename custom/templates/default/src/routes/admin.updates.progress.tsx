import { createFileRoute } from "@tanstack/react-router";
import { SystemUpdates } from "@/components/admin/system";

export const Route = createFileRoute("/admin/updates/progress")({ component: SystemUpdates });
