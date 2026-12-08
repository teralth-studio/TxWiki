import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/two-factor-setup")({ beforeLoad: () => { throw redirect({ to: "/settings/$section", params: { section: "security" }, replace: true }); } });
