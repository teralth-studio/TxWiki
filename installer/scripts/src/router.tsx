import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
const Navigation = createContext<{ pathname: string; navigate: (options: any) => Promise<void> } | null>(null);
export function Router({ children }: { children: React.ReactNode }) {
  const [pathname, setPathname] = useState(window.location.pathname);
  useEffect(() => { const pop = () => setPathname(window.location.pathname); window.addEventListener('popstate', pop); return () => window.removeEventListener('popstate', pop); }, []);
  const navigate = useCallback(async ({ to, params, replace = false }: any) => {
    const destination = to.replace('$step', encodeURIComponent(params?.step || ''));
    if (!/^\/installer(?:\/\d+)?$/.test(destination)) { window.location.assign(destination); return; }
    window.history[replace ? 'replaceState' : 'pushState']({}, '', destination);
    setPathname(destination); window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  return <Navigation.Provider value={{ pathname, navigate }}>{children}</Navigation.Provider>;
}
export function useNavigate() { const value = useContext(Navigation); if (!value) throw Error('Router unavailable'); return value.navigate; }
export function useInstallerPath() { return useContext(Navigation)?.pathname || '/installer'; }
export function Link({ to, params, replace, onClick, children, ...props }: any) {
  const navigate = useNavigate(); const href = to.replace('$step', encodeURIComponent(params?.step || ''));
  return <a {...props} href={href} onClick={event => {
    onClick?.(event); if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || props.target === '_blank') return;
    if (props['aria-disabled']) { event.preventDefault(); return; }
    if (/^\/installer(?:\/\d+)?$/.test(href)) { event.preventDefault(); void navigate({ to, params, replace }); }
  }}>{children}</a>;
}
