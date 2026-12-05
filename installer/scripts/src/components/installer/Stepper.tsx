import { Check, Info, Lock } from "lucide-react";

import { useInstaller } from "@/installer/context";
import { TOTAL_STEPS, isStepDone, isUnlocked } from "@/installer/model";
import { cn } from "@/lib/utils";

import { StepLink } from "./ui";

/** Sidebar list on desktop, compact numbered row on mobile. `current` is 0 on the welcome page. */
export function Stepper({ current }: { current: number }) {
  const { state, t } = useInstaller();
  // While the installation runs or after it ends, the other steps are closed.
  const frozen = current === TOTAL_STEPS;
  const steps = Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1);

  return (
    <nav aria-label={t.stepper.label}>
      <p className="mb-3 text-sm lg:hidden" aria-hidden="true">
        {current > 0 ? (
          <>
            <span className="text-muted-foreground">{t.stepper.of(current, TOTAL_STEPS)} · </span>
            <span className="font-medium">{t.stepper.names[current - 1]}</span>
          </>
        ) : (
          <span className="font-medium">{t.stepper.intro}</span>
        )}
      </p>
      <ol className="flex items-center justify-between gap-1 lg:flex-col lg:items-stretch lg:gap-1">
        <li className="hidden lg:block">
          <StepLink
            step={0}
            aria-current={current === 0 ? "step" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              current === 0 ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60",
              frozen && "pointer-events-none opacity-60",
            )}
            {...(frozen ? { tabIndex: -1, "aria-disabled": true } : {})}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border">
              <Info className="size-3.5" aria-hidden="true" />
            </span>
            {t.stepper.intro}
          </StepLink>
        </li>
        {steps.map((n) => {
          const name = t.stepper.names[n - 1] ?? "";
          const isCurrent = n === current;
          const done = isStepDone(state, n);
          const open = isUnlocked(state, n) && !(frozen && !isCurrent);
          const status = isCurrent
            ? t.stepper.current
            : done
              ? t.stepper.done
              : open
                ? t.stepper.pending
                : t.stepper.locked;
          const bubble = (
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs lg:size-7",
                isCurrent && "border-primary bg-primary text-primary-foreground",
                !isCurrent && done && "border-success/60 text-success",
                !isCurrent && !done && !open && "border-dashed text-muted-foreground",
              )}
            >
              {done && !isCurrent ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : !open ? (
                <Lock className="size-3" aria-hidden="true" />
              ) : (
                n
              )}
            </span>
          );
          const content = (
            <>
              {bubble}
              <span className="sr-only lg:not-sr-only lg:min-w-0 lg:flex-1 lg:truncate">
                <span className="lg:hidden">{n}. </span>
                {name}
              </span>
              <span className="sr-only"> — {status}</span>
            </>
          );
          const base =
            "flex min-h-11 items-center justify-center gap-3 rounded-lg text-sm lg:justify-start lg:px-3 lg:py-2";
          return (
            <li key={n} className="lg:block">
              {open ? (
                <StepLink
                  step={n}
                  aria-current={isCurrent ? "step" : undefined}
                  className={cn(
                    base,
                    "transition-colors",
                    isCurrent ? "font-medium lg:bg-accent" : "text-muted-foreground lg:hover:bg-accent/60",
                  )}
                >
                  {content}
                </StepLink>
              ) : (
                <span aria-disabled="true" className={cn(base, "cursor-not-allowed text-muted-foreground/70")}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
