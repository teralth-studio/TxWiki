import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@/router";
import { ArrowLeft, Check, CircleAlert, Circle, Loader2 } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { setupRequest, readProgress, installationPayload } from '@/api';
import { cn } from "@/lib/utils";

import { RadialProgress, StepCard, StepLink } from "@/components/installer/ui";

type Status = "running" | "success" | "error";

export function StepInstall() {
  const { state, actions, t, lang } = useInstaller();
  const navigate = useNavigate();
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<Status>("running");
  const [alreadyDone] = useState(state.installed);
  const phase = Math.min(t.s7.phases.length - 1, Math.floor(progress / 25));
  const started = useRef(false);

  // Arriving here again after the installation ended shows "already installed" instead.
  useEffect(() => {
    if (alreadyDone) void navigate({ to: "/installer", replace: true });
  }, [alreadyDone, navigate]);

  useEffect(() => {
    if (alreadyDone || started.current) return;
    started.current = true; const controller = new AbortController();
    const install = async () => {
      try {
        const response = await setupRequest('install', state.setupKey, await installationPayload(state, lang), controller.signal);
        const result = await readProgress(response, item => { if (!controller.signal.aborted && Number.isFinite(item.progress)) setProgress(item.progress); });
        if (result?.stage !== 'starting') throw Error(t.s7.toastError);
        const deadline = Date.now() + 90000;
        while (Date.now() < deadline && !controller.signal.aborted) {
          const probe = new AbortController(); const abort = () => probe.abort();
          controller.signal.addEventListener('abort', abort, { once: true });
          const timeout = window.setTimeout(abort, 3000);
          try {
            const reply = await fetch('/api/config', { cache: 'no-store', signal: probe.signal });
            if (reply.ok && (await reply.json()).site) {
              setProgress(100); setStatus('success'); actions.markInstalled(); toast.success(t.s7.toastSuccess); return;
            }
          } catch {} finally { window.clearTimeout(timeout); controller.signal.removeEventListener('abort', abort); }
          await new Promise(resolve => window.setTimeout(resolve, 1000));
        }
        if (!controller.signal.aborted) throw Error(t.s7.toastError);
      } catch (error) { if (!controller.signal.aborted) { setStatus('error'); toast.error(error instanceof Error ? error.message : t.s7.toastError); } }
    };
    void install(); return () => controller.abort();
  }, []);

  if (alreadyDone) return null;

  return (
    <StepCard eyebrow={t.stepper.of(7, 7)} title={t.s7.title}>
      <div className="flex flex-col items-center gap-6 py-4 text-center">
        <RadialProgress value={progress} label={t.s7.progressLabel} />
        <div role="status" aria-live="polite">
          <h2 className="max-w-md text-lg font-semibold tracking-tight">
            {status === "error" ? t.s7.errorTitle : t.s7.phases[phase]}
          </h2>
        </div>

        <ol className="w-full max-w-md space-y-2 text-left text-sm">
          {t.s7.phases.map((label, i) => {
            const failed = status === "error" && i === phase;
            const done = !failed && (i < phase || status === "success");
            const active = !failed && !done && i === phase && status === "running";
            return (
              <li
                key={label}
                className={cn(
                  "flex items-start gap-2.5",
                  done || active ? "text-foreground" : failed ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {failed ? (
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                ) : done ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                ) : active ? (
                  <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                )}
                <span>{label}</span>
              </li>
            );
          })}
        </ol>

        {status === "success" ? (
          <div className="flex flex-col items-center gap-4">
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{t.s7.successDesc}</p>
            <Button asChild className="h-11 px-6">
              <Link to="/">{t.s7.openSite}</Link>
            </Button>
          </div>
        ) : null}

        {status === "error" ? (
          <div
            role="alert"
            className="w-full max-w-md rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-4 text-left text-sm leading-relaxed"
          >
            <p className="font-medium">{t.s7.errorDesc}</p>
            <p className="mt-2 text-muted-foreground">
              {t.s7.errorPhase}: {t.s7.phases[phase]}
            </p>
            <p className="mt-2 text-muted-foreground">{t.s7.errorKept}</p>
            <Button asChild variant="outline" className="mt-4 h-11 px-4">
              <StepLink step={6}>
                <ArrowLeft />
                {t.s7.backToConfig}
              </StepLink>
            </Button>
          </div>
        ) : null}
      </div>
    </StepCard>
  );
}
