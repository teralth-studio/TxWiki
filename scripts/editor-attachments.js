'use strict';
const crypto = require('node:crypto'),
  multer = require('multer');
const { parseDocument } = require('htmlparser2');
const { rateLimit } = require('express-rate-limit');
const { contentMap } = require('./editor-content');
const MAX_BYTES = 5 * 1024 * 1024;
async function ensureAttachmentSchema(pool) {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS page_attachments (id VARCHAR(32) PRIMARY KEY, space_slug VARCHAR(100) NOT NULL, filename VARCHAR(150) NOT NULL, byte_size INTEGER NOT NULL, content MEDIUMTEXT NOT NULL, created_by INTEGER NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)',
  );
}
function validAttachment(file) {
  if (!file || !file.buffer?.length || file.buffer.length > MAX_BYTES) return false;
  const extension = String(file.originalname).split('.').pop().toLowerCase();
  if (extension === 'pdf') return file.buffer.subarray(0, 5).toString() === '%PDF-';
  if (!['txt', 'md', 'csv', 'json'].includes(extension) || file.buffer.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
    return true;
  } catch {
    return false;
  }
}
function referencesAttachment(content, id) {
  let found = false;
  for (const html of Object.values(contentMap(content))) {
    const walk = (node) => {
      if (node.name === 'a') {
        try {
          const url = new URL(node.attribs?.href || '', 'https://wiki.invalid');
          if (url.pathname === '/attachments/' + id) found = true;
        } catch {}
      }
      for (const child of node.children || []) walk(child);
    };
    walk(parseDocument(html));
  }
  return found;
}
function registerAttachmentRoutes(app, { auth, requirePermission, canEditContent = requirePermission('pages.create_edit'), query, activeSpace, canUser }) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 0 },
  }).single('file');
  app.post(
    '/api/admin/editor/attachments',
    auth,
    canEditContent,
    rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false }),
    (req, res, next) =>
      upload(req, res, (error) => {
        if (error)
          return res.status(400).json({ error: 'Upload one PDF or UTF-8 text file no larger than 5 MB.' });
        next();
      }),
    async (req, res, next) => {
      try {
        if (!validAttachment(req.file))
          return res.status(400).json({ error: 'Use a valid PDF, TXT, MD, CSV or JSON file.' });
        const id = crypto.randomBytes(16).toString('hex'),
          filename =
            req.file.originalname
              .split(/[\\/]/)
              .pop()
              .replace(/[\x00-\x1f\x7f]/g, '')
              .slice(0, 150) || 'attachment.txt';
        await query(
          'INSERT INTO page_attachments (id,space_slug,filename,byte_size,content,created_by) VALUES (?,?,?,?,?,?)',
          [
            id,
            activeSpace(req),
            filename,
            req.file.buffer.length,
            req.file.buffer.toString('base64'),
            req.session.user.id,
          ],
        );
        res
          .set('Cache-Control', 'private, no-store')
          .json({ url: '/attachments/' + id, name: filename, size: req.file.buffer.length });
      } catch (error) {
        next(error);
      }
    },
  );
  app.get('/attachments/:id', async (req, res, next) => {
    try {
      const id = req.params.id;
      if (!/^[a-f0-9]{32}$/.test(id)) return res.sendStatus(404);
      const [file] = await query('SELECT * FROM page_attachments WHERE id=? LIMIT 1', [id]);
      if (!file) return res.sendStatus(404);
      const userId = req.session?.user?.id;
      let allowed = Boolean(userId && (await canUser(userId, 'pages.create_edit')));
      if (!allowed && userId && String(userId) === String(file.created_by))
        allowed = await canUser(userId, 'settings.identity') || await canUser(userId, 'header_links.create_edit');
      if (!allowed) {
        const pages = await query(
          "SELECT content FROM pages WHERE space_slug=? AND publication_status='published' AND page_type='content' AND is_wip=0 AND content LIKE ? LIMIT 100",
          [file.space_slug, '%' + id + '%'],
        );
        allowed = pages.some((page) => referencesAttachment(page.content, id));
      }
      if (!allowed) {
        const settings = await query("SELECT setting_key,setting_value FROM settings WHERE setting_key IN ('site','header_links') AND setting_value LIKE ?", ['%' + id + '%']);
        const read = (key) => {
          const value = settings.find(row => row.setting_key === key)?.setting_value;
          return typeof value === 'string' ? JSON.parse(value) : value;
        };
        const links = read('header_links');
        allowed = referencesAttachment(read('site')?.wipContent, id) || (Array.isArray(links) &&
          links.some(link => link?.type === 'page' && referencesAttachment(link.content, id)));
      }
      if (!allowed) return res.sendStatus(404);
      const bytes = Buffer.from(file.content, 'base64');
      if (bytes.length !== Number(file.byte_size) || bytes.length > MAX_BYTES) return res.sendStatus(404);
      res
        .set({
          'Content-Type': 'application/octet-stream',
          'Content-Disposition':
            'attachment; filename="attachment"; filename*=UTF-8\'\'' + encodeURIComponent(file.filename),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        })
        .send(bytes);
    } catch (error) {
      next(error);
    }
  });
}
module.exports = {
  ensureAttachmentSchema,
  registerAttachmentRoutes,
  validAttachment,
  referencesAttachment,
  MAX_BYTES,
};
