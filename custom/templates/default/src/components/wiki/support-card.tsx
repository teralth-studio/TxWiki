import { ArrowUpRight } from "lucide-react";
import type { SiteSupport } from "@/data/live-wiki";
import { SITE } from "@/data/site";
import { cn } from "@/lib/utils";

function background(start?: string, end?: string) {
  const isColor = (value?: string) => Boolean(value && /^#[a-f0-9]{6}$/i.test(value));
  if (!isColor(start)) return undefined;
  return isColor(end) ? `linear-gradient(135deg, ${start}, ${end})` : start;
}

export function SupportCard({ title, description, button, support, theme, url, preview = false, className }: {
  title: string; description: string; button: string; support?: SiteSupport | undefined;
  theme: "light" | "dark"; url?: string | undefined; preview?: boolean; className?: string;
}) {
  const colors = SITE.support.colors[theme];
  const action = <>{button}<ArrowUpRight className="size-3.5" aria-hidden /></>;
  const actionClass = "mt-2.5 inline-flex items-center gap-1 rounded px-2 py-1 font-medium underline underline-offset-4";
  const actionStyle = { background: background(support?.buttonBackground, support?.buttonBackgroundEnd) };
  return <section aria-label={title} className={cn("rounded-md p-3.5 text-sm", className)}
    style={{ background: background(support?.background, support?.backgroundEnd) ?? colors.bg, color: colors.fg }}>
    <p className="font-semibold">{title}</p>
    <p className="mt-1 opacity-85">{description}</p>
    {url ? <a href={url} className={actionClass} style={actionStyle}>{action}</a>
      : preview ? <span className={actionClass} style={actionStyle}>{action}</span> : null}
  </section>;
}
