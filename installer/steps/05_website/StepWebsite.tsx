import { useId, useRef, useState } from "react";
import { useNavigate } from "@/router";
import { ArrowRight, CircleAlert, Upload, X } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import type { FileInfo } from "@/installer/model";
import { IMAGE_TYPES, validateImageFile, validateSite, type FileError } from "@/installer/validation";

import { BackButton, ChoiceGroup, StepCard, TextField, useFieldErrors } from "@/components/installer/ui";

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Keep the file in memory until installation submits it to the server. */
function FilePicker({
  label,
  file,
  onChange,
}: {
  label: string;
  file: FileInfo | null;
  onChange: (file: FileInfo | null) => void;
}) {
  const { t } = useInstaller();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<FileError | null>(null);

  return (
    <div className="min-w-0 rounded-lg border bg-background/40 p-4">
      <div className="flex items-baseline gap-2 text-sm font-medium">
        <label htmlFor={id}>{label}</label>
        <span className="text-xs font-normal text-muted-foreground">({t.common.optional})</span>
      </div>
      <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
          {file ? (
            <img src={file.url} alt={t.s5.previewOf(file.name)} className="size-full object-contain" />
          ) : (
            <Upload className="size-4 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 text-sm">
          {file ? (
            <>
              <p className="truncate font-medium">{file.name}</p>
              <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
            </>
          ) : (
            <p className="text-muted-foreground">{t.s5.noFile}</p>
          )}
        </div>
      </div>
      <input
        ref={input}
        id={id}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        className="sr-only"
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          const problem = validateImageFile(picked);
          setError(problem);
          if (problem) return;
          onChange({ name: picked.name, size: picked.size, url: URL.createObjectURL(picked), file: picked });
        }}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" className="h-10 px-3" onClick={() => input.current?.click()}>
          {file ? t.s5.replace : t.s5.choose}
        </Button>
        {file ? (
          <Button
            type="button"
            variant="ghost"
            className="h-10 px-3"
            onClick={() => {
              setError(null);
              onChange(null);
            }}
          >
            <X />
            {t.s5.remove}
          </Button>
        ) : null}
      </div>
      <p id={`${id}-hint`} className="mt-2 text-xs text-muted-foreground">
        {t.s5.fileHint}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>{t.fileErrors[error]}</span>
        </p>
      ) : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 text-sm font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

export function StepWebsite() {
  const { state, actions, t } = useInstaller();
  const navigate = useNavigate();
  const site = state.site;
  const errors = validateSite(site);
  const { err, touch, showAll } = useFieldErrors(errors);

  return (
    <StepCard
      eyebrow={t.stepper.of(5, 7)}
      title={t.s5.title}
      description={t.s5.desc}
      onSubmit={() => {
        if (Object.keys(errors).length > 0) {
          showAll();
          toast.error(t.s5.toastError);
          return;
        }
        actions.confirmSite();
        void navigate({ to: "/installer/$step", params: { step: "6" } });
      }}
      footer={
        <>
          <BackButton to={4} />
          <Button type="submit" className="h-11 px-5">
            {t.common.continue}
            <ArrowRight />
          </Button>
        </>
      }
    >
      <Group title={t.s5.groupSite}>
        <TextField
          label={t.s5.name}
          value={site.name}
          onChange={(name) => actions.patchSite({ name })}
          onBlur={() => touch("name")}
          error={err("name")}
          hint={t.s5.nameHint}
          placeholder="Wiki de demostración"
          autoComplete="off"
          required
        />
      </Group>

      <Group title={t.s5.groupIdentity}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FilePicker label={t.s5.logo} file={state.logo} onChange={(f) => actions.setSiteFile("logo", f)} />
          <FilePicker
            label={t.s5.favicon}
            file={state.favicon}
            onChange={(f) => actions.setSiteFile("favicon", f)}
          />
        </div>
      </Group>

      <Group title={t.s5.groupServer}>
        <ChoiceGroup
          legend={t.s5.environment}
          value={site.environment}
          onChange={(environment) => actions.patchSite({ environment })}
          options={[
            { value: "production", label: t.s5.envProd, description: t.s5.envProdDesc },
            { value: "development", label: t.s5.envDev, description: t.s5.envDevDesc },
          ]}
        />
        <TextField
          label={t.s5.publicUrl}
          value={site.publicUrl}
          onChange={(publicUrl) => actions.patchSite({ publicUrl })}
          onBlur={() => touch("publicUrl")}
          error={err("publicUrl")}
          hint={t.s5.publicUrlHint}
          type="url"
          inputMode="url"
          placeholder="https://wiki.example.test"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          required
        />
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <TextField
            label={t.s5.listenHost}
            value={site.listenHost}
            onChange={(listenHost) => actions.patchSite({ listenHost })}
            onBlur={() => touch("listenHost")}
            error={err("listenHost")}
            mono
            autoComplete="off"
            spellCheck={false}
            required
          />
          <TextField
            label={t.s5.appPort}
            value={site.appPort}
            onChange={(appPort) => actions.patchSite({ appPort })}
            onBlur={() => touch("appPort")}
            error={err("appPort")}
            inputMode="numeric"
            mono
            autoComplete="off"
            required
          />
        </div>
      </Group>
    </StepCard>
  );
}
