import React, { useEffect, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ToastContainer } from 'react-toastify';
import { Router, useInstallerPath, useNavigate } from './router';
import { InstallerProvider, useInstaller } from './installer/context';
import { firstIncomplete, isUnlocked } from './installer/model';
import { Stepper } from './components/installer/Stepper';
import { BrandMark } from './components/installer/ui';
import { Welcome } from '../../steps/00_setup_information/Welcome';
import { StepKey } from '../../steps/01_setup_key/StepKey';
import { StepImporter } from '../../steps/02_data_importer/StepImporter';
import { StepDatabase } from '../../steps/03_database/StepDatabase';
import { StepSmtp } from '../../steps/04_smtp/StepSmtp';
import { StepWebsite } from '../../steps/05_website/StepWebsite';
import { StepAdmin } from '../../steps/06_administrator/StepAdmin';
import { StepInstall } from '../../steps/07_installation/StepInstall';
import { AlreadyInstalled } from '../../steps/already_installed/AlreadyInstalled';

const screens = [Welcome, StepKey, StepImporter, StepDatabase, StepSmtp, StepWebsite, StepAdmin, StepInstall];
function Installer() {
  const { state, lang, t, actions, hydrated } = useInstaller();
  const pathname = useInstallerPath(), navigate = useNavigate();
  const match = pathname.match(/^\/installer(?:\/(\d+))?$/), current = Number(match?.[1] || 0);
  const already = document.body.dataset.installed === 'true' || state.installed && current !== 7;
  const open = Boolean(match) && isUnlocked(state, current);
  useEffect(() => {
    if (hydrated && !already && !open) {
      const step = firstIncomplete(state);
      void navigate({ to: step ? '/installer/$step' : '/installer', params: { step: String(step) }, replace: true });
    }
  }, [hydrated, already, open, state, navigate]);
  useEffect(() => { document.title = t.meta.installer; }, [t]);
  useLayoutEffect(() => {
    if (hydrated) document.getElementById('bootSkeleton')?.remove();
  }, [hydrated]);
  const Screen = screens[current] || Welcome;
  return <div className="min-h-screen" data-ready={hydrated}>
    <a href="#installer-main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground">{t.skipToContent}</a>
    <div className={'mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-12 ' + (!already ? 'lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10' : '')}>
      {!already && <aside className="mb-6 lg:sticky lg:top-12 lg:mb-0 lg:self-start">
        <div className="mb-6 flex items-center gap-3 px-3"><BrandMark /><span className="text-sm font-semibold">{t.brand.product}<span className="block text-xs font-normal text-muted-foreground">{t.brand.installer}</span></span></div>
        <Stepper current={current} />
      </aside>}
      <main id="installer-main" className="min-w-0">
        <div className="mb-4 flex justify-end"><div role="group" aria-label={t.langLabel} className="flex rounded-lg border p-0.5">
          {(['en', 'es'] as const).map(language => <button key={language} type="button" lang={language} aria-label={language === 'en' ? 'English' : 'Español'} aria-pressed={lang === language} onClick={() => actions.setLang(language)}
            className={'h-9 min-w-11 rounded-md px-3 text-xs font-medium transition-colors ' + (lang === language ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{language.toUpperCase()}</button>)}
        </div></div>
        {!hydrated ? <div className="h-96 animate-pulse rounded-xl border bg-card motion-reduce:animate-none" role="status" aria-label={t.common.verifying} />
          : already ? <AlreadyInstalled /> : open ? <Screen key={current} /> : null}
      </main>
    </div>
    <ToastContainer position="bottom-right" theme="dark" autoClose={2000} hideProgressBar limit={3} newestOnTop closeOnClick aria-label={t.notifications} />
  </div>;
}
createRoot(document.getElementById('installer-root')!).render(<Router><InstallerProvider><Installer /></InstallerProvider></Router>);
