import { useNavigate } from "@/router";
import { ArrowRight } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import { setupRequest, smtpPayload } from '@/api';
import { validateSmtp, type SmtpConfig } from "@/installer/validation";

import {
  BackButton,
  ConnectionTest,
  Notice,
  PasswordField,
  StepCard,
  SwitchRow,
  TextField,
  useFieldErrors,
} from "@/components/installer/ui";
import { useConnectionTest } from "../../scripts/src/useConnectionTest";

export function StepSmtp() {
  const { state, actions, t, lang } = useInstaller();
  const navigate = useNavigate();
  const smtp = state.smtp;
  const errors = validateSmtp(smtp);
  const valid = Object.keys(errors).length === 0;
  const { err, touch, showAll } = useFieldErrors(errors);

  const test = useConnectionTest(state.smtpTest, (ok) => {
    actions.setSmtpTest(ok ? "success" : "error");
    if (ok) toast.success(t.s4.toastSuccess);
    else toast.error(t.s4.toastError);
  });

  const patch = (p: Partial<SmtpConfig>) => {
    test.cancel();
    actions.patchSmtp(p);
  };

  const canContinue = !smtp.enabled || test.status === "success";

  return (
    <StepCard
      eyebrow={t.stepper.of(4, 7)}
      title={t.s4.title}
      description={t.s4.desc}
      onSubmit={() => {
        if (canContinue) void navigate({ to: "/installer/$step", params: { step: "5" } });
      }}
      footer={
        <>
          <BackButton to={3} />
          <Button type="submit" className="h-11 px-5" disabled={!canContinue}>
            {t.common.continue}
            <ArrowRight />
          </Button>
        </>
      }
    >
      <SwitchRow
        label={t.s4.enable}
        description={t.s4.enableHint}
        checked={smtp.enabled}
        onCheckedChange={(enabled) => patch({ enabled })}
      />

      {smtp.enabled ? (
        <>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
              <TextField
                label={t.s4.host}
                value={smtp.host}
                onChange={(host) => patch({ host })}
                onBlur={() => touch("host")}
                error={err("host")}
                placeholder="smtp.example.test"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                required
              />
              <TextField
                label={t.s4.port}
                value={smtp.port}
                onChange={(port) => patch({ port })}
                onBlur={() => touch("port")}
                error={err("port")}
                inputMode="numeric"
                autoComplete="off"
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t.s4.user}
                value={smtp.user}
                onChange={(user) => patch({ user })}
                onBlur={() => touch("user")}
                error={err("user")}
                optional
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
              />
              <PasswordField
                label={t.s4.password}
                value={smtp.password}
                onChange={(password) => patch({ password })}
                onBlur={() => touch("password")}
                error={err("password")}
                optional
                autoComplete="off"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t.s4.fromName}
                value={smtp.fromName}
                onChange={(fromName) => patch({ fromName })}
                optional
                placeholder="TxWiki Demo"
                autoComplete="off"
              />
              <TextField
                label={t.s4.fromEmail}
                value={smtp.fromEmail}
                onChange={(fromEmail) => patch({ fromEmail })}
                onBlur={() => touch("fromEmail")}
                error={err("fromEmail")}
                type="email"
                inputMode="email"
                placeholder="wiki@example.test"
                autoComplete="off"
                required
              />
            </div>
            <TextField
              label={t.s4.testRecipient}
              value={smtp.testRecipient}
              onChange={(testRecipient) => patch({ testRecipient })}
              onBlur={() => touch("testRecipient")}
              error={err("testRecipient")}
              hint={t.s4.testHint}
              type="email"
              inputMode="email"
              placeholder="admin@example.test"
              autoComplete="off"
              required
            />
            <SwitchRow
              label={t.s4.secure}
              description={t.s4.secureHint}
              checked={smtp.secure}
              onCheckedChange={(secure) => patch({ secure })}
            />
          </div>

          <ConnectionTest
            status={test.status}
            okText={t.s4.ok}
            failText={t.s4.fail}
            onTest={() => {
              if (!valid) {
                showAll();
                toast.error(t.common.fixFields);
                return;
              }
              void test.run(signal => setupRequest('test-smtp', state.setupKey, { ...smtpPayload(smtp), language: lang }, signal));
            }}
          />
        </>
      ) : (
        <Notice>{t.s4.disabledNote}</Notice>
      )}
    </StepCard>
  );
}
