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
