// Site configuration as an administrator would set it. Sample values.
export const SITE = {
  name: "TxWiki",
  tagline: "Documentación del proyecto",
  /** Header links in the configured order. `icon` is a lucide name key resolved in the header. */
  headerLinks: [
    { label: "Guía de autoría", to: "autoria", icon: "pen" },
    { label: "Referencia API", to: "api", icon: "braces" },
    { label: "Acerca de", to: "acerca", icon: "info" },
    { label: "Estado", href: "https://status.txwiki.example", icon: "activity" },
    { label: "GitHub", href: "https://github.com/txwiki", icon: "github" },
  ] as { label: string; to?: string; href?: string; icon: string }[],
  footer: {
    copyright: "© 2026 Proyecto TxWiki",
    note: "Contenido publicado bajo licencia CC BY-SA 4.0.",
    links: [
      { label: "Privacidad", to: "acerca" },
      { label: "Estado del servicio", href: "https://status.txwiki.example" },
      { label: "Código fuente", href: "https://github.com/txwiki" },
    ] as { label: string; to?: string; href?: string }[],
    loadSeconds: 0.18,
  },
  support: {
    title: "¿Necesitas ayuda?",
    text: "Escribe al equipo de soporte y te respondemos en un día laborable.",
    cta: "Contactar con soporte",
    href: "mailto:soporte@txwiki.example",
    /** Configured colours (oklch) for the support card, light / dark. */
    colors: {
      light: { bg: "oklch(0.3 0.045 200)", fg: "oklch(0.98 0 0)" },
      dark: { bg: "oklch(0.3 0.045 200)", fg: "oklch(0.98 0 0)" },
    },
  },
  providers: ["google", "discord", "github"] as const,
  timezone: "Europe/Madrid",
};
export type Provider = (typeof SITE.providers)[number];
