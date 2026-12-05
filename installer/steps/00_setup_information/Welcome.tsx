import { useNavigate } from "@/router";
import { ArrowRight, Check, ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { DOCS_URL } from "@/installer/i18n";

import { StepCard } from "@/components/installer/ui";

export function Welcome() {
  const { t, actions } = useInstaller();
  const navigate = useNavigate();

  return (
    <StepCard
      eyebrow={`${t.brand.product} ${t.brand.installer}`}
      title={t.s0.title}
      description={t.s0.lead}
      footer={
        <>
          <Button asChild variant="outline" className="h-11 px-4">
            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">
              {t.common.documentation}
              <ExternalLink aria-hidden="true" />
              <span className="sr-only">({t.common.opensNewTab})</span>
            </a>
          </Button>
          <Button
            type="button"
            className="h-11 px-5"
            onClick={() => {
              actions.start();
              void navigate({ to: "/installer/$step", params: { step: "1" } });
            }}
          >
            {t.common.continue}
            <ArrowRight />
          </Button>
        </>
      }
    >
      <section aria-labelledby="configures-title">
        <h2 id="configures-title" className="text-sm font-semibold">
          {t.s0.configuresTitle}
        </h2>
        <ul className="mt-3 space-y-2.5">
          {t.s0.configures.map((item) => (
            <li key={item} className="flex items-start gap-3 text-sm leading-relaxed">
              <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="faq-title">
        <h2 id="faq-title" className="text-sm font-semibold">
          {t.s0.faqTitle}
        </h2>
        <dl className="mt-3 divide-y rounded-lg border bg-background/40">
          {t.s0.faq.map((item) => (
            <div key={item.q} className="px-4 py-3.5">
              <dt className="text-sm font-medium">{item.q}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </StepCard>
  );
}
