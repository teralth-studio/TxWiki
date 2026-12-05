import { useState } from "react";
import { useNavigate } from "@/router";
import { Check, Circle, Copy, KeyRound, Rocket } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { isStepDone } from "@/installer/model";
import { generatePassword, passwordChecks, validateAdmin, type PasswordChecks } from "@/installer/validation";
import { cn } from "@/lib/utils";

import { BackButton, Notice, PasswordField, StepCard, TextField, useFieldErrors } from "@/components/installer/ui";

const REQUIREMENTS: (keyof PasswordChecks)[] = ["length", "upper", "lower", "digit", "symbol", "match"];

export function StepAdmin() {
  const { state, actions, t } = useInstaller();
  const navigate = useNavigate();
  const admin = state.admin;
  const errors = validateAdmin(admin);
  const checks = passwordChecks(admin.password, admin.confirm);
  const { err, touch, showAll } = useFieldErrors(errors);
  const [visible, setVisible] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(admin.password);
      toast.success(t.s6.copied);
    } catch {
      toast.warning(t.s6.copyFailed);
    }
  };

  return (
    <StepCard
      eyebrow={t.stepper.of(6, 7)}
      title={t.s6.title}
      description={t.s6.desc}
      onSubmit={() => {
        if (Object.keys(errors).length > 0) {
          showAll();
          toast.error(t.s6.toastError);
          return;
        }
        // Final check over the whole wizard before the installation starts.
        for (let step = 1; step <= 5; step++) {
          if (!isStepDone(state, step)) {
            toast.error(t.s6.incompleteStep(t.stepper.names[step - 1] ?? ""));
            return;
          }
        }
        actions.confirmAdmin();
        void navigate({ to: "/installer/$step", params: { step: "7" } });
      }}
      footer={
        <>
          <BackButton to={5} />
          <Button type="submit" className="h-11 px-5">
            <Rocket />
            {t.s6.start}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t.s6.username}
          value={admin.username}
          onChange={(username) => actions.patchAdmin({ username })}
          onBlur={() => touch("username")}
          error={err("username")}
          hint={t.s6.usernameHint}
          placeholder="admin.demo"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          required
        />
        <TextField
          label={t.s6.email}
          value={admin.email}
          onChange={(email) => actions.patchAdmin({ email })}
          onBlur={() => touch("email")}
          error={err("email")}
          type="email"
          inputMode="email"
          placeholder="admin@example.test"
          autoComplete="off"
          required
        />
      </div>

      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <PasswordField
            label={t.s6.password}
            value={admin.password}
            onChange={(password) => actions.patchAdmin({ password })}
            onBlur={() => touch("password")}
            error={err("password")}
            visible={visible}
            onVisibleChange={setVisible}
            autoComplete="new-password"
            required
          />
          <PasswordField
            label={t.s6.confirm}
            value={admin.confirm}
            onChange={(confirm) => actions.patchAdmin({ confirm })}
            onBlur={() => touch("confirm")}
            error={err("confirm")}
            visible={visible}
            onVisibleChange={setVisible}
            autoComplete="new-password"
            required
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-10 px-3"
            onClick={() => {
              const password = generatePassword();
              actions.patchAdmin({ password, confirm: password });
              setVisible(true);
              toast.info(t.s6.generated);
            }}
          >
            <KeyRound />
            {t.s6.generate}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 px-3"
            disabled={!admin.password}
            onClick={() => void copy()}
          >
            <Copy />
            {t.s6.copy}
          </Button>
        </div>
      </div>

      <section aria-labelledby="password-reqs" className="rounded-lg border bg-background/40 px-4 py-4">
        <h2 id="password-reqs" className="text-sm font-semibold">
          {t.s6.reqTitle}
        </h2>
        <ul aria-live="polite" className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {REQUIREMENTS.map((key) => {
            const met = checks[key];
            return (
              <li key={key} className={cn("flex items-start gap-2.5", met ? "text-foreground" : "text-muted-foreground")}>
                {met ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {t.s6.reqs[key]}
                  <span className="sr-only"> — {met ? t.s6.met : t.s6.unmet}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <Notice>{t.s6.firstLogin}</Notice>
    </StepCard>
  );
}
