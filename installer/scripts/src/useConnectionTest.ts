import { useEffect, useRef, useState } from "react";

import type { TestStatus } from "@/installer/model";

import type { ConnectionState } from "@/components/installer/ui";

/** Cancels stale requests so edited credentials cannot inherit an old result. */
export function useConnectionTest(saved: TestStatus, onResult: (ok: boolean) => void) {
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const latest = useRef(onResult);
  latest.current = onResult;

  useEffect(
    () => () => {
      pending.current?.abort();
    },
    [],
  );

  const cancel = () => {
    pending.current?.abort();
    pending.current = null;
    setChecking(false);
  };

  const run = async (operation: (signal: AbortSignal) => Promise<unknown>) => {
    cancel();
    setChecking(true);
    const controller = new AbortController(); pending.current = controller;
    try { await operation(controller.signal); if (!controller.signal.aborted) latest.current(true); }
    catch { if (!controller.signal.aborted) latest.current(false); }
    finally { if (pending.current === controller) { pending.current = null; setChecking(false); } }
  };

  const status: ConnectionState = checking ? "checking" : saved;
  return { status, run, cancel };
}
