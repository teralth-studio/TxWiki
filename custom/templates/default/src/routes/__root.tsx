import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Outlet, createRootRouteWithContext, useRouter } from "@tanstack/react-router";
import { PrefsProvider, usePrefs, useT } from "@/lib/prefs";
import { Toaster } from "@/components/ui/sonner";
import { Slide, ToastContainer } from "react-toastify/unstyled";
import "react-toastify/ReactToastify.css";
import { useEffect, useState } from "react";
import { readUpdateProgress } from "@wiki-client/endpoints";
import { OperatorTheme } from "@/components/common/operator-theme";
import { SiteAccess } from "@/components/common/site-access";
import { ErrorScreen } from "@/components/common/error-page";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
  notFoundComponent: () => <RootError code="404" />,
  errorComponent: () => <RootError code="500" />,
});

function RootError({ code }: { code: string }) {
  const { queryClient } = useRouter().options.context;
  return <QueryClientProvider client={queryClient}><PrefsProvider><ErrorScreen code={code} /></PrefsProvider></QueryClientProvider>;
}

function Root() {
  const { queryClient } = Route.useRouteContext();
  const code = document.documentElement.dataset["wikiError"];
  const restricted = document.documentElement.dataset["siteAccess"];
  return (
    <QueryClientProvider client={queryClient}>
      <PrefsProvider>
        {!code ? <OperatorTheme /> : null}
        {restricted ? <SiteAccess mode={restricted} /> : code === "maintenance" ? <UpdateMaintenance /> : code ? <ErrorScreen code={code} /> : <Outlet />}
        <FeedbackToasts />
        <Toaster position="bottom-right" duration={2000} closeButton={false} offset={{ bottom: 60, right: 16 }} mobileOffset={{ bottom: 96 }} />
      </PrefsProvider>
    </QueryClientProvider>
  );
}


function FeedbackToasts() {
  const { theme } = usePrefs();
  return <ToastContainer position="bottom-right" theme={theme} transition={Slide} autoClose={2000} hideProgressBar closeButton={false} />;
}

function UpdateMaintenance() {
  const t = useT();
  const [status, setStatus] = useState<{ progress: number; stage: string }>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      try {
        const result = await readUpdateProgress<{ active: boolean; stage: string; progress: number }>({ signal: controller.signal });
        if (!result.active) { location.reload(); return; }
        setStatus(result);
      } catch {}
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);
  return <>
    <ErrorScreen code="maintenance" />
    {status ? <div className="fixed inset-x-0 bottom-6 mx-auto max-w-lg px-6" aria-live="polite">
      {status.stage === "failed" ? <p className="text-danger">{t("La actualización falló.")}</p> :
        <progress className="w-full accent-primary" aria-label={t("Progreso de la actualización")} max={100} value={status.progress} />}
    </div> : null}
  </>;
}
