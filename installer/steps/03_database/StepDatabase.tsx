import { useNavigate } from "@/router";
import { ArrowRight } from "lucide-react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { useInstaller } from "@/installer/context";
import type { DbConfig } from "@/installer/model";
import { setupRequest, databasePayload } from '@/api';
import { validateMysql, validateSqliteFile, type ErrKey, type MysqlField } from "@/installer/validation";

import {
  BackButton,
  ChoiceGroup,
  ConnectionTest,
  MysqlFields,
  Notice,
  StepCard,
  TextField,
  useFieldErrors,
} from "@/components/installer/ui";
import { useConnectionTest } from "../../scripts/src/useConnectionTest";

type Field = MysqlField | "sqliteFile";

export function StepDatabase() {
  const { state, actions, t } = useInstaller();
  const navigate = useNavigate();
  const db = state.db;

  const errors: Partial<Record<Field, ErrKey>> = {};
  if (db.engine === "mysql") Object.assign(errors, validateMysql(db));
  else {
    const fileError = validateSqliteFile(db.sqliteFile);
    if (fileError) errors.sqliteFile = fileError;
  }
  const valid = Object.keys(errors).length === 0;
  const { err, touch, showAll } = useFieldErrors<Field>(errors);

  const test = useConnectionTest(state.dbTest, (ok) => {
    actions.setDbTest(ok ? "success" : "error");
    if (ok) toast.success(t.s3.toastSuccess);
    else toast.error(t.s3.toastError);
  });

  const patch = (p: Partial<DbConfig>) => {
    test.cancel();
    actions.patchDb(p);
  };

  const verified = test.status === "success";

  return (
    <StepCard
      eyebrow={t.stepper.of(3, 7)}
      title={t.s3.title}
      description={t.s3.desc}
      onSubmit={() => {
        if (verified) void navigate({ to: "/installer/$step", params: { step: "4" } });
      }}
      footer={
        <>
          <BackButton to={2} />
          <Button type="submit" className="h-11 px-5" disabled={!verified}>
            {t.common.continue}
            <ArrowRight />
          </Button>
        </>
      }
    >
      <ChoiceGroup
        legend={t.s3.engine}
        value={db.engine}
        onChange={(engine) => patch({ engine })}
        options={[
          { value: "mysql", label: t.s3.mysqlName, description: t.s3.mysqlDesc },
          { value: "sqlite", label: t.s3.sqliteName, description: t.s3.sqliteDesc },
        ]}
      />

      {db.engine === "sqlite" ? (
        <div className="space-y-4">
          <TextField
            label={t.s3.sqliteFile}
            value={db.sqliteFile}
            onChange={(sqliteFile) => patch({ sqliteFile })}
            onBlur={() => touch("sqliteFile")}
            error={err("sqliteFile")}
            hint={t.s3.sqliteHint}
            mono
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            required
          />
          <Notice>{t.s3.sqliteNote}</Notice>
        </div>
      ) : (
        <MysqlFields
          value={db}
          onPatch={patch}
          err={err}
          touch={touch}
          sslLabel={t.mysql.sslDb}
          passwordHint={t.s3.passwordHint}
        />
      )}

      <ConnectionTest
        status={test.status}
        okText={t.s3.ok}
        failText={t.s3.fail}
        onTest={() => {
          if (!valid) {
            showAll();
            toast.error(t.common.fixFields);
            return;
          }
          void test.run(signal => setupRequest('test-db', state.setupKey, databasePayload(db), signal));
        }}
      />
    </StepCard>
  );
}
