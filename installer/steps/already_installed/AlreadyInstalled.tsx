import { Link } from "@/router";
import { CircleCheck, ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { DOCS_URL } from "@/installer/i18n";

export function AlreadyInstalled() {
  const { t } = useInstaller();
  return (
    <section className="mx-auto max-w-xl rounded-xl border bg-card px-6 py-10 text-center sm:px-10 sm:py-12">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full border border-success/50 text-success">
        <CircleCheck className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">{t.installed.title}</h1>
      <p className="mx-auto mt-3 max-w-prose text-sm leading-relaxed text-muted-foreground">
        {t.installed.desc}
      </p>
      <div className="mt-8 flex flex-col items-center gap-4">
        <Button asChild className="h-11 px-6">
          <Link to="/">{t.installed.goSite}</Link>
        </Button>
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {t.common.documentation}
          <ExternalLink className="size-3.5" aria-hidden="true" />
          <span className="sr-only">({t.common.opensNewTab})</span>
        </a>
      </div>
    </section>
  );
}
