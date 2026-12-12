import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";

type AnalyticsWindow = Window & { dataLayer?: unknown[] };
let activeId = "";
let lastPath = "";
function gtag(..._values: unknown[]) {
  const analytics = window as AnalyticsWindow;
  (analytics.dataLayer ||= []).push(arguments);
}

export function GoogleAnalytics({ measurementId }: { measurementId: string }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const hasConsent = () => document.cookie.split("; ").includes("txwiki_analytics=yes");
  const [consent, setConsent] = useState(hasConsent);
  useEffect(() => {
    const sync = () => setConsent(hasConsent());
    window.addEventListener("wiki-cookie-consent", sync);
    return () => window.removeEventListener("wiki-cookie-consent", sync);
  }, []);
  useEffect(() => {
    if (!consent || !/^G-[A-Z0-9]{4,20}$/.test(measurementId)) return;
    if (activeId !== measurementId) {
      activeId = measurementId;
      lastPath = "";
      gtag("js", new Date());
      gtag("config", measurementId, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
      const script = document.createElement("script");
      script.async = true;
      script.referrerPolicy = "no-referrer";
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
      document.head.append(script);
    }
    if (lastPath === pathname) return;
    lastPath = pathname;
    gtag("event", "page_view", {
      send_to: measurementId, page_location: location.origin + pathname, page_referrer: "",
    });
  }, [consent, measurementId, pathname]);
  return null;
}
