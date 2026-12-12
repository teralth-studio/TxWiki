'use strict';

const modes = new Set(['public', 'password', 'account', 'private']);
const entryPages = new Set(['/login', '/register', '/reset', '/verify', '/change-password', '/two-factor', '/two-factor-setup']);
const authenticationRoutes = new Set([
  '/api/auth/me', '/api/auth/connections', '/api/auth/login', '/api/auth/register',
  '/api/auth/forgot', '/api/auth/reset', '/api/auth/reset-account', '/api/auth/logout',
  '/api/auth/verify', '/api/auth/resend-verification', '/api/auth/password',
  '/api/auth/two-factor/verify', '/api/auth/passkeys/options', '/api/auth/passkeys/verify',
]);

function registerSiteAccess(app, { query, json, bcrypt, token, auth, canUser, requirePermission, limiter, wikiDocument }) {
  async function settings() {
    const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='site_access'");
    return row ? json(row.setting_value) : { mode: 'public' };
  }

  app.get('/api/admin/site-access', auth, requirePermission('settings.identity'), async (_req, res, next) => {
    try {
      const { mode } = await settings();
      res.set('Cache-Control', 'no-store').json({ mode });
    } catch (error) { next(error); }
  });

  app.put('/api/admin/site-access', auth, requirePermission('settings.identity'), async (req, res, next) => {
    try {
      const { mode, password } = req.body || {};
      if (!modes.has(mode)) return res.status(400).json({ error: 'Choose a valid visibility mode.' });
      const current = await settings();
      let nextAccess = { mode };
      if (mode === 'password') {
        if (!password && current.mode === 'password' && current.hash) nextAccess = current;
        else {
          if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72)
            return res.status(400).json({ error: 'Use a site password of 8 to 72 bytes.' });
          nextAccess = { mode, hash: await bcrypt.hash(password, 12), revision: token() };
        }
      }
      await query(
        "INSERT INTO settings (setting_key,setting_value) VALUES ('site_access',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
        [JSON.stringify(nextAccess)],
      );
      res.json({ mode });
    } catch (error) { next(error); }
  });

  app.post('/api/site-access', limiter, async (req, res, next) => {
    try {
      const access = await settings();
      const password = req.body?.password;
      if (access.mode !== 'password' || typeof password !== 'string' || Buffer.byteLength(password) > 72 ||
          !await bcrypt.compare(password, access.hash)) return res.status(403).json({ error: 'Invalid site password.' });
      req.session.siteAccessRevision = access.revision;
      return req.session.save(error => error ? next(error) : res.json({ ok: true }));
    } catch (error) { next(error); }
  });

  app.use(async (req, res, next) => {
    try {
      const access = await settings();
      if (access.mode === 'public') return next();
      req.siteAccessRestricted = true;
      const route = req.path.toLowerCase().replace(/\/+$/, '') || '/';
      res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
      if (route === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
      if (route === '/sitemap.xml') return res.sendStatus(404);
      if (entryPages.has(route) || authenticationRoutes.has(route) ||
          /^\/(?:api\/)?auth\/oauth\/[a-z0-9-]+\/(?:start|callback|finish)$/.test(route)) return next();

      const userId = req.session.user?.id;
      const active = userId && !req.session.user.mustChangePassword &&
        !req.session.pendingVerification && !req.session.pendingTwoFactor;
      const bypass = active && access.mode === 'private' && await canUser(userId, 'site.view_private');
      const allowed = bypass || (access.mode === 'password' && access.revision &&
        req.session.siteAccessRevision === access.revision) || (access.mode === 'account' && active);
      if (allowed || (active && (route === '/admin' || route.startsWith('/admin/') || route.startsWith('/api/admin/')) &&
          await canUser(userId, 'admin.view'))) return next();
      if (route === '/api/config') {
        if (active && req.get('X-TxWiki-Admin-View') === '1' && await canUser(userId, 'admin.view')) return next();
        req.restrictedSiteConfig = true;
        return next();
      }
      if (route.startsWith('/api/')) return res.status(403).json({ error: 'This site is restricted.' });
      if (req.accepts('html') && !route.startsWith('/media/') && !route.startsWith('/theme-assets/') &&
          (req.method === 'GET' || req.method === 'HEAD')) {
        const mode = modes.has(access.mode) ? access.mode : 'private';
        return res.status(403).type('html').send(wikiDocument().replace('<html ', '<html data-site-access="' + mode + '" '));
      }
      return res.sendStatus(403);
    } catch (error) { next(error); }
  });
}

module.exports = { registerSiteAccess };
