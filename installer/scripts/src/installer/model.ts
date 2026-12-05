import type { AdminConfig, MysqlConn, SiteConfig, SmtpConfig } from "./validation";

export type Lang = "es" | "en";
export type TestStatus = "idle" | "success" | "error";
export type ImportStatus = "none" | "skipped" | "imported";
export type DbEngine = "mysql" | "sqlite";

export interface FileInfo {
  file?: File;
  name: string;
  size: number;
  url: string;
}

export interface DbConfig extends MysqlConn {
  engine: DbEngine;
  sqliteFile: string;
}

export interface InstallerState {
  started: boolean;
  setupKey: string;
  keyAuthorized: boolean;
  importer: MysqlConn;
  importStatus: ImportStatus;
  importToken: string;
  db: DbConfig;
  dbTest: TestStatus;
  smtp: SmtpConfig;
  smtpTest: TestStatus;
  site: SiteConfig;
  logo: FileInfo | null;
  favicon: FileInfo | null;
  siteConfirmed: boolean;
  admin: AdminConfig;
  adminConfirmed: boolean;
  installed: boolean;
}

export const TOTAL_STEPS = 7;

export const initialState: InstallerState = {
  started: false,
  setupKey: "",
  keyAuthorized: false,
  importer: { host: "", port: "3306", database: "", user: "", password: "", ssl: false },
  importStatus: "none",
  importToken: "",
  db: {
    engine: "mysql",
    sqliteFile: "teralth-wiki.sqlite",
    host: "",
    port: "3306",
    database: "",
    user: "",
    password: "",
    ssl: true,
  },
  dbTest: "idle",
  smtp: {
    enabled: true,
    host: "",
    port: "587",
    user: "",
    password: "",
    fromName: "",
    fromEmail: "",
    testRecipient: "",
    secure: false,
  },
  smtpTest: "idle",
  site: { name: "", publicUrl: "", environment: "production", listenHost: "0.0.0.0", appPort: "3000" },
  logo: null,
  favicon: null,
  siteConfirmed: false,
  admin: { username: "", email: "", password: "", confirm: "" },
  adminConfirmed: false,
  installed: false,
};

/** A step is done only while the data it was validated with is unchanged. */
export function isStepDone(s: InstallerState, step: number): boolean {
  switch (step) {
    case 1:
      return s.keyAuthorized;
    case 2:
      return s.importStatus !== "none";
    case 3:
      return s.dbTest === "success";
    case 4:
      return !s.smtp.enabled || s.smtpTest === "success";
    case 5:
      return s.siteConfirmed;
    case 6:
      return s.adminConfirmed;
    case 7:
      return s.installed;
    default:
      return false;
  }
}

/** Step 0 is the welcome page. A numbered step opens only when every earlier one is done. */
export function isUnlocked(s: InstallerState, step: number): boolean {
  if (step <= 0) return true;
  if (!s.started || step > TOTAL_STEPS) return false;
  for (let i = 1; i < step; i++) if (!isStepDone(s, i)) return false;
  return true;
}

export function firstIncomplete(s: InstallerState): number {
  if (!s.started) return 0;
  for (let i = 1; i <= TOTAL_STEPS; i++) if (!isStepDone(s, i)) return i;
  return TOTAL_STEPS;
}
