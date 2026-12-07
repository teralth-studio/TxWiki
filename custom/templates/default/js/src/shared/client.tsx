import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
} from "react";
import DOMPurify from "dompurify";
export type Data = Record<string, any>;
let token = "";
let activeSpace = "main";
export function setSpace(value: string) {
  activeSpace = value;
}
export async function api(
  path: string,
  options: RequestInit = {},
): Promise<Data> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      "X-Wiki-Space": activeSpace,
      ...(token ? { "X-CSRF-Token": token } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error: any = new Error(
      data.error || "Something went wrong. Please try again.",
    );
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  if (data.csrfToken) token = data.csrfToken;
  return data;
}
export const send = (path: string, body: unknown, method = "POST") =>
  api(path, { method, body: JSON.stringify(body) });
export const safeHref = (value: unknown, fallback = "") => {
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    const url = new URL(value, location.origin);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : fallback;
  } catch {
    return fallback;
  }
};
export const safeImage = (value: unknown) => safeHref(value);
export function assetUrl(url: string) {
  const revision = document.documentElement.dataset.assetRevision;
  return /^[a-f0-9]{16}$/.test(revision || '') ? url.replace(/\.(js|css)$/, `-${revision}.$1`) : url;
}
export function cleanHTML(value: unknown) {
  const html = DOMPurify.sanitize(String(value || ""), {
    ADD_TAGS: ["iframe"],
    ADD_ATTR: [
      "sandbox",
      "allow",
      "allowfullscreen",
      "referrerpolicy",
      "loading",
      "target",
    ],
    FORBID_TAGS: [
      "script",
      "style",
      "form",
      "button",
      "object",
      "embed",
    ],
    FORBID_ATTR: ["srcdoc"],
  });
  const box = document.createElement("div");
  box.innerHTML = html;
  box.querySelectorAll("[data-internal]").forEach((node) => node.remove());
  box.querySelectorAll('input').forEach(input => {
    if (input.type !== 'checkbox' || !input.closest('[data-reader-tasks],.wiki-reader-tasks')) { input.remove(); return; }
    for (const attribute of Array.from(input.attributes))
      if (!['type','checked','disabled'].includes(attribute.name)) input.removeAttribute(attribute.name);
  });
  box.querySelectorAll("a").forEach((a) => {
    a.rel = "noopener noreferrer";
    const href = a.getAttribute("href") || "";
    if (!safeHref(href) && !/^mailto:[^\s<>"'@]+@[^\s<>"'@]+$/i.test(href)) a.removeAttribute("href");
  });
  box.querySelectorAll("iframe").forEach((frame) => {
    if (!safeHref(frame.src)) {
      frame.remove();
      return;
    }
    if (!frame.hasAttribute("sandbox")) frame.setAttribute("sandbox", "");
    frame.referrerPolicy = "no-referrer";
    frame.loading = "lazy";
  });
  return box.innerHTML;
}
export function localeName(code: string, lang = "en", catalog: any[] = []) {
  const name = catalog.find((item) => item.code === code)?.name;
  if (name) return name;
  try {
    const label = new Intl.DisplayNames([lang], { type: "language" }).of(code) || code;
    return label.charAt(0).toLocaleUpperCase(lang) + label.slice(1);
  } catch {
    return code;
  }
}
export const localized = (values: any, lang: string, fallback = "") =>
  typeof values === "string"
    ? values
    : values?.[lang] ||
      values?.[lang.split("-")[0]] ||
      values?.en ||
      Object.values(values || {})[0] ||
      fallback;
export function pageUrl(space: string, slug?: string) {
  return (
    (space === "main" ? "" : "/" + encodeURIComponent(space)) +
      (slug ? "/" + slug.split("/").map(encodeURIComponent).join("/") : "") ||
    "/"
  );
}
export function dateText(value: any, lang = "en", zone = "UTC") {
  if (value === null || value === undefined || value === "") return "—";
  const parsed =
    typeof value === "number"
      ? new Date(value)
      : new Date(
          /Z$|[+-]\d\d:\d\d$/.test(String(value))
            ? value
            : String(value).replace(" ", "T") + "Z",
        );
  return Number.isNaN(parsed.getTime())
    ? "—"
    : new Intl.DateTimeFormat(lang, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: zone,
      }).format(parsed);
}
type DialogOptions = {
  previousFocus?: HTMLElement;
  title: string;
  description?: string;
  body?: React.ReactNode;
  inputLabel?: string;
  type?: string;
  confirmLabel?: string;
  submit?: (value: string) => Promise<any>;
  readOnly?: boolean;
};
type Services = {
  config: Data;
  user: Data | null;
  setUser: (user: Data | null) => void;
  lang: string;
  translations: Data;
  languageReady: boolean;
  setLang: (lang: string) => void;
  t: (english: string, spanish?: string) => string;
  notify: (message: string, error?: boolean) => void;
  dialog: (options: DialogOptions) => Promise<any>;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
};
export const ClientContext = createContext<Services>(null!);
export const useClient = () => useContext(ClientContext);
export function useResource<T = Data>(path: string) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState<Error | null>(null),
    [revision, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    api(path)
      .then((result) => {
        if (live) setData(result as T);
      })
      .catch((e) => {
        if (live) setError(e);
      });
    return () => {
      live = false;
    };
  }, [path, revision]);
  return { data, error, reload: () => refresh((n) => n + 1), setData };
}
export function DialogHost({
  options,
  settle,
}: {
  options: DialogOptions | null;
  settle: (value: any) => void;
}) {
  const { t } = useClient();
  const ref = useRef<HTMLDialogElement>(null),
    [value, setValue] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!options) return;
    setValue("");
    setBusy(false);
    setError("");
    const previous = options.previousFocus;
    ref.current?.showModal();
    ref.current?.querySelector<HTMLInputElement>('input:not([type=hidden]),textarea')?.focus();
    return () => {
      ref.current?.close();
      previous?.focus?.({ preventScroll: true });
    };
  }, [options]);
  if (!options) return null;
  const cancel = () => {
    if (!busy) settle(null);
  };
  return (
    <dialog
      ref={ref}
      className="modal design-dialog"
      data-dialog-kind={options.type === 'password' ? 'password' : 'confirmation'}
      aria-labelledby="design-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) cancel();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const result = await options.submit?.(value);
            settle(result === undefined ? value : result);
          } catch (e: any) {
            setError(t(e.message));
            setBusy(false);
          }
        }}
      >
        <div className="modal-head">
          <h2 id="design-dialog-title">{options.title}</h2>
          <button
            type="button"
            className="design-close"
            aria-label={t("Close dialog")}
            onClick={cancel}
            disabled={busy}
          >
            ×
          </button>
        </div>
        <div className="modal-body">
          {options.description && <p>{options.description}</p>}
          {options.body}
          {options.inputLabel && (
            <label className="field">
              <span className="field-label">{options.inputLabel}</span>
              <input
                autoFocus
                autoComplete={
                  options.type === "password" ? "current-password" : "off"
                }
                type={options.type || "text"}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                disabled={busy}
              />
            </label>
          )}
          {error && (
            <p className="dialog-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="form-actions dialog-actions">
          <button
            type="button"
            className="design-action outline"
            data-dialog-action="cancel"
            onClick={cancel}
            disabled={busy}
          >
            {t(options.readOnly ? "Close" : "Cancel")}
          </button>
          {!options.readOnly && (
            <button
              className="design-action"
              data-dialog-action="confirm"
              type="submit"
              disabled={busy || Boolean(options.inputLabel && !value.trim())}
            >
              {busy ? t("Working…") : options.confirmLabel || t("Confirm")}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
