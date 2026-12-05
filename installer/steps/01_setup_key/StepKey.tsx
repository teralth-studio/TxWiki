import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@/router";
import { ArrowRight, ChevronDown, CircleCheck, Loader2 } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { setupRequest } from '@/api';
import type { ErrKey } from "@/installer/validation";

import { BackButton, PasswordField, StepCard } from "@/components/installer/ui";

export function StepKey() {
  const { state, actions, t } = useInstaller();
  const navigate = useNavigate();
  const [error, setError] = useState<ErrKey | "rejected" | null>(null);
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      pending.current?.abort();
    },
    [],
  );

  const goNext = () => void navigate({ to: "/installer/$step", params: { step: "2" } });

  const submit = async () => {
    if (checking) return;
    if (state.keyAuthorized) {
      goNext();
      return;
    }
    const key = state.setupKey;
    if (!key.trim()) {
      setError("required");
      return;
    }
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(key)) {
      setError("keyFormat");
      return;
    }
    setError(null);
    setChecking(true);
    const controller = new AbortController(); pending.current = controller;
    try {
      await setupRequest('authorize', key, {}, controller.signal);
      if (!controller.signal.aborted) {
        actions.authorizeKey();
        toast.success(t.s1.authorized);
        goNext();
      }
    } catch {
      if (!controller.signal.aborted) {
        setError("rejected");
        toast.error(t.s1.rejected);
      }
    } finally { if (!controller.signal.aborted) setChecking(false); }
  };

  const errorText = error === null ? undefined : error === "rejected" ? t.s1.rejected : t.errors[error];

  return (
    <StepCard
      eyebrow={t.stepper.of(1, 7)}
      title={t.s1.title}
      description={t.s1.desc}
      onSubmit={submit}
      footer={
        <>
          <BackButton to={0} />
          <Button type="submit" className="h-11 px-5" disabled={checking}>
            {checking ? <Loader2 className="animate-spin" /> : null}
            {checking ? t.s1.authorizing : t.common.continue}
            {checking ? null : <ArrowRight />}
          </Button>
        </>
      }
    >
      <PasswordField
        label={t.s1.label}
        value={state.setupKey}
        onChange={(value) => {
          actions.setSetupKey(value);
          setError(null);
        }}
        error={errorText}
        hint={t.s1.hint}
        autoComplete="one-time-code"
        required
        disabled={checking}
      />

      <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm empty:hidden">
        {checking ? (
          <span className="text-muted-foreground">{t.s1.authorizing}</span>
        ) : state.keyAuthorized ? (
          <>
            <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
            <span>{t.s1.alreadyAuthorized}</span>
          </>
        ) : null}
      </p>

      <details className="group rounded-lg border bg-background/40">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          {t.s1.guideTitle}
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="border-t px-4 py-4 text-sm leading-relaxed text-muted-foreground">
          <ol className="list-decimal space-y-1.5 pl-5">
            {t.s1.guide.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
          <p className="mt-3">{t.s1.guideMissing}</p>
        </div>
      </details>
    </StepCard>
  );
}
