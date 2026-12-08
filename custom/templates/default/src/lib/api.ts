export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

let csrfToken = "";
let csrfRequest: Promise<SessionResponse> | undefined;

export type SessionResponse = {
  user?: Record<string, unknown> | null;
  csrfToken?: string;
  pendingVerification?: { email: string } | null;
  pendingTwoFactor?: boolean;
};

export async function api<T>(path: string, options: {
  method?: string; body?: unknown; space?: string; signal?: AbortSignal;
} = {}, allowSessionRefresh = true): Promise<T> {
  if (!path.startsWith("/api/") || path.startsWith("//")) throw new Error("Invalid API path");
  const { method = "GET", body, space, signal } = options;
  const headers = new Headers({ Accept: "application/json" });
  if (space) headers.set("X-Wiki-Space", space);
  if (method !== "GET") {
    if (!csrfToken && path !== "/api/auth/me") await getSession();
    if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
  }
  if (body !== undefined && !(body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    method, headers, ...(signal ? { signal } : {}),
    credentials: "same-origin", cache: "no-store",
    ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (allowSessionRefresh && method !== "GET" && response.status === 403 &&
      data.error === "La sesión expiró. Actualiza la página e inténtalo de nuevo.") {
    csrfToken = "";
    await getSession();
    return api<T>(path, options, false);
  }
  if (!response.ok) throw new ApiError(response.status, typeof data.error === "string" ? data.error : "No se pudo completar la solicitud.");
  if (typeof data.csrfToken === "string") csrfToken = data.csrfToken;
  if (path === "/api/auth/logout") csrfToken = "";
  return data as T;
}

export function getSession() {
  csrfRequest ??= api<SessionResponse>("/api/auth/me").finally(() => { csrfRequest = undefined; });
  return csrfRequest;
}

export const text = (value: unknown) => typeof value === "string" ? value : "";
export function safeLink(value: unknown, protocols = ["https:", "http:"]) {
  const href = text(value).trim();
  if (!href || /[\\\u0000-\u001f\u007f]/.test(href)) return "";
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const url = new URL(href);
    return protocols.includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}
export function localImage(value: unknown) {
  const href = safeLink(value, []);
  return /^\/(?:media\/|api\/users\/|uploads\/)/.test(href) ? href : "";
}

export function translated(values: Record<string,string> | undefined, lang: string) {
  return values?.[lang] || values?.[lang.split("-")[0] || ""] || values?.["en"] || Object.values(values || {})[0] || "";
}
