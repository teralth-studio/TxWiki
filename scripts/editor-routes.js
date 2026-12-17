'use strict';
const { rateLimit } = require('express-rate-limit');
const { parseDocument } = require('htmlparser2');
const { textContent } = require('domutils');
const { cleanContent, settings, publicText, sanitizationReport } = require('./editor-content');
const { checkExternalLink } = require('./editor-link-checker');
const { importRichMarkdown, exportMarkdown } = require('./editor-markdown');
const { renderPlantUml } = require('./editor-diagrams');
const { allowedWebsiteOrigins, importWebsite, importArchive } = require('./editor-imports');
const { parseOpenApi } = require('./editor-openapi');
const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
function registerEditorRoutes(
  app,
  { query, auth, requirePermission, requireAnyPermission, activeSpace, safePageContent, editorCapabilities },
) {
  const author = [
    auth,
    requireAnyPermission
      ? requireAnyPermission(['pages.create_edit', 'settings.identity'])
      : requirePermission('pages.create_edit'),
  ];
  const conversionLimit = rateLimit({
    windowMs: 60000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const pageWriteLimit = rateLimit({
    windowMs: 60000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const previewLimit = rateLimit({ windowMs: 60000, limit: 180, standardHeaders: true, legacyHeaders: false });
  app.use('/api/admin/pages', (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const requestPath = typeof req.path === 'string' && req.path.length <= 9 ? req.path.toLowerCase() : '';
    const isPreviewRequest = requestPath === '/preview' || requestPath === '/preview/';
    const limit = req.method === 'POST' && isPreviewRequest ? previewLimit : pageWriteLimit;
    auth(req, res, () => limit(req, res, next));
  });
  app.post('/api/admin/editor/markdown/import', ...author, conversionLimit, (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store').json(importRichMarkdown(req.body?.markdown));
    } catch (error) {
      next(error);
    }
  });
  app.post('/api/admin/editor/import/openapi', auth, requirePermission('pages.create_edit'), conversionLimit, (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store').json({ endpoints: parseOpenApi(req.body?.source) });
    } catch (error) {
      next(error);
    }
  });
  app.post('/api/admin/editor/markdown/export', ...author, conversionLimit, (req, res, next) => {
    try {
      if (typeof req.body?.html !== 'string') return res.status(400).json({ error: 'Invalid HTML.' });
      res.set('Cache-Control', 'private, no-store').json(exportMarkdown(req.body.html));
    } catch (error) {
      next(error);
    }
  });
  const editorConfiguration = requireAnyPermission
    ? [auth, requireAnyPermission(['pages.create_edit', 'settings.identity', 'header_links.create_edit'])]
    : author;
  app.get('/api/admin/editor/capabilities', ...editorConfiguration, async (req, res, next) => {
    try {
      res.set('Cache-Control', 'private, no-store').json({
        capabilities: await editorCapabilities(req),
        iframe: settings.iframe,
        diagram: { plantumlEnabled: settings.diagram.plantumlEnabled },
        websiteImportConfigured: allowedWebsiteOrigins().size > 0,
        endpoints: settings.endpoints,
      });
    } catch (error) {
      next(error);
    }
  });
  app.post('/api/admin/editor/source', ...author, conversionLimit, async (req, res, next) => {
    try {
      const caps = await editorCapabilities(req);
      if (!caps.sourceCode) return res.status(403).json({ error: 'Your role cannot edit HTML source.' });
      if (typeof req.body?.html !== 'string') return res.status(400).json({ error: 'Invalid HTML source.' });
      const html = cleanContent(req.body.html, { internalNotes: caps.internalNotes });
      // Report normalisation before applying. Do not echo removed unsafe HTML.
      res.set('Cache-Control', 'private, no-store').json({
        html,
        changed: html !== req.body.html,
        ...sanitizationReport(req.body.html, html),
      });
    } catch (error) {
      next(error);
    }
  });
  for (const [name, convert] of Object.entries({
    website: req => {
      if (req.body?.authorized !== true)
        throw Object.assign(new Error('Confirm you are allowed to import this content.'), { status: 400 });
      return importWebsite(req.body?.url);
    },
    archive: req => importArchive(req.body?.archive),
  })) {
    app.post('/api/admin/editor/import/' + name, auth, requirePermission('pages.create_edit'), conversionLimit,
      async (req, res, next) => {
        try {
          if (!(await editorCapabilities(req)).sourceCode)
            return res.status(403).json({ error: 'Your role cannot import HTML source.' });
          res.set('Cache-Control', 'private, no-store').json(await convert(req));
        } catch (error) { next(error); }
      });
  }
  app.get('/api/admin/editor/mentions', ...author, async (req, res, next) => {
    try {
      const term = String(req.query.q || '').trim();
      if (term.length > 80) return res.status(400).json({ error: 'Invalid query.' });
      // Return display names only; never expose email or authentication fields.
      const users = await query('SELECT id,username FROM users ORDER BY username LIMIT 500');
      res.set('Cache-Control', 'private, no-store').json({
        users: users
          .filter((user) => String(user.username).toLowerCase().includes(term.toLowerCase()))
          .slice(0, 20),
      });
    } catch (error) {
      next(error);
    }
  });
  app.post(
    '/api/admin/editor/check-links',
    ...author,
    rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false }),
    async (req, res, next) => {
      try {
        const links = req.body?.links;
        if (
          !Array.isArray(links) ||
          links.length > 20 ||
          links.some((url) => typeof url !== 'string' || url.length > 2048)
        )
          return res.status(400).json({ error: 'Check up to 20 links at a time.' });
        const results = [];
        for (let offset = 0; offset < links.length; offset += 4)
          results.push(
            ...(await Promise.all(
              links
                .slice(offset, offset + 4)
                .map(async (url) => ({ url, ...(await checkExternalLink(url)) })),
            )),
          );
        res.set('Cache-Control', 'private, no-store').json({ results });
      } catch (error) {
        next(error);
      }
    },
  );
  app.post(
    '/api/diagram/plantuml',
    rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false }),
    async (req, res, next) => {
      try {
        const svg = await renderPlantUml(req.body?.source, settings.diagram);
        res.set('Cache-Control', 'private, no-store').json({ svg });
      } catch (error) {
        res.status(error.status || 400).json({
          error:
            error.status === 404
              ? 'PlantUML is not enabled.'
              : 'Could not render this diagram. External resources and preprocessor functions are disabled.',
        });
      }
    },
  );
  app.get(
    '/api/page-embed/:id',
    rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false }),
    async (req, res, next) => {
      try {
        if (!/^[1-9]\d{0,19}$/.test(req.params.id))
          return res.status(400).json({ error: 'Invalid page ID.' });
        const lang = String(req.query.lang || 'en');
        if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(lang))
          return res.status(400).json({ error: 'Invalid language.' });
        const [page] = await query(
          "SELECT id,slug,titles,content,is_wip FROM pages WHERE id=? AND space_slug=? AND publication_status='published' AND page_type='content' LIMIT 1",
          [req.params.id, activeSpace(req)],
        );
        if (!page) return res.status(404).json({ error: 'Page not found.' });
        const titles = parse(page.titles) || {},
          contents = Number(page.is_wip) ? {} : safePageContent(page.content);
        const html = contents[lang] || contents[lang.split('-')[0]] || Object.values(contents)[0] || '';
        const document = parseDocument(html);
        let image = '';
        const walk = (node) => {
          if (node.attribs?.['data-spoiler'] !== undefined) return;
          if (!image && node.name === 'img') image = node.attribs?.src || '';
          for (const child of node.children || []) walk(child);
        };
        walk(document);
        res.set('Cache-Control', 'private, no-store').json({
          page: {
            id: page.id,
            slug: page.slug,
            title: titles[lang] || titles[lang.split('-')[0]] || Object.values(titles)[0] || page.slug,
            excerpt: publicText(html).slice(0, 240),
            image,
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );
}
module.exports = { registerEditorRoutes };
