(() => {
  'use strict';
  const revision = document.documentElement.dataset.assetRevision;
  const asset = url => /^[a-f0-9]{16}$/.test(revision || '') ? url.replace(/\.(js|css)$/, `-${revision}.$1`) : url;
  const legacy = /^\/(?:admin(?:\/|$)|(?:login|register|reset|verify|change-password|two-factor|two-factor-setup)(?:\/|$))/.test(location.pathname);
  const load = src => new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = asset(src);
    if (!legacy) script.type = 'module';
    script.onload = resolve; script.onerror = reject; document.head.append(script);
  });
  const style = href => new Promise((resolve, reject) => {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = asset(href);
    link.onload = resolve; link.onerror = reject; document.head.append(link);
  });
  (async () => {
    if (legacy) { await load('/legacy-shell.js'); return; }
    document.body.dataset.txFrontend = 'wiki';
    if (localStorage.getItem('wiki-theme') === 'light') document.body.classList.add('light');
    await Promise.all(['/public/shared/migration-ui.css','/public/shared/public-ui.css','/public/view/view.css','/public/profile/profile.css','/public/user_settings/user-settings.css','/vendor/fontawesome/css/all.min.css'].map(style));
    await load('/public/shared/frontend.js');
  })().catch(() => { const root = document.getElementById('app'); if(root) root.textContent = 'The site could not load. Please reload the page.'; });
})();
