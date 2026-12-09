import { useEffect, useRef } from "react";
import { useSite } from "@/data/site";
import { useT } from "@/lib/prefs";

type Widget = {
  ready?: (callback: () => void) => void;
  render: (element: HTMLElement, options: Record<string, unknown>) => number | string;
  remove?: (id: number | string) => void;
  reset?: (id: number | string) => void;
  execute?: {
    (siteKey: string, options: { action: string }): Promise<string>;
    (id: string | number): void;
  };
};
const sources = {
  turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
  hcaptcha: "https://js.hcaptcha.com/1/api.js?render=explicit",
  recaptcha: "https://www.google.com/recaptcha/api.js?render=explicit",
};
const scripts = new Map<string, Promise<Widget>>();
function widget(provider: keyof typeof sources, url: string) {
  const key = provider === "recaptcha" ? "grecaptcha" : provider;
  const loaded = () => (window as unknown as Record<string, Widget>)[key];
  if (loaded()) return Promise.resolve(loaded()!);
  const existing = scripts.get(url);
  if (existing) return existing;
  const promise = new Promise<Widget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => { const instance = loaded(); if (instance) resolve(instance); else reject(new Error()); };
    script.onerror = () => reject(new Error());
    document.head.append(script);
  }).catch(error => { scripts.delete(url); throw error; });
  scripts.set(url, promise);
  return promise;
}

export function useCaptcha() {
  const { captcha } = useSite();
  const t = useT();
  const token = useRef("");
  const execute = useRef<(() => Promise<string>) | null>(null);
  const provider = captcha.provider as keyof typeof sources;
  const score = provider === "recaptcha" && captcha.variant === "v3";
  const invisible = captcha.variant === "invisible" || captcha.variant === "v2_invisible";
  const enabled = Boolean(captcha.enabled && captcha.siteKey && Object.hasOwn(sources, provider));
  return {
    enabled, score, invisible, token, execute,
    async getToken(action = "login") {
      if (!enabled) return "";
      if (score) {
        const key = captcha.siteKey!;
        const instance = await widget(provider, "https://www.google.com/recaptcha/api.js?render=" + encodeURIComponent(key));
        await new Promise<void>(resolve => instance.ready ? instance.ready(resolve) : resolve());
        return instance.execute!(key, { action });
      }
      if (!token.current) throw new Error("Completa la verificaciÃ³n.");
      const result = token.current;
      token.current = "";
      return result;
    },
  };
}

export function CaptchaWidget({ captcha, attempt }: { captcha: ReturnType<typeof useCaptcha>; attempt: number }) {
  const t = useT();
  const { captcha: config } = useSite();
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = target.current, provider = config.provider as keyof typeof sources;
    if (!node || !captcha.enabled || captcha.score || !config.siteKey) return;
    let destroyed = false, id: string | number | undefined, instance: Widget | undefined;
    let pending: ((value?: string) => void) | undefined;
    const reset = () => {
      captcha.token.current = "";
      pending?.();
    };
    reset();
    void widget(provider, sources[provider]).then(client => {
      instance = client;
      const render = () => {
        if (destroyed) return;
        id = client.render(node, {
          sitekey: config.siteKey,
          ...(captcha.invisible ? { size: "invisible" } : {}),
          callback: (value: string) => {
            if (captcha.invisible) pending?.(value);
            else captcha.token.current = value;
          },
          "expired-callback": reset,
          "error-callback": reset,
          "close-callback": reset,
        });
        const widgetId = id;
        if (captcha.invisible) captcha.execute.current = () => new Promise<string>((resolve, reject) => {
          if (!client.execute || pending) {
            reject(new Error(t("Completa la verificación.")));
            return;
          }
          const timeout = window.setTimeout(() => pending?.(), 90000);
          pending = value => {
            window.clearTimeout(timeout);
            pending = undefined;
            if (value) resolve(value);
            else reject(new Error(t("Completa la verificación.")));
          };
          try {
            client.reset?.(widgetId);
            client.execute(widgetId);
          } catch {
            pending?.();
          }
        });
      };
      if (provider === "recaptcha" && client.ready) client.ready(render);
      else render();
    }).catch(() => { if (!destroyed) node.textContent = t("No se pudo cargar CAPTCHA."); });
    return () => {
      destroyed = true;
      captcha.execute.current = null;
      reset();
      if (id !== undefined) { if (instance?.remove) instance.remove(id); else instance?.reset?.(id); }
      node.replaceChildren();
    };
  }, [config.siteKey, config.provider, captcha.enabled, captcha.score, captcha.invisible, attempt]);
  return captcha.enabled && !captcha.score ? (
    <div className="flex max-w-full justify-center overflow-x-auto">
      <div ref={target} className="w-fit max-w-full" />
    </div>
  ) : null;
}
