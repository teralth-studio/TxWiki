import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { dictionaries, type Dict } from "./i18n";
import {
  initialState,
  type DbConfig,
  type FileInfo,
  type ImportStatus,
  type InstallerState,
  type Lang,
  type TestStatus,
} from "./model";
import type { AdminConfig, MysqlConn, SiteConfig, SmtpConfig } from "./validation";

// Credentials and form values stay in memory; only the language is persisted.
const LANG_KEY = "txwiki-installer-lang";

interface Actions {
  setLang: (lang: Lang) => void;
  start: () => void;
  setSetupKey: (value: string) => void;
  authorizeKey: () => void;
  patchImporter: (patch: Partial<MysqlConn>) => void;
  finishImport: (status: ImportStatus, token?: string) => void;
  patchDb: (patch: Partial<DbConfig>) => void;
  setDbTest: (status: TestStatus) => void;
  patchSmtp: (patch: Partial<SmtpConfig>) => void;
  setSmtpTest: (status: TestStatus) => void;
  patchSite: (patch: Partial<SiteConfig>) => void;
  setSiteFile: (which: "logo" | "favicon", file: FileInfo | null) => void;
  confirmSite: () => void;
  patchAdmin: (patch: Partial<AdminConfig>) => void;
  confirmAdmin: () => void;
  markInstalled: () => void;
}

interface InstallerContextValue {
  state: InstallerState;
  lang: Lang;
  hydrated: boolean;
  t: Dict;
  actions: Actions;
}

const InstallerContext = createContext<InstallerContextValue | null>(null);

export function InstallerProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<InstallerState>(initialState);
  const [lang, setLangState] = useState<Lang>("en");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANG_KEY);
      if (saved === "es" || saved === "en") setLangState(saved);
    } catch {
      // Continue in memory when browser storage is unavailable.
    }
    const controller = new AbortController();
    fetch('/api/setup/status', { cache: 'no-store', signal: controller.signal }).then(response => {
      if (!response.ok) throw Error('Installer status is unavailable.');
      return response.json();
    }).then(status => setState(s => ({ ...s, installed: status.setupRequired === false,
      site: { ...s.site, publicUrl: window.location.origin, appPort: String(status.port || 3000), listenHost: status.host || '0.0.0.0', environment: status.environment === 'development' ? 'development' : 'production' } })))
      .catch(() => {}).finally(() => setHydrated(true));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const actions = useMemo<Actions>(
    () => ({
      setLang: (next) => {
        setLangState(next);
        try {
          window.localStorage.setItem(LANG_KEY, next);
        } catch {
          // ignore
        }
      },
      start: () => setState((s) => ({ ...s, started: true })),
      setSetupKey: (value) => setState((s) => ({ ...s, setupKey: value, keyAuthorized: false })),
      authorizeKey: () => setState((s) => ({ ...s, keyAuthorized: true })),
      patchImporter: (patch) => setState((s) => ({ ...s, importer: { ...s.importer, ...patch }, importStatus: 'none', importToken: '' })),
      // The source password is dropped as soon as the importer step is left forward.
      finishImport: (status, token = '') =>
        setState((s) => ({ ...s, importStatus: status, importToken: token, importer: { ...s.importer, password: "" } })),
      patchDb: (patch) => setState((s) => ({ ...s, db: { ...s.db, ...patch }, dbTest: "idle" })),
      setDbTest: (status) => setState((s) => ({ ...s, dbTest: status })),
      patchSmtp: (patch) =>
        setState((s) => ({ ...s, smtp: { ...s.smtp, ...patch }, smtpTest: "idle" })),
      setSmtpTest: (status) => setState((s) => ({ ...s, smtpTest: status })),
      patchSite: (patch) =>
        setState((s) => ({ ...s, site: { ...s.site, ...patch }, siteConfirmed: false })),
      setSiteFile: (which, file) =>
        setState((s) => {
          const previous = s[which];
          if (previous) URL.revokeObjectURL(previous.url);
          return { ...s, [which]: file };
        }),
      confirmSite: () => setState((s) => ({ ...s, siteConfirmed: true })),
      patchAdmin: (patch) =>
        setState((s) => ({ ...s, admin: { ...s.admin, ...patch }, adminConfirmed: false })),
      confirmAdmin: () => setState((s) => ({ ...s, adminConfirmed: true })),
      markInstalled: () => {
        setState((s) => ({ ...s, installed: true, setupKey: '', importToken: '',
          db: { ...s.db, password: '' }, smtp: { ...s.smtp, password: '' },
          admin: { ...s.admin, password: '', confirm: '' } }));
      },
    }),
    [],
  );

  const value = useMemo<InstallerContextValue>(
    () => ({ state, lang, hydrated, t: dictionaries[lang], actions }),
    [state, lang, hydrated, actions],
  );

  return <InstallerContext.Provider value={value}>{children}</InstallerContext.Provider>;
}

export function useInstaller(): InstallerContextValue {
  const ctx = useContext(InstallerContext);
  if (!ctx) throw new Error("useInstaller must be used inside InstallerProvider");
  return ctx;
}
