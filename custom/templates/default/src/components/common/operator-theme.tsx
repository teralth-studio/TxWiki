import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { configQuery } from "@/data/site";

function cssValue(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value !== "string" || value.length > 500) return "";
  return /^#[a-f0-9]{6}$/i.test(value) ? value : '"' + CSS.escape(value) + '"';
}

export function OperatorTheme() {
  const { data } = useQuery(configQuery);
  const theme = data?.theme;
  useEffect(() => {
    if (!theme || theme.slug === "default" || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(theme.slug)) return;
    const properties = new Map<string, string>();
    const style = document.body.style;
    for (const [name, value] of Object.entries(theme.values || {})) {
      if (!/^[a-z][a-z0-9-]{0,47}$/.test(name)) continue;
      const formatted = cssValue(value);
      if (!formatted) continue;
      const property = "--theme-setting-" + name;
      properties.set(property, style.getPropertyValue(property));
      style.setProperty(property, formatted);
    }

    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/theme-assets/" + theme.slug + "/theme.css?v=" + encodeURIComponent(theme.version || "1");
    document.head.append(stylesheet);
    return () => {
      stylesheet.remove();
      for (const [property, previous] of properties) {
        if (previous) style.setProperty(property, previous);
        else style.removeProperty(property);
      }
    };
  }, [theme]);
  return null;
}
