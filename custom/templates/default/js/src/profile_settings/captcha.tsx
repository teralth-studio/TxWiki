import React, { useEffect, useRef, useState } from "react";
import { useClient } from "../shared/client";
const scripts = new Map<string, Promise<void>>();
function load(url: string) {
  if (!scripts.has(url))
    scripts.set(
      url,
      new Promise((resolve, reject) => {
        const tag = document.createElement("script");
        tag.src = url;
        tag.async = true;
        tag.onload = () => resolve();
        tag.onerror = () => {
          scripts.delete(url);
          reject(Error("Verification could not be loaded."));
        };
        document.head.append(tag);
      }),
    );
  return scripts.get(url)!;
}
export function Captcha({
  controller,
}: {
  controller: React.MutableRefObject<any>;
}) {
  const { config, t } = useClient(),
    slot = useRef<HTMLDivElement>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const settings = config.captcha;
    if (!settings?.enabled) {
      controller.current = { token: async () => "", reset: () => {} };
      return;
    }
    let disposed = false,
      provider: any,
      id: any,
      value = "";
    const callbacks = {
      callback: (token: string) => {
        value = token;
        setError("");
      },
      "expired-callback": () => {
        value = "";
        setError(t("Verification expired. Please try again."));
      },
      "error-callback": () => {
        value = "";
        setError(t("Verification could not be completed."));
      },
    };
    const ready = (async () => {
      if (settings.provider === "recaptcha") {
        await load(
          "https://www.google.com/recaptcha/api.js?render=" +
            (settings.variant === "v3"
              ? encodeURIComponent(settings.siteKey)
              : "explicit"),
        );
        provider = (window as any).grecaptcha;
        await new Promise<void>((resolve) => provider.ready(resolve));
        if (disposed) return;
        if (settings.variant !== "v3")
          id = provider.render(slot.current, {
            sitekey: settings.siteKey,
            size: settings.variant === "v2_invisible" ? "invisible" : "normal",
            ...callbacks,
          });
      } else if (settings.provider === "hcaptcha") {
        await load("https://js.hcaptcha.com/1/api.js?render=explicit");
        provider = (window as any).hcaptcha;
        if (!disposed)
          id = provider.render(slot.current, {
            sitekey: settings.siteKey,
            size: settings.variant === "invisible" ? "invisible" : "normal",
            ...callbacks,
          });
      } else if (settings.provider === "turnstile") {
        await load(
          "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
        );
        provider = (window as any).turnstile;
        if (!disposed)
          id = provider.render(slot.current, {
            sitekey: settings.siteKey,
            action: "change",
            theme: document.body.classList.contains("light") ? "light" : "dark",
            ...callbacks,
          });
      } else throw Error("Verification provider is unavailable.");
    })();
    ready.catch((e) => {
      if (!disposed) setError(e.message);
    });
    controller.current = {
      token: async () => {
        await ready;
        if (disposed) throw Error("Verification is unavailable.");
        if (settings.provider === "recaptcha" && settings.variant === "v3")
          return provider.execute(settings.siteKey, { action: "change" });
        if (
          !value &&
          settings.provider === "hcaptcha" &&
          settings.variant === "invisible"
        ) {
          const result = await provider.execute(id, { async: true });
          value = result.response;
        }
        if (
          !value &&
          settings.provider === "recaptcha" &&
          settings.variant === "v2_invisible"
        ) {
          provider.execute(id);
          for (let i = 0; i < 120 && !value; i++)
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
        value ||= provider?.getResponse?.(id) || "";
        if (!value) throw Error(t("Complete the verification."));
        return value;
      },
      reset: () => {
        value = "";
        if (id !== undefined) provider?.reset?.(id);
      },
    };
    return () => {
      disposed = true;
      if (id !== undefined && provider?.remove) provider.remove(id);
    };
  }, [config.captcha]);
  return config.captcha?.enabled ? (
    <div className="account-verification">
      <div ref={slot} />
      {error && <p role="alert">{error}</p>}
    </div>
  ) : null;
}
