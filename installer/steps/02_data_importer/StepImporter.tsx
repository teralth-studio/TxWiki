import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@/router";
import { CircleCheck } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { setupRequest, readProgress } from '@/api';
import { validateMysql } from "@/installer/validation";

import { BackButton, MysqlFields, RadialProgress, StepCard, useFieldErrors } from "@/components/installer/ui";

export function StepImporter() {
  const { state, actions, t } = useInstaller();
  const navigate = useNavigate();
  const source = state.importer;
  const errors = validateMysql(source);
  const valid = Object.keys(errors).length === 0;
  const { err, touch } = useFieldErrors(errors);
  const [progress, setProgress] = useState<number | null>(null);
  const running = progress !== null;
  const pending = useRef<AbortController | null>(null);

  const goNext = () => void navigate({ to: "/installer/$step", params: { step: "3" } });

  useEffect(() => () => pending.current?.abort(), []);
  const importData = async () => {
    if (!valid || running) return;
    const controller = new AbortController(); pending.current = controller; setProgress(0);
    try {
      const response = await setupRequest('import', state.setupKey, { dbType: 'mysql', dbHost: source.host,
        dbPort: source.port, dbName: source.database, dbUser: source.user, dbPassword: source.password, dbSsl: source.ssl }, controller.signal);
      const result = await readProgress(response, item => {
        if (Number.isFinite(item.progress) && !controller.signal.aborted) setProgress(Math.max(0, Math.min(100, item.progress)));
      });
      if (!result?.token || result.progress !== 100) throw Error(t.s2.toastError);
      if (!controller.signal.aborted) { actions.finishImport('imported', result.token); toast.success(t.s2.toastSuccess); goNext(); }
    } catch (error) {
      if (!controller.signal.aborted) { setProgress(null); toast.error(error instanceof Error ? error.message : t.s2.toastError); }
    }
  };

  if (running) {
    return (
      <StepCard eyebrow={t.stepper.of(2, 7)} title={t.s2.title}>
        <div className="flex flex-col items-center gap-6 py-8 text-center">
          <RadialProgress value={progress} label={t.s2.progressTitle} />
          <h2 className="text-lg font-semibold tracking-tight">{t.s2.progressTitle}</h2>
          <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
            {t.s2.stages[Math.min(t.s2.stages.length - 1, Math.floor(progress / 25))]}
          </p>
        </div>
      </StepCard>
    );
  }

  return (
    <StepCard
      eyebrow={t.stepper.of(2, 7)}
      title={t.s2.title}
      description={t.s2.desc}
      onSubmit={() => void importData()}
      footer={
        <>
          <BackButton to={1} />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4"
              onClick={() => {
                actions.finishImport('skipped');
                if (state.importStatus !== "imported") toast.info(t.s2.toastSkipped);
                goNext();
              }}
            >
              {t.s2.skip}
            </Button>
            <Button
              type="submit"
              className="h-11 px-5"
              disabled={!valid}
              aria-describedby={valid ? undefined : "import-disabled-hint"}
            >
              {t.s2.import}
            </Button>
          </div>
        </>
      }
    >
      {state.importStatus !== "none" ? (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
          {state.importStatus === "imported" ? t.s2.statusImported : t.s2.statusSkipped}
        </p>
      ) : null}

      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold">{t.s2.sourceTitle}</legend>
        <p className="text-sm leading-relaxed text-muted-foreground">{t.s2.sourceNote}</p>
        <MysqlFields
          value={source}
          onPatch={actions.patchImporter}
          err={err}
          touch={touch}
          sslLabel={t.mysql.ssl}
        />
      </fieldset>

      {valid ? null : (
        <p id="import-disabled-hint" className="text-xs text-muted-foreground">
          {t.s2.importDisabledHint}
        </p>
      )}
    </StepCard>
  );
}
