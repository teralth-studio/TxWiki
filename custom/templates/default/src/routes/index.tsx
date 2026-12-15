import { createFileRoute } from "@tanstack/react-router";
import { LivePage } from "@/components/wiki/live-page";
export const Route = createFileRoute("/")({ component: LivePage });
