import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { PrefsProvider } from "../lib/prefs";
import { Toaster } from "../components/ui/sonner";
import { ErrorScreen } from "../components/common/error-page";

function NotFoundComponent() {
  return <ErrorScreen code="404" />;
}

function ErrorComponent({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const SiteAccess = lazy(() => import("@/components/auth/site-access").then(module => ({ default: module.SiteAccess })));

function EntryPoint() {
  const siteAccess = document.documentElement.dataset["siteAccess"];
  const wikiError = document.documentElement.dataset["wikiError"];
  if (siteAccess === "password") return <Suspense fallback={null}><SiteAccess /></Suspense>;
  if (siteAccess === "account" || siteAccess === "private") return <ErrorScreen code={siteAccess === "account" ? "401" : "403"} />;
  if (wikiError) return <ErrorScreen code={wikiError} />;
  return <Outlet />;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <PrefsProvider>
        <EntryPoint />
        <Toaster position="bottom-right" duration={2000} closeButton={false} offset={{ bottom: 60, right: 16 }} mobileOffset={{ bottom: 96 }} />
      </PrefsProvider>
    </QueryClientProvider>
  );
}
