// Pure validation rules shared by the installer steps.

export type ErrKey =
  | "required"
  | "host"
  | "port"
  | "dbName"
  | "email"
  | "sqliteFile"
  | "smtpPair"
  | "siteNameMax"
  | "urlInvalid"
  | "urlOriginOnly"
  | "urlHttps"
  | "username"
  | "passwordWeak"
  | "passwordMismatch"
  | "keyFormat";

export type Errors<K extends string> = Partial<Record<K, ErrKey>>;

export interface MysqlConn {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

export function isValidPort(value: string): boolean {
  const s = value.trim();
  if (!/^\d{1,5}$/.test(s)) return false;
  const n = Number(s);
  return n >= 1 && n <= 65535;
}

const HOST_RE =
  /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function isValidHost(value: string): boolean {
  const s = value.trim();
  return s.length > 0 && s.length <= 253 && HOST_RE.test(s);
}

export function isValidEmail(value: string): boolean {
  const s = value.trim();
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export type MysqlField = "host" | "port" | "database" | "user" | "password";

export function validateMysql(c: MysqlConn): Errors<MysqlField> {
  const e: Errors<MysqlField> = {};
  if (!c.host.trim()) e.host = "required";
  else if (!isValidHost(c.host)) e.host = "host";
  if (!c.port.trim()) e.port = "required";
  else if (!isValidPort(c.port)) e.port = "port";
  if (!c.database.trim()) e.database = "required";
  else if (!/^[A-Za-z0-9_$-]{1,64}$/.test(c.database.trim())) e.database = "dbName";
  if (!c.user.trim()) e.user = "required";
  if (!c.password) e.password = "required";
  return e;
}

export function validateSqliteFile(name: string): ErrKey | null {
  const s = name.trim();
  if (!s) return "required";
  if (s.length > 100) return "sqliteFile";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(sqlite|sqlite3|db)$/.test(s)) return "sqliteFile";
  return null;
}

export interface SmtpConfig {
  enabled: boolean;
  host: string;
  port: string;
  user: string;
  password: string;
  fromName: string;
  fromEmail: string;
  testRecipient: string;
  secure: boolean;
}

export type SmtpField = "host" | "port" | "user" | "password" | "fromEmail" | "testRecipient";

export function validateSmtp(s: SmtpConfig): Errors<SmtpField> {
  const e: Errors<SmtpField> = {};
  if (!s.host.trim()) e.host = "required";
  else if (!isValidHost(s.host)) e.host = "host";
  if (!s.port.trim()) e.port = "required";
  else if (!isValidPort(s.port)) e.port = "port";
  const hasUser = s.user.trim().length > 0;
  const hasPass = s.password.length > 0;
  if (hasUser && !hasPass) e.password = "smtpPair";
  if (!hasUser && hasPass) e.user = "smtpPair";
  if (!s.fromEmail.trim()) e.fromEmail = "required";
  else if (!isValidEmail(s.fromEmail)) e.fromEmail = "email";
  if (!s.testRecipient.trim()) e.testRecipient = "required";
  else if (!isValidEmail(s.testRecipient)) e.testRecipient = "email";
  return e;
}

export type Environment = "development" | "production";

export function validatePublicUrl(value: string, env: Environment): ErrKey | null {
  const s = value.trim();
  if (!s) return "required";
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return "urlInvalid";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "urlInvalid";
  if (!/^https?:\/\//i.test(s)) return "urlInvalid";
  if (u.username || u.password || /[?#]/.test(s) || (u.pathname !== "/" && u.pathname !== "")) {
    return "urlOriginOnly";
  }
  if (env === "production" && u.protocol !== "https:") return "urlHttps";
  return null;
}

export interface SiteConfig {
  name: string;
  publicUrl: string;
  environment: Environment;
  listenHost: string;
  appPort: string;
}

export type SiteField = "name" | "publicUrl" | "listenHost" | "appPort";

export function validateSite(s: SiteConfig): Errors<SiteField> {
  const e: Errors<SiteField> = {};
  if (!s.name.trim()) e.name = "required";
  else if (s.name.trim().length > 120) e.name = "siteNameMax";
  const url = validatePublicUrl(s.publicUrl, s.environment);
  if (url) e.publicUrl = url;
  if (!s.listenHost.trim()) e.listenHost = "required";
  else if (!isValidHost(s.listenHost)) e.listenHost = "host";
  if (!s.appPort.trim()) e.appPort = "required";
  else if (!isValidPort(s.appPort)) e.appPort = "port";
  return e;
}

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export type FileError = "fileType" | "fileSize";

export function validateImageFile(file: { type: string; size: number }): FileError | null {
  if (!IMAGE_TYPES.includes(file.type)) return "fileType";
  if (file.size > MAX_UPLOAD_BYTES) return "fileSize";
  return null;
}

export function isValidUsername(value: string): boolean {
  return /^[\p{L}\p{N}._-]{2,60}$/u.test(value.trim());
}

export interface PasswordChecks {
  length: boolean;
  upper: boolean;
  lower: boolean;
  digit: boolean;
  symbol: boolean;
  match: boolean;
}

export function passwordChecks(password: string, confirm: string): PasswordChecks {
  const chars = [...password].length;
  const bytes = new TextEncoder().encode(password).length;
  return {
    length: chars >= 8 && bytes <= 72,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    digit: /[0-9]/.test(password),
    symbol: /[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password),
    match: password.length > 0 && password === confirm,
  };
}

export function isStrongPassword(password: string): boolean {
  const c = passwordChecks(password, password);
  return c.length && c.upper && c.lower && c.digit && c.symbol;
}

export interface AdminConfig {
  username: string;
  email: string;
  password: string;
  confirm: string;
}

export type AdminField = "username" | "email" | "password" | "confirm";

export function validateAdmin(a: AdminConfig): Errors<AdminField> {
  const e: Errors<AdminField> = {};
  if (!a.username.trim()) e.username = "required";
  else if (!isValidUsername(a.username)) e.username = "username";
  if (!a.email.trim()) e.email = "required";
  else if (!isValidEmail(a.email)) e.email = "email";
  if (!a.password) e.password = "required";
  else if (!isStrongPassword(a.password)) e.password = "passwordWeak";
  if (!a.confirm) e.confirm = "required";
  else if (a.confirm !== a.password) e.confirm = "passwordMismatch";
  return e;
}

/** Generate a password locally with the browser's cryptographic random source. */
export function generatePassword(length = 20): string {
  const sets = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnopqrstuvwxyz",
    "23456789",
    "!@#$%*-_=+?",
  ];
  const all = sets.join("");
  const rand = new Uint32Array(length * 2);
  crypto.getRandomValues(rand);
  const pick = (set: string, i: number) => set.charAt((rand[i] ?? 0) % set.length);
  const out: string[] = sets.map((set, i) => pick(set, i));
  for (let i = sets.length; i < length; i++) out.push(pick(all, i));
  for (let i = out.length - 1; i > 0; i--) {
    const j = (rand[length + i] ?? 0) % (i + 1);
    const a = out[i] ?? "";
    out[i] = out[j] ?? "";
    out[j] = a;
  }
  return out.join("");
}
