import { safeLink, text, translated, localImage } from "@/lib/presentation";
import { readConfig, listProviders } from "@wiki-client/endpoints";
import { useQuery } from "@tanstack/react-query";
import { LANGS, validLang } from "@/lib/i18n";
import type { SpaceRecord } from "./wiki";

export type Provider = "google" | "discord" | "github" | `custom-${string}`;
export type CaptchaConfig = { enabled?: boolean; provider?: string; siteKey?: string; variant?: string };
type Link = { label: string; href: string; icon?: string };
type Config = {
  site?: Record<string, unknown>;
  spaces?: SpaceRecord[];
  headerLinks?: { titles?: Record<string,string>; url?: string; icon?: string }[];
  registrationEnabled?: boolean;
  captcha?: CaptchaConfig;
  theme?: { slug: string; version?: string; values?: Record<string, unknown> };
  languages?: string[];
  languageCatalog?: { code: string; name?: string }[];
};
function supportColors(start: unknown, end: unknown, defaults: readonly [string, string]) {
  const hex = (value: unknown) => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value) ? value : "";
  const custom = hex(start);
  const background = custom || defaults[0];
  const finish = custom ? hex(end) : defaults[1];
  const luminance = (color: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const component = parseInt(color.slice(1 + index * 2, 3 + index * 2), 16) / 255;
    return sum + weight * (component <= 0.04045 ? component / 12.92 : ((component + 0.055) / 1.055) ** 2.4);
  }, 0);
  const levels = [luminance(background), luminance(finish || background)];
  return {
    background,
    image: finish ? `linear-gradient(100deg, ${background}, ${finish})` : undefined,
    foreground: (Math.min(...levels) + 0.05) / 0.05 > 1.05 / (Math.max(...levels) + 0.05) ? "#111111" : "#ffffff",
  };
}

export const configQuery = { queryKey: ["config"], queryFn: () => readConfig<Config>(), staleTime: 60_000, retry: false, retryOnMount: false };
export function useSite(lang = document.documentElement.lang) {
  const { data, isPending, isError } = useQuery(configQuery);
  const site = data?.site || {};
  const appearance = (site["appearance"] || {}) as Record<string, unknown>;
  const layout = (site["layout"] || {}) as {
    pagination?: boolean; reactions?: boolean; announcement?: { enabled: boolean; message: string; url: string; label: string; style: string };
    links?: { url: string; titles: Record<string, string> }[]; social?: { url: string; network: string }[];
  };
  const analytics = (site["analytics"] || {}) as { enabled?: boolean; measurementId?: string };
  const support = (site["supportCard"] || site["support"] || {}) as Record<string, unknown>;
  const copies = support["translations"] as Record<string, Record<string, unknown>> | undefined;
  const copy = copies?.[lang] || copies?.[lang.split("-")[0] || lang] || {};
  const contact = text(site["supportUrl"] || support["url"] || support["link"]).trim();
  const href = safeLink(/^[^@\s/:]+@[^@\s/]+\.[a-z]{2,}$/i.test(contact) ? "mailto:" + contact : contact, ["https:", "http:", "mailto:"]);
  const palette = {
    card: supportColors(support["background"], support["backgroundEnd"], ["#171b2b", "#15161b"]),
    button: supportColors(support["buttonBackground"], support["buttonBackgroundEnd"], ["#813cf0", "#514ee4"]),
  };

  const name = text(site["name"]) || document.querySelector('meta[name="application-name"]')?.getAttribute("content") || "TxWiki";
  const links: Link[] = (data?.headerLinks || []).flatMap(row => {
    const href = safeLink(row.url);
    return href ? [{ label: translated(row.titles, lang), href, icon: row.icon || "" }] : [];
  });
  return {
    name, links, spaces: data?.spaces || [], loading: isPending, failed: isError,
    logo: localImage(site["logo"]), appearance, layout,
    logoLight: typeof appearance["logoLight"] === "string" ? localImage(appearance["logoLight"]) : undefined,
    logoDark: typeof appearance["logoDark"] === "string" ? localImage(appearance["logoDark"]) : undefined,
    measurementId: analytics.enabled ? text(analytics.measurementId) : "",
    languages: data?.languages || ["en"],
    enabledLanguages: [...new Set((data?.languages || ["en"]).filter(validLang))].map(code => ({
      code, name: data?.languageCatalog?.find(language => language.code === code)?.name || LANGS.find(language => language.code === code)?.name || code,
    })),
    registration: data?.registrationEnabled, captcha: data?.captcha || {},
    timezone: text(site["timeZone"]) || "UTC",
    sidebarLabel: text(site["sidebarLabel"]),
    support: data && support["enabled"] !== false ? {
      palette,
      title: text(copy["title"] || support["title"]), text: text(copy["description"] || copy["text"] || support["description"] || support["text"]),
      label: text(copy["button"] || copy["buttonText"] || support["linkText"] || support["buttonText"]), href,
    } : null,
  };
}
export function useProviders() {
  return useQuery({
    queryKey: ["auth-providers"],
    queryFn: () => listProviders<{ connections: { provider: Provider; name: string }[] }>(),
    staleTime: 60_000,
  }).data?.connections || [];
}
