import { createFileRoute } from "@tanstack/react-router";
import { ChangePasswordScreen } from "@/components/auth/screens";

export const Route = createFileRoute("/change-password")({
  head: () => ({
    meta: [
      { title: "Cambia tu contraseña — TxWiki" },
      { name: "description", content: "Cambia tu contraseña en TxWiki." },
      { property: "og:title", content: "Cambia tu contraseña — TxWiki" },
      { property: "og:description", content: "Cambia tu contraseña en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ChangePasswordScreen,
});
