require('dotenv').config();
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const multer = require('multer');
const helmet = require('helmet');
const session = require('express-session');
const MySQLStore = require('./scripts/mysql-session-store');
const { createDatabase, databaseType } = require('./scripts/database');
const SqliteSessionStore = require('./scripts/sqlite-session-store');
const { importMarkdown, MarkdownImportError } = require('./scripts/markdown-import');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const sanitizeHtml = require('sanitize-html');
const sharp = require('sharp');
sharp.concurrency(Math.max(1, Math.min(2, Number(process.env.IMAGE_PROCESSING_CONCURRENCY || 2))));
sharp.cache({ memory: 64, files: 20, items: 100 });
const { rateLimit } = require('express-rate-limit');
const proxyaddr = require('proxy-addr');
const {
  decryptBackupArchive,
  decryptBackupDatabase,
  encryptBackupArchive,
  encryptBackupDatabase,
} = require('./scripts/backup-crypto');
const { requireCurrentAdminSession } = require('./scripts/admin-session');
const { requirePrimaryAdmin, resolveSmtpPassword } = require('./scripts/smtp-security');
const { languageMutationPermission } = require('./scripts/authorization/language-catalog');
const {
  ANONYMOUS_SESSION_MS,
  credentialBinding,
  persistAuthenticatedSession,
  refreshAuthenticatedSession,
} = require('./scripts/session-security');
const { createSiteRateLimiter } = require('./scripts/site-rate-limit');
const { senderEmailAddress, validEmailAddress } = require('./scripts/auth/email-address');
const { loginDetails } = require('./scripts/login-details');
const { registerTwoFactorRoutes, binding: twoFactorBinding, sessionBinding: twoFactorSessionBinding, LIFETIME: TWO_FACTOR_LIFETIME } = require('./scripts/two-factor');
const {
  publicScripts,
  publicStaticOnly,
  sendPublicHtml,
  sendStandaloneUpdaterHtml,
  preparePublicAssets,
} = require('./scripts/public-scripts');
const { normalizeSiteOptions, normalizeSupportUrl } = require('./scripts/site-settings');
const { HEADER_LINK_LIMIT, normalizeHeaderLink, normalizeHeaderLinks } = require('./scripts/header-links');
const { migrateSitePermissions } = require('./scripts/role-permissions');
const { createAdminAuditMiddleware } = require('./scripts/admin-audit-log');
const { ensureBackgroundJobHistory } = require('./scripts/background-job-history');
const { capturePageRevision } = require('./scripts/page-revisions');
const { publicationInput, publicPage, ensurePublicationSchema, registerPublicationRoutes } = require('./scripts/page-publication');
const { ARCHIVE_NAME: themeSourceArchiveName, ensureThemeSourceArchive } = require('./scripts/theme-source-package');
const { systemVersion } = require('./scripts/system-version');
const {
  DEFAULT_THEME,
  ThemeError,
  installThemeZip,
  listThemes,
  normalizeValues: normalizeThemeValues,
  readThemeAsset,
  readThemeDefinition,
  removeTheme,
  safeThemeSlug,
} = require('./scripts/theme-manager');
const { createUpdateMaintenance } = require('./scripts/update-maintenance');
const {
  countVersionsBehind,
  downloadReleasePackage,
  getLatestRelease,
  isReleaseNewerThan,
} = require('./scripts/updates/github-releases');
const {
  UpdateError,
  applyUpdatePackage,
  compareVersions,
  ensureUpdateTables,
  preflightUpdatePackage,
  verifyUpdatePackage,
} = require('./scripts/site-updater');
const updatePublicKey = process.env.UPDATE_PUBLIC_KEY || require('./scripts/update-public-key');
require('./scripts/layout-fallback').ensureDatabaseLayout(__dirname);
const themesRoot = path.join(__dirname, 'custom', 'templates');
const yazl = require('yazl');
const yauzl = require('yauzl');
const {
  createBackupZipStream,
  createBackupZipStreamFromSources,
  readBackupZip,
} = require('./scripts/backup-zip');
const {
  DEFAULT_TIME_ZONE,
  TIME_ZONES: backupTimeZones,
  validateTimeZone,
  validateBackupCron,
  nextCronDate,
} = require('./scripts/backup-cron');

const required = ['SESSION_SECRET', 'ADMIN_INITIAL_PASSWORD'];
if (databaseType() === 'mysql') required.push('DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME');
for (const key of required) if (!process.env[key]) throw new Error(`Missing required .env setting: ${key}`);
if (process.env.SESSION_SECRET.length < 32)
  throw new Error('SESSION_SECRET must contain at least 32 characters.');
if (process.env.NODE_ENV === 'production' && !process.env.BASE_URL)
  throw new Error('BASE_URL is required in production.');
if (process.env.NODE_ENV === 'production') {
  let origin;
  try {
    origin = new URL(process.env.BASE_URL);
  } catch {
    throw new Error('BASE_URL must be the public HTTPS origin of the wiki.');
  }
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  )
    throw new Error(
      'In production, BASE_URL must contain only the public HTTPS origin, without a path, credentials, or query parameters.',
    );
}
const app = express();
let httpServer = null;
const maintenance = createUpdateMaintenance({
  page: fs.readFileSync(require('./scripts/project-layout').publicFile('maintenance.html')),
});
const updateMaintenance = maintenance.state;
const failUpdateMaintenance = maintenance.fail;
const updateValidationState = {
  active: false,
  progress: 0,
  stage: 'idle',
  phase: 'preparation',
  phaseProgress: 0,
};
let updateValidationBusy = false,
  pendingValidatedUpdate = null;
function setUpdateValidation(stage, progress, phaseProgress = progress) {
  const phases = {
    receiving: 'preparation',
    preparing: 'preparation',
    verifying: 'verification',
    preflight: 'verification',
    verified: 'verification',
  };
  updateValidationState.active = stage !== 'failed' && stage !== 'idle';
  updateValidationState.stage = stage;
  updateValidationState.progress = Math.max(0, Math.min(100, Math.round(progress)));
  if (phases[stage]) updateValidationState.phase = phases[stage];
  updateValidationState.phaseProgress = Math.max(0, Math.min(100, Math.round(phaseProgress)));
}
function setUpdateMaintenance(stage, progress) {
  if (stage === 'preflight') return maintenance.set(stage, 45, 100);
  if (['backup', 'backup-complete', 'staging', 'installing-files', 'migrations'].includes(stage)) {
    const phaseProgress = Math.max(0, Math.min(100, ((progress - 30) / 60) * 100));
    const overallProgress = 45 + Math.floor((phaseProgress / 100) * 50);
    return maintenance.set(stage, overallProgress, phaseProgress);
  }
  if (stage === 'finalizing') return maintenance.set(stage, 98, 0);
  if (stage === 'complete') return maintenance.set(stage, 100, 100);
  return maintenance.set(stage, progress);
}
let officialReleaseCache = { expiresAt: 0, release: null, request: null };
async function getOfficialRelease() {
  if (officialReleaseCache.release && officialReleaseCache.expiresAt > Date.now())
    return officialReleaseCache.release;
  if (!officialReleaseCache.request) {
    officialReleaseCache.request = getLatestRelease()
      .then((release) => {
        officialReleaseCache = {
          expiresAt: Date.now() + 5 * 60 * 1000,
          release,
          request: null,
        };
        return release;
      })
      .catch((error) => {
        officialReleaseCache = { expiresAt: 0, release: null, request: null };
        throw error;
      });
  }
  return officialReleaseCache.request;
}
function clearPendingValidatedUpdate() {
  if (!pendingValidatedUpdate) return;
  clearTimeout(pendingValidatedUpdate.expiry);
  pendingValidatedUpdate = null;
}
const defaultProxyConfig = {
  mode: 'hops',
  hops: 1,
  addresses: '',
  upstream: `http://127.0.0.1:${Number(process.env.PORT || process.env.SERVER_PORT || 3000)}`,
};
let reverseProxyConfig = { ...defaultProxyConfig };
function validateReverseProxy(input = {}) {
  const mode = String(input.mode || 'hops');
  if (!['disabled', 'hops', 'addresses'].includes(mode))
    throw Object.assign(new Error('Selecciona un modo de proxy válido.'), { status: 400 });
  const hops = Number(input.hops ?? 1);
  if (!Number.isInteger(hops) || hops < 1 || hops > 10)
    throw Object.assign(new Error('El número de proxies debe estar entre 1 y 10.'), { status: 400 });
  const addresses = String(input.addresses || '').trim();
  if (addresses.length > 2000 || /[\r\n\0]/.test(addresses))
    throw Object.assign(new Error('Revisa las direcciones de proxy.'), { status: 400 });
  let addressList = [];
  if (mode === 'addresses') {
    addressList = addresses
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (
      !addressList.length ||
      addressList.length > 50 ||
      addressList.some((value) => value === '*' || value === '0.0.0.0/0' || value === '::/0')
    )
      throw Object.assign(
        new Error(
          'Añade entre 1 y 50 IP o subredes concretas; no se permite confiar en cualquier dirección.',
        ),
        { status: 400 },
      );
    try {
      proxyaddr.compile(addressList);
    } catch {
      throw Object.assign(new Error('Una IP o subred no es válida.'), { status: 400 });
    }
  }
  const upstream = String(input.upstream || defaultProxyConfig.upstream).trim();
  let parsed;
  try {
    parsed = new URL(upstream);
  } catch {
    throw Object.assign(new Error('La dirección upstream no es válida.'), { status: 400 });
  }
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  )
    throw Object.assign(
      new Error('Usa una URL upstream HTTP(S) sin ruta ni credenciales, por ejemplo http://127.0.0.1:3000.'),
      { status: 400 },
    );
  return { mode, hops, addresses: addressList.join(', '), upstream };
}
function applyReverseProxyTrust(config) {
  reverseProxyConfig = config;
  if (config.mode === 'disabled') app.set('trust proxy', false);
  else if (config.mode === 'hops') app.set('trust proxy', config.hops);
  else
    app.set(
      'trust proxy',
      proxyaddr.compile(
        config.addresses
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    );
}
const activeDatabaseType = databaseType();
const pool = createDatabase();
if (activeDatabaseType === 'mysql') {
  pool.on('connection', (connection) =>
    connection.query("SET time_zone = '+00:00'", (error) => {
      if (error)
        console.error('Could not set the MySQL connection time zone to UTC:', error.code || error.name || 'Error');
    }),
  );
}
const store = activeDatabaseType === 'sqlite'
  ? new SqliteSessionStore(pool)
  : new MySQLStore({ createDatabaseTable: true }, pool);
const expectedTables = [
  'profile_username_changes',
  'public_profiles', 'profile_follows', 'profile_feed', 'profile_activity', 'profile_images',
  'user_passkeys',
  'passkey_challenges',
  'user_profiles',
  'oauth_connections',
  'oauth_identities',
  'profile_email_changes',
  'users',
  'spaces',
  'categories',
  'pages',
  'page_revisions',
  'page_attachments',
  'settings',
  'reactions',
  'account_tokens',
  'sessions',
  'roles',
  'background_jobs',
  'background_job_history',
  'dashboard_visitors',
  'dashboard_stats',
  'rate_limit_buckets',
  'admin_logs',
];
let schemaRepairPromise = null;
let lastSchemaCheck = 0;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-user-password', 12);
const smtpEnvConfig = {
  enabled: process.env.SMTP_ENABLED !== 'false',
  host: String(process.env.SMTP_HOST || ''),
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  user: String(process.env.SMTP_USER || ''),
  password: String(process.env.SMTP_PASS || ''),
  from: String(process.env.SMTP_FROM || ''),
};
let smtpConfig = { ...smtpEnvConfig };
const buildMailer = (config) =>
  config?.enabled !== false && config?.host && config?.from
    ? nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth: config.user ? { user: config.user, pass: config.password } : undefined,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      })
    : null;
let mailer = buildMailer(smtpConfig);
const smtpProofs = new Map();
const langs = ['en', 'es'];
const validFontAwesomeIcon = (value) =>
  typeof value === 'string' &&
  value.length <= 80 &&
  /^(?:(?:fa-solid|fa-regular|fa-brands)\s+)?fa-[a-z0-9-]+$/.test(value);
const validStoredIcon = (value) =>
  value === 'none' || validFontAwesomeIcon(value) ||
  (typeof value === 'string' && /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|jpg|gif|webp)$/.test(value));

const htmlPolicy = require('./scripts/page-html-policy');
const editorContent = require('./scripts/editor-content');

app.disable('x-powered-by');
applyReverseProxyTrust(reverseProxyConfig);
app.use(createSiteRateLimiter());
app.use((req, res, next) => {
  if (process.env.NODE_ENV === 'production' && !req.secure)
    return res.redirect(308, `${new URL(process.env.BASE_URL).origin}${req.originalUrl}`);
  next();
});
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          'https://static.cloudflareinsights.com',
          'https://www.google.com/recaptcha/',
          'https://www.gstatic.com/recaptcha/',
          'https://js.hcaptcha.com',
          'https://hcaptcha.com',
          'https://*.hcaptcha.com',
          'https://challenges.cloudflare.com',
        ],
        imgSrc: ["'self'", 'data:', 'https:'],
        frameSrc: [
          ...editorContent.frameOrigins(),
          'https://www.google.com/recaptcha/',
          'https://recaptcha.google.com/recaptcha/',
          'https://hcaptcha.com',
          'https://*.hcaptcha.com',
          'https://challenges.cloudflare.com',
        ],
        frameAncestors: ["'none'"],
        connectSrc: [
          "'self'",
          'https://cloudflareinsights.com',
          'https://www.google.com/recaptcha/',
          'https://www.gstatic.com/recaptcha/',
          'https://hcaptcha.com',
          'https://*.hcaptcha.com',
          'https://challenges.cloudflare.com',
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        scriptSrcAttr: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
    hsts: { maxAge: 31536000, includeSubDomains: true, preload: false },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }),
);
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '5mb', type: 'application/json' }));
const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: ANONYMOUS_SESSION_MS,
  path: '/',
};
app.use((req, res, next) => {
  if (
    /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.git|backup|data|images|node_modules|AGENTS)(?:\/|$)/i.test(req.path) ||
    /^\/(?:setup\.key|server\.js|launcher\.js|package(?:-lock)?\.json|schema\.sql|\.npmrc|\.htaccess)(?:\/|$)/i.test(
      req.path,
    )
  )
    return res.sendStatus(404);
  next();
});
app.use(maintenance.middleware);
app.get('/api/setup/status', (_req, res) => res.set('Cache-Control', 'no-store').json({ setupRequired: false }));
app.get(/^\/installer(?:\.html|\/[0-9]+)?\/?$/, sendPublicHtml('already_installed.html'));
app.use(publicScripts);
app.use('/theme-assets', async (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.sendStatus(405);
  try {
    let segments;
    try {
      segments = req.path.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    } catch {
      return res.sendStatus(404);
    }
    if (segments.length < 2 || segments.some((part) => part.includes('/') || part.includes('\\')))
      return res.sendStatus(404);
    const [slug, ...assetParts] = segments,
      asset = await readThemeAsset(themesRoot, slug, assetParts.join('/'));
    if (!asset) return res.sendStatus(404);
    res.set({
      'Content-Type': asset.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': asset.contentType.startsWith('text/css')
        ? 'public, max-age=300, must-revalidate'
        : 'public, max-age=86400, immutable',
    }).send(asset.buffer);
  } catch (error) {
    const code = /^[A-Z0-9_]{1,80}$/.test(error?.code || '') ? error.code : 'THEME_ASSET_FAILED';
    console.error('[Teralth Wiki] Theme asset request failed', code);
    if (error instanceof ThemeError && req.path.endsWith('/theme.css')) {
      try {
        const state = await resolveThemeState();
        const fallback = await readThemeAsset(themesRoot, state.saved.active, 'theme.css');
        if (fallback)
          return res.set({
            'Content-Type': fallback.contentType,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, no-store',
          }).send(fallback.buffer);
      } catch (stateError) {
        console.error('[Teralth Wiki] Theme fallback could not be loaded', stateError.code || 'THEME_STATE_FAILED');
      }
    }
    next(error);
  }
});
app.use(
  '/languages',
  express.static(path.join(__dirname, 'languages'), {
    maxAge: 0,
    etag: true,
    lastModified: true,
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
    },
  }),
);
app.use(publicStaticOnly);
app.use(
  session({
    name: 'teralth.sid',
    secret: process.env.SESSION_SECRET,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: sessionCookieOptions,
  }),
);
app.use(refreshAuthenticatedSession);
app.use('/api/admin/uploads', uploadDiagnostics);
app.use('/api/admin/spaces/:slug/logo', uploadDiagnostics);
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (!origin) return res.status(403).json({ error: 'Origen no permitido.' });
    try {
      const source = new URL(origin);
      if (!['http:', 'https:'].includes(source.protocol) || source.host !== req.get('host'))
        return res.status(403).json({ error: 'Origen no permitido.' });
    } catch {
      return res.status(403).json({ error: 'Origen no permitido.' });
    }
    if (!req.session.csrfToken || req.get('x-csrf-token') !== req.session.csrfToken)
      return res.status(403).json({ error: 'La sesión expiró. Actualiza la página e inténtalo de nuevo.' });
  }
  next();
});
const imageUploadLimitValue = process.env.IMAGE_UPLOAD_MAX_MB ?? '50';
const imageUploadLimitMb = Number(imageUploadLimitValue);
if (!/^[1-9]\d*$/.test(imageUploadLimitValue) ||
    !Number.isSafeInteger(imageUploadLimitMb * 1024 * 1024))
  throw new Error('IMAGE_UPLOAD_MAX_MB must be a positive integer in megabytes.');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: imageUploadLimitMb * 1024 * 1024, files: 1 },
});
function uploadDiagnostics(req, res, next) {
  let reason = '';
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body.error === 'string') reason = body.error;
    return originalJson(body);
  };
  res.on('finish', () => {
    if (res.statusCode < 400) return;
    console.error(
      '[Teralth Wiki] Image or file request failed',
      JSON.stringify({
        method: req.method,
        path: req.path,
        status: res.statusCode,
        reason: reason || 'The request failed before returning a JSON error detail.',
        fileBytes: /^\d+$/.test(req.get('content-length') || '') ? Number(req.get('content-length')) : null,
      }),
    );
  });
  next();
}
function uploadImageMiddleware(req, res, next) {
  upload.single('image')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE')
        return res.status(413).json({ error: `El archivo no puede pesar más de ${imageUploadLimitMb} MB.` });
      if (error.code === 'LIMIT_FILE_COUNT')
        return res.status(400).json({ error: 'Sube un archivo por vez.' });
      if (error.code === 'LIMIT_UNEXPECTED_FILE')
        return res
          .status(400)
          .json({ error: 'El campo de archivo no es válido. Selecciona la imagen otra vez.' });
      return res
        .status(400)
        .json({ error: 'No se pudo procesar el archivo. Comprueba que sea una imagen válida.' });
    }
    return next(error);
  });
}

const query = async (sql, params = []) => {
  const run = () => pool.execute(sql, params);
  let result;
  try {
    result = await run();
  } catch (error) {
    if (
      !['ECONNRESET', 'EPIPE', 'PROTOCOL_CONNECTION_LOST'].includes(error.code) ||
      !/^\s*SELECT\b/i.test(sql)
    )
      throw error;
    result = await run();
  }
  return result[0];
};
const schemaIndexStatements = [
  "ALTER TABLE pages ADD COLUMN page_type ENUM('content','redirect') NOT NULL DEFAULT 'content'",
  'ALTER TABLE pages ADD COLUMN redirect_url VARCHAR(2048) NULL',
  'ALTER TABLE spaces ADD COLUMN home_page_slug VARCHAR(150) NULL',
  'ALTER TABLE spaces ADD COLUMN logo VARCHAR(500) NULL',
  'ALTER TABLE spaces ADD COLUMN titles JSON NULL',
  'ALTER TABLE users ADD INDEX idx_users_temporary_expiration (must_change_password,temporary_password_expires_at)',
  "ALTER TABLE users MODIFY role VARCHAR(64) NOT NULL DEFAULT 'user'",
  'ALTER TABLE users ADD COLUMN is_primary_admin BOOLEAN NOT NULL DEFAULT FALSE',
  'ALTER TABLE users ADD COLUMN two_factor_secret TEXT NULL',
  'ALTER TABLE users ADD COLUMN two_factor_recovery_codes JSON NULL',
  'ALTER TABLE users ADD COLUMN two_factor_last_step BIGINT NULL',
  'ALTER TABLE reactions ADD COLUMN user_id BIGINT UNSIGNED NULL',
  'ALTER TABLE reactions ADD INDEX idx_reactions_page_user (page_id,user_id)',
  'ALTER TABLE reactions ADD INDEX idx_reactions_space_page_mood (space_slug,page_id,mood,user_id,ip_hash)',
  'ALTER TABLE categories ADD INDEX idx_categories_space_order (space_slug,sort_order,id)',
  'ALTER TABLE pages ADD INDEX idx_pages_space_navigation (space_slug,category_id,sort_order,slug)',
  'ALTER TABLE reactions ADD INDEX idx_reactions_page_mood (page_id,mood)',
  'ALTER TABLE account_tokens ADD INDEX idx_token_expiration (purpose,expires_at,used_at)',
];
async function ensureReactionUserForeignKey() {
  if (activeDatabaseType === 'sqlite') return;
  const existing = await query(
    "SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='reactions' AND COLUMN_NAME='user_id' AND REFERENCED_TABLE_NAME='users' AND REFERENCED_COLUMN_NAME='id' LIMIT 1",
  );
  if (existing.length) return;
  for (let attempt = 0; attempt < 5; attempt++) {
    const constraint = 'fk_rx_uid_' + crypto.randomBytes(8).toString('hex');
    try {
      await pool.query(
        'ALTER TABLE reactions ADD CONSTRAINT `' +
          constraint +
          '` FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL',
      );
      return;
    } catch (error) {
      if (
        error.code === 'ER_FK_DUP_NAME' ||
        (error.code === 'ER_CANT_CREATE_TABLE' &&
          /errno:\s*121/i.test(String(error.sqlMessage || error.message)))
      )
        continue;
      error.teralthSchemaStatement =
        'ALTER TABLE reactions ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL';
      throw error;
    }
  }
  throw Object.assign(new Error('Could not choose a unique name for the reactions foreign key.'), {
    code: 'ER_FK_DUP_NAME',
    teralthSchemaStatement:
      'ALTER TABLE reactions ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL',
  });
}
async function applySchema(existingTables = new Set()) {
  const existingSite = ['users', 'pages', 'settings'].some(table => existingTables.has(table));
  if (activeDatabaseType === 'sqlite') {
    const columns = await query('SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS');
    const present = new Map();
    for (const column of columns) {
      const names = present.get(column.TABLE_NAME) || new Set();
      names.add(column.COLUMN_NAME);
      present.set(column.TABLE_NAME, names);
    }
    const additions = {
      users: {
        is_primary_admin: 'INTEGER NOT NULL DEFAULT 0',
        two_factor_secret: 'TEXT NULL',
        two_factor_recovery_codes: 'TEXT NULL',
        two_factor_last_step: 'INTEGER NULL',
      },
      pages: { page_type: "TEXT NOT NULL DEFAULT 'content'", redirect_url: 'TEXT NULL' },
      spaces: { home_page_slug: 'TEXT NULL', logo: 'TEXT NULL', titles: 'TEXT NULL' },
      reactions: { user_id: 'INTEGER NULL' },
    };
    for (const [table, definitions] of Object.entries(additions)) {
      if (!present.has(table)) continue;
      for (const [column, definition] of Object.entries(definitions))
        if (!present.get(table).has(column))
          await pool.query(`ALTER TABLE ${pool.escapeId(table)} ADD COLUMN ${pool.escapeId(column)} ${definition}`);
    }
  }
  const schemaFile = activeDatabaseType === 'sqlite' ? 'schema.sqlite.sql' : 'schema.sql';
  const schema = fs.readFileSync(path.join(__dirname, 'databases', 'schemas', schemaFile), 'utf8');
  for (const statement of schema
    .split(';')
    .map((value) => value.trim())
    .filter(Boolean)) {
    if (existingSite) {
      const table = statement.match(/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)\b/i);
      // Existing sites receive only missing-table repair here. Signed migrations
      // and the dedicated column repair helpers handle incremental changes.
      if (!table || existingTables.has(table[1])) continue;
    }
    try {
      await pool.query(statement);
    } catch (error) {
      error.teralthSchemaStatement = statement;
      throw error;
    }
  }
  await ensureBackgroundJobHistory(pool, activeDatabaseType);
  await require('./scripts/dashboard-schema').ensureDashboardSchema(pool);
  await require('./scripts/profile-schema').ensureProfileSchema(pool);
  await require('./scripts/public-profiles').ensurePublicProfileSchema(pool);
  await require('./scripts/auth/passkeys').ensurePasskeySchema(pool);
  await ensurePublicationSchema(pool);
  for (const statement of activeDatabaseType === 'mysql' ? schemaIndexStatements : []) {
    try {
      await pool.query(statement);
    } catch (error) {
      if (!['ER_DUP_KEYNAME', 'ER_DUP_FIELDNAME', 'ER_FK_DUP_NAME'].includes(error.code)) {
        error.teralthSchemaStatement = statement;
        throw error;
      }
    }
  }
  await ensureReactionUserForeignKey();
  try {
    await store.createDatabaseTable();
  } catch (error) {
    error.teralthSchemaStatement = 'CREATE TABLE sessions (express-mysql-session schema)';
    throw error;
  }
}
async function repairMissingTables(force = false) {
  if (!force && Date.now() - lastSchemaCheck < 1000) return [];
  if (schemaRepairPromise) return schemaRepairPromise;
  schemaRepairPromise = (async () => {
    const tableNames = [...new Set(expectedTables)],
      placeholders = tableNames.map(() => '?').join(','),
      metadata = await query(
        `SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${placeholders})`,
        tableNames,
      ),
      existing = new Set(metadata.map((row) => row.TABLE_NAME)),
      columnsByTable = new Map();
    for (const row of metadata) {
      const columns = columnsByTable.get(row.TABLE_NAME) || new Set();
      columns.add(row.COLUMN_NAME);
      columnsByTable.set(row.TABLE_NAME, columns);
    }
    const missing = expectedTables.filter((name) => !existing.has(name)),
      missingUserColumns = ['is_primary_admin', 'two_factor_secret', 'two_factor_recovery_codes', 'two_factor_last_step'].filter((name) => !columnsByTable.get('users')?.has(name)),
      missingReactionColumns = ['user_id'].filter((name) => !columnsByTable.get('reactions')?.has(name)),
      missingPageColumns = ['page_type', 'redirect_url', 'publication_status', 'is_wip', 'tags'].filter(
        (name) => !columnsByTable.get('pages')?.has(name),
      ),
      missingRevisionColumns = ['publication_status', 'is_wip', 'tags'].filter(name => !columnsByTable.get('page_revisions')?.has(name)),
      missingSpaceColumns = ['home_page_slug', 'logo', 'titles'].filter(
        (name) => !columnsByTable.get('spaces')?.has(name),
      );
    if (
      force ||
      missing.length ||
      missingPageColumns.length ||
      missingRevisionColumns.length ||
      missingSpaceColumns.length ||
      missingUserColumns.length ||
      missingReactionColumns.length
    ) {
      await applySchema(existing);
      if (!existing.has('users') && !existing.has('pages') && !existing.has('settings'))
        await require('./scripts/schema-history').recordInitialSchemaMigrations(pool, __dirname);
      if (missing.length) console.warn(`Restored missing database tables: ${missing.join(', ')}`);
      if (missingPageColumns.length)
        console.warn(`Restored missing page columns: ${missingPageColumns.join(', ')}`);
      if (missingSpaceColumns.length)
        console.warn(`Restored missing space columns: ${missingSpaceColumns.join(', ')}`);
      if (missingUserColumns.length)
        console.warn(`Restored missing user columns: ${missingUserColumns.join(', ')}`);
      if (missingReactionColumns.length)
        console.warn(`Restored missing reaction columns: ${missingReactionColumns.join(', ')}`);
    }
    lastSchemaCheck = Date.now();
    return missing;
  })();
  try {
    return await schemaRepairPromise;
  } finally {
    schemaRepairPromise = null;
  }
}
const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const slugify = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
const spaceSlugify = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const smtpEncryptionKey = () =>
  crypto
    .createHash('sha256')
    .update('teralth-smtp:' + process.env.SESSION_SECRET)
    .digest();
const captchaVariants = {
  hcaptcha: new Set(['checkbox', 'invisible']),
  recaptcha: new Set(['v2_checkbox', 'v2_invisible', 'v3']),
  turnstile: new Set(['managed']),
};
const captchaEncryptionKey = () =>
  crypto
    .createHash('sha256')
    .update('teralth-captcha:' + process.env.SESSION_SECRET)
    .digest();
function encryptCaptchaSecret(value) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv('aes-256-gcm', captchaEncryptionKey(), iv),
    ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}
function decryptCaptchaSecret(value) {
  if (!value) return '';
  const [version, iv, tag, ciphertext] = String(value).split(':');
  if (version !== 'v1') throw new Error('CAPTCHA_SECRET_FORMAT_INVALID');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    captchaEncryptionKey(),
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString(
    'utf8',
  );
}
async function loadCaptchaConfig() {
  const [row] = await query(
    "SELECT setting_value FROM settings WHERE setting_key='captcha_settings' LIMIT 1",
  );
  const stored = row ? json(row.setting_value) : {};
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
}
function publicCaptchaConfig(config) {
  return {
    enabled: config.enabled === true,
    provider: config.enabled ? config.provider : '',
    variant: config.enabled ? config.variant : '',
    siteKey: config.enabled ? String(config.siteKey || '') : '',
    minScore: Number(config.minScore) || 0.5,
  };
}
function captchaServiceError(code, reason) {
  const error = new Error(`CAPTCHA verification unavailable: ${reason}`);
  error.code = code;
  return error;
}
async function verifyCaptcha(req, action) {
  let provider = 'unknown',
    timeout;
  try {
    const config = await loadCaptchaConfig();
    if (config.enabled !== true) return true;
    provider = config.provider;
    const variant = config.variant;
    if (!captchaVariants[provider]?.has(variant) || !config.siteKey || !config.secretCiphertext)
      throw captchaServiceError('CAPTCHA_CONFIGURATION_ERROR', 'invalid provider configuration');
    const responseToken = String(req.body?.captchaToken || '');
    if (!responseToken) return false;
    if (responseToken.length > 4096) {
      console.warn('[Teralth Wiki] CAPTCHA rejected: token exceeds the size limit');
      return false;
    }
    let secret;
    try {
      secret = decryptCaptchaSecret(config.secretCiphertext);
    } catch {
      throw captchaServiceError('CAPTCHA_CONFIGURATION_ERROR', 'unable to decrypt configured secret');
    }
    let endpoint;
    const fields = new URLSearchParams({ secret, response: responseToken });
    if (provider === 'hcaptcha') {
      endpoint = 'https://api.hcaptcha.com/siteverify';
      fields.set('sitekey', String(config.siteKey));
    } else if (provider === 'recaptcha') endpoint = 'https://www.google.com/recaptcha/api/siteverify';
    else endpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 8000);
    const result = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: fields,
      signal: controller.signal,
      redirect: 'error',
    });
    if (!result.ok) throw captchaServiceError('CAPTCHA_PROVIDER_ERROR', `provider returned HTTP ${result.status}`);
    const text = await result.text();
    if (Buffer.byteLength(text) > 65536)
      throw captchaServiceError('CAPTCHA_PROVIDER_ERROR', 'provider response too large');
    const data = JSON.parse(text);
    if (typeof data.success !== 'boolean')
      throw captchaServiceError('CAPTCHA_PROVIDER_ERROR', 'invalid provider response');
    if (data.success !== true) {
      const knownCodes = new Set([
        'missing-input-secret', 'invalid-input-secret', 'missing-input-response',
        'invalid-input-response', 'bad-request', 'timeout-or-duplicate',
        'expired-input-response', 'already-seen-response',
        'invalid-input-sitekey', 'sitekey-secret-mismatch', 'internal-error',
      ]);
      const codes = Array.isArray(data['error-codes'])
        ? data['error-codes'].filter((code) => knownCodes.has(code))
        : [];
      if (codes.some((code) => ['missing-input-secret', 'invalid-input-secret', 'invalid-input-sitekey',
        'sitekey-secret-mismatch', 'bad-request', 'internal-error'].includes(code)))
        throw captchaServiceError('CAPTCHA_CONFIGURATION_ERROR', `${provider}: ${codes.join(', ')}`);
      console.warn('[Teralth Wiki] CAPTCHA rejected', JSON.stringify({
        provider, reason: codes.length ? codes.join(', ') : 'provider rejected response',
      }));
      return false;
    }
    // hCaptcha documents hostname as browser-derived, informational and sometimes unavailable.
    if (provider !== 'hcaptcha') {
      const expectedHost = (
          process.env.BASE_URL ? new URL(process.env.BASE_URL).hostname : req.hostname
        ).toLowerCase(),
        verifiedHost = String(data.hostname || '').toLowerCase();
      if (!verifiedHost || verifiedHost !== expectedHost) {
        const safeHost = (host) => /^[a-z0-9.:[\]-]{1,253}$/.test(host) ? host : '[invalid]';
        console.warn('[Teralth Wiki] CAPTCHA rejected: hostname mismatch', JSON.stringify({
          expected: safeHost(expectedHost),
          verified: safeHost(verifiedHost),
          source: process.env.BASE_URL ? 'BASE_URL' : 'request hostname',
        }));
        return false;
      }
    }
    if (
      provider === 'recaptcha' &&
      variant === 'v3' &&
      (data.action !== action ||
        !Number.isFinite(Number(data.score)) ||
        Number(data.score) < (Number(config.minScore) || 0.5))
    )
      return false;
    if (provider === 'turnstile' && data.action && data.action !== action) return false;
    return true;
  } catch (error) {
    if (error.code === 'CAPTCHA_CONFIGURATION_ERROR' || error.code === 'CAPTCHA_PROVIDER_ERROR') throw error;
    throw captchaServiceError('CAPTCHA_PROVIDER_ERROR', error.name === 'AbortError' ? 'provider timeout' : 'provider or configuration unavailable');
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
function encryptSmtpPassword(value) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv('aes-256-gcm', smtpEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}
function decryptSmtpPassword(value) {
  if (!value) return '';
  const [version, iv, tag, ciphertext] = String(value).split(':');
  if (version !== 'v1') throw new Error('The saved SMTP password cannot be decrypted.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', smtpEncryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString(
    'utf8',
  );
}
const smtpSignature = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const generateTemporaryPassword = () => {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*'];
  return Array.from({ length: 3 }, () =>
    sets.map((chars) => chars[crypto.randomInt(chars.length)]).join(''),
  ).join('');
};
const clean = (value) => editorContent.cleanContent(value);
const editorCapabilities = async req => {
  const [user] = await query('SELECT role,is_primary_admin FROM users WHERE id=?', [req.session.user.id]);
  return editorContent.capabilities(user && { ...user, role: user.is_primary_admin ? 'administrator' : user.role });
};
const safePageContent = (value) => {
  const content = json(value);
  if (!content || typeof content !== 'object' || Array.isArray(content)) return {};
  return Object.fromEntries(
    Object.entries(content)
      .filter(([, html]) => typeof html === 'string')
      .map(([language, html]) => [language, clean(html)]),
  );
};
const redactDiagnostic = (error, secrets = []) => {
  let message = String(error?.message || error || 'Request failed')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 800);
  for (const secret of secrets
    .filter(Boolean)
    .map(String)
    .sort((a, b) => b.length - a.length))
    message = message.split(secret).join('[redacted]');
  return message;
};
const userView = (u) =>
  u && {
    id: u.id,
    email: u.email,
    username: u.username,
    role: u.role,
    isPrimaryAdmin: !!u.is_primary_admin,
    mustChangePassword: !!u.must_change_password,
    twoFactorEnabled: !!u.two_factor_secret,
  };
const rolePermissionsDefault = [
  'captcha.configure',
  'admin.view',
  'connections.manage',
  'pages.create_edit',
  'pages.delete',
  'categories.create_edit',
  'categories.delete',
  'settings.identity',
  'settings.support',
  'settings.seo',
  'settings.sidebar_label',
  'languages.create',
  'languages.edit',
  'languages.delete',
  'spaces.create',
  'spaces.edit',
  'spaces.delete',
  'users.registration',
  'users.edit',
  'users.delete',
  'users.role',
  'users.reset_password',
  'reverse_proxy.configure',
  'smtp.configure',
  'roles.manage',
  'backups.import',
  'backups.export',
  'backups.schedule',
  'updates.install',
  'logs.view',
  'themes.manage',
  'header_links.create_edit',
  'header_links.delete',
];
const rolePermissionsEmpty = [];
async function permissionsFor(user) {
  if (!user) return [];
  if (user.is_primary_admin || user.role === 'administrator') return [...rolePermissionsDefault];
  const [row] = await query('SELECT permissions FROM roles WHERE role_key=?', [user.role]);
  return row ? json(row.permissions) : [];
}
async function canUser(userId, permission) {
  const [row] = await query(
    'SELECT u.role,u.is_primary_admin,r.permissions FROM users u LEFT JOIN roles r ON r.role_key=u.role WHERE u.id=?',
    [userId],
  );
  const required = Array.isArray(permission) ? permission : [permission],
    granted = row?.permissions ? json(row.permissions) : [];
  return !!row && required.some(key => row.is_primary_admin || row.role === 'administrator' || granted.includes(key));
}
const requirePermission = (permission) => (req, res, next) => {
  canUser(req.session.user?.id, permission)
    .then((allowed) =>
      allowed ? next() : res.status(403).json({ error: 'No tienes permiso para esta acción.' }),
    )
    .catch(next);
};
const primaryAdminOnly = requirePrimaryAdmin(async (userId) => {
  const [user] = await query('SELECT is_primary_admin FROM users WHERE id=?', [userId]);
  return user;
});
const requireAnyPermission = (permissions) => (req, res, next) =>
  canUser(req.session.user?.id, permissions)
    .then((allowed) =>
      allowed ? next() : res.status(403).json({ error: 'No tienes permiso para esta acción.' }),
    )
    .catch(next);
async function publicUserView(user) {
  if (!user) return null;
  const [roles, profiles] = await Promise.all([
    query('SELECT name,color,permissions FROM roles WHERE role_key=?', [user.role]),
    query('SELECT preferred_language,avatar FROM user_profiles WHERE user_id=?', [user.id]),
  ]);
  const role = roles[0], profile = profiles[0];
  const permissions =
    user.is_primary_admin || user.role === 'administrator'
      ? [...rolePermissionsDefault]
      : Array.isArray(role?.permissions)
        ? role.permissions
        : json(role?.permissions) || [];
  return {
    ...userView(user),
    preferredLanguage: profile?.preferred_language || null,
    avatar: profile?.avatar || '',
    roleName: role?.name || user.role,
    roleColor: role?.color || '#64748b',
    permissions,
  };
}

async function getRoleCatalog() {
  const roles = await query(
    'SELECT role_key AS roleKey,name,color,permissions,is_system AS isSystem FROM roles ORDER BY is_system DESC,name',
  );
  return roles.map((role) =>
    role.roleKey === 'administrator'
      ? { ...role, permissions: [...rolePermissionsDefault], isSystem: true }
      : role,
  );
}
const languageKeys = async () => {
  const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='languages'");
  return row ? json(row.setting_value) : ['en', 'es'];
};
const defaultLanguageCatalog = [
  { code: 'en', name: 'English', enabled: true },
  { code: 'es', name: 'Español', enabled: true },
  { code: 'de', name: 'Deutsch', enabled: false },
  { code: 'fr', name: 'Français', enabled: false },
  { code: 'pt-BR', name: 'Português (Brasil)', enabled: false },
];
const validLanguageCode = (code) =>
  typeof code === 'string' &&
  code.length <= 64 &&
  /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})*$/.test(code);
const languageDirectory = path.resolve(__dirname, 'languages');
const languageFile = (code) => {
  if (!validLanguageCode(code)) throw new Error('Invalid language code.');
  const filename = path.basename(`language_${code}.json`);
  const destination = path.resolve(languageDirectory, filename);
  if (path.dirname(destination) !== languageDirectory) throw new Error('Invalid language path.');
  return destination;
};
async function writeLanguageFile(entry, previousCode = '') {
  const destination = languageFile(entry.code);
  let data = null;
  for (const sourceCode of [previousCode, entry.code, 'en']) {
    if (!sourceCode) continue;
    try {
      data = JSON.parse(
        (await fs.promises.readFile(languageFile(sourceCode), 'utf8')).replace(/^\uFEFF/, ''),
      );
      break;
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  data._meta = { code: entry.code, name: entry.name, enabled: entry.enabled };
  await fs.promises.mkdir(path.dirname(destination), { recursive: true });
  const temporary = destination + '.tmp-' + crypto.randomUUID();
  await fs.promises.writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o640 }); // codeql[js/http-to-file-access] The locale is validated and languageFile confines this destination to the fixed languages directory.
  await fs.promises.rename(temporary, destination);
  return destination;
}

async function invalidateUserSessions(userId, exceptSessionId = null) {
  const sqlite = activeDatabaseType === 'sqlite';
  const candidates = await query(sqlite
    ? 'SELECT sid AS session_id,data FROM sessions WHERE data LIKE ?'
    : 'SELECT session_id,data FROM sessions WHERE data LIKE ?', [
    `%\"id\":${Number(userId)}%`,
  ]);
  for (const row of candidates) {
    try {
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      if (row.session_id !== exceptSessionId &&
          (Number(data.user?.id) === Number(userId) || Number(data.pendingTwoFactor?.id) === Number(userId)))
        await query(sqlite ? 'DELETE FROM sessions WHERE sid=?' : 'DELETE FROM sessions WHERE session_id=?', [row.session_id]);
    } catch (error) {
      console.error('[Teralth Wiki] Could not invalidate a session:', error.code || error.name);
      throw error;
    }
  }
}
async function restoreExpiredTemporaryPassword(userId) {
  await query(
    'UPDATE users SET password_hash=COALESCE(previous_password_hash,password_hash),previous_password_hash=NULL,must_change_password=FALSE,temporary_password_expires_at=NULL WHERE id=? AND must_change_password=TRUE AND temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()',
    [userId],
  );
  await invalidateUserSessions(userId);
}
async function expireTemporaryPasswords() {
  const rows = await query(
    'SELECT id FROM users WHERE must_change_password=TRUE AND temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()',
  );
  for (const row of rows) {
    const [result] = await pool.execute(
      'UPDATE users SET password_hash=COALESCE(previous_password_hash,password_hash),previous_password_hash=NULL,must_change_password=FALSE,temporary_password_expires_at=NULL WHERE id=? AND must_change_password=TRUE AND temporary_password_expires_at<=UTC_TIMESTAMP()',
      [row.id],
    );
    if (result.affectedRows) await invalidateUserSessions(row.id);
  }
}
const baseUrl = (req, space = '') =>
  `${process.env.BASE_URL || `${req.protocol}://${req.get('host')}`}${space ? `/${encodeURIComponent(space)}` : ''}`;
const activeSpace = (req) => {
  const requested = req.get('x-wiki-space');
  if (requested && /^[A-Za-z0-9-]{1,100}$/.test(requested)) return requested;
  const first = req.path.split('/').filter(Boolean)[0];
  return ['api', 'login', 'register', 'reset', 'verify', 'admin'].includes(first)
    ? 'main'
    : spaceSlugify(first || 'main') || 'main';
};
class MySqlRateLimitStore {
  constructor(prefix) {
    this.prefix = prefix;
    this.windowMs = 60_000;
  }
  init(options) {
    this.windowMs = Number(options.windowMs) || this.windowMs;
  }
  bucket(key) {
    return crypto.createHash('sha256').update(`${this.prefix}:${key}`).digest('hex');
  }
  async increment(key) {
    const connection = await pool.getConnection(),
      now = Date.now(),
      resetAt = now + this.windowMs,
      bucket = this.bucket(key);
    try {
      await connection.execute(
        'INSERT INTO rate_limit_buckets (bucket_key,total_hits,reset_at) VALUES (?,LAST_INSERT_ID(1),?) ON DUPLICATE KEY UPDATE total_hits=IF(reset_at<=?,LAST_INSERT_ID(1),LAST_INSERT_ID(total_hits+1)),reset_at=IF(reset_at<=?,VALUES(reset_at),reset_at)',
        [bucket, resetAt, now, now],
      );
      const [rows] = await connection.query(
        'SELECT LAST_INSERT_ID() AS totalHits,reset_at FROM rate_limit_buckets WHERE bucket_key=?',
        [bucket],
      );
      return {
        totalHits: Number(rows[0]?.totalHits || 1),
        resetTime: new Date(Number(rows[0]?.reset_at || resetAt)),
      };
    } finally {
      connection.release();
    }
  }
  async decrement(key) {
    await pool.execute(
      'UPDATE rate_limit_buckets SET total_hits=GREATEST(total_hits-1,0) WHERE bucket_key=?',
      [this.bucket(key)],
    );
  }
  async resetKey(key) {
    await pool.execute('DELETE FROM rate_limit_buckets WHERE bucket_key=?', [this.bucket(key)]);
  }
}
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: new MySqlRateLimitStore('auth'),
});
function loginAccountLimitKey(req) {
  const identifier = String(req.body?.email || '')
    .trim()
    .normalize('NFKC')
    .toLowerCase()
    .slice(0, 254);
  return crypto.createHash('sha256').update(identifier).digest('hex');
}
const loginAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: loginAccountLimitKey,
  store: new MySqlRateLimitStore('auth-account'),
});
const twoFactorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.session.pendingTwoFactor?.id || req.session.user.id}`,
  store: new MySqlRateLimitStore('two-factor'),
  handler: (req, res) => res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.' }),
});
const reactionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: new MySqlRateLimitStore('reactions'),
});
const adminRecoveryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: new MySqlRateLimitStore('admin-recovery'),
});
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: new MySqlRateLimitStore('uploads'),
});
const backupImportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 2,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: new MySqlRateLimitStore('backup-import'),
});
const updateLimiter = rateLimit({
  windowMs: 30 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.session.user.id}`,
  store: new MySqlRateLimitStore('site-update'),
  handler: (req, res) =>
    res.status(429).json({ error: 'Se alcanzó el límite de actualizaciones. Inténtalo más tarde.' }),
});
const backupExportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: new MySqlRateLimitStore('backup-export'),
});
const backupCreateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.session.user.id}`,
  store: new MySqlRateLimitStore('backup-create'),
  handler: (req, res) =>
    res.status(429).json({ error: 'Se alcanzó el límite de creación de backups. Inténtalo más tarde.' }),
});
const mail = async (to, subject, content) => {
  if (!mailer) throw new Error('SMTP no está configurado.');
  await mailer.sendMail({ from: smtpConfig.from, to, subject, ...content });
};
const jobEncryptionKey = () =>
  crypto
    .createHash('sha256')
    .update('teralth-jobs:' + process.env.SESSION_SECRET)
    .digest();
function encryptJobPayload(payload) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv('aes-256-gcm', jobEncryptionKey(), iv),
    encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}
function decryptJobPayload(value) {
  const [version, iv, tag, data] = String(value || '').split(':');
  if (version !== 'v1') throw new Error('JOB_PAYLOAD_INVALID');
  const decipher = crypto.createDecipheriv('aes-256-gcm', jobEncryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(
    Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8'),
  );
}
function describeJob(type, dedupeKey = null) {
  if (type === 'mail') return { category: 'SMTP', action: 'Send email' };
  if (type === 'backup')
    return {
      category: 'Backups',
      action: String(dedupeKey || '').startsWith('scheduled-backup:')
        ? 'Create scheduled backup'
        : String(dedupeKey || '').startsWith('manual-backup:')
          ? 'Create manual backup'
          : 'Create backup',
    };
  return { category: 'System', action: 'Execute system task' };
}
function safeJobErrorCode(error) {
  const code = String(error?.code || 'JOB_FAILED');
  return /^[A-Z][A-Z0-9_]{1,99}$/.test(code) ? code : 'JOB_FAILED';
}
async function updateJobHistory(id, status, errorCode = null) {
  await pool.execute(
    'UPDATE background_job_history SET status=?,error_code=?,updated_at=UTC_TIMESTAMP() WHERE id=?',
    [status, status === 'error' ? safeJobErrorCode({ code: errorCode }) : null, id],
  );
}
async function enqueueJob(type, payload = null, dedupeKey = null, executor = pool) {
  const encrypted = payload === null ? null : encryptJobPayload(payload);
  const [result] = await executor.execute(
    'INSERT IGNORE INTO background_jobs (job_type,dedupe_key,payload) VALUES (?,?,?)',
    [type, dedupeKey, encrypted],
  );
  if (Number(result.affectedRows) > 0) {
    const { category, action } = describeJob(type, dedupeKey);
    await executor.execute(
      "INSERT INTO background_job_history (id,status,category,action) VALUES (?,'queued',?,?)",
      [result.insertId, category, action],
    );
  }
  return Number(result.affectedRows) > 0;
}
async function enqueueMail(to, subject, body, executor = pool) {
  if (!mailer) throw new Error('SMTP no está configurado.');
  const content = typeof body === 'string' ? { text: body } : body;
  if (
    !content ||
    typeof content.text !== 'string' ||
    (content.html !== undefined && typeof content.html !== 'string')
  )
    throw new Error('MAIL_BODY_INVALID');
  const payload = { to: String(to), subject: String(subject), text: content.text };
  if (content.html !== undefined) payload.html = content.html;
  return enqueueJob('mail', payload, null, executor);
}
function htmlToPlainText(html) {
  const document = require('htmlparser2').parseDocument(String(html), { decodeEntities: true });
  const blocks = new Set(['address','article','blockquote','div','dl','dt','dd','fieldset','figcaption','figure','footer','form','h1','h2','h3','h4','h5','h6','header','hr','li','main','nav','ol','p','pre','section','table','tr','ul']);
  const render = node => {
    if (node.type === 'text') return node.data;
    if (['script','style','head'].includes(node.name)) return '';
    if (node.name === 'br') return '\n';
    const content = (node.children || []).map(render).join('');
    if (node.name === 'a' && node.attribs?.href) return content + ' (' + node.attribs.href + ')';
    return content + (blocks.has(node.name) ? '\n' : '');
  };
  return render(document).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .split('\n').map(line => line.trim()).join('\n').trim();
}

const emailTemplate = (name, values) => {
  if (!/^[a-z0-9_-]+\.html$/i.test(name)) throw new Error('EMAIL_TEMPLATE_INVALID');
  const template = fs.readFileSync(path.join(__dirname, 'emails', name), 'utf8');
  const containsHtml = /<\/?[a-z][^>]*>/i.test(template);
  const rendered = template.replace(/\{\{([a-z_]+)\}\}/g, (placeholder, key) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) return placeholder;
    const value = String(values[key]);
    return containsHtml
      ? value.replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      })[character])
      : value;
  });
  return containsHtml
    ? { html: rendered, text: htmlToPlainText(rendered) }
    : { text: rendered };
};
async function notifySecurityChange(user, template, subject, req, extraValues = {}) {
  if (!mailer) {
    console.warn('[Teralth Wiki] Security notification not queued: SMTP is not configured.');
    return false;
  }
  try {
    const now = new Date();
    const date = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: backupTimeZone }).format(now);
    const hour = new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(now);
    await enqueueMail(user.email, subject, emailTemplate(template, {
      ...extraValues, username: user.username, email: user.email, date, hour, ...(req ? loginDetails(req) : {}),
    }));
    return true;
  } catch (error) {
    console.error('[Teralth Wiki] Security notification could not be queued:', error.code || error.name || 'Error');
    return false;
  }
}
async function notifyPasswordReset(userId) {
  try {
    const [user] = await query('SELECT email,username FROM users WHERE id=?', [userId]);
    if (!user) throw new Error('USER_NOT_FOUND');
    return await notifySecurityChange(user, 'password_changed.html', 'Password updated');
  } catch (error) {
    console.error('[Teralth Wiki] Password change notification could not be queued:', error.code || error.name || 'Error');
    return false;
  }
}
const auth = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
  next();
};

app.use('/api', async (req, res, next) => {
  if (!req.session.user) return next();
  try {
    const [current] = await query('SELECT password_hash,two_factor_secret FROM users WHERE id=?', [req.session.user.id]);
    const passkeyValid = !req.session.passkeyId || (await query('SELECT id FROM user_passkeys WHERE id=? AND user_id=?', [req.session.passkeyId, req.session.user.id])).length === 1;
    if (current && passkeyValid && req.session.credentialBinding &&
        credentialBinding(req.session.user.id, current.password_hash) === req.session.credentialBinding &&
        twoFactorSessionBinding(req.session.user.id, current.two_factor_secret) === (req.session.twoFactorBinding || null))
      return next();
    req.session.regenerate((error) => {
      if (error) return next(error);
      if (['/api/auth/me', '/api/config'].includes(req.originalUrl.split('?')[0])) return next();
      res.status(401).json({ error: 'La sesión expiró. Actualiza la página e inténtalo de nuevo.' });
    });
  } catch (error) { next(error); }
});
const mustRotate = async (req, res, next) => {
  try {
    if (!req.session.user?.mustChangePassword) return next();
    const [u] = await query(
      'SELECT must_change_password,(temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()) AS temporaryExpired FROM users WHERE id=?',
      [req.session.user.id],
    );
    if (u?.must_change_password && u.temporaryExpired) {
      await restoreExpiredTemporaryPassword(req.session.user.id);
      return req.session.destroy(() =>
        res
          .clearCookie('teralth.sid', {
            httpOnly: true,
            sameSite: 'strict',
            secure: process.env.NODE_ENV === 'production',
          })
          .status(401)
          .json({ error: 'La contraseña temporal venció. Se restauró la anterior; inicia sesión de nuevo.' }),
      );
    }
    if (
      u?.must_change_password &&
      !['/api/auth/password', '/api/auth/me', '/api/config'].includes(req.originalUrl.split('?')[0])
    )
      return res.status(428).json({ error: 'Cambia tu contraseña para continuar.' });
    next();
  } catch (e) {
    next(e);
  }
};
app.use('/api', mustRotate);
app.use('/api', (req, res, next) => {
  if (!req.session.pendingVerification) return next();
  const allowed = ['/api/auth/me', '/api/config', '/api/auth/verify', '/api/auth/resend-verification', '/api/auth/logout'];
  if (allowed.includes(req.originalUrl.split('?')[0])) return next();
  res.status(403).json({ error: 'Primero debes verificar tu cuenta.' });
});
app.use('/api', (req, res, next) => {
  if (!req.session.pendingTwoFactor) return next();
  const allowed = ['/api/auth/me', '/api/config', '/api/auth/two-factor/verify', '/api/auth/logout'];
  if (allowed.includes(req.originalUrl.split('?')[0])) return next();
  res.status(403).json({ error: 'Primero debes verificar tu código 2FA.' });
});
app.use(
  '/api/admin',
  requireCurrentAdminSession(async (userId) => {
    const [user] = await query('SELECT must_change_password FROM users WHERE id=?', [userId]);
    return user;
  }),
);
app.use(createAdminAuditMiddleware(pool));

async function initialize() {
  require('./scripts/email-defaults').ensureEmailTemplates(__dirname);
  await require('./scripts/media/upload-storage').ensureUploads(__dirname);
  await require('./scripts/media/upload-storage').migrateLegacyUploads(__dirname, path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')));
  await store.onReady();
  await repairMissingTables(true);
  const [proxySetting] = await query("SELECT setting_value FROM settings WHERE setting_key='reverse_proxy'");
  if (proxySetting) applyReverseProxyTrust(validateReverseProxy(json(proxySetting.setting_value)));
  const [savedSmtp] = await query("SELECT setting_value FROM settings WHERE setting_key='smtp'");
  if (savedSmtp) {
    const stored = json(savedSmtp.setting_value);
    smtpConfig = {
      enabled: stored.enabled !== false,
      host: String(stored.host || ''),
      port: Number(stored.port || 587),
      secure: stored.secure === true,
      user: String(stored.user || ''),
      password: stored.passwordEncrypted ? decryptSmtpPassword(stored.passwordEncrypted) : '',
      from: String(stored.from || ''),
    };
    mailer = buildMailer(smtpConfig);
  }
  const [savedBackups] = await query(
    "SELECT setting_value FROM settings WHERE setting_key='backup_settings'",
  );
  if (savedBackups) {
    try {
      const preferences = json(savedBackups.setting_value);
      backupCronExpression = validateBackupCron(preferences.cron);
      backupTimeZone = validateTimeZone(preferences.timeZone || DEFAULT_TIME_ZONE);
      const retention = Number(preferences.retention);
      if (Number.isInteger(retention) && retention >= 0 && retention <= 30) backupRetentionCount = retention;
    } catch {
      console.error(
        '[Teralth Wiki] Invalid backup CRON configuration; using the default value.',
      );
    }
  }
  await loadSiteTimeZone(backupTimeZone);
  await query("INSERT IGNORE INTO spaces (slug,name,icon,sort_order) VALUES ('main',?,'fa-book-open',0)", [
    process.env.SITE_NAME || 'Teralth Wiki',
  ]);
  await query(
    "INSERT IGNORE INTO roles (role_key,name,color,permissions,is_system) VALUES ('administrator','Administrator','#5865f2',?,TRUE),('user','User','#64748b',JSON_ARRAY(),TRUE)",
    [JSON.stringify(rolePermissionsDefault)],
  );
  await query("UPDATE roles SET permissions=? WHERE role_key='administrator' AND is_system=TRUE", [
    JSON.stringify(rolePermissionsDefault),
  ]);
  await migrateSitePermissions(pool);
  // A custom role may legitimately have the slug "admin". Only migrate the
  // legacy system alias; promoting a custom role would bypass its permissions.
  await query("UPDATE users SET role='administrator' WHERE role='admin' AND NOT EXISTS (SELECT 1 FROM roles WHERE role_key='admin' AND is_system=FALSE)");
  await query("DELETE FROM roles WHERE role_key='admin' AND is_system=TRUE");
  const existing = await query('SELECT id FROM users WHERE username = ? LIMIT 1', [
    process.env.ADMIN_USERNAME || 'admin',
  ]);
  if (!existing.length) {
    const initialPassword = String(process.env.ADMIN_INITIAL_PASSWORD || '');
    if (
      initialPassword.length < 8 ||
      Buffer.byteLength(initialPassword, 'utf8') > 72 ||
      !/[A-Z]/.test(initialPassword) ||
      !/[a-z]/.test(initialPassword) ||
      !/[0-9]/.test(initialPassword) ||
      !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(initialPassword)
    )
      throw new Error(
        'ADMIN_INITIAL_PASSWORD must contain at least 8 characters, at most 72 UTF-8 bytes, and an uppercase letter, lowercase letter, number and symbol.',
      );
    const passwordHash = await bcrypt.hash(process.env.ADMIN_INITIAL_PASSWORD, 12);
    await query(
      "INSERT INTO users (email,username,password_hash,role,verified_at,must_change_password,is_primary_admin) VALUES (?,?,?,'administrator',NOW(),FALSE,TRUE)",
      [process.env.ADMIN_EMAIL || 'admin@example.com', process.env.ADMIN_USERNAME || 'admin', passwordHash],
    );
  }
  await query(
    "UPDATE users SET is_primary_admin=TRUE WHERE username=? AND role='administrator' AND verified_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM (SELECT id FROM users WHERE is_primary_admin=TRUE) AS primary_admin)",
    [process.env.ADMIN_USERNAME || 'admin'],
  );
  const pages = await query("SELECT id,slug FROM pages WHERE space_slug='main' ORDER BY CASE WHEN publication_status='published' THEN 0 ELSE 1 END,sort_order,id LIMIT 1");
  if (!pages.length)
    await query(
      "INSERT INTO pages (space_slug,slug,icon,titles,content) VALUES ('main','inicio','fa-house',?,?)",
      [
        JSON.stringify({ es: 'Inicio', en: 'Home' }),
        JSON.stringify({
          es: '<h1>Bienvenido a tu wiki</h1><p>Este espacio está listo para documentar tus proyectos. Selecciona una sección a la izquierda o inicia sesión para editar.</p><h2>Primeros pasos</h2><p>Desde el panel de administración podrás crear páginas, traducir el contenido y configurar los espacios de documentación.</p>',
          en: '<h1>Welcome to your wiki</h1><p>This space is ready for your project documentation. Choose a section on the left or sign in to edit.</p><h2>Getting started</h2><p>Use the administration panel to create pages, translate content, and configure documentation spaces.</p>',
        }),
      ],
    );
  await query("UPDATE spaces SET home_page_slug=? WHERE slug='main' AND home_page_slug IS NULL", [pages[0]?.slug || 'inicio']);
  await query(
    "INSERT IGNORE INTO settings (setting_key,setting_value) VALUES ('languages',JSON_ARRAY('en','es')),('site',JSON_OBJECT('name',?,'logo',?,'favicon',?)),('registration_enabled',FALSE)",
    [
      process.env.SITE_NAME || 'Teralth Wiki',
      /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|webp)$/.test(process.env.SITE_LOGO || '') ? process.env.SITE_LOGO : '',
      /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|webp)$/.test(process.env.SITE_FAVICON || '')
        ? process.env.SITE_FAVICON : '/assets/favicon.svg',
    ],
  );
  const [catalogRow] = await query("SELECT setting_value FROM settings WHERE setting_key='language_catalog'");
  if (!catalogRow) {
    const previousLanguages = new Set(await languageKeys());
    const known = new Set(defaultLanguageCatalog.map((item) => item.code.toLowerCase()));
    const catalog = [
      ...defaultLanguageCatalog.map((item) => ({
        ...item,
        enabled: item.code === 'en' || item.code === 'es' || previousLanguages.has(item.code),
      })),
      ...Array.from(previousLanguages)
        .filter((code) => !known.has(String(code).toLowerCase()))
        .map((code) => ({ code, name: code, enabled: true })),
    ];
    const active = catalog.filter((item) => item.enabled).map((item) => item.code);
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('language_catalog',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [JSON.stringify(catalog)],
    );
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('languages',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [JSON.stringify(active)],
    );
  }
  const [languageCatalogRow] = await query(
    "SELECT setting_value FROM settings WHERE setting_key='language_catalog'",
  );
  for (const entry of json(languageCatalogRow.setting_value)) await writeLanguageFile(entry);
}

const backupRoot = path.join(__dirname, 'backup');
let backupTimeZone = DEFAULT_TIME_ZONE,
  backupCronExpression = '0 2 * * *',
  backupRetentionCount = 5,
  backupScheduleTimer = null;
function zoneParts(date) {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: backupTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
}
function backupName(date) {
  const parts = zoneParts(date),
    zoneTag = backupTimeZone.replaceAll('/', '-').replace(/[^A-Za-z0-9_-]/g, '_');
  return `teralth-studio_${parts.year}-${parts.month}-${parts.day}_${parts.hour}-${parts.minute}-${parts.second}_${zoneTag}`;
}
function isInsideBackup(target) {
  const resolved = path.resolve(target),
    base = path.resolve(backupRoot) + path.sep;
  return resolved.startsWith(base);
}
async function pruneBackups() {
  if (backupRetentionCount === 0) return;
  await fs.promises.mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const backups = new Map();
  for (const entry of await fs.promises.readdir(backupRoot, { withFileTypes: true })) {
    const target = path.join(backupRoot, entry.name);
    if (!isInsideBackup(target)) continue;
    const stats = await fs.promises.lstat(target);
    if (stats.isSymbolicLink()) continue;
    if (/^\.(?:partial-|restore-|upload-)/.test(entry.name) && stats.mtimeMs < Date.now() - 86400000) {
      await fs.promises.rm(target, { recursive: true, force: true });
      continue;
    }
    const encryptedName = entry.isFile() && entry.name.endsWith('.enc')
      ? entry.name.slice(0, -4)
      : '';
    if (encryptedName && /^teralth-studio_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-Za-z0-9_-]{1,100}$/.test(encryptedName)) {
      backups.set(encryptedName, { target, mtime: stats.mtimeMs });
      continue;
    }
    if (!entry.isDirectory() ||
        !/^teralth-studio_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-Za-z0-9_-]{1,100}$/.test(entry.name))
      continue;

    const encryptedPath = `${target}.enc`;
    let encryptedStat;
    try { encryptedStat = await fs.promises.lstat(encryptedPath); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (encryptedStat) {
      if (encryptedStat.isSymbolicLink() || !encryptedStat.isFile())
        throw new Error('BACKUP_ARCHIVE_INVALID');
      await fs.promises.rm(target, { recursive: true, force: false });
      backups.set(entry.name, { target: encryptedPath, mtime: encryptedStat.mtimeMs });
      continue;
    }

    const stagingPath = path.join(backupRoot, `.partial-${crypto.randomUUID()}`);
    try {
      const archive = await createBackupZipStream(target, entry.name);
      await encryptBackupArchive(
        archive,
        stagingPath,
        process.env.BACKUP_ENCRYPTION_KEY || process.env.SESSION_SECRET,
      );
      await fs.promises.rename(stagingPath, encryptedPath);
      await fs.promises.rm(target, { recursive: true, force: false });
      const encrypted = await fs.promises.stat(encryptedPath);
      backups.set(entry.name, { target: encryptedPath, mtime: encrypted.mtimeMs });
    } catch (error) {
      await fs.promises.rm(stagingPath, { force: true }).catch(() => {});
      throw error;
    }
  }
  const entries = [...backups.values()].sort((a, b) => b.mtime - a.mtime);
  for (const old of entries.slice(backupRetentionCount))
    if (isInsideBackup(old.target)) await fs.promises.rm(old.target, { recursive: true, force: true });
}
async function createBackup(onProgress = () => {}) {
  if (backupRetentionCount === 0) throw new Error('Backups are disabled.');
  await repairMissingTables();
  await fs.promises.mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const now = new Date(),
    name = `${backupName(now)}_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`,
    finalPath = path.join(backupRoot, `${name}.enc`),
    stagingPath = path.join(backupRoot, `.partial-${crypto.randomUUID()}`);
  const connection = await pool.getConnection();
  try {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.beginTransaction();
    const [tables] = await connection.query(
      "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME",
    );
    const database = {
      database: process.env.DB_NAME,
      createdAt: now.toISOString(),
      timezone: backupTimeZone,
      tables: {},
    };
    const volatileTables = new Set(['sessions', 'account_tokens', 'rate_limit_buckets', 'background_jobs', 'background_job_history', 'txwiki_locks']);
    const persistentTables = tables.filter((row) => !volatileTables.has(row.TABLE_NAME));
    for (const [index, row] of persistentTables.entries()) {
      const tableName = row.TABLE_NAME;
      const [rows] = await connection.query('SELECT * FROM ??', [tableName]);
      database.tables[tableName] = rows;
      onProgress(Math.floor(((index + 1) / Math.max(persistentTables.length, 1)) * 45));
    }
    await connection.commit();
    const applicationItems = [
      'launcher.js',
      'server.js',
      'databases/schemas/schema.sql',
      'databases/schemas/schema.sqlite.sql',
      'package.json',
      'package-lock.json',
      '.env.example',
      'custom/templates/default',
      'custom/panel_templates/default',
      'installer',
      'scripts',
      'emails',
      'languages',
    ];
    const sources = [];
    // Keep the established backup layout readable by existing restore tools.
    sources.push({ source: themesRoot, archivePath: 'application/themes' });
    for (const [index, item] of applicationItems.entries()) {
      const source = path.join(__dirname, item);
      try {
        await fs.promises.access(source);
        sources.push({ source, archivePath: `application/${item}` });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      onProgress(45 + Math.floor(((index + 1) / applicationItems.length) * 40));
    }
    const uploads = path.join(__dirname, 'images');
    for (const section of ['avatars', 'banners', 'site-identity', 'wiki-posts', 'categories', 'docs-spaces'])
      sources.push({ source: path.join(__dirname, 'uploads', section), archivePath: 'application/images' });
    try {
      await fs.promises.access(uploads);
      sources.push({ source: uploads, archivePath: 'application/images' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    onProgress(90);
    const legacyUploads = path.resolve(__dirname, process.env.DATA_DIR || 'data', 'uploads');
    try {
      await fs.promises.access(legacyUploads);
      sources.push({ source: legacyUploads, archivePath: 'application/data/uploads' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    onProgress(95);
    const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || process.env.SESSION_SECRET;
    const encryptedDatabase = encryptBackupDatabase(JSON.stringify(database), encryptionKey);
    const archive = await createBackupZipStreamFromSources(name, sources, encryptedDatabase);
    await encryptBackupArchive(
      archive,
      stagingPath,
      encryptionKey,
    );
    await fs.promises.rename(stagingPath, finalPath);
    await pruneBackups();
    onProgress(100);
    return { name, path: finalPath };
  } catch (error) {
    await connection.rollback().catch(() => {});
    if (isInsideBackup(stagingPath))
      await fs.promises.rm(stagingPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}
let jobWorkerBusy = false,
  lastJobPruneAt = 0;
async function pumpBackgroundJobs() {
  if (jobWorkerBusy) return;
  jobWorkerBusy = true;
  let job = null,
    leaseTimer = null;
  const lockToken = crypto.randomUUID();
  try {
    let claimedJob;
    if (activeDatabaseType === 'sqlite') {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [pending] = await connection.query(
          "SELECT id FROM background_jobs WHERE available_at<=CURRENT_TIMESTAMP AND (status='queued' OR (status='processing' AND locked_until<=CURRENT_TIMESTAMP)) ORDER BY id LIMIT 1",
        );
        if (!pending.length) {
          await connection.commit();
          return;
        }
        const [claim] = await connection.execute(
          "UPDATE background_jobs SET status='processing',lock_token=?,locked_until=datetime('now','+90 seconds'),attempts=attempts+1 WHERE id=? AND (status='queued' OR (status='processing' AND locked_until<=CURRENT_TIMESTAMP))",
          [lockToken, pending[0].id],
        );
        if (claim.affectedRows) {
          const [rows] = await connection.query(
            "SELECT id,job_type,payload,attempts FROM background_jobs WHERE lock_token=? AND status='processing' LIMIT 1",
            [lockToken],
          );
          claimedJob = rows[0];
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
      } finally {
        connection.release();
      }
    } else {
      const [claim] = await pool.execute(
        "UPDATE background_jobs SET status='processing',lock_token=?,locked_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 SECOND),attempts=attempts+1 WHERE available_at<=UTC_TIMESTAMP() AND (status='queued' OR (status='processing' AND locked_until<=UTC_TIMESTAMP())) ORDER BY id LIMIT 1",
        [lockToken],
      );
      if (!claim.affectedRows) return;
      const rows = await query(
        "SELECT id,job_type,payload,attempts FROM background_jobs WHERE lock_token=? AND status='processing' LIMIT 1",
        [lockToken],
      );
      claimedJob = rows[0];
    }
    job = claimedJob;
    if (!job) throw new Error('CLAIMED_JOB_NOT_FOUND');
    await updateJobHistory(job.id, 'running').catch((error) =>
      console.error('Could not record job start:', error.code || error.name || 'Error'),
    );
    leaseTimer = setInterval(
      () =>
        pool
          .execute(
            "UPDATE background_jobs SET locked_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 SECOND) WHERE id=? AND lock_token=? AND status='processing'",
            [job.id, lockToken],
          )
          .catch((error) =>
            console.error('Could not renew the job lease:', error.code || error.name || 'Error'),
          ),
      30_000,
    );
    leaseTimer.unref();
    if (job.job_type === 'mail') {
      const message = decryptJobPayload(job.payload);
      if (!mailer) throw new Error('SMTP_UNAVAILABLE');
      let content;
      if (typeof message.html === 'string' && typeof message.text === 'string')
        content = { html: message.html, text: message.text };
      else if (typeof message.text === 'string') content = { text: message.text };
      else if (typeof message.html === 'string') content = { text: htmlToPlainText(message.html) };
      else throw new Error('MAIL_BODY_MISSING');
      await mail(message.to, message.subject, content);
    } else if (job.job_type === 'backup') {
      const result = await createBackup();
      console.log(`Backup creado exitosamente: ${result.name}`);
    } else throw new Error('JOB_TYPE_UNSUPPORTED');
    await pool.execute(
      "UPDATE background_jobs SET status='done',payload=NULL,locked_until=NULL,lock_token=NULL,last_error=NULL,completed_at=UTC_TIMESTAMP() WHERE id=? AND lock_token=?",
      [job.id, lockToken],
    );
    await updateJobHistory(job.id, 'success').catch((error) =>
      console.error('Could not record job completion:', error.code || error.name || 'Error'),
    );
  } catch (error) {
    if (job) {
      const attempts = Number(job.attempts) || 1,
        terminal = attempts >= 5,
        delaySeconds = Math.min(3600, 30 * 2 ** Math.max(0, attempts - 1));
      await pool
        .execute(
          'UPDATE background_jobs SET status=?,payload=IF(?,NULL,payload),available_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? SECOND),locked_until=NULL,lock_token=NULL,last_error=? WHERE id=? AND lock_token=?',
          [
            terminal ? 'failed' : 'queued',
            terminal,
            delaySeconds,
            String(error.code || error.name || 'JOB_FAILED').slice(0, 120),
            job.id,
            lockToken,
          ],
        )
        .catch((updateError) =>
          console.error('Could not reschedule a job:', updateError.code || updateError.name || 'Error'),
        );
      await updateJobHistory(job.id, terminal ? 'error' : 'queued', terminal ? error.code : null).catch((updateError) =>
        console.error('Could not record job failure:', updateError.code || updateError.name || 'Error'),
      );
      console.error(
        '[Teralth Wiki] Background job failed',
        JSON.stringify({
          id: job.id,
          type: job.job_type,
          attempt: attempts,
          error: error.code || error.name || 'JOB_FAILED',
        }),
      );
    } else console.error('[Teralth Wiki] Background job claim failed:', error.code || error.message || 'JOB_FAILED');
  } finally {
    if (leaseTimer) clearInterval(leaseTimer);
    jobWorkerBusy = false;
    if (Date.now() - lastJobPruneAt > 86_400_000) {
      lastJobPruneAt = Date.now();
      query(
        "DELETE FROM background_jobs WHERE status IN ('done','failed') AND created_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY)",
      ).catch((error) =>
        console.error('Could not clean the job queue:', error.code || error.name || 'Error'),
      );
    }
  }
}
function startBackgroundJobWorker() {
  pumpBackgroundJobs().catch((error) =>
    console.error('Could not start the job queue:', error.code || error.name || 'Error'),
  );
  const timer = setInterval(
    () =>
      pumpBackgroundJobs().catch((error) =>
        console.error('Error en la cola de tareas:', error.code || error.name || 'Error'),
      ),
    2000,
  );
  timer.unref();
}
async function loadSiteTimeZone(legacyZone) {
  const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='site'");
  backupTimeZone = validateTimeZone((row && json(row.setting_value).timeZone) || legacyZone || DEFAULT_TIME_ZONE);
}
function scheduleBackupJob() {
  if (backupScheduleTimer) clearTimeout(backupScheduleTimer);
  if (backupRetentionCount === 0) return;
  const next = nextCronDate(backupCronExpression, new Date(), backupTimeZone),
    delay = Math.max(1000, Math.min(2_147_000_000, next.getTime() - Date.now())),
    timer = setTimeout(async () => {
      try {
        const [pending] = await query(
          "SELECT id FROM background_jobs WHERE job_type='backup' AND status IN ('queued','processing') LIMIT 1",
        );
        if (!pending) {
          const created = await enqueueJob('backup', null, 'scheduled-backup:' + next.toISOString());
          if (created) console.log('Scheduled backup added to the queue.');
        }
      } catch (error) {
        console.error('Could not add the backup to the queue:', error.code || error.name || 'Error');
      }
      scheduleBackupJob();
    }, delay);
  backupScheduleTimer = timer;
  timer.unref();
}

const backupUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, callback) => {
      fs.promises
        .mkdir(backupRoot, { recursive: true, mode: 0o700 })
        .then(() => callback(null, backupRoot), callback);
    },
    filename: (req, file, callback) => callback(null, '.upload-' + crypto.randomUUID() + '.zip'),
  }),
  limits: { fileSize: 250 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!/\.zip$/i.test(file.originalname || ''))
      return callback(Object.assign(new Error('BACKUP_ZIP_REQUIRED'), { status: 400 }));
    if (
      !['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(file.mimetype)
    )
      return callback(Object.assign(new Error('BACKUP_ZIP_REQUIRED'), { status: 400 }));
    callback(null, true);
  },
});
const themeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!/\.zip$/i.test(file.originalname || ''))
      return callback(new ThemeError('THEME_ZIP_REQUIRED', 'Select a theme ZIP file.'));
    if (file.mimetype && !['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(file.mimetype))
      return callback(new ThemeError('THEME_ZIP_REQUIRED', 'Select a valid theme ZIP file.'));
    callback(null, true);
  },
});
const updateUploadRoot = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'), 'updates');
const updateUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, callback) =>
      fs.promises
        .mkdir(updateUploadRoot, { recursive: true, mode: 0o700 })
        .then(() => callback(null, updateUploadRoot), callback),
    filename: (req, file, callback) => callback(null, 'package-' + crypto.randomUUID() + '.zip'),
  }),
  limits: { fileSize: 64 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!/\.zip$/i.test(file.originalname || ''))
      return callback(new UpdateError('Selecciona un paquete .zip válido.'));
    if (
      file.mimetype &&
      !['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(file.mimetype)
    )
      return callback(new UpdateError('Selecciona un paquete .zip válido.'));
    callback(null, true);
  },
});
function generatedUploadPath(file, directory, filenamePattern) {
  const filename = typeof file?.filename === 'string' ? file.filename : '';
  if (!filenamePattern.test(filename) || path.basename(filename) !== filename)
    throw new Error('Invalid temporary upload filename.');
  const root = path.resolve(directory);
  const target = path.resolve(root, filename);
  if (path.dirname(target) !== root) throw new Error('Temporary upload escaped its directory.');
  return target;
}
async function removeTemporaryUpload(file, directory, filenamePattern) {
  if (!file) return;
  const target = generatedUploadPath(file, directory, filenamePattern);
  try {
    await fs.promises.unlink(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
const backupPersistentTables = [
  'user_profiles',
  'oauth_connections',
  'oauth_identities',
  'profile_email_changes',
  'users',
  'spaces',
  'categories',
  'pages',
  'page_revisions',
  'page_attachments',
  'settings',
  'reactions',
  'roles',
  'dashboard_visitors',
  'dashboard_stats',
];
async function listBackups() {
  await fs.promises.mkdir(backupRoot, { recursive: true, mode: 0o700 });
  const backups = new Map();
  for (const entry of await fs.promises.readdir(backupRoot, { withFileTypes: true })) {
    const target = path.join(backupRoot, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isFile() && entry.name.endsWith('.enc')) {
      const name = entry.name.slice(0, -4);
      if (!/^teralth-studio_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-Za-z0-9_-]{1,100}$/.test(name)) continue;
      const stat = await fs.promises.lstat(target);
      backups.set(name, { name, createdAt: stat.mtime.toISOString() });
      continue;
    }
    if (!entry.isDirectory() ||
        !/^teralth-studio_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-Za-z0-9_-]{1,100}$/.test(entry.name))
      continue;
    const stat = await fs.promises.lstat(target);
    backups.set(entry.name, { name: entry.name, createdAt: stat.mtime.toISOString() });
  }
  return [...backups.values()]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, backupRetentionCount || undefined);
}
async function restoreDatabaseSnapshot(snapshot) {
  if (
    !snapshot ||
    typeof snapshot !== 'object' ||
    !snapshot.tables ||
    typeof snapshot.tables !== 'object' ||
    Array.isArray(snapshot.tables) ||
    !Number.isFinite(Date.parse(snapshot.createdAt || ''))
  )
    throw new Error('BACKUP_DATABASE_INVALID');
  for (const table of ['page_revisions','page_attachments','dashboard_visitors', 'dashboard_stats', 'user_profiles', 'oauth_connections', 'oauth_identities', 'profile_email_changes'])
    if (snapshot.tables[table] === undefined) snapshot.tables[table] = [];
  for (const table of backupPersistentTables)
    if (!Array.isArray(snapshot.tables[table])) throw new Error('BACKUP_DATABASE_INVALID');
  let rowsTotal = 0;
  for (const table of backupPersistentTables) {
    const rows = snapshot.tables[table];
    rowsTotal += rows.length;
    if (
      rows.length > 500000 ||
      rowsTotal > 1_000_000 ||
      rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))
    )
      throw new Error('BACKUP_DATABASE_INVALID');
  }
  const primaryAdmins = snapshot.tables.users.filter((user) => Boolean(Number(user.is_primary_admin)));
  if (
    !snapshot.tables.spaces.some((space) => space.slug === 'main') ||
    !snapshot.tables.roles.some(
      (role) => role.role_key === 'administrator' && Boolean(Number(role.is_system)),
    ) ||
    primaryAdmins.length !== 1 ||
    primaryAdmins[0].role !== 'administrator'
  )
    throw new Error('BACKUP_PRIMARY_ADMIN_INVALID');
  await repairMissingTables();
  const connection = await pool.getConnection();
  let transaction = false;
  try {
    await connection.query('SET FOREIGN_KEY_CHECKS=0');
    await connection.beginTransaction();
    transaction = true;
    const columnsByTable = new Map();
    for (const table of backupPersistentTables) {
      const [columns] = await connection.execute(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',
        [table],
      );
      const names = new Set(columns.map((item) => item.COLUMN_NAME));
      if (!names.size) throw new Error('BACKUP_SCHEMA_MISMATCH');
      columnsByTable.set(table, names);
    }
    for (const table of [
      'user_profiles',
      'oauth_connections',
      'oauth_identities',
      'profile_email_changes',
      'reactions',
      'page_revisions',
      'page_attachments',
      'pages',
      'categories',
      'spaces',
      'users',
      'roles',
      'settings',
      'dashboard_visitors',
      'dashboard_stats',
    ])
      await connection.query('DELETE FROM ??', [table]);
    for (const table of backupPersistentTables) {
      const allowed = columnsByTable.get(table),
        records = snapshot.tables[table] || [];
      for (let offset = 0; offset < records.length; offset += 200) {
        const batch = records
          .slice(offset, offset + 200)
          .map((record) =>
            Object.fromEntries(Object.entries(record).filter(([column]) => allowed.has(column))),
          );
        if (batch.some((record) => !Object.keys(record).length)) throw new Error('BACKUP_SCHEMA_MISMATCH');
        const columns = [...new Set(batch.flatMap((record) => Object.keys(record)))],
          quotedTable = connection.escapeId(table),
          quotedColumns = columns.map((column) => connection.escapeId(column)).join(','),
          rowPlaceholder = '(' + columns.map(() => '?').join(',') + ')',
          placeholders = batch.map(() => rowPlaceholder).join(','),
          values = batch.flatMap((record) =>
            columns.map((column) =>
              Object.prototype.hasOwnProperty.call(record, column) ? record[column] : null,
            ),
          );
        await connection.execute(
          'INSERT INTO ' + quotedTable + ' (' + quotedColumns + ') VALUES ' + placeholders,
          values,
        );
      }
    }
    for (const table of ['sessions', 'account_tokens', 'rate_limit_buckets', 'background_jobs', 'background_job_history'])
      await connection.query('DELETE FROM ??', [table]);
    if (activeDatabaseType === 'sqlite') await connection.query('DELETE FROM txwiki_locks');
    await connection.commit();
    transaction = false;
  } catch (error) {
    if (transaction) await connection.rollback().catch(() => {});
    throw error;
  } finally {
    await connection.query('SET FOREIGN_KEY_CHECKS=1').catch(() => {});
    connection.release();
  }
}
async function validateStagedBackupImages(directory) {
  const files = await fs.promises.readdir(directory);
  for (const filename of files) {
    if (!require('./scripts/media/upload-storage').mediaName.test(filename)) throw new Error('BACKUP_IMAGE_INVALID');
    const imagePath = path.join(directory, filename),
      metadata = await sharp(imagePath, { animated: true, limitInputPixels: 16_000_000 }).metadata(),
      expected = { jpg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp' }[
        filename.split('.').pop().toLowerCase()
      ];
    if (
      metadata.format !== expected ||
      !metadata.width ||
      !metadata.height ||
      metadata.width * metadata.height > 16_000_000
    )
      throw new Error('BACKUP_IMAGE_INVALID');
  }
}
async function applyStagedBackupImages(directory) {
  const storage = require('./scripts/media/upload-storage');
  for (const filename of await fs.promises.readdir(directory)) {
    const destination = path.join(__dirname, 'uploads', storage.sectionFor(filename));
    await storage.ensureDirectory(destination);
    const target = path.join(destination, filename);
    await fs.promises.copyFile(path.join(directory, filename), target);
    await fs.promises.chmod(target, 0o640).catch(() => {});
    const cached = path.resolve(__dirname, process.env.DATA_DIR || 'data', 'media-cache', filename + '.webp');
    await fs.promises.unlink(cached).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
async function applyStagedBackupThemes(directory) {
  if (!directory) return;
  const root = path.resolve(themesRoot), staged = path.resolve(directory), stageName = path.basename(staged);
  if (path.dirname(staged) !== root || !/^\.restore-[0-9a-f-]{36}$/.test(stageName))
    throw new Error('BACKUP_THEME_STAGE_INVALID');
  await listThemes(staged);
  const rootStat = await fs.promises.lstat(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('THEME_ROOT_INVALID');
  const previous = path.join(__dirname, '.themes-previous-' + crypto.randomUUID());
  await fs.promises.rename(root, previous);
  try {
    await fs.promises.rename(path.join(previous, stageName), root);
  } catch (error) {
    await fs.promises.rename(previous, root).catch(() => {});
    throw error;
  }
  // The project copy of Default is shipped with the application, not stored
  // in user backups. Preserve the installed copy while restoring custom themes.
  const projectDefault = path.join(previous, DEFAULT_THEME);
  try {
    const stat = await fs.promises.lstat(projectDefault);
    if (stat.isDirectory() && !stat.isSymbolicLink())
      await fs.promises.rename(projectDefault, path.join(root, DEFAULT_THEME));
  } catch (error) {
    if (error.code !== 'ENOENT')
      console.error('[Teralth Wiki] Project Default theme could not be preserved during restore.', error.code || 'THEME_RESTORE_FAILED');
  }
  await fs.promises.rm(previous, { recursive: true, force: true }).catch((error) =>
    console.error('[Teralth Wiki] Previous theme directory cleanup failed', error.code || 'THEME_CLEANUP_FAILED'),
  );
}
async function saveThemeState(themeState) {
  await query(
    "INSERT INTO settings (setting_key,setting_value) VALUES ('theme_state',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
    [JSON.stringify(themeState)],
  );
}
async function resolveThemeState() {
  const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='theme_state'");
  let saved = { active: DEFAULT_THEME, values: {} };
  if (row) {
    try {
      const parsed = json(row.setting_value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        saved = {
          active: safeThemeSlug(parsed.active) ? parsed.active : DEFAULT_THEME,
          values: parsed.values && typeof parsed.values === 'object' && !Array.isArray(parsed.values) ? parsed.values : {},
        };
      else throw new Error('THEME_STATE_INVALID');
    } catch (error) {
      const code = error instanceof ThemeError ? error.code : 'THEME_STATE_INVALID';
      console.error('[Teralth Wiki] Theme state is invalid; reverting to Default.', code);
      saved = { active: DEFAULT_THEME, values: {} };
      await saveThemeState(saved);
    }
  }
  let definition;
  try {
    definition = await readThemeDefinition(themesRoot, saved.active);
  } catch (error) {
    const code = error instanceof ThemeError ? error.code : 'THEME_ACTIVE_INVALID';
    console.error('[Teralth Wiki] Active theme failed validation; reverting to Default.', code);
    saved.active = DEFAULT_THEME;
    definition = await readThemeDefinition(themesRoot, DEFAULT_THEME);
    await saveThemeState(saved);
  }
  let values;
  try {
    values = normalizeThemeValues(definition.definition, saved.values[saved.active] || {});
  } catch (error) {
    const code = error instanceof ThemeError ? error.code : 'THEME_VALUES_INVALID';
    console.error('[Teralth Wiki] Saved theme options failed validation; restoring defaults.', code);
    values = normalizeThemeValues(definition.definition, {});
    saved.values[saved.active] = values;
    await saveThemeState(saved);
  }
  return { saved, definition: definition.definition, values };
}
function publicThemeView(slug, definition, values) {
  return {
    slug,
    name: definition.name,
    version: definition.version,
    stylesheet: `/theme-assets/${slug}/theme.css`,
    values,
    settingTypes: Object.fromEntries(definition.settings.map((setting) => [setting.key, setting.type])),
  };
}
function themeRouteError(res, error, fallback = 'The theme operation could not be completed.') {
  const code = error instanceof ThemeError ? error.code : 'THEME_OPERATION_FAILED';
  console.error('[Teralth Wiki] Theme operation failed', code);
  const status = error instanceof ThemeError ? error.status : 500;
  return res.status(status).json({ error: error instanceof ThemeError ? error.message : fallback });
}
app.get('/api/admin/themes', auth, requirePermission('themes.manage'), async (req, res, next) => {
  try {
    const state = await resolveThemeState();
    const themes = await listThemes(themesRoot);
    for (const theme of themes) {
      try {
        const { definition } = await readThemeDefinition(themesRoot, theme.slug);
        theme.values = normalizeThemeValues(definition, state.saved.values[theme.slug] || {});
      } catch (error) {
        const code = error instanceof ThemeError ? error.code : 'THEME_VALUES_INVALID';
        console.error('[Teralth Wiki] Theme preferences failed validation; restoring defaults.', code);
        const { definition } = await readThemeDefinition(themesRoot, theme.slug);
        theme.values = normalizeThemeValues(definition, {});
        state.saved.values[theme.slug] = theme.values;
        await saveThemeState(state.saved);
      }
    }
    res.set('Cache-Control', 'private, no-store').json({ active: state.saved.active, themes });
  } catch (error) {
    themeRouteError(res, error);
  }
});
app.get('/api/admin/themes/source.zip', auth, requirePermission('themes.manage'), async (req, res) => {
  try {
    await readThemeDefinition(themesRoot, DEFAULT_THEME);
    const archive = await ensureThemeSourceArchive(themesRoot);
    res.set('Cache-Control', 'private, no-store');
    res.download(archive, themeSourceArchiveName, (error) => {
      if (error && !res.headersSent)
        themeRouteError(res, error, 'The editable theme source could not be downloaded.');
    });
  } catch (error) {
    themeRouteError(res, error, 'The editable theme source could not be downloaded.');
  }
});
app.put('/api/admin/themes/active', auth, requirePermission('themes.manage'), async (req, res) => {
  try {
    const slug = req.body?.slug;
    if (!safeThemeSlug(slug)) throw new ThemeError('THEME_NOT_FOUND', 'Theme not found.', 404);
    const { definition } = await readThemeDefinition(themesRoot, slug);
    const state = await resolveThemeState();
    state.saved.active = slug;
    state.saved.values[slug] = normalizeThemeValues(definition, state.saved.values[slug] || {});
    await saveThemeState(state.saved);
    res.json({ ok: true, theme: publicThemeView(slug, definition, state.saved.values[slug]) });
  } catch (error) {
    themeRouteError(res, error);
  }
});
app.put('/api/admin/themes/:slug/settings', auth, requirePermission('themes.manage'), async (req, res) => {
  try {
    const slug = req.params.slug;
    if (!safeThemeSlug(slug)) throw new ThemeError('THEME_NOT_FOUND', 'Theme not found.', 404);
    const { definition } = await readThemeDefinition(themesRoot, slug);
    const values = normalizeThemeValues(definition, req.body?.values);
    const state = await resolveThemeState();
    state.saved.values[slug] = values;
    await saveThemeState(state.saved);
    res.json({ ok: true, values, active: state.saved.active === slug });
  } catch (error) {
    themeRouteError(res, error);
  }
});
app.post('/api/admin/themes/backup', auth, requirePermission('themes.manage'), async (req, res) => {
  try {
    const backup = await createBackup();
    console.log(`Backup creado exitosamente: ${backup.name}`);
    res.status(201).json({ ok: true, name: backup.name });
  } catch (error) {
    themeRouteError(res, error, 'Could not create the pre-install backup.');
  }
});
app.post('/api/admin/themes/install', auth, requirePermission('themes.manage'), uploadLimiter,
  (req, res, next) => themeUpload.single('theme')(req, res, (error) => {
    if (!error) return next();
    const code = error instanceof ThemeError ? error.code : error.code === 'LIMIT_FILE_SIZE'
      ? 'THEME_ZIP_TOO_LARGE' : 'THEME_UPLOAD_REJECTED';
    console.error('[Teralth Wiki] Theme upload was rejected', code);
    const status = error instanceof ThemeError ? error.status : error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message = error instanceof ThemeError ? error.message : error.code === 'LIMIT_FILE_SIZE'
      ? 'The theme ZIP cannot exceed 25 MB.' : 'Select one valid theme ZIP file.';
    return res.status(status).json({ error: message });
  }),
  async (req, res) => {
    try {
      if (!req.file) throw new ThemeError('THEME_ZIP_REQUIRED', 'Select a theme ZIP file.');
      const theme = await installThemeZip(req.file.buffer, themesRoot);
      res.status(201).json({ ok: true, theme });
    } catch (error) {
      themeRouteError(res, error, 'The theme could not be installed. The active theme was not changed.');
    }
  },
);
app.delete('/api/admin/themes/:slug', auth, requirePermission('themes.manage'), async (req, res) => {
  try {
    const slug = req.params.slug;
    if (!safeThemeSlug(slug)) throw new ThemeError('THEME_NOT_FOUND', 'Theme not found.', 404);
    const state = await resolveThemeState();
    if (slug === DEFAULT_THEME) throw new ThemeError('THEME_DELETE_FORBIDDEN', 'The Default theme cannot be deleted.', 400);
    if (state.saved.active === slug) throw new ThemeError('THEME_ACTIVE_DELETE_FORBIDDEN', 'Activate another theme before deleting this one.', 409);
    await removeTheme(themesRoot, slug);
    delete state.saved.values[slug];
    await saveThemeState(state.saved);
    res.json({ ok: true });
  } catch (error) {
    themeRouteError(res, error);
  }
});
app.get('/api/config', async (req, res, next) => {
  try {
    const [settings, spaces, themeState] = await Promise.all([
      query(
        "SELECT setting_key,setting_value FROM settings WHERE setting_key IN ('site','languages','language_catalog','registration_enabled','captcha_settings','header_links')",
      ),
      query('SELECT slug,name,titles,icon,logo FROM spaces ORDER BY sort_order,name'),
      resolveThemeState(),
    ]);
    const registration = settings.find((item) => item.setting_key === 'registration_enabled'),
      languageCatalogRow = settings.find((item) => item.setting_key === 'language_catalog'),
      headerLinksRow = settings.find((item) => item.setting_key === 'header_links'),
      siteRow = settings.find((item) => item.setting_key === 'site'),
      languages = settings.find((item) => item.setting_key === 'languages')
        ? json(settings.find((item) => item.setting_key === 'languages').setting_value)
        : ['en', 'es'],
      storedSite = siteRow ? json(siteRow.setting_value) : {},
      site = {
        ...storedSite,
        timeZone: backupTimeZone,
        name: String(storedSite.name || process.env.SITE_NAME || 'Teralth Wiki'),
        pageTitle: String(storedSite.name || storedSite.pageTitle || process.env.SITE_NAME || 'Teralth Wiki'),
        favicon: String(storedSite.favicon || '/assets/favicon.svg'),
        supportUrl: storedSite.supportUrl || process.env.SUPPORT_URL || '',
        sidebarLabel: storedSite.sidebarLabel || 'Documentation',
      },
      languageCatalog = languageCatalogRow ? json(languageCatalogRow.setting_value) : defaultLanguageCatalog;
    res.json({
      site,
      languages,
      languageCatalog,
      headerLinks: headerLinksRow
        ? normalizeHeaderLinks(json(headerLinksRow.setting_value), languages)
        : [],
      spaces: spaces.map(space => ({ ...space, titles: json(space.titles) || {} })),
      registrationEnabled: registration ? Boolean(json(registration.setting_value)) : false,
      theme: publicThemeView(themeState.saved.active, themeState.definition, themeState.values),
      captcha: publicCaptchaConfig(
        settings.find((item) => item.setting_key === 'captcha_settings')
          ? json(settings.find((item) => item.setting_key === 'captcha_settings').setting_value)
          : {},
      ),
    });
  } catch (error) {
    next(error);
  }
});
app.get('/api/admin/captcha', auth, requirePermission('captcha.configure'), async (req, res, next) => {
  try {
    const config = await loadCaptchaConfig();
    res
      .set('Cache-Control', 'private, no-store')
      .json({
        captcha: {
          ...publicCaptchaConfig({ ...config, enabled: false }),
          enabled: config.enabled === true,
          provider: String(config.provider || ''),
          variant: String(config.variant || ''),
          siteKey: String(config.siteKey || ''),
          minScore: Number(config.minScore) || 0.5,
          secretConfigured: Boolean(config.secretCiphertext),
        },
      });
  } catch (error) {
    next(error);
  }
});
app.put('/api/admin/captcha', auth, requirePermission('captcha.configure'), async (req, res, next) => {
  try {
    const enabled = req.body.enabled,
      provider = String(req.body.provider || ''),
      variant = String(req.body.variant || ''),
      siteKey = String(req.body.siteKey || '').trim(),
      secret = String(req.body.secret || ''),
      clearSecret = req.body.clearSecret === true,
      minScore = Number(req.body.minScore ?? 0.5);
    if (
      typeof enabled !== 'boolean' ||
      !captchaVariants[provider]?.has(variant) ||
      siteKey.length > 512 ||
      !Number.isFinite(minScore) ||
      minScore < 0.1 ||
      minScore > 0.9 ||
      secret.length > 2048
    )
      return res.status(400).json({ error: 'Revisa proveedor, versión, claves y umbral de verificación.' });
    const previous = await loadCaptchaConfig(),
      secretCiphertext = secret
        ? encryptCaptchaSecret(secret)
        : clearSecret
          ? ''
          : String(previous.secretCiphertext || '');
    if (enabled && (!/^[A-Za-z0-9._-]{8,512}$/.test(siteKey) || !secretCiphertext))
      return res
        .status(400)
        .json({ error: 'Para activar CAPTCHA se requiere una clave del sitio y un secreto válidos.' });
    const config = { enabled, provider, variant, siteKey, secretCiphertext, minScore };
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('captcha_settings',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [JSON.stringify(config)],
    );
    res
      .set('Cache-Control', 'private, no-store')
      .json({
        ok: true,
        captcha: { ...publicCaptchaConfig(config), secretConfigured: Boolean(secretCiphertext) },
      });
  } catch (error) {
    next(error);
  }
});
app.put(
  '/api/admin/settings/registration',
  auth,
  requirePermission('users.registration'),
  async (req, res, next) => {
    try {
      if (typeof req.body.enabled !== 'boolean')
        return res.status(400).json({ error: 'Selecciona si los registros están habilitados.' });
      await query(
        "INSERT INTO settings (setting_key,setting_value) VALUES ('registration_enabled',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
        [JSON.stringify(req.body.enabled)],
      );
      res.json({ ok: true, registrationEnabled: req.body.enabled });
    } catch (e) {
      next(e);
    }
  },
);
const clientLogLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
app.post('/api/client-log', clientLogLimiter, (req, res) => {
  const clean = (value, max) =>
    String(value ?? '')
      .replace(/[\r\n\t]+/g, ' ')
      .slice(0, max);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  console.error(
    '[Teralth Wiki] Browser error',
    JSON.stringify({
      source: clean(body.source, 60),
      message: clean(body.message, 500),
      status: Number.isInteger(body.status) ? body.status : undefined,
      method: clean(body.method, 10),
      path: clean(body.path, 200),
      page: clean(body.page, 200),
      file: clean(body.filename, 200),
      line: Number.isInteger(body.line) ? body.line : undefined,
      column: Number.isInteger(body.column) ? body.column : undefined,
      stack: clean(body.stack, 2000),
    }),
  );
  res.sendStatus(204);
});
app.get('/api/auth/me', async (req, res, next) => {
  try {
    if (!req.session.csrfToken) req.session.csrfToken = token();
    const [current] = req.session.user
      ? await query(
          'SELECT id,email,username,role,is_primary_admin,must_change_password,two_factor_secret FROM users WHERE id=?',
          [req.session.user.id],
        )
      : [null];
    if (current) req.session.user = { ...req.session.user, ...userView(current) };
    const [pending] = req.session.pendingVerification
      ? await query('SELECT email,verified_at FROM users WHERE id=?', [req.session.pendingVerification])
      : [null];
    if (req.session.pendingVerification && (!pending || pending.verified_at)) delete req.session.pendingVerification;
    res.json({
      user: await publicUserView(current),
      pendingVerification: pending && !pending.verified_at ? { email: pending.email } : null,
      pendingTwoFactor: !!req.session.pendingTwoFactor,
      csrfToken: req.session.csrfToken,
    });
  } catch (error) {
    next(error);
  }
});
app.post('/api/auth/register', loginLimiter, async (req, res, next) => {
  let conn;
  try {
    const captchaValid = await verifyCaptcha(req, 'register');
    if (!captchaValid)
      return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
    const registrationSetting = await query(
      "SELECT setting_value FROM settings WHERE setting_key='registration_enabled' LIMIT 1",
    );
    if (!registrationSetting[0] || !Boolean(json(registrationSetting[0].setting_value)))
      return res.status(403).json({ error: 'Los registros públicos están deshabilitados.' });
    if (!mailer)
      return res
        .status(503)
        .json({ error: 'El registro estará disponible cuando se configure el servidor SMTP.' });
    const email = String(req.body.email || '')
        .trim()
        .toLowerCase(),
      username = String(req.body.username || '').trim(),
      password = String(req.body.password || '');
    if (
      !validEmailAddress(email) ||
      !/^[\p{L}\p{N}_-]{2,60}$/u.test(username) ||
      password.length < 8 ||
      Buffer.byteLength(password, 'utf8') > 72 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) ||
      !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password)
    )
      return res
        .status(400)
        .json({ error: 'Revisa el correo, nombre de usuario y requisitos de contraseña.' });
    const dup = await query('SELECT id FROM users WHERE email=? OR username=? LIMIT 1', [email, username]);
    if (dup.length)
      return res.status(409).json({ error: 'Ese correo o nombre de usuario ya está registrado.' });
    const passwordHash = await bcrypt.hash(password, 12);
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const result = await conn.execute('INSERT INTO users (email,username,password_hash) VALUES (?,?,?)', [
      email,
      username,
      passwordHash,
    ]);
    const userId = result[0].insertId,
      raw = token();
    await conn.execute(
      "INSERT INTO account_tokens (user_id,token_hash,purpose,expires_at) VALUES (?,?,'verify',DATE_ADD(NOW(),INTERVAL 24 HOUR))",
      [userId, hash(raw)],
    );
    const now = new Date(),
      date = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: backupTimeZone }).format(
        now,
      ),
      hour = new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(
        now,
      );
    await enqueueMail(
        email,
        'Confirm your account',
        emailTemplate('register.html', {
          username,
          email,
          date,
          hour,
          verify_link: `${baseUrl(req)}/verify?token=${encodeURIComponent(raw)}`,
        }),
        conn,
      );
    await conn.commit();
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.pendingVerification = userId;
    req.session.csrfToken = token();
    req.session.save((error) => error ? next(error) : res.status(202).json({
      pendingVerification: { email },
      csrfToken: req.session.csrfToken,
    }));
  } catch (e) {
    if (conn) await conn.rollback().catch(() => {});
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Ese correo o nombre de usuario ya está registrado.' });
    next(e);
  } finally {
    conn?.release();
  }
});
app.post('/api/auth/resend-verification', loginLimiter, async (req, res, next) => {
  let conn;
  try {
    if (!req.session.pendingVerification)
      return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    if (!(await verifyCaptcha(req, 'verify')))
      return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
    if (!mailer) throw new Error('SMTP no está configurado.');
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.execute('SELECT id,email,username,verified_at FROM users WHERE id=? FOR UPDATE', [req.session.pendingVerification]);
    const user = rows[0];
    if (!user || user.verified_at) {
      await conn.rollback();
      return res.status(400).json({ error: 'La cuenta ya está verificada o no existe.' });
    }
    const raw = token(), now = new Date();
    await conn.execute("UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose='verify' AND used_at IS NULL", [user.id]);
    await conn.execute("INSERT INTO account_tokens (user_id,token_hash,purpose,expires_at) VALUES (?,?,'verify',DATE_ADD(NOW(),INTERVAL 24 HOUR))", [user.id, hash(raw)]);
    await enqueueMail(user.email, 'Confirm your account', emailTemplate('register.html', {
      username: user.username, email: user.email,
      date: new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: backupTimeZone }).format(now),
      hour: new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(now),
      verify_link: `${baseUrl(req)}/verify?token=${encodeURIComponent(raw)}`,
    }), conn);
    await conn.commit();
    res.json({ ok: true });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    next(error);
  } finally {
    conn?.release();
  }
});
function notifySuccessfulLogin(u, req) {
  if (!mailer) return;
  query('SELECT login_notifications FROM user_profiles WHERE user_id=?', [u.id]).then(rows => {
    if (rows[0] && !Number(rows[0].login_notifications)) return;
    sendSuccessfulLoginNotification(u, req);
  }).catch(error => console.error('Could not read sign-in notification preference:', error.code || 'Error'));
}
function sendSuccessfulLoginNotification(u, req) {
  try {
    const now = new Date();
    const date = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: backupTimeZone }).format(now);
    const hour = new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(now);
    enqueueMail(u.email, 'New sign-in', emailTemplate('login_success.html', {
      username: u.username, email: u.email, date, hour, ...loginDetails(req),
    })).catch((error) =>
      console.error('Could not queue the sign-in notification:', error.code || error.name || 'Error'),
    );
  } catch (error) {
    console.error('Could not prepare the sign-in notification:', error.code || error.name || 'Error');
  }
}
app.post('/api/auth/login', loginLimiter, loginAccountLimiter, async (req, res, next) => {
  try {
    const captchaValid = await verifyCaptcha(req, 'login');
    if (!captchaValid)
      return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
    const rememberMe = req.body?.rememberMe === true || req.body?.rememberMe === 'on';
    const identifier = String(req.body.email || '')
        .trim()
        .toLowerCase(),
      password = String(req.body.password || '');
    let rows =
      identifier.length <= 254
        ? await query(
            'SELECT id,email,username,password_hash,role,is_primary_admin,verified_at,must_change_password,previous_password_hash,temporary_password_expires_at,two_factor_secret,(must_change_password=1 AND temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()) AS temporaryExpired FROM users WHERE email=? OR username=? LIMIT 1',
            [identifier, identifier],
          )
        : [];
    let u = rows[0];
    if (u?.temporaryExpired) {
      await restoreExpiredTemporaryPassword(u.id);
      rows = await query(
        'SELECT id,email,username,password_hash,role,is_primary_admin,verified_at,must_change_password,previous_password_hash,temporary_password_expires_at,two_factor_secret FROM users WHERE id=?',
        [u.id],
      );
      u = rows[0];
    }
    const passwordWithinLimit = Buffer.byteLength(password, 'utf8') <= 72,
      validPassword = await bcrypt.compare(
        passwordWithinLimit ? password : 'oversized-password-input',
        u?.password_hash || DUMMY_HASH,
      );
    if (!u || !passwordWithinLimit || !validPassword || u.temporaryExpired)
      return res
        .status(401)
        .json({ error: 'No se pudo iniciar sesión. Comprueba tus datos y que tu correo esté confirmado.' });
    await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.rememberMe = rememberMe;
    if (!u.verified_at) {
      req.session.pendingVerification = u.id;
      req.session.csrfToken = token();
      return req.session.save((e) => e ? next(e) : res.json({
        pendingVerification: { email: u.email }, csrfToken: req.session.csrfToken,
      }));
    }
    if (u.two_factor_secret) {
      req.session.pendingTwoFactor = { id: u.id, binding: twoFactorBinding(u), expires: Date.now() + TWO_FACTOR_LIFETIME };
      req.session.csrfToken = token();
      return req.session.save((e) => e ? next(e) : res.json({
        pendingTwoFactor: true, csrfToken: req.session.csrfToken,
      }));
    }
    req.session.user = userView(u);
    req.session.credentialBinding = credentialBinding(u.id, u.password_hash);
    req.session.authenticatedAt = Date.now();
    persistAuthenticatedSession(req.session);
    req.session.csrfToken = token();
    req.session.save(async (e) => {
      if (e) return next(e);
      notifySuccessfulLogin(u, req);
      res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
    });
  } catch (e) {
    next(e);
  }
});
app.post('/api/auth/logout', async (req, res, next) => {
  req.session.destroy((e) =>
    e
      ? next(e)
      : res
          .clearCookie('teralth.sid', {
            httpOnly: true,
            sameSite: 'strict',
            secure: process.env.NODE_ENV === 'production',
          })
          .json({ ok: true }),
  );
});
registerTwoFactorRoutes(app, {
  pool, query, auth, limiter: twoFactorLimiter, bcrypt, sessionSecret: process.env.SESSION_SECRET,
  token, userView, invalidateUserSessions, notifySuccessfulLogin, notifySecurityChange,
});
require('./scripts/auth/passkeys').registerPasskeyRoutes(app, {
  pool, query, auth, limiter: twoFactorLimiter, authLimiter: loginLimiter, bcrypt, sessionSecret: process.env.SESSION_SECRET,
  token, userView, invalidateUserSessions, notifySuccessfulLogin, notifySecurityChange, verifyCaptcha,
});
require('./scripts/public-profiles').registerPublicProfileRoutes(app, { pool, query, auth, limiter: loginLimiter });
require('./scripts/profile-routes').registerProfileRoutes(app, {
  pool, query, auth, limiter: loginLimiter, requirePermission,
  sessionSecret: process.env.SESSION_SECRET, baseUrl, bcrypt, token, userView, publicUserView,
  invalidateUserSessions, notifySuccessfulLogin, enqueueMail, emailTemplate, verifyCaptcha,
  mediaRoot: path.join(__dirname, 'uploads', 'avatars'), activeLanguages: activeHeaderLanguages,
});
app.post('/api/auth/password', auth, loginLimiter, async (req, res, next) => {
  try {
    const captchaValid = await verifyCaptcha(req, 'change');
    if (!captchaValid)
      return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
    const current = String(req.body.currentPassword || ''),
      password = String(req.body.password || '');
    const [u] = await query(
      'SELECT id,email,username,password_hash,role,is_primary_admin,verified_at,must_change_password,previous_password_hash,temporary_password_expires_at,two_factor_secret,(temporary_password_expires_at IS NOT NULL AND temporary_password_expires_at<=UTC_TIMESTAMP()) AS temporaryExpired FROM users WHERE id=?',
      [req.session.user.id],
    );
    if (u?.must_change_password && u.temporaryExpired)
      return res.status(428).json({ error: 'La contraseña temporal venció. Solicita una nueva.' });
    if (!u || !u.verified_at || !(await bcrypt.compare(current, u.password_hash)))
      return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
    if (
      password.length < 8 ||
      Buffer.byteLength(password, 'utf8') > 72 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) ||
      !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password)
    )
      return res
        .status(400)
        .json({ error: 'Usa 8 caracteres o más con mayúscula, minúscula, número y símbolo.' });
    const nextPasswordHash = await bcrypt.hash(password, 12);
    await query(
      'UPDATE users SET password_hash=?,must_change_password=FALSE,previous_password_hash=NULL,temporary_password_expires_at=NULL WHERE id=?',
      [nextPasswordHash, u.id],
    );
    const notificationQueued = await notifySecurityChange(
      u, 'password_changed.html', 'Password updated',
    );
    const previousTwoFactorBinding = req.session.twoFactorBinding;
    const rememberMe = req.session.rememberMe === true;
    await invalidateUserSessions(u.id);
    await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.rememberMe = rememberMe;
    req.session.user = { ...userView(u), mustChangePassword: false };
    req.session.credentialBinding = credentialBinding(u.id, nextPasswordHash);
    req.session.authenticatedAt = Date.now();
    persistAuthenticatedSession(req.session);
    if (previousTwoFactorBinding) req.session.twoFactorBinding = previousTwoFactorBinding;
    req.session.csrfToken = token();
    req.session.save((e) =>
      e ? next(e) : res.json({ ok: true, csrfToken: req.session.csrfToken, notificationQueued }),
    );
  } catch (e) {
    next(e);
  }
});
app.post('/api/auth/forgot', loginLimiter, async (req, res, next) => {
  const generic = {
    message: 'Si el correo coincide con una cuenta verificada, recibirás un enlace para restablecer tu contraseña.',
  };
  try {
    const captchaValid = await verifyCaptcha(req, 'forgot');
    if (!captchaValid)
      return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
    if (!mailer)
      return res.status(503).json({ error: 'El restablecimiento requiere que SMTP esté configurado.' });
    const email = String(req.body.email || '').trim().toLowerCase();
    const [u] =
      email.length <= 254
        ? await query(
            'SELECT id,email,username FROM users WHERE email=? AND verified_at IS NOT NULL',
            [email],
          )
        : [null];
    if (u && mailer) {
      const raw = token(),
        conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [u.id]);
        await conn.execute(
          "UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose='reset' AND used_at IS NULL",
          [u.id],
        );
        await conn.execute(
          "INSERT INTO account_tokens (user_id,token_hash,purpose,expires_at) VALUES (?,?,'reset',DATE_ADD(NOW(),INTERVAL 1 HOUR))",
          [u.id, hash(raw)],
        );
        const date = new Intl.DateTimeFormat('es-EC', {
            dateStyle: 'long',
            timeZone: backupTimeZone,
          }).format(new Date()),
          hour = new Intl.DateTimeFormat('es-EC', {
            timeStyle: 'short',
            timeZone: backupTimeZone,
          }).format(new Date());
        await enqueueMail(
          u.email,
          'Reset your password',
          emailTemplate('password_reset.html', {
            username: u.username,
            email: u.email,
            date,
            hour,
            reset_link: `${baseUrl(req)}/reset?token=${encodeURIComponent(raw)}`,
          }),
          conn,
        );
        await conn.commit();
      } catch (error) {
        await conn.rollback().catch(() => {});
        console.error('[Teralth Wiki] Password recovery could not be queued:', error.code || error.name || 'Error');
        return res.json(generic);
      } finally {
        conn.release();
      }
    }
    res.json(generic);
  } catch (e) {
    next(e);
  }
});
app.post('/api/auth/reset', loginLimiter, async (req, res, next) => {
  let conn;
  try {
    const captchaValid = await verifyCaptcha(req, 'reset');
    if (!captchaValid)
      return res.status(400).json({ error: 'Completa la verificación CAPTCHA e inténtalo de nuevo.' });
    const raw = String(req.body.token || ''),
      password = String(req.body.password || '');
    if (
      !raw ||
      raw.length > 200 ||
      password.length < 8 ||
      Buffer.byteLength(password, 'utf8') > 72 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) ||
      !/[!@#$%^&*(),.?":{}|<>_+\-=\[\]\\/]/.test(password)
    )
      return res
        .status(400)
        .json({ error: 'El enlace no es válido o la contraseña no cumple los requisitos.' });
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      "SELECT id,user_id FROM account_tokens WHERE token_hash=? AND purpose='reset' AND used_at IS NULL AND expires_at>NOW() LIMIT 1 FOR UPDATE",
      [hash(raw)],
    );
    const entry = rows[0];
    if (!entry) {
      await conn.rollback();
      return res.status(400).json({ error: 'El enlace venció o ya fue utilizado. Solicita otro.' });
    }
    const [used] = await conn.execute(
      'UPDATE account_tokens SET used_at=NOW() WHERE id=? AND used_at IS NULL',
      [entry.id],
    );
    if (!used.affectedRows) {
      await conn.rollback();
      return res.status(400).json({ error: 'El enlace ya fue utilizado. Solicita otro.' });
    }
    await conn.execute('UPDATE users SET password_hash=?,must_change_password=FALSE,previous_password_hash=NULL,temporary_password_expires_at=NULL WHERE id=?', [
      await bcrypt.hash(password, 12),
      entry.user_id,
    ]);
    await conn.execute(
      "UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose='reset' AND used_at IS NULL",
      [entry.user_id],
    );
    await conn.commit();
    conn.release();
    conn = null;
    await invalidateUserSessions(entry.user_id);
    await notifyPasswordReset(entry.user_id);
    res.json({ ok: true });
  } catch (e) {
    if (conn) await conn.rollback().catch(() => {});
    next(e);
  } finally {
    conn?.release();
  }
});
app.post('/api/auth/reset-account', loginLimiter, async (req, res, next) => {
  try {
    const raw = String(req.body.token || '');
    if (!raw || raw.length > 200) return res.status(400).json({ error: 'El enlace venció o no es válido.' });
    const [entry] = await query(
      "SELECT u.email FROM account_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose='reset' AND t.used_at IS NULL AND t.expires_at>NOW() AND u.verified_at IS NOT NULL LIMIT 1",
      [hash(raw)],
    );
    if (!entry) return res.status(400).json({ error: 'El enlace venció o no es válido.' });
    res.set('Cache-Control', 'no-store').json({ email: entry.email });
  } catch (error) {
    next(error);
  }
});
app.post('/api/auth/verify', async (req, res, next) => {
  let conn;
  try {
    const raw = String(req.body.token || '');
    if (!raw || raw.length > 200) return res.status(400).json({ error: 'El enlace venció o no es válido.' });
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      "SELECT id,user_id FROM account_tokens WHERE token_hash=? AND purpose='verify' AND used_at IS NULL AND expires_at>NOW() LIMIT 1 FOR UPDATE",
      [hash(raw)],
    );
    const entry = rows[0];
    if (!entry) {
      await conn.rollback();
      return res.status(400).json({ error: 'El enlace venció o no es válido.' });
    }
    await conn.execute('UPDATE users SET verified_at=NOW() WHERE id=?', [entry.user_id]);
    const [used] = await conn.execute(
      'UPDATE account_tokens SET used_at=NOW() WHERE id=? AND used_at IS NULL',
      [entry.id],
    );
    if (!used.affectedRows) {
      await conn.rollback();
      return res.status(400).json({ error: 'El enlace ya fue utilizado.' });
    }
    await conn.commit();
    if (Number(req.session.pendingVerification) === Number(entry.user_id)) delete req.session.pendingVerification;
    res.json({ ok: true });
  } catch (e) {
    if (conn) await conn.rollback().catch(() => {});
    next(e);
  } finally {
    conn?.release();
  }
});

app.get('/api/admin/categories', auth, requireAnyPermission(['categories.create_edit', 'categories.delete']), async (req, res, next) => {
  try {
    const rows = await query('SELECT id,parent_id,icon,names,sort_order,is_open FROM categories WHERE space_slug=? ORDER BY sort_order,id', [activeSpace(req)]);
    res.set('Cache-Control', 'private, no-store').json({ categories: rows.map(row => ({ ...row, names: json(row.names) })) });
  } catch (error) { next(error); }
});
registerPublicationRoutes(app, { query, auth, requirePermission, activeSpace, safePageContent, safeEditorContent: async (req, value) => editorContent.contentMap(value, { internalNotes: (await editorCapabilities(req)).internalNotes }) });
require('./scripts/editor-routes').registerEditorRoutes(app, { query, auth, requirePermission,requireAnyPermission, activeSpace, safePageContent, editorCapabilities });
require('./scripts/editor-attachments').registerAttachmentRoutes(app, {query,auth,requirePermission,activeSpace,canUser});

let lastDashboardRetention = 0;
app.get('/api/pages', async (req, res, next) => {
  try {
    const space = activeSpace(req),
      userId = req.session.user ? Number(req.session.user.id) : 0,
      ipHash = userId ? '' : hash(req.ip + ':' + process.env.SESSION_SECRET),
      requestedSlug = String(req.query.slug || '').trim(),
      pageColumns =
        'p.id,p.slug,p.icon,p.page_type,p.redirect_url,p.titles,p.content,p.category_id,p.sort_order,p.updated_at,p.updated_by,p.publication_status,p.is_wip,p.tags,u.username AS updated_by_name,up.avatar AS updated_by_avatar';
    const viewer = req.session.user?.isPrimaryAdmin || req.session.user?.is_primary_admin || req.session.user?.role === 'administrator'
      ? null
      : req.session.user?.id
        ? `user:${req.session.user.id}`
        : `ip:${req.ip}`;
    if (viewer) {
      const day = new Intl.DateTimeFormat('en-CA', {
        timeZone: backupTimeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date()),
        visitorHash = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(viewer).digest('hex');
      await query(
        activeDatabaseType === 'sqlite'
          ? 'INSERT OR IGNORE INTO dashboard_visitors (visit_day,visitor_hash) VALUES (?,?)'
          : 'INSERT IGNORE INTO dashboard_visitors (visit_day,visitor_hash) VALUES (?,?)',
        [day, visitorHash],
      );
      if (Date.now() - lastDashboardRetention > 86400000) {
        const cutoff = new Date(Date.now() - 90 * 86400000);
        await query('DELETE FROM dashboard_visitors WHERE visit_day<?', [new Intl.DateTimeFormat('en-CA', {
          timeZone: backupTimeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(cutoff)]);
        await query('DELETE FROM dashboard_stats WHERE snapshot_day<?', [new Intl.DateTimeFormat('en-CA', {
          timeZone: backupTimeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(cutoff)]);
        lastDashboardRetention = Date.now();
      }
    }
    const selectedPageSql = requestedSlug
      ? `SELECT ${pageColumns} FROM pages p LEFT JOIN users u ON u.id=p.updated_by LEFT JOIN user_profiles up ON up.user_id=p.updated_by WHERE p.space_slug=? AND p.publication_status='published' AND p.slug=? LIMIT 1`
      : `SELECT ${pageColumns} FROM pages p LEFT JOIN users u ON u.id=p.updated_by LEFT JOIN user_profiles up ON up.user_id=p.updated_by LEFT JOIN spaces s ON s.slug=p.space_slug WHERE p.space_slug=? AND p.publication_status='published' ORDER BY (p.slug=s.home_page_slug) DESC,p.sort_order,p.slug LIMIT 1`;
    const selectedParams = requestedSlug ? [space, slugify(requestedSlug)] : [space];
    const [pages, categories, spaces, selectedRows] = await Promise.all([
      query(
        "SELECT id,slug,icon,page_type,redirect_url,titles,category_id,sort_order,tags,is_wip FROM pages WHERE space_slug=? AND publication_status='published' ORDER BY category_id,sort_order,slug",
        [space],
      ),
      query(
        'SELECT id,parent_id,icon,names,sort_order,is_open FROM categories WHERE space_slug=? ORDER BY sort_order,id',
        [space],
      ),
      query('SELECT home_page_slug FROM spaces WHERE slug=?', [space]),
      query(selectedPageSql, selectedParams),
    ]);
    const selected = await publicPage(selectedRows[0], query, safePageContent);
    let reactions = [],
      myReaction = null;
    if (selected) {
      const identityColumn = userId ? 'user_id' : 'ip_hash',
        identityValue = userId || ipHash;
      const [counts, ownRows] = await Promise.all([
        query('SELECT mood,COUNT(*) AS count FROM reactions WHERE page_id=? GROUP BY mood', [selected.id]),
        query(`SELECT mood FROM reactions WHERE page_id=? AND ${identityColumn}=? LIMIT 1`, [
          selected.id,
          identityValue,
        ]),
      ]);
      reactions = counts.map((row) => ({ mood: row.mood, count: Number(row.count) }));
      myReaction = ownRows[0]?.mood || null;
    }
    res.set('Cache-Control', 'private, no-store');
    res.json({
      pages: pages.map((page) => ({ ...page, titles: json(page.titles), tags: json(page.tags) || [] })),
      categories: categories.map((category) => ({ ...category, names: json(category.names) })),
      homePageSlug: spaces[0]?.home_page_slug || null,
      page: selected
        ? selected
        : null,
      reactions,
      myReaction,
    });
  } catch (error) {
    next(error);
  }
});
app.get('/api/pages/:slug', async (req, res, next) => {
  try {
    const space = activeSpace(req),
      [p] = await query(
        'SELECT p.id,p.slug,p.icon,p.page_type,p.redirect_url,p.titles,p.content,p.category_id,p.updated_at,p.updated_by,p.publication_status,p.is_wip,p.tags,u.username AS updated_by_name,up.avatar AS updated_by_avatar FROM pages p LEFT JOIN users u ON u.id=p.updated_by LEFT JOIN user_profiles up ON up.user_id=p.updated_by WHERE p.space_slug=? AND p.slug=? LIMIT 1',
        [space, slugify(req.params.slug)],
      );
    if (!p || p.publication_status === 'draft') return res.status(404).json({ error: 'No encontramos esa página.' });
    const identityColumn = req.session.user ? 'user_id' : 'ip_hash',
      identityValue = req.session.user
        ? req.session.user.id
        : hash(`${req.ip}:${process.env.SESSION_SECRET}`);
    const [reactions, own] = await Promise.all([
      query('SELECT mood,COUNT(*) AS count FROM reactions WHERE page_id=? GROUP BY mood', [p.id]),
      query(`SELECT mood FROM reactions WHERE page_id=? AND ${identityColumn}=? LIMIT 1`, [
        p.id,
        identityValue,
      ]),
    ]);
    res.set('Cache-Control', 'private, no-store');
    res.json({
      page: await publicPage(p, query, safePageContent),
      reactions: reactions.map((row) => ({ mood: row.mood, count: Number(row.count) })),
      myReaction: own[0]?.mood || null,
    });
  } catch (e) {
    next(e);
  }
});
app.post('/api/pages/:id/reactions', reactionLimiter, async (req, res, next) => {
  let conn;
  try {
    const mood = String(req.body.mood);
    if (!['happy', 'neutral', 'sad'].includes(mood))
      return res.status(400).json({ error: 'Reacción no válida.' });
    const space = activeSpace(req),
      [page] = await query("SELECT id FROM pages WHERE id=? AND space_slug=? AND publication_status='published' AND is_wip=0", [req.params.id, space]);
    if (!page) return res.status(404).json({ error: 'Página no encontrada.' });
    const logged = Boolean(req.session.user),
      ipHash = logged
        ? hash(`registered-user:${req.session.user.id}:${process.env.SESSION_SECRET}`)
        : hash(`${req.ip}:${process.env.SESSION_SECRET}`);
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const lookupSql = logged
      ? 'SELECT id,mood,created_at FROM reactions WHERE page_id=? AND user_id=? LIMIT 1 FOR UPDATE'
      : 'SELECT id,mood,created_at FROM reactions WHERE page_id=? AND ip_hash=? AND user_id IS NULL LIMIT 1 FOR UPDATE';
    const lookupValue = logged ? req.session.user.id : ipHash;
    const [rows] = await conn.execute(lookupSql, [page.id, lookupValue]);
    const existing = rows[0];
    if (existing && existing.mood === mood) {
      if (logged) await conn.execute('DELETE FROM reactions WHERE id=?', [existing.id]);
      else
        await conn.execute(
          'DELETE FROM reactions WHERE id=? AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 60 MINUTE)',
          [existing.id],
        );
    } else if (existing) {
      if (!logged && new Date(existing.created_at).getTime() < Date.now() - 60 * 60 * 1000) {
        await conn.rollback();
        return res
          .status(403)
          .json({ error: 'Ya venció el plazo de 60 minutos para modificar esta reacción.' });
      }
      await conn.execute('UPDATE reactions SET mood=? WHERE id=?', [mood, existing.id]);
    } else {
      await conn.execute(
        'INSERT INTO reactions (space_slug,page_id,ip_hash,user_id,mood) VALUES (?,?,?,?,?)',
        [space, page.id, ipHash, logged ? req.session.user.id : null, mood],
      );
    }
    await conn.commit();
    const counts = await query('SELECT mood,COUNT(*) count FROM reactions WHERE page_id=? GROUP BY mood', [
      page.id,
    ]);
    const identityColumn = logged ? 'user_id' : 'ip_hash',
      identityValue = logged ? req.session.user.id : ipHash;
    const [own] = await query(`SELECT mood FROM reactions WHERE page_id=? AND ${identityColumn}=? LIMIT 1`, [
      page.id,
      identityValue,
    ]);
    res.json({ reactions: counts, myReaction: own?.mood || null });
  } catch (e) {
    if (conn) await conn.rollback().catch(() => {});
    next(e);
  } finally {
    conn?.release();
  }
});
app.get('/api/admin/reverse-proxy', auth, requirePermission('reverse_proxy.configure'), (req, res) =>
  res.json({ config: reverseProxyConfig }),
);
app.get('/api/admin/reverse-proxy/status', auth, requirePermission('reverse_proxy.configure'), (req, res) =>
  res.json({
    protocol: req.protocol,
    secure: req.secure,
    host: req.get('host'),
    clientIp: req.ip,
    trustMode: reverseProxyConfig.mode,
  }),
);
app.put(
  '/api/admin/reverse-proxy',
  auth,
  requirePermission('reverse_proxy.configure'),
  async (req, res, next) => {
    try {
      const config = validateReverseProxy(req.body);
      await query(
        "INSERT INTO settings (setting_key,setting_value) VALUES ('reverse_proxy',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
        [JSON.stringify(config)],
      );
      applyReverseProxyTrust(config);
      res.json({ ok: true, config });
    } catch (e) {
      next(e);
    }
  },
);
app.get(
  '/api/admin/backups',
  auth,
  requireAnyPermission(['backups.import', 'backups.export', 'backups.schedule']),
  async (req, res, next) => {
    try {
      const pendingBackups = await query(
        "SELECT id FROM background_jobs WHERE job_type='backup' AND status IN ('queued','processing') LIMIT 1",
      );
      res
        .set('Cache-Control', 'private, no-store')
        .json({
          cron: backupCronExpression,
          retention: backupRetentionCount,
          timeZone: backupTimeZone,
          timeZones: backupTimeZones,
          nextRunAt: backupRetentionCount ? nextCronDate(backupCronExpression, new Date(), backupTimeZone).toISOString() : null,
          backups: await listBackups(),
          creating: pendingBackups.length > 0,
          permissions: {
            import: await canUser(req.session.user.id, 'backups.import'),
            export: await canUser(req.session.user.id, 'backups.export'),
            schedule: await canUser(req.session.user.id, 'backups.schedule'),
          },
        });
    } catch (error) {
      next(error);
    }
  },
);
app.post(
  '/api/admin/backups/create',
  auth,
  requirePermission('backups.export'),
  backupCreateLimiter,
  async (req, res, next) => {
    try {
      if (backupRetentionCount === 0) return res.status(409).json({ error: 'Backups are disabled.' });
      const pending = await query(
        "SELECT id FROM background_jobs WHERE job_type='backup' AND status IN ('queued','processing') LIMIT 1",
      );
      if (pending.length > 0)
        return res.status(409).json({ error: 'Ya hay una copia de seguridad en proceso.' });
      const queued = await enqueueJob('backup', null, 'manual-backup:' + crypto.randomUUID());
      if (!queued) return res.status(409).json({ error: 'No se pudo programar la copia de seguridad.' });
      res.status(202).json({ ok: true, queued: true });
    } catch (error) {
      next(error);
    }
  },
);
app.get('/api/admin/updates', auth, requirePermission('updates.install'), async (req, res, next) => {
  try {
    await ensureUpdateTables(pool);
    const [counts] = await pool.query('SELECT COUNT(*) AS total FROM wiki_updates');
    const totalPages = Math.max(1, Math.ceil(Number(counts[0].total) / 5));
    const page = Math.min(totalPages, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
    const [rows] = await pool.query(
      'SELECT update_id,release_version,applied_at FROM wiki_updates ORDER BY applied_at DESC,update_id DESC LIMIT 5 OFFSET ?',
      [(page - 1) * 5],
    );
    res.set('Cache-Control', 'private, no-store').json({
      configured: Boolean(updatePublicKey),
      currentVersion: systemVersion(),
      page, totalPages,
      updates: rows,
    });
  } catch (error) {
    next(error);
  }
});
app.get('/api/updates/progress', (req, res) => {
  if (updateMaintenance.active) return maintenance.progress(req, res);
  if (!updateValidationState.active) return maintenance.progress(req, res);
  return res
    .set({
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    })
    .json({
      active: true,
      progress: updateValidationState.progress,
      stage: updateValidationState.stage,
      phase: updateValidationState.phase,
      phaseProgress: updateValidationState.phaseProgress,
    });
});
app.get('/api/admin/updates/latest', auth, requirePermission('updates.install'), async (req, res, next) => {
  try {
    await ensureUpdateTables(pool);
    const currentVersion = systemVersion();
    const release = await getOfficialRelease();
    res.set('Cache-Control', 'private, no-store').json({
      currentVersion,
      latestVersion: release.version,
      releaseTag: release.tag,
      available: isReleaseNewerThan(release, release.tag, currentVersion),
      versionsBehind: countVersionsBehind(release, currentVersion),
      assetAvailable: Boolean(release.asset),
      publishedAt: release.publishedAt,
    });
  } catch (error) {
    next(error);
  }
});
function beginUpdateValidation(stage) {
  return (req, res, next) => {
    if (updateMaintenance.active) return res.status(409).json({ error: 'Ya hay una actualización en curso.' });
    if (updateValidationBusy)
      return res.status(409).json({ error: 'Ya se está validando otro paquete de actualización.' });
    updateValidationBusy = true;
    clearPendingValidatedUpdate();
    setUpdateValidation(stage, 0, 0);
    next();
  };
}
async function validateUpdatePackage(req, res, next, file, expectedRelease = null) {
  let connection;
  try {
    if (!file) { // codeql[js/user-controlled-bypass] Missing multipart input is rejected before signature verification or installation.
      setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
      return res.status(400).json({ error: 'Selecciona un paquete .zip.' });
    }
    setUpdateValidation('verifying', 10, 0);
    const uploadPath = generatedUploadPath(file, updateUploadRoot, /^package-[0-9a-f-]{36}\.zip$/);
    const pkg = await verifyUpdatePackage(uploadPath, updatePublicKey, {
      onProgress: (progress) =>
        setUpdateValidation('verifying', 10 + Math.floor(((progress - 8) / 10) * 22), ((progress - 8) / 10) * 100),
    });
    if (
      expectedRelease &&
      (pkg.version !== expectedRelease.version || pkg.id !== expectedRelease.tag)
    )
      throw new UpdateError('El paquete firmado no coincide con la release oficial consultada.', 400);
    const currentVersion = systemVersion();
    const release = expectedRelease || await getOfficialRelease();
    const matchingRelease = release.releases?.find(
      (entry) => entry.tag === pkg.id && entry.version === pkg.version,
    );
    if (!matchingRelease || !isReleaseNewerThan(release, pkg.id, currentVersion))
      throw new UpdateError('El paquete no pertenece a una release oficial más reciente.', 409);
    await ensureUpdateTables(pool);
    const [priorUpdate] = await pool.execute('SELECT update_id FROM wiki_updates WHERE update_id=?', [pkg.id]);
    if (priorUpdate.length) throw new UpdateError('Este paquete ya se instaló.', 409);

    setUpdateValidation('preflight', 32, 0);
    connection = await pool.getConnection();
    await preflightUpdatePackage(pkg, {
      root: __dirname,
      connection,
      onProgress: (_stage, progress) =>
        setUpdateValidation('preflight', 32 + Math.floor(((progress - 18) / 10) * 13), ((progress - 18) / 10) * 100),
    });

    const validationToken = crypto.randomUUID(),
      expiry = setTimeout(() => {
        if (pendingValidatedUpdate?.token === validationToken) {
          pendingValidatedUpdate = null;
          setUpdateValidation('idle', 0);
        }
      }, 5 * 60 * 1000);
    expiry.unref();
    pendingValidatedUpdate = {
      token: validationToken,
      userId: req.session.user.id,
      pkg,
      allowVersionReset: compareVersions(pkg.version, currentVersion) <= 0,
      expiresAt: Date.now() + 5 * 60 * 1000,
      expiry,
    };
    setUpdateValidation('verified', 45, 100);
    res.json({ ok: true, token: validationToken, version: pkg.version });
  } catch (error) {
    setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
    if (error instanceof UpdateError) return res.status(error.status).json({ error: error.message });
    next(error);
  } finally {
    connection?.release();
    updateValidationBusy = false;
    await removeTemporaryUpload(file, updateUploadRoot, /^package-[0-9a-f-]{36}\.zip$/);
  }
}
app.post(
  '/api/admin/updates/validate',
  auth,
  requirePermission('updates.install'),
  updateLimiter,
  beginUpdateValidation('receiving'),
  (req, res, next) =>
    updateUpload.single('package')(req, res, (error) => {
      if (error?.code === 'LIMIT_FILE_SIZE') {
        updateValidationBusy = false;
        setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
        return res.status(413).json({ error: 'El paquete no puede superar los 64 MB.' });
      }
      if (error?.code === 'LIMIT_FILE_COUNT' || error?.code === 'LIMIT_UNEXPECTED_FILE') {
        updateValidationBusy = false;
        setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
        return res.status(400).json({ error: 'Selecciona un solo paquete .zip.' });
      }
      if (error) {
        updateValidationBusy = false;
        setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
        if (error instanceof UpdateError) return res.status(error.status).json({ error: error.message });
        return next(error);
      }
      next();
    }),
  (req, res, next) => validateUpdatePackage(req, res, next, req.file),
);
app.post(
  '/api/admin/updates/automatic/validate',
  auth,
  requirePermission('updates.install'),
  updateLimiter,
  beginUpdateValidation('preparing'),
  async (req, res, next) => {
    try {
      setUpdateValidation('preparing', 1, 0);
      const release = await getOfficialRelease();
      const currentVersion = systemVersion();
      if (!isReleaseNewerThan(release, release.tag, currentVersion))
        throw new UpdateError('El sistema ya está en la versión más reciente.', 409);
      if (!release.asset)
        throw new UpdateError('La release más reciente no contiene el paquete ZIP oficial esperado.', 503);
      setUpdateValidation('preparing', 5, 50);
      const file = await downloadReleasePackage(release, updateUploadRoot, {
        onProgress: (progress) =>
          setUpdateValidation('preparing', 5 + Math.floor((progress / 100) * 5), 50 + Math.floor(progress / 2)),
      });
      await validateUpdatePackage(req, res, next, file, release);
    } catch (error) {
      setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
      if (error instanceof UpdateError) return res.status(error.status).json({ error: error.message });
      next(error);
    } finally {
      updateValidationBusy = false;
    }
  },
);
app.get(
  '/api/admin/updates/validation-progress',
  auth,
  requirePermission('updates.install'),
  (req, res) =>
    res.set('Cache-Control', 'private, no-store').json({
      active: updateValidationState.active,
      progress: updateValidationState.progress,
      stage: updateValidationState.stage,
      phase: updateValidationState.phase,
      phaseProgress: updateValidationState.phaseProgress,
    }),
);
app.post(
  '/api/admin/updates/install',
  auth,
  requirePermission('updates.install'),
  async (req, res, next) => {
    try {
      if (updateMaintenance.active)
        return res.status(409).json({ error: 'Ya hay una actualización en curso.' });
      const tokenValue = typeof req.body?.token === 'string' ? req.body.token : '',
        validated = pendingValidatedUpdate;
      if (
        !validated ||
        validated.token !== tokenValue ||
        validated.userId !== req.session.user.id ||
        validated.expiresAt <= Date.now()
      ) {
        setUpdateValidation('failed', updateValidationState.progress, updateValidationState.phaseProgress);
        failUpdateMaintenance();
        return res.status(400).json({ error: 'El paquete validado venció o ya no está disponible. Valídalo de nuevo.' });
      }
      clearPendingValidatedUpdate();

      setUpdateMaintenance('preflight', 28);
      let restartRequested = false;
      const result = await applyUpdatePackage({
        pkg: validated.pkg,
        root: __dirname,
        pool,
        createBackup,
        installedVersion: systemVersion(),
        allowVersionReset: validated.allowVersionReset,
        onProgress: (stage, progress) =>
          setUpdateMaintenance(stage, stage === 'preflight' ? 28 + Math.floor(((progress - 18) / 10) * 2) : progress),
        restart: async () => {
          restartRequested = true;
        },
      });
      setUpdateMaintenance('complete', 100);
      res.status(202).json({
        ok: true,
        version: result.version,
        backup: result.backup,
        message: 'Actualización instalada. El servidor se reiniciará en unos segundos.',
      });
      if (restartRequested) {
        setUpdateMaintenance('complete', 100);
        setTimeout(() => {
          if (!httpServer) return process.exit(75);
          httpServer.close((error) => {
            if (error) console.error('Failed to close the server after the update:', error.message);
            pool
              .end()
              .catch((closeError) =>
                console.error('Failed to close the database connection:', closeError.message),
              )
              .finally(() => process.exit(75));
          });
          httpServer.closeIdleConnections?.();
          const forceClose = setTimeout(() => {
            httpServer.closeAllConnections?.();
            process.exit(75);
          }, 10000);
          forceClose.unref();
        }, 1200);
      }
    } catch (error) {
      failUpdateMaintenance();
      if (error instanceof UpdateError)
        return res.status(error.status).json({ error: error.message });
      next(error);
    }
  },
);
app.put(
  '/api/admin/backups/schedule',
  auth,
  requirePermission('backups.schedule'),
  async (req, res, next) => {
    try {
      const cron = validateBackupCron(req.body.cron),
        timeZone = backupTimeZone,
        retention = Number(req.body.retention);
      if (!Number.isInteger(retention) || retention < 0 || retention > 30)
        return res.status(400).json({ error: 'La retención debe estar entre 0 y 30 copias.' });
      nextCronDate(cron, new Date(), timeZone);
      await query(
        "INSERT INTO settings (setting_key,setting_value) VALUES ('backup_settings',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
        [JSON.stringify({ cron, retention, timeZone })],
      );
      backupCronExpression = cron;
      backupRetentionCount = retention;
      await pruneBackups();
      scheduleBackupJob();
      res.json({
        ok: true,
        cron,
        retention,
        timeZone,
        nextRunAt: backupRetentionCount ? nextCronDate(backupCronExpression, new Date(), backupTimeZone).toISOString() : null,
      });
    } catch (error) {
      if (error.message === 'TIME_ZONE_INVALID')
        return res.status(400).json({ error: 'Selecciona una zona horaria disponible.' });
      if (error.message === 'CRON_INVALID' || error.message === 'CRON_NO_NEXT_RUN')
        return res
          .status(400)
          .json({ error: 'La expresión CRON debe tener cinco campos válidos y una próxima ejecución.' });
      next(error);
    }
  },
);
app.get(
  '/api/admin/backups/:name/export',
  auth,
  requirePermission('backups.export'),
  backupExportLimiter,
  async (req, res, next) => {
    try {
      const name = String(req.params.name || '');
      if (
        !/^teralth-studio_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[A-Za-z0-9_-]{1,100}$/.test(name) ||
        (await listBackups()).every((item) => item.name !== name)
      )
        return res.status(404).json({ error: 'Copia de seguridad no encontrada.' });
      const encryptedPath = path.join(backupRoot, `${name}.enc`);
      let zip;
      try {
        const stat = await fs.promises.lstat(encryptedPath);
        if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('BACKUP_ARCHIVE_INVALID');
        zip = await decryptBackupArchive(
          encryptedPath,
          process.env.BACKUP_ENCRYPTION_KEY || process.env.SESSION_SECRET,
        );
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        const directory = path.join(backupRoot, name),
          stat = await fs.promises.lstat(directory);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('BACKUP_ARCHIVE_INVALID');
        zip = await createBackupZipStream(directory, name);
      }
      res.set({
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="' + name + '.zip"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      zip.on('error', (error) => {
        if (!res.headersSent) next(error);
        else res.destroy(error);
      });
      zip.pipe(res);
    } catch (error) {
      next(error);
    }
  },
);
app.post(
  '/api/admin/backups/import',
  auth,
  requirePermission('backups.import'),
  backupImportLimiter,
  (req, res, next) =>
    backupUpload.single('backup')(req, res, (error) => {
      if (!error) return next();
      const status = error.status || (error.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
      res
        .status(status)
        .json({
          error:
            error.code === 'LIMIT_FILE_SIZE'
              ? 'El ZIP no puede superar 250 MB.'
              : 'Selecciona un archivo ZIP válido.',
        });
    }),
  async (req, res, next) => {
    let stage = '',
      restoredThemeStage = '',
      databaseRestored = false;
    try {
      if (!req.file)
        return res.status(400).json({ error: 'Selecciona el archivo ZIP que quieres importar.' });
      stage = path.join(backupRoot, '.restore-' + crypto.randomUUID());
      await fs.promises.mkdir(stage, { mode: 0o700 });
      const uploadPath = generatedUploadPath(req.file, backupRoot, /^\.upload-[0-9a-f-]{36}\.zip$/);
      const parsed = await readBackupZip(uploadPath, stage, themesRoot);
      restoredThemeStage = parsed.themeStage || '';
      let snapshot;
      try {
        snapshot = JSON.parse(
          decryptBackupDatabase(
            parsed.database,
            process.env.BACKUP_ENCRYPTION_KEY || process.env.SESSION_SECRET,
          ),
        );
      } catch {
        throw new Error('BACKUP_DECRYPTION_FAILED');
      }
      await validateStagedBackupImages(stage);
      await restoreDatabaseSnapshot(snapshot);
      databaseRestored = true;
      await applyStagedBackupImages(stage);
      await applyStagedBackupThemes(restoredThemeStage);
      const [restoredSchedule] = await query(
        "SELECT setting_value FROM settings WHERE setting_key='backup_settings'",
      );
      if (restoredSchedule) {
        const preferences = json(restoredSchedule.setting_value);
        backupCronExpression = validateBackupCron(preferences.cron);
        backupTimeZone = validateTimeZone(preferences.timeZone || DEFAULT_TIME_ZONE);
        if (
          Number.isInteger(Number(preferences.retention)) &&
          Number(preferences.retention) >= 0 &&
          Number(preferences.retention) <= 30
        )
          backupRetentionCount = Number(preferences.retention);
      } else
        await query(
          "INSERT INTO settings (setting_key,setting_value) VALUES ('backup_settings',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
          [
            JSON.stringify({
              cron: backupCronExpression,
              retention: backupRetentionCount,
              timeZone: backupTimeZone,
            }),
          ],
        );
      await loadSiteTimeZone(restoredSchedule ? backupTimeZone : DEFAULT_TIME_ZONE);
      scheduleBackupJob();
      await pruneBackups();
      req.session.destroy((error) => {
        if (error) return next(error);
        res
          .clearCookie('teralth.sid', {
            httpOnly: true,
            sameSite: 'strict',
            secure: process.env.NODE_ENV === 'production',
          })
          .json({ ok: true });
      });
    } catch (error) {
      console.error(
        '[Teralth Wiki] Falló la importación de backup',
        JSON.stringify({
          code:
            error.code ||
            (/^[A-Z0-9_]{1,80}$/.test(error.message || '')
              ? error.message
              : error.name || 'BACKUP_IMPORT_FAILED'),
        }),
      );
      const message = databaseRestored
        ? 'La base de datos se restauró, pero algunos archivos de imagen no pudieron completarse. Revisa el espacio y los permisos del servidor.'
        : ['BACKUP_DECRYPTION_FAILED', 'BACKUP_FORMAT_INVALID'].includes(error.message)
          ? 'El ZIP no corresponde a esta instalación o la clave de cifrado no coincide.'
          : 'No se pudo importar el ZIP; comprueba que sea un respaldo válido y que tenga espacio disponible.';
      if (!res.headersSent) {
        if (databaseRestored && req.session)
          await new Promise((resolve) => req.session.destroy(() => resolve()));
        const response = res.status(databaseRestored ? 500 : 400);
        if (databaseRestored)
          response.clearCookie('teralth.sid', {
            httpOnly: true,
            sameSite: 'strict',
            secure: process.env.NODE_ENV === 'production',
          });
        response.json({ error: message });
      }
    } finally {
      await removeTemporaryUpload(req.file, backupRoot, /^\.upload-[0-9a-f-]{36}\.zip$/);
      if (restoredThemeStage)
        await fs.promises.rm(restoredThemeStage, { recursive: true, force: true }).catch(() => {});
      if (stage && stage.startsWith(backupRoot + path.sep))
        await fs.promises.rm(stage, { recursive: true, force: true }).catch(() => {});
    }
  },
);
const rolePermissionKeys = [
  'connections.manage',
  'captcha.configure',
  'admin.view',
  'pages.create_edit',
  'pages.delete',
  'categories.create_edit',
  'categories.delete',
  'settings.identity',
  'settings.support',
  'settings.seo',
  'settings.sidebar_label',
  'languages.create',
  'languages.edit',
  'languages.delete',
  'spaces.create',
  'spaces.edit',
  'spaces.delete',
  'users.registration',
  'users.edit',
  'users.delete',
  'users.role',
  'users.reset_password',
  'reverse_proxy.configure',
  'roles.manage',
  'backups.import',
  'backups.export',
  'backups.schedule',
  'updates.install',
  'logs.view',
  'themes.manage',
  'header_links.create_edit',
  'header_links.delete',
];
async function activeHeaderLanguages() {
  const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='languages'");
  const languages = row ? json(row.setting_value) : ['en', 'es'];
  return Array.isArray(languages) && languages.length ? languages : ['en', 'es'];
}
require('./scripts/space-management').registerNavigationRoutes({ app, auth, requirePermission, pool, activeHeaderLanguages, validFontAwesomeIcon });
app.get('/api/admin/header-links', auth, async (req, res, next) => {
  try {
    const userId = req.session.user.id,
      allowed =
        (await canUser(userId, 'header_links.create_edit')) ||
        (await canUser(userId, 'header_links.delete'));
    if (!allowed) return res.status(403).json({ error: 'No tienes permiso para gestionar los enlaces.' });
    const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='header_links'");
    res.json({
      links: normalizeHeaderLinks(row ? json(row.setting_value) : [], await activeHeaderLanguages()),
    });
  } catch (error) {
    next(error);
  }
});
app.post(
  '/api/admin/header-links',
  auth,
  requirePermission('header_links.create_edit'),
  async (req, res, next) => {
    let conn;
    try {
      const link = normalizeHeaderLink(req.body, await activeHeaderLanguages());
      conn = await pool.getConnection();
      await conn.beginTransaction();
      await conn.query("INSERT IGNORE INTO settings (setting_key,setting_value) VALUES ('header_links',?)", [
        JSON.stringify([]),
      ]);
      const [rows] = await conn.query(
        "SELECT setting_value FROM settings WHERE setting_key='header_links' FOR UPDATE",
      );
      const links = normalizeHeaderLinks(json(rows[0].setting_value), await activeHeaderLanguages());
      if (links.length >= HEADER_LINK_LIMIT) {
        await conn.rollback();
        return res.status(400).json({ error: 'No se pueden crear más de 5 enlaces.' });
      }
      const saved = [...links, { id: crypto.randomUUID(), ...link }];
      await conn.query("UPDATE settings SET setting_value=? WHERE setting_key='header_links'", [
        JSON.stringify(saved),
      ]);
      await conn.commit();
      res.json({ ok: true, links: saved });
    } catch (error) {
      if (conn) await conn.rollback();
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    } finally {
      if (conn) conn.release();
    }
  },
);
app.put(
  '/api/admin/header-links/:id',
  auth,
  requirePermission('header_links.create_edit'),
  async (req, res, next) => {
    let conn;
    try {
      const id = String(req.params.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id))
        return res.status(400).json({ error: 'El identificador del enlace no es válido.' });
      const link = normalizeHeaderLink(req.body, await activeHeaderLanguages());
      conn = await pool.getConnection();
      await conn.beginTransaction();
      await conn.query("INSERT IGNORE INTO settings (setting_key,setting_value) VALUES ('header_links',?)", [
        JSON.stringify([]),
      ]);
      const [rows] = await conn.query(
        "SELECT setting_value FROM settings WHERE setting_key='header_links' FOR UPDATE",
      );
      const links = normalizeHeaderLinks(json(rows[0].setting_value), await activeHeaderLanguages()),
        index = links.findIndex((item) => item.id === id);
      if (index < 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Enlace no encontrado.' });
      }
      links[index] = { id, ...link };
      await conn.query("UPDATE settings SET setting_value=? WHERE setting_key='header_links'", [
        JSON.stringify(links),
      ]);
      await conn.commit();
      res.json({ ok: true, links });
    } catch (error) {
      if (conn) await conn.rollback();
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    } finally {
      if (conn) conn.release();
    }
  },
);
app.delete(
  '/api/admin/header-links/:id',
  auth,
  requirePermission('header_links.delete'),
  async (req, res, next) => {
    let conn;
    try {
      const id = String(req.params.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id))
        return res.status(400).json({ error: 'El identificador del enlace no es válido.' });
      conn = await pool.getConnection();
      await conn.beginTransaction();
      await conn.query("INSERT IGNORE INTO settings (setting_key,setting_value) VALUES ('header_links',?)", [
        JSON.stringify([]),
      ]);
      const [rows] = await conn.query(
        "SELECT setting_value FROM settings WHERE setting_key='header_links' FOR UPDATE",
      );
      const links = normalizeHeaderLinks(json(rows[0].setting_value), await activeHeaderLanguages()),
        remaining = links.filter((item) => item.id !== id);
      if (remaining.length === links.length) {
        await conn.rollback();
        return res.status(404).json({ error: 'Enlace no encontrado.' });
      }
      await conn.query("UPDATE settings SET setting_value=? WHERE setting_key='header_links'", [
        JSON.stringify(remaining),
      ]);
      await conn.commit();
      res.json({ ok: true, links: remaining });
    } catch (error) {
      if (conn) await conn.rollback();
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    } finally {
      if (conn) conn.release();
    }
  },
);
app.get('/api/admin/roles', auth, requirePermission('roles.manage'), async (req, res, next) => {
  try {
    res.json({ roles: await getRoleCatalog() });
  } catch (error) {
    next(error);
  }
});
app.get('/api/admin/logs', auth, requirePermission('logs.view'), async (req, res, next) => {
  try {
    const rawPage = req.query.page === undefined ? '1' : String(req.query.page),
      pageNumber = Number(rawPage),
      search = String(req.query.search || '').trim().slice(0, 100);
    if (!/^\d{1,7}$/.test(rawPage) || !Number.isSafeInteger(pageNumber) || pageNumber < 1)
      return res.status(400).json({ error: 'Selecciona una página válida.' });
    const [count] = await query(
        "SELECT COUNT(*) AS total FROM admin_logs WHERE (? = '' OR LOCATE(LOWER(?),LOWER(username))>0 OR LOCATE(LOWER(?),LOWER(action_key))>0 OR LOCATE(LOWER(?),LOWER(detail))>0)",
        [search, search, search, search],
      ),
      total = Number(count?.total || 0),
      totalPages = Math.max(1, Math.ceil(total / 10)),
      page = Math.min(pageNumber, totalPages),
      offset = (page - 1) * 10,
      logs = await query(
        "SELECT id,DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%sZ') AS occurredAt,username,action_key AS actionKey,detail FROM admin_logs WHERE (? = '' OR LOCATE(LOWER(?),LOWER(username))>0 OR LOCATE(LOWER(?),LOWER(action_key))>0 OR LOCATE(LOWER(?),LOWER(detail))>0) ORDER BY occurred_at DESC,id DESC LIMIT 10 OFFSET ?",
        [search, search, search, search, offset],
      );
    res.set('Cache-Control', 'private, no-store').json({ logs, page, total, totalPages });
  } catch (error) {
    next(error);
  }
});
app.get('/api/admin/dashboard', auth, requirePermission('admin.view'), async (req, res, next) => {
  try {
    const formatDay = (date) => new Intl.DateTimeFormat('en-CA', {
        timeZone: backupTimeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date),
      today = formatDay(new Date()),
      start = new Date(Date.now() - 29 * 86400000),
      fromDay = formatDay(start),
      [userRows, pageRows, reactionRows, visitors, dailyVisitors] = await Promise.all([
        query('SELECT COUNT(*) AS total FROM users'),
        query("SELECT COUNT(*) AS total FROM pages WHERE publication_status='published'"),
        query('SELECT mood,COUNT(*) AS total FROM reactions GROUP BY mood'),
        query('SELECT COUNT(DISTINCT visitor_hash) AS total FROM dashboard_visitors WHERE visit_day>=?', [fromDay]),
        query('SELECT visit_day AS day,COUNT(*) AS total FROM dashboard_visitors WHERE visit_day>=? GROUP BY visit_day ORDER BY visit_day', [fromDay]),
      ]),
      reactions = { happy: 0, neutral: 0, sad: 0 };
    for (const row of reactionRows) if (Object.hasOwn(reactions, row.mood)) reactions[row.mood] = Number(row.total || 0);
    const values = {
      visitors: Number(dailyVisitors.find((row) => row.day === today)?.total || 0),
      users: Number(userRows[0]?.total || 0),
      pages: Number(pageRows[0]?.total || 0),
      happy: reactions.happy,
      neutral: reactions.neutral,
      sad: reactions.sad,
    };
    const snapshotSql = activeDatabaseType === 'sqlite'
      ? 'INSERT INTO dashboard_stats (snapshot_day,visitor_count,users_count,pages_count,happy_count,neutral_count,sad_count) VALUES (?,?,?,?,?,?,?) ON CONFLICT(snapshot_day) DO UPDATE SET visitor_count=excluded.visitor_count,users_count=excluded.users_count,pages_count=excluded.pages_count,happy_count=excluded.happy_count,neutral_count=excluded.neutral_count,sad_count=excluded.sad_count,captured_at=CURRENT_TIMESTAMP'
      : 'INSERT INTO dashboard_stats (snapshot_day,visitor_count,users_count,pages_count,happy_count,neutral_count,sad_count) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE visitor_count=VALUES(visitor_count),users_count=VALUES(users_count),pages_count=VALUES(pages_count),happy_count=VALUES(happy_count),neutral_count=VALUES(neutral_count),sad_count=VALUES(sad_count),captured_at=CURRENT_TIMESTAMP';
    await query(snapshotSql, [today, values.visitors, values.users, values.pages, values.happy, values.neutral, values.sad]);
    const series = await query(
      'SELECT snapshot_day AS day,visitor_count AS visitors,users_count AS users,pages_count AS pages,happy_count AS happy,neutral_count AS neutral,sad_count AS sad FROM dashboard_stats WHERE snapshot_day>=? ORDER BY snapshot_day',
      [fromDay],
    );
    res.set('Cache-Control', 'private, no-store').json({
      version: systemVersion(),
      timeZone: backupTimeZone,
      totals: { ...values, visitors: Number(visitors[0]?.total || 0), reactions: reactions.happy + reactions.neutral + reactions.sad },
      reactions,
      series: series.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, ['day'].includes(key) ? value : Number(value || 0)]))),
      updatePermission: await canUser(req.session.user.id, 'updates.install'),
    });
  } catch (error) {
    next(error);
  }
});
app.get('/api/admin/jobs', auth, requirePermission('logs.view'), async (req, res, next) => {
  try {
    const rawPage = req.query.page === undefined ? '1' : String(req.query.page),
      pageNumber = Number(rawPage),
      search = String(req.query.search || '').trim().slice(0, 100);
    if (!/^\d{1,7}$/.test(rawPage) || !Number.isSafeInteger(pageNumber) || pageNumber < 1)
      return res.status(400).json({ error: 'Selecciona una página válida.' });
    const searchable = "LOCATE(LOWER(?),LOWER(status))>0 OR LOCATE(LOWER(?),LOWER(category))>0 OR LOCATE(LOWER(?),LOWER(action))>0",
      numericId = /^\d+$/.test(search),
      where = search ? `(${numericId ? 'id=? OR ' : ''}${searchable})` : '1=1',
      params = search ? [...(numericId ? [Number(search)] : []), search, search, search] : [],
      [count] = await query(`SELECT COUNT(*) AS total FROM background_job_history WHERE ${where}`, params),
      total = Number(count?.total || 0),
      totalPages = Math.max(1, Math.ceil(total / 10)),
      page = Math.min(pageNumber, totalPages),
      offset = (page - 1) * 10,
      jobs = await query(
        `SELECT id,status,category,action,CASE WHEN status='error' THEN error_code ELSE NULL END AS errorCode,DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%sZ') AS createdAt FROM background_job_history WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET ?`,
        [...params, offset],
      );
    res.set('Cache-Control', 'private, no-store').json({ jobs, page, total, totalPages, timeZone: backupTimeZone });
  } catch (error) {
    next(error);
  }
});
app.put('/api/admin/roles', auth, requirePermission('roles.manage'), async (req, res, next) => {
  let conn;
  try {
    const roles = req.body.roles;
    if (!Array.isArray(roles) || roles.length < 2 || roles.length > 50)
      return res.status(400).json({ error: 'Agrega entre 2 y 50 roles.' });
    if (roles.some((role) => !role || typeof role !== 'object' || Array.isArray(role)))
      return res.status(400).json({ error: 'Un rol enviado no es válido.' });
    const submitted = roles.filter((role) => role.roleKey !== 'administrator' && role.roleKey !== 'user');
    if (
      roles.filter((role) => role.roleKey === 'administrator').length !== 1 ||
      roles.filter((role) => role.roleKey === 'user').length !== 1
    )
      return res.status(400).json({ error: 'Los roles base no se pueden quitar.' });
    for (const role of roles) {
      if (
        !role ||
        typeof role.name !== 'string' ||
        !role.name.trim() ||
        role.name.trim().length > 80 ||
        !/^#[0-9a-fA-F]{6}$/.test(role.color) ||
        !['administrator', 'user'].includes(role.roleKey) && (!Array.isArray(role.permissions) ||
        role.permissions.some((permission) => !rolePermissionKeys.includes(permission)) ||
        new Set(role.permissions).size !== role.permissions.length)
      )
        return res.status(400).json({ error: 'Revisa el nombre, color y permisos de cada rol.' });
    }
    const names = roles.map((role) => role.name.trim().toLocaleLowerCase());
    if (new Set(names).size !== names.length)
      return res.status(400).json({ error: 'Los nombres de los roles deben ser únicos.' });
    const [actor] = await query(
      'SELECT u.role,u.is_primary_admin,r.permissions FROM users u LEFT JOIN roles r ON r.role_key=u.role WHERE u.id=?',
      [req.session.user.id],
    );
    const actorPermissions =
      actor?.is_primary_admin || actor?.role === 'administrator'
        ? rolePermissionsDefault
        : actor?.permissions
          ? json(actor.permissions)
          : [];
    if (
      submitted.some((role) => role.permissions.some((permission) => !actorPermissions.includes(permission)))
    )
      return res.status(403).json({ error: 'No puedes conceder permisos que no tienes.' });
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [existingRows] = await conn.query('SELECT role_key,is_system FROM roles');
    const known = new Map(existingRows.map((row) => [row.role_key, row]));
    const activeKeys = new Set(['administrator', 'user']);
    for (const base of roles.filter(role => activeKeys.has(role.roleKey))) {
      await conn.execute('UPDATE roles SET name=?,color=? WHERE role_key=? AND is_system=TRUE', [base.name.trim(), base.color, base.roleKey]);
    }
    for (const item of submitted) {
      let roleKey = String(item.roleKey || '').trim();
      if (!roleKey || !known.has(roleKey)) {
        const base = spaceSlugify(item.name).toLowerCase().slice(0, 48) || 'role';
        roleKey = base;
        let suffix = 2;
        while (known.has(roleKey) || activeKeys.has(roleKey)) {
          roleKey = base + '-' + suffix++;
        }
      } else if (known.get(roleKey).is_system)
        throw Object.assign(new Error('Ese rol predeterminado no se puede modificar.'), { status: 400 });
      activeKeys.add(roleKey);
      await conn.execute(
        'INSERT INTO roles (role_key,name,color,permissions,is_system) VALUES (?,?,?,?,FALSE) ON DUPLICATE KEY UPDATE name=VALUES(name),color=VALUES(color),permissions=VALUES(permissions)',
        [roleKey, item.name.trim(), item.color, JSON.stringify(item.permissions)],
      );
    }
    for (const [roleKey, meta] of known) {
      if (activeKeys.has(roleKey) || meta.is_system) continue;
      const [assigned] = await conn.execute('SELECT COUNT(*) AS count FROM users WHERE role=?', [roleKey]);
      if (Number(assigned[0].count))
        throw Object.assign(new Error('Reasigna los usuarios de ese rol antes de eliminarlo.'), {
          status: 409,
        });
      await conn.execute('DELETE FROM roles WHERE role_key=?', [roleKey]);
    }
    await conn.commit();
    res.json({ ok: true, roles: await getRoleCatalog() });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    next(error);
  } finally {
    conn?.release();
  }
});
app.get('/api/admin/smtp', auth, primaryAdminOnly, async (req, res, next) => {
  try {
    res.json({
      smtp: {
        enabled: smtpConfig.enabled !== false && Boolean(smtpConfig.host),
        host: smtpConfig.host,
        port: smtpConfig.port,
        secure: smtpConfig.secure,
        user: smtpConfig.user,
        from: smtpConfig.from,
        passwordConfigured: Boolean(smtpConfig.password),
        configured: Boolean(mailer),
      },
    });
  } catch (error) {
    next(error);
  }
});
app.post('/api/admin/smtp/test', auth, primaryAdminOnly, async (req, res, next) => {
  try {
    const host = String(req.body.host || '').trim(),
      port = Number(req.body.port || 587),
      secure = req.body.secure === true,
      user = String(req.body.user || '').trim(),
      password = resolveSmtpPassword({ host, port, secure, user, password: String(req.body.password || '') }, smtpConfig),
      from = String(req.body.from || '').trim(),
      testEmail = String(req.body.testEmail || '')
        .trim()
        .toLowerCase();
    if (
      !host ||
      host.length > 255 ||
      /[\r\n\0]/.test(host) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      /[\r\n\0]/.test(user) ||
      user.length > 255 ||
      password.length > 1024 ||
      /[\r\n\0]/.test(from) ||
      from.length > 254 ||
      !validEmailAddress(testEmail)
    )
      return res
        .status(400)
        .json({ error: 'Revisa el host, puerto, seguridad, usuario, remitente y correo de prueba.' });
    if (Boolean(user) !== Boolean(password))
      return res
        .status(400)
        .json({ error: 'Completa tanto el usuario SMTP como su contraseña, o deja ambos vacíos.' });
    if (!validEmailAddress(senderEmailAddress(from)))
      return res.status(400).json({ error: 'El remitente debe contener un correo válido.' });
    const nextConfig = { host, port, secure, user, password, from },
      transport = buildMailer(nextConfig);
    if (!transport) return res.status(400).json({ error: 'Los datos SMTP están incompletos.' });
    await transport.verify();
    await transport.sendMail({
      from,
      to: testEmail,
      subject: 'Teralth Wiki SMTP test',
      text: 'This is a test message confirming that Teralth Wiki can send email with this SMTP configuration.',
    });
    const proof = crypto.randomBytes(32).toString('base64url'),
      proofData = {
        signature: smtpSignature({ ...nextConfig, testEmail }),
        expires: Date.now() + 5 * 60 * 1000,
      };
    smtpProofs.set(req.sessionID, { proof, ...proofData });
    res.json({ ok: true, proof, expiresIn: 300 });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    const details = redactDiagnostic(error, [
      req.body?.host,
      req.body?.user,
      req.body?.password,
      smtpConfig.password,
      req.body?.from,
      req.body?.testEmail,
    ]);
    const code =
        String(error?.code || error?.name || 'SMTP_ERROR')
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 80) || 'SMTP_ERROR',
      command = String(error?.command || '')
        .replace(/[^A-Za-z0-9_-]/g, '')
        .slice(0, 40),
      responseCode = Number.isInteger(Number(error?.responseCode)) ? Number(error.responseCode) : undefined;
    console.error(
      '[Teralth Wiki] SMTP test failed',
      JSON.stringify({ code, command, responseCode, details }),
    );
    res.status(502).json({ error: 'No se pudo verificar SMTP ni enviar el correo de prueba.', details });
  }
});
app.put('/api/admin/smtp', auth, primaryAdminOnly, async (req, res, next) => {
  try {
    if (req.body.enabled === false) {
      const { password, ...fields } = smtpConfig;
      await query(
        "INSERT INTO settings (setting_key,setting_value) VALUES ('smtp',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
        [JSON.stringify({ ...fields, enabled: false, passwordEncrypted: password ? encryptSmtpPassword(password) : '' })],
      );
      smtpConfig = { ...smtpConfig, enabled: false };
      mailer = null;
      smtpProofs.delete(req.sessionID);
      return res.json({ ok: true });
    }
    const host = String(req.body.host || '').trim(),
      port = Number(req.body.port || 587),
      secure = req.body.secure === true,
      user = String(req.body.user || '').trim(),
      password = resolveSmtpPassword({ host, port, secure, user, password: String(req.body.password || '') }, smtpConfig),
      from = String(req.body.from || '').trim(),
      testEmail = String(req.body.testEmail || '')
        .trim()
        .toLowerCase(),
      proof = smtpProofs.get(req.sessionID),
      nextConfig = { host, port, secure, user, password, from };
    if (
      !proof ||
      proof.proof !== String(req.body.proof || '') ||
      proof.expires < Date.now() ||
      proof.signature !== smtpSignature({ ...nextConfig, testEmail })
    )
      return res
        .status(428)
        .json({
          error: 'Primero realiza y confirma el envío de un correo de prueba con estos mismos valores.',
        });
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('smtp',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [
        JSON.stringify({
          host,
          port,
          secure,
          user,
          from,
          passwordEncrypted: password ? encryptSmtpPassword(password) : '',
        }),
      ],
    );
    smtpConfig = nextConfig;
    mailer = buildMailer(smtpConfig);
    smtpProofs.delete(req.sessionID);
    res.json({
      ok: true,
      smtp: {
        host,
        port,
        secure,
        user,
        from,
        passwordConfigured: Boolean(password),
        configured: Boolean(mailer),
      },
    });
  } catch (error) {
    next(error);
  }
});
app.delete('/api/admin/users/:id', auth, requirePermission('users.delete'), async (req, res, next) => {
  let conn;
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Usuario no válido.' });
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.execute('SELECT id,is_primary_admin FROM users WHERE id=? FOR UPDATE', [id]);
    if (!rows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }
    if (rows[0].is_primary_admin) {
      await conn.rollback();
      return res.status(403).json({ error: 'La cuenta principal del sitio no se puede eliminar.' });
    }
    await conn.execute('DELETE FROM oauth_identities WHERE user_id=?', [id]);
    await conn.execute('DELETE FROM user_profiles WHERE user_id=?', [id]);
    await conn.execute('DELETE FROM profile_email_changes WHERE user_id=?', [id]);
    await conn.execute('DELETE FROM profile_feed WHERE user_id=? OR author_id=?', [id,id]);
    await conn.execute('DELETE FROM profile_follows WHERE follower_id=? OR followed_id=?', [id,id]);
    for (const table of ['profile_activity','profile_images','public_profiles','profile_username_changes']) await conn.execute('DELETE FROM ' + table + ' WHERE user_id=?', [id]);
    await conn.execute('DELETE FROM user_passkeys WHERE user_id=?', [id]);
    await conn.execute('DELETE FROM passkey_challenges WHERE user_id=?', [id]);
    await conn.execute('DELETE FROM users WHERE id=?', [id]);
    await conn.commit();
    await invalidateUserSessions(id);
    if (id === Number(req.session.user.id))
      return req.session.destroy((error) =>
        error
          ? next(error)
          : res
              .clearCookie('teralth.sid', {
                httpOnly: true,
                sameSite: 'strict',
                secure: process.env.NODE_ENV === 'production',
              })
              .json({ ok: true, selfDeleted: true }),
      );
    res.json({ ok: true });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    next(error);
  } finally {
    conn?.release();
  }
});
app.post(
  '/api/admin/users/:id/reset-password',
  auth,
  adminRecoveryLimiter,
  requirePermission('users.reset_password'),
  async (req, res, next) => {
    let conn;
    try {
      if (!mailer)
        return res
          .status(503)
          .json({ error: 'SMTP debe estar configurado para enviar una contraseña temporal.' });
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Usuario no válido.' });
      const [rows] = await query('SELECT id,email,username,is_primary_admin FROM users WHERE id=?', [id]);
      const user = rows[0];
      if (!user) return res.status(404).json({ error: 'Usuario no encontrado.' });
      if (user.is_primary_admin)
        return res
          .status(403)
          .json({ error: 'La recuperación administrativa de esta cuenta está desactivada.' });
      const temporaryPassword = generateTemporaryPassword(),
        passwordHash = await bcrypt.hash(temporaryPassword, 12);
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const [oldRows] = await conn.execute(
        'SELECT password_hash,previous_password_hash,must_change_password FROM users WHERE id=? FOR UPDATE',
        [id],
      );
      const prior = oldRows[0];
      const previousHash =
        prior.must_change_password && prior.previous_password_hash
          ? prior.previous_password_hash
          : prior.password_hash;
      await conn.execute(
        'UPDATE users SET previous_password_hash=?,password_hash=?,must_change_password=TRUE,temporary_password_expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 HOUR) WHERE id=?',
        [previousHash, passwordHash, id],
      );
      const date = new Intl.DateTimeFormat('es-EC', {
          dateStyle: 'long',
          timeZone: backupTimeZone,
        }).format(new Date()),
        hour = new Intl.DateTimeFormat('es-EC', { timeStyle: 'short', timeZone: backupTimeZone }).format(
          new Date(),
        ),
        expiresAt = new Intl.DateTimeFormat('es-EC', {
          dateStyle: 'short',
          timeStyle: 'short',
          timeZone: backupTimeZone,
        }).format(new Date(Date.now() + 3600000));
      await enqueueMail(
        user.email,
        'Temporary password',
        emailTemplate('temporary_password.html', {
          username: user.username,
          email: user.email,
          date,
          hour,
          temporary_password: temporaryPassword,
          expires_at: expiresAt,
        }),
        conn,
      );
      await conn.commit();
      await invalidateUserSessions(id);
      res.json({ ok: true });
    } catch (error) {
      if (conn) await conn.rollback().catch(() => {});
      next(error);
    } finally {
      conn?.release();
    }
  },
);
app.get(
  '/api/admin/users',
  auth,
  requireAnyPermission(['users.edit', 'users.delete', 'users.role', 'users.reset_password']),
  async (req, res, next) => {
    try {
      res.json({
        users: await query(
          'SELECT u.id,u.email,u.username,u.role,u.verified_at,u.created_at,u.is_primary_admin AS isPrimaryAdmin,p.avatar FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id ORDER BY u.created_at DESC',
        ),
        roles: await getRoleCatalog(),
      });
    } catch (e) {
      next(e);
    }
  },
);
app.patch('/api/admin/users/:id/role', auth, requirePermission('users.role'), async (req, res, next) => {
  try {
    const roleKey = String(req.body.roleKey || '');
    if (roleKey.length < 1 || roleKey.length > 64) return res.status(400).json({ error: 'Rol no válido.' });
    const targetId = Number(req.params.id);
    const [target] = await query('SELECT id,is_primary_admin FROM users WHERE id=?', [targetId]);
    if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (target.is_primary_admin)
      return res.status(403).json({ error: 'El rol de la cuenta principal no se puede modificar.' });
    const [role] = await query('SELECT role_key,permissions FROM roles WHERE role_key=?', [roleKey]);
    if (!role) return res.status(400).json({ error: 'Selecciona un rol existente.' });
    const [actor] = await query(
      'SELECT u.role,u.is_primary_admin,r.permissions FROM users u LEFT JOIN roles r ON r.role_key=u.role WHERE u.id=?',
      [req.session.user.id],
    );
    const actorPermissions =
        actor?.is_primary_admin || actor?.role === 'administrator'
          ? rolePermissionsDefault
          : actor?.permissions
            ? json(actor.permissions)
            : [],
      targetPermissions = json(role.permissions);
    if (targetPermissions.some((permission) => !actorPermissions.includes(permission)))
      return res.status(403).json({ error: 'No puedes asignar un rol con permisos superiores a los tuyos.' });
    const [result] = await pool.execute('UPDATE users SET role=? WHERE id=? AND verified_at IS NOT NULL', [
      roleKey,
      targetId,
    ]);
    if (!result.affectedRows)
      return res.status(404).json({ error: 'Usuario no verificado o no encontrado.' });
    if (targetId === Number(req.session.user.id)) {
      const previousTwoFactorBinding = req.session.twoFactorBinding;
      const previousCredentialBinding = req.session.credentialBinding;
      const rememberMe = req.session.rememberMe === true;
      await invalidateUserSessions(targetId);
      await new Promise((resolve, reject) =>
        req.session.regenerate((error) => (error ? reject(error) : resolve())),
      );
      req.session.rememberMe = rememberMe;
      const [updated] = await query(
        'SELECT id,email,username,role,is_primary_admin,must_change_password,two_factor_secret FROM users WHERE id=?',
        [targetId],
      );
      req.session.user = userView(updated);
      persistAuthenticatedSession(req.session);
      req.session.credentialBinding = previousCredentialBinding;
      if (previousTwoFactorBinding) req.session.twoFactorBinding = previousTwoFactorBinding;
      req.session.csrfToken = token();
      await new Promise((resolve, reject) =>
        req.session.save((error) => (error ? reject(error) : resolve())),
      );
      return res.json({ ok: true, csrfToken: req.session.csrfToken, user: await publicUserView(updated) });
    }
    await invalidateUserSessions(targetId);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
async function editableLanguageCode(code) {
  if (!validLanguageCode(code) || ['en', 'es'].includes(code.toLowerCase())) return null;
  const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='language_catalog'");
  const catalog = row ? json(row.setting_value) : [];
  return catalog.find((item) => item.code.toLowerCase() === code.toLowerCase())?.code || null;
}
app.get(
  '/api/admin/languages/:code/translations',
  auth,
  requirePermission('languages.edit'),
  async (req, res, next) => {
    try {
      const code = await editableLanguageCode(String(req.params.code));
      if (!code) return res.status(403).json({ error: 'Este idioma no se puede editar.' });
      const dictionary = JSON.parse(await fs.promises.readFile(languageFile(code), 'utf8'));
      if (!dictionary || typeof dictionary !== 'object' || Array.isArray(dictionary))
        return res.status(500).json({ error: 'El archivo de idioma no tiene un formato válido.' });
      res.json({
        code,
        translations: Object.fromEntries(
          Object.entries(dictionary).filter(([key, value]) => key !== '_meta' && typeof value === 'string'),
        ),
      });
    } catch (error) {
      if (error.code === 'ENOENT')
        return res.status(404).json({ error: 'No existe el archivo JSON de este idioma.' });
      next(error);
    }
  },
);
app.put(
  '/api/admin/languages/:code/translations',
  auth,
  requirePermission('languages.edit'),
  async (req, res, next) => {
    try {
      const code = await editableLanguageCode(String(req.params.code));
      if (!code) return res.status(403).json({ error: 'Este idioma no se puede editar.' });
      const file = languageFile(code),
        dictionary = JSON.parse(await fs.promises.readFile(file, 'utf8')),
        submitted = req.body.translations;
      if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted))
        return res.status(400).json({ error: 'Las traducciones enviadas no tienen un formato válido.' });
      const keys = Object.keys(dictionary).filter(
          (key) => key !== '_meta' && typeof dictionary[key] === 'string',
        ),
        submittedKeys = Object.keys(submitted);
      if (
        keys.length > 1000 ||
        submittedKeys.length !== keys.length ||
        keys.some((key) => !Object.prototype.hasOwnProperty.call(submitted, key))
      )
        return res.status(400).json({ error: 'El conjunto de claves no coincide con el archivo de idioma.' });
      for (const key of keys)
        if (typeof submitted[key] !== 'string' || submitted[key].length > 12000)
          return res
            .status(400)
            .json({ error: 'Cada traducción debe ser texto y no superar 12 000 caracteres.' });
      const output = {
        ...dictionary,
        ...Object.fromEntries(keys.map((key) => [key, submitted[key]])),
        _meta: { ...(dictionary._meta || {}), code },
      };
      const temporary = file + '.tmp-' + crypto.randomUUID();
      await fs.promises.writeFile(temporary, JSON.stringify(output, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o640,
      });
      await fs.promises.rename(temporary, file);
      res.json({ ok: true, code, updatedKeys: keys.length });
    } catch (error) {
      if (error.code === 'ENOENT')
        return res.status(404).json({ error: 'No existe el archivo JSON de este idioma.' });
      next(error);
    }
  },
);
app.put('/api/admin/languages', auth, async (req, res, next) => {
  try {
    const languages = req.body.languages;
    if (!Array.isArray(languages) || languages.length < 2 || languages.length > 30)
      return res.status(400).json({ error: 'Agrega entre 2 y 30 idiomas.' });
    const codes = new Set();
    for (const entry of languages) {
      if (
        !entry ||
        !validLanguageCode(entry.code) ||
        typeof entry.name !== 'string' ||
        !entry.name.trim() ||
        entry.name.trim().length > 80 ||
        typeof entry.enabled !== 'boolean'
      )
        return res.status(400).json({ error: 'Revisa el código, nombre y estado de cada idioma.' });
      const normalized = entry.code.toLowerCase();
      if (codes.has(normalized)) return res.status(400).json({ error: 'Hay códigos de idioma duplicados.' });
      codes.add(normalized);
    }
    const hasEnglish = languages.some((item) => item.code.toLowerCase() === 'en' && item.enabled),
      hasSpanish = languages.some((item) => item.code.toLowerCase() === 'es' && item.enabled);
    if (!hasEnglish || !hasSpanish)
      return res.status(400).json({ error: 'English and Spanish must remain enabled.' });
    const [priorRow] = await query("SELECT setting_value FROM settings WHERE setting_key='language_catalog'");
    const priorCatalog = priorRow ? json(priorRow.setting_value) : [];
    for (const item of languages) {
      const permission = languageMutationPermission(item, languages, priorCatalog);
      if (permission === 'invalid')
        return res
          .status(400)
          .json({ error: 'El idioma anterior debe quitarse del catálogo al renombrar.' });
      if (permission === 'create' && !(await canUser(req.session.user.id, 'languages.create')))
        return res.status(403).json({ error: 'No tienes permiso para crear idiomas.' });
      if (permission === 'edit' && !(await canUser(req.session.user.id, 'languages.edit')))
        return res.status(403).json({ error: 'No tienes permiso para editar idiomas.' });
    }
    for (const old of priorCatalog)
      if (
        !languages.some((item) => item.code.toLowerCase() === old.code.toLowerCase()) &&
        !(await canUser(req.session.user.id, 'languages.delete'))
      )
        return res.status(403).json({ error: 'No tienes permiso para eliminar idiomas.' });
    if (
      languages.some(
        (item) => item.previousCode && !priorCatalog.some((old) => old.code === item.previousCode),
      )
    )
      return res.status(400).json({ error: 'Un código de idioma anterior no es válido.' });
    const prepared = languages.map((item) => ({
      code: ['en', 'es'].includes(item.code.toLowerCase()) ? item.code.toLowerCase() : item.code.trim(),
      name: item.name.trim(),
      enabled: ['en', 'es'].includes(item.code.toLowerCase()) ? true : item.enabled,
      previousCode: String(item.previousCode || '').trim(),
    }));
    for (const item of prepared) {
      const previous = item.previousCode && priorCatalog.find((old) => old.code === item.previousCode);
      await writeLanguageFile(item, previous && previous.code !== item.code ? previous.code : '');
    }
    const active = prepared.filter((item) => item.enabled).map((item) => item.code),
      catalog = prepared.map(({ code, name, enabled }) => ({ code, name, enabled }));
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('language_catalog',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [JSON.stringify(catalog)],
    );
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('languages',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [JSON.stringify(active)],
    );
    for (const item of prepared) {
      if (!item.previousCode || item.previousCode === item.code) continue;
      for (const row of await query('SELECT id,titles,content FROM pages')) {
        let titles = Object.assign(Object.create(null), json(row.titles)),
          content = Object.assign(Object.create(null), json(row.content)),
          changed = false;
        if (Object.prototype.hasOwnProperty.call(titles, item.previousCode)) {
          titles[item.code] = titles[item.previousCode]; // codeql[js/remote-property-injection] Both language codes are validated and titles has a null prototype.
          delete titles[item.previousCode]; // codeql[js/remote-property-injection] Both language codes are validated and titles has a null prototype.
          changed = true;
        }
        if (Object.prototype.hasOwnProperty.call(content, item.previousCode)) {
          content[item.code] = content[item.previousCode]; // codeql[js/remote-property-injection] Both language codes are validated and content has a null prototype.
          delete content[item.previousCode]; // codeql[js/remote-property-injection] Both language codes are validated and content has a null prototype.
          changed = true;
        }
        if (changed)
          await query('UPDATE pages SET titles=?,content=? WHERE id=?', [
            JSON.stringify(titles),
            JSON.stringify(content),
            row.id,
          ]);
      }
      for (const row of await query('SELECT id,names FROM categories')) {
        const names = Object.assign(Object.create(null), json(row.names));
        if (Object.prototype.hasOwnProperty.call(names, item.previousCode)) {
          names[item.code] = names[item.previousCode]; // codeql[js/remote-property-injection] Both language codes are validated and names has a null prototype.
          delete names[item.previousCode]; // codeql[js/remote-property-injection] Both language codes are validated and names has a null prototype.
          await query('UPDATE categories SET names=? WHERE id=?', [JSON.stringify(names), row.id]);
        }
      }
    }
    for (const old of priorCatalog) {
      if (!validLanguageCode(old.code) || ['en', 'es'].includes(String(old.code).toLowerCase())) continue;
      if (!prepared.some((item) => item.code.toLowerCase() === String(old.code).toLowerCase()))
        await fs.promises.unlink(languageFile(old.code)).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
        });
    }
    for (const item of prepared) {
      if (
        item.previousCode &&
        validLanguageCode(item.previousCode) &&
        item.previousCode.toLowerCase() !== item.code.toLowerCase() &&
        !['en', 'es'].includes(item.previousCode.toLowerCase()) &&
        !prepared.some((other) => other.code.toLowerCase() === item.previousCode.toLowerCase())
      )
        await fs.promises.unlink(languageFile(item.previousCode)).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
        });
    }
    res.json({ ok: true, languages: active, languageCatalog: catalog });
  } catch (e) {
    next(e);
  }
});
app.patch('/api/admin/spaces/:slug/logo', auth, requirePermission('spaces.edit'), async (req, res, next) => {
  try {
    const slug = spaceSlugify(req.params.slug),
      logo = String(req.body.logo || '');
    if (!slug || (logo && !/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(png|jpg|gif|webp)$/.test(logo)))
      return res.status(400).json({ error: 'El logotipo del espacio no es válido.' });
    const [spaces] = await query('SELECT slug FROM spaces WHERE slug=?', [slug]);
    if (!spaces.length) return res.status(404).json({ error: 'Espacio de documentación no encontrado.' });
    await query('UPDATE spaces SET logo=? WHERE slug=?', [logo, slug]);
    res.json({ ok: true, logo });
  } catch (error) {
    next(error);
  }
});
app.put('/api/admin/settings', auth, async (req, res, next) => {
  try {
    const [siteRow] = await query("SELECT setting_value FROM settings WHERE setting_key='site'");
    const oldSite = siteRow ? json(siteRow.setting_value) : {};
    const { spaces, supportUrl } = req.body,
      name = req.body.name === undefined ? String(oldSite.name || process.env.SITE_NAME || 'Teralth Wiki') : req.body.name,
      logo = req.body.logo === undefined ? oldSite.logo || '' : req.body.logo,
      pageTitle = req.body.pageTitle,
      favicon = req.body.favicon,
      sidebarLabel = req.body.sidebarLabel;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 120 ||
      (spaces !== undefined && (!Array.isArray(spaces) || spaces.length > 100)) ||
      (pageTitle !== undefined &&
        (typeof pageTitle !== 'string' || !pageTitle.trim() || pageTitle.trim().length > 120)) ||
      (favicon !== undefined && typeof favicon !== 'string') ||
      (sidebarLabel !== undefined &&
        (typeof sidebarLabel !== 'string' || !sidebarLabel.trim() || sidebarLabel.trim().length > 80))
    )
      return res
        .status(400)
        .json({ error: 'Revisa los nombres del sitio, el título de página y la lista de espacios.' });
    const preUsedSlugs = new Set(),
      preReserved = new Set(['api', 'login', 'register', 'reset', 'admin', 'verify', 'media', 'profile', 'user', 'auth', 'two-factor', 'two-factor-setup']);
    for (const sp of spaces || []) {
      if (!sp || typeof sp !== 'object' || Array.isArray(sp))
        return res.status(400).json({ error: 'Uno de los espacios no es válido o está duplicado.' });
      const normalized = spaceSlugify(sp.slug || sp.name);
      if (
        (sp.icon !== 'none' && !validFontAwesomeIcon(String(sp.icon || 'fa-book-open'))) ||
        (String(sp.logo || '') && !/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|jpg|gif|webp)$/.test(String(sp.logo)))
      )
        return res
          .status(400)
          .json({ error: 'Cada espacio debe usar un ícono Font Awesome válido o una imagen local subida.' });
      if (
        !normalized ||
        preReserved.has(normalized.toLowerCase()) ||
        preUsedSlugs.has(normalized) ||
        typeof sp.name !== 'string' ||
        !sp.name.trim() ||
        sp.name.length > 120
      )
        return res.status(400).json({ error: 'Uno de los espacios no es válido o está duplicado.' });
      preUsedSlugs.add(normalized);
    }
    const options = normalizeSiteOptions(req.body, oldSite);
    if (req.body.timeZone !== undefined) {
      if (!(await canUser(req.session.user.id, 'settings.identity'))) return res.status(403).json({ error: 'You cannot change the site time zone.' });
      if (!backupTimeZones.includes(req.body.timeZone)) return res.status(400).json({ error: 'Invalid time zone.' });
      options.timeZone = req.body.timeZone;
    }
    if (req.body.wipContent !== undefined) {
      if (!(await canUser(req.session.user.id, 'settings.identity'))) return res.status(403).json({ error: 'You cannot change maintenance content.' });
      const value = req.body.wipContent, languages = await languageKeys();
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.entries(value).some(([key, content]) => !languages.includes(key) || typeof content !== 'string' || content.length > 100000)) return res.status(400).json({ error: 'Invalid maintenance content.' });
      options.wipContent = Object.fromEntries(Object.entries(value).map(([key, content]) => [key, clean(content)]));
    }
    const normalizedSupportUrl = normalizeSupportUrl(supportUrl === undefined ? String(oldSite.supportUrl || '') : supportUrl);
    const normalizedPageTitle = name.trim(),
      normalizedFavicon = String(
        favicon === undefined ? oldSite.favicon || '/assets/favicon.svg' : favicon,
      ).trim();
    if (
      normalizedFavicon !== '/assets/favicon.svg' &&
      !/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|jpg|gif|webp)$/.test(normalizedFavicon)
    )
      return res.status(400).json({ error: 'Sube un favicon local válido o elige el icono predeterminado.' });
    if (
      (name.trim() !== String(oldSite.name || '') ||
        String(logo || '') !== String(oldSite.logo || '') ||
        normalizedFavicon !== String(oldSite.favicon || '/assets/favicon.svg')) &&
      !(await canUser(req.session.user.id, 'settings.identity'))
    )
      return res.status(403).json({ error: 'No tienes permiso para cambiar la identidad del sitio.' });
    if (
      (normalizedSupportUrl !== String(oldSite.supportUrl || '') ||
        JSON.stringify(options.support || null) !== JSON.stringify(oldSite.support || null)) &&
      !(await canUser(req.session.user.id, 'settings.support'))
    )
      return res.status(403).json({ error: 'No tienes permiso para cambiar el bloque de soporte.' });
    if (
      JSON.stringify(options.seo || null) !== JSON.stringify(oldSite.seo || null) &&
      !(await canUser(req.session.user.id, 'settings.seo'))
    )
      return res.status(403).json({ error: 'No tienes permiso para cambiar el SEO.' });
    if (
      sidebarLabel !== undefined &&
      sidebarLabel.trim() !== String(oldSite.sidebarLabel || 'Documentation') &&
      !(await canUser(req.session.user.id, 'settings.sidebar_label'))
    )
      return res
        .status(403)
        .json({ error: 'No tienes permiso para cambiar el contenido del pie de página.' });
    if (spaces !== undefined) {
      const oldSpaces = await query('SELECT slug,name,icon,logo,sort_order FROM spaces');
      const oldSpaceMap = new Map(oldSpaces.map((item) => [item.slug, item]));
      const nextSpaceMap = new Map(spaces.map((item) => [spaceSlugify(item.slug || item.name), item]));
      for (const [slug, item] of nextSpaceMap) {
        const old = oldSpaceMap.get(slug);
        if (!old && !(await canUser(req.session.user.id, 'spaces.create')))
          return res.status(403).json({ error: 'No tienes permiso para crear espacios de documentación.' });
        if (
          old &&
          (old.name !== String(item.name || '').trim() ||
            old.icon !== String(item.icon || 'fa-book-open') ||
            String(old.logo || '') !== String(item.logo || '') ||
            Number(old.sort_order) !== spaces.indexOf(item)) &&
          !(await canUser(req.session.user.id, 'spaces.edit'))
        )
          return res.status(403).json({ error: 'No tienes permiso para editar espacios de documentación.' });
      }
      for (const old of oldSpaces)
        if (
          old.slug !== 'main' &&
          !nextSpaceMap.has(old.slug) &&
          !(await canUser(req.session.user.id, 'spaces.delete'))
        )
          return res.status(403).json({ error: 'No tienes permiso para eliminar espacios de documentación.' });
    }
    await query(
      "INSERT INTO settings (setting_key,setting_value) VALUES ('site',?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)",
      [
        JSON.stringify({
          ...oldSite,
          name: name.trim(),
          pageTitle: normalizedPageTitle,
          logo: String(logo || '').slice(0, 500),
          favicon: normalizedFavicon,
          supportUrl: normalizedSupportUrl,
          sidebarLabel:
            sidebarLabel === undefined
              ? String(oldSite.sidebarLabel || 'Documentation')
              : sidebarLabel.trim(),
          ...options,
        }),
      ],
    );
    if (options.timeZone && options.timeZone !== backupTimeZone) {
      backupTimeZone = options.timeZone;
      scheduleBackupJob();
    }
    if (spaces !== undefined) {
      const usedSlugs = new Set();
      const reserved = new Set(['api', 'login', 'register', 'reset', 'admin', 'verify', 'media', 'profile', 'user', 'auth', 'two-factor', 'two-factor-setup']);
      for (let i = 0; i < spaces.length; i++) {
        const sp = spaces[i],
          slug = spaceSlugify(sp.slug || sp.name);
        if (
          !slug ||
          reserved.has(slug.toLowerCase()) ||
          usedSlugs.has(slug) ||
          typeof sp.name !== 'string' ||
          !sp.name.trim() ||
          sp.name.length > 120
        )
          return res.status(400).json({ error: 'Uno de los espacios no es válido o está duplicado.' });
        usedSlugs.add(slug);
        const spaceLogo = String(sp.logo || '');
        if (spaceLogo && !/^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(png|jpg|gif|webp)$/.test(spaceLogo))
          return res.status(400).json({ error: 'El logotipo del espacio debe ser una imagen local subida.' });
        await query(
          'INSERT INTO spaces (slug,name,icon,logo,sort_order) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),icon=VALUES(icon),logo=VALUES(logo),sort_order=VALUES(sort_order)',
          [slug, sp.name.trim(), String(sp.icon || 'fa-book-open').slice(0, 80), spaceLogo.slice(0, 500), i],
        );
      }
      const allowed = new Set(spaces.map((sp) => spaceSlugify(sp.slug || sp.name)));
      for (const row of await query('SELECT slug FROM spaces'))
        if (row.slug !== 'main' && !allowed.has(row.slug))
          await query('DELETE FROM spaces WHERE slug=?', [row.slug]);
    }
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
app.post('/api/admin/pages/import-markdown', auth, requirePermission('pages.create_edit'), (req, res, next) => {
  try { res.json(importMarkdown(req.body?.markdown, clean)); }
  catch (error) {
    if (error instanceof MarkdownImportError) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});
app.post('/api/admin/pages/preview', auth, requireAnyPermission(['pages.create_edit','settings.identity']), async (req, res, next) => {
  if (typeof req.body?.html !== 'string') return res.status(400).json({ error: 'Invalid page preview.' });
  if (Buffer.byteLength(req.body.html, 'utf8') > 2 * 1024 * 1024) return res.status(413).json({ error: 'The page preview is too large.' });
  try { res.set('Cache-Control', 'private, no-store').json({ html: editorContent.cleanContent(req.body.html, { internalNotes: req.body.showInternalNotes === true && (await editorCapabilities(req)).internalNotes }) }); }
  catch (error) { next(error); }
});
app.put('/api/admin/pages/:slug', auth, requirePermission('pages.create_edit'), async (req, res, next) => {
  const space = activeSpace(req);
  let slug = '';
  try {
    slug = slugify(req.params.slug);
    const publication = publicationInput(req.body);
    const titles = req.body.titles,
      content = req.body.content || {},
      pageType = req.body.pageType === 'redirect' ? 'redirect' : 'content',
      redirectUrl = String(req.body.redirectUrl || '').trim();
    if (
      !slug ||
      !titles ||
      typeof titles !== 'object' ||
      Array.isArray(titles) ||
      !content ||
      typeof content !== 'object' ||
      Array.isArray(content)
    )
      return res.status(400).json({ error: 'La página no tiene un nombre o contenido válido.' });
    const languages = await languageKeys(),
      keys = Object.keys(titles);
    if (
      keys.some(
        (language) =>
          !validLanguageCode(language) ||
          !languages.includes(language) ||
          typeof titles[language] !== 'string' ||
          titles[language].length > 150,
      ) ||
      !Object.values(titles).some((value) => value.trim())
    )
      return res.status(400).json({ error: 'Completa al menos un título en un idioma activo.' });
    let safeRedirect = null;
    if (pageType === 'redirect') {
      if (!redirectUrl || redirectUrl.length > 2048)
        return res.status(400).json({ error: 'Ingresa una URL de redirección válida.' });
      try {
        const target = new URL(redirectUrl, 'https://wiki.invalid');
        if (!['http:', 'https:'].includes(target.protocol) || redirectUrl.startsWith('//')) throw new Error();
        safeRedirect = redirectUrl;
      } catch {
        return res.status(400).json({ error: 'La URL debe usar http://, https:// o una ruta local válida.' });
      }
    } else if (
      Object.entries(content).some(
        ([language, value]) =>
          !validLanguageCode(language) || !languages.includes(language) || typeof value !== 'string',
      ) ||
      (publication.status !== 'draft' && !Object.values(content).some((value) => value.trim()))
    )
      return res.status(400).json({ error: 'Agrega contenido en al menos un idioma activo.' });
    const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
    if (categoryId) {
      const [category] = await query('SELECT id FROM categories WHERE id=? AND space_slug=?', [
        categoryId,
        space,
      ]);
      if (!category) return res.status(400).json({ error: 'La categoría no pertenece a esta wiki.' });
    }
    const caps = await editorCapabilities(req);
    let safeContent =
      pageType === 'content'
        ? editorContent.prepareContent({}, content, caps.internalNotes)
        : {};
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existingRows] = await connection.execute(
        'SELECT id,space_slug,slug,category_id,icon,page_type,redirect_url,sort_order,titles,content,publication_status,is_wip,tags,updated_by,updated_at FROM pages WHERE space_slug=? AND slug=? LIMIT 1 FOR UPDATE',
        [space, slug],
      );
      safeContent = editorContent.prepareContent(existingRows[0]?.content || {}, pageType === 'content' ? content : {}, caps.internalNotes);
      editorContent.assertFrameChanges(existingRows[0]?.content || {}, safeContent, caps.iframe);
      if (existingRows[0])
        await capturePageRevision(connection, existingRows[0], req.session.user.id);
      await connection.execute(
        'INSERT INTO pages (space_slug,category_id,slug,icon,page_type,redirect_url,titles,content,updated_by,publication_status,is_wip,tags) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE publication_status=VALUES(publication_status),is_wip=VALUES(is_wip),tags=VALUES(tags), category_id=VALUES(category_id),icon=VALUES(icon),page_type=VALUES(page_type),redirect_url=VALUES(redirect_url),titles=VALUES(titles),content=VALUES(content),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP()',
        [
          space,
          categoryId,
          slug,
          String(req.body.icon || 'fa-file-lines').slice(0, 80),
          pageType,
          safeRedirect,
          JSON.stringify(titles),
          JSON.stringify(safeContent),
          req.session.user.id,
          publication.status, publication.isWip, JSON.stringify(publication.tags),
        ],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    const [saved] = await query(
      'SELECT id,slug,space_slug,titles,content,updated_at FROM pages WHERE space_slug=? AND slug=? LIMIT 1',
      [space, slug],
    );
    if (!saved)
      throw Object.assign(new Error('Page write could not be confirmed'), {
        code: 'PAGE_WRITE_NOT_CONFIRMED',
      });
    res
      .set('Cache-Control', 'private, no-store')
      .json({
        ok: true,
        slug: saved.slug,
        space: saved.space_slug,
        page: {
          id: Number(saved.id),
          slug: saved.slug,
          titles: json(saved.titles),
          content: editorContent.contentMap(saved.content, { internalNotes: caps.internalNotes }),
          updated_at: saved.updated_at,
        },
      });
  } catch (e) {
    console.error(
      '[Teralth Wiki] Page save failed',
      JSON.stringify({
        space,
        slug,
        code: String(e.code || e.name || 'Error'),
        status: Number(e.status) || 500,
      }),
    );
    next(e);
  }
});
app.get(
  '/api/admin/pages/:slug/revisions',
  auth,
  requirePermission('pages.create_edit'),
  async (req, res, next) => {
    try {
      const revisions = await query(
        'SELECT r.id,r.revision_at,r.page_updated_at,r.revision_by,u.username AS revision_by_name FROM page_revisions r LEFT JOIN users u ON u.id=r.revision_by WHERE r.space_slug=? AND r.page_slug=? ORDER BY r.id DESC LIMIT 100',
        [activeSpace(req), slugify(req.params.slug)],
      );
      res.set('Cache-Control', 'private, no-store').json({ revisions });
    } catch (error) {
      next(error);
    }
  },
);
app.put(
  '/api/admin/pages/:slug/revisions/:revisionId/restore',
  auth,
  requirePermission('pages.create_edit'),
  async (req, res, next) => {
    const space = activeSpace(req);
    const slug = slugify(req.params.slug);
    const revisionId = String(req.params.revisionId);
    if (!slug || !/^[1-9]\d{0,19}$/.test(revisionId))
      return res.status(400).json({ error: 'La revisión seleccionada no es válida.' });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [revisionRows] = await connection.execute(
        'SELECT * FROM page_revisions WHERE id=? AND space_slug=? AND page_slug=? LIMIT 1 FOR UPDATE',
        [revisionId, space, slug],
      );
      const revision = revisionRows[0];
      if (!revision) {
        await connection.rollback();
        return res.status(404).json({ error: 'No se encontró la revisión seleccionada.' });
      }
      const [currentRows] = await connection.execute(
        'SELECT id,space_slug,slug,category_id,icon,page_type,redirect_url,sort_order,titles,content,publication_status,is_wip,tags,updated_by,updated_at FROM pages WHERE space_slug=? AND slug=? LIMIT 1 FOR UPDATE',
        [space, slug],
      );
      if (currentRows[0])
        await capturePageRevision(connection, currentRows[0], req.session.user.id);

      let categoryId = revision.category_id;
      if (categoryId) {
        const [categoryRows] = await connection.execute(
          'SELECT id FROM categories WHERE id=? AND space_slug=? LIMIT 1',
          [categoryId, space],
        );
        if (!categoryRows[0]) categoryId = null;
      }
      const titles = json(revision.titles);
      const caps = await editorCapabilities(req);
      const content = caps.internalNotes
        ? editorContent.contentMap(revision.content, { internalNotes: true })
        : editorContent.prepareContent(currentRows[0]?.content || {}, safePageContent(revision.content), false);
      editorContent.assertFrameChanges(currentRows[0]?.content || {}, content, caps.iframe);
      await connection.execute(
        'INSERT INTO pages (space_slug,category_id,slug,icon,page_type,redirect_url,sort_order,titles,content,updated_by,publication_status,is_wip,tags) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE publication_status=VALUES(publication_status),is_wip=VALUES(is_wip),tags=VALUES(tags), category_id=VALUES(category_id),icon=VALUES(icon),page_type=VALUES(page_type),redirect_url=VALUES(redirect_url),sort_order=VALUES(sort_order),titles=VALUES(titles),content=VALUES(content),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP()',
        [
          space,
          categoryId,
          slug,
          revision.icon,
          revision.page_type,
          revision.redirect_url,
          revision.sort_order,
          JSON.stringify(titles),
          JSON.stringify(content),
          req.session.user.id,
          revision.publication_status || 'published', Number(revision.is_wip) || 0, typeof revision.tags === 'string' ? revision.tags : JSON.stringify(revision.tags || []),
        ],
      );
      await connection.commit();
      res.set('Cache-Control', 'private, no-store').json({ ok: true, slug, space });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  },
);
app.put('/api/admin/home-page', auth, requirePermission('pages.create_edit'), async (req, res, next) => {
  try {
    const space = activeSpace(req),
      pageSlug = String(req.body.pageSlug || '').trim();
    if (pageSlug) {
      const slug = slugify(pageSlug),
        [page] = await query('SELECT slug FROM pages WHERE space_slug=? AND slug=?', [space, slug]);
      if (!page) return res.status(400).json({ error: 'Selecciona una página del espacio actual.' });
      await query('UPDATE spaces SET home_page_slug=? WHERE slug=?', [slug, space]);
      return res.json({ ok: true, homePageSlug: slug });
    }
    await query('UPDATE spaces SET home_page_slug=NULL WHERE slug=?', [space]);
    res.json({ ok: true, homePageSlug: null });
  } catch (e) {
    next(e);
  }
});
app.delete('/api/admin/pages/:slug', auth, requirePermission('pages.delete'), async (req, res, next) => {
  try {
    const space = activeSpace(req),
      slug = slugify(req.params.slug),
      result = await pool.execute('DELETE FROM pages WHERE space_slug=? AND slug=?', [space, slug]);
    if (!result[0].affectedRows) return res.status(404).json({ error: 'Página no encontrada.' });
    await query('UPDATE spaces SET home_page_slug=NULL WHERE slug=? AND home_page_slug=?', [space, slug]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
app.put(
  '/api/admin/navigation/order',
  auth,
  requirePermission('pages.create_edit'),
  async (req, res, next) => {
    const items = req.body.items,
      space = activeSpace(req);
    if (
      !Array.isArray(items) ||
      items.length > 500 ||
      items.some(
        (item) =>
          !item ||
          !Number.isSafeInteger(Number(item.id)) ||
          Number(item.id) < 1 ||
          (item.categoryId !== null &&
            item.categoryId !== '' &&
            (!Number.isSafeInteger(Number(item.categoryId)) || Number(item.categoryId) < 1)),
      ) ||
      new Set(items.map((item) => Number(item.id))).size !== items.length
    )
      return res.status(400).json({ error: 'El orden recibido no es válido.' });
    let conn;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const [pageRows] = await conn.execute('SELECT id FROM pages WHERE space_slug=? FOR UPDATE', [space]);
      const existing = new Set(pageRows.map((row) => Number(row.id))),
        submitted = new Set(items.map((item) => Number(item.id)));
      if (existing.size !== submitted.size || [...existing].some((id) => !submitted.has(id)))
        throw Object.assign(
          new Error('La lista de páginas cambió. Actualiza la página e inténtalo de nuevo.'),
          { status: 409 },
        );
      for (let index = 0; index < items.length; index++) {
        const item = items[index],
          categoryId = item.categoryId ? Number(item.categoryId) : null;
        if (categoryId) {
          const [categories] = await conn.execute('SELECT id FROM categories WHERE id=? AND space_slug=?', [
            categoryId,
            space,
          ]);
          if (!categories.length)
            throw Object.assign(new Error('La categoría no pertenece a esta wiki.'), { status: 400 });
        }
        await conn.execute('UPDATE pages SET sort_order=?,category_id=? WHERE id=? AND space_slug=?', [
          index,
          categoryId,
          Number(item.id),
          space,
        ]);
      }
      await conn.commit();
      res.json({ ok: true });
    } catch (error) {
      if (conn) await conn.rollback().catch(() => {});
      next(error);
    } finally {
      conn?.release();
    }
  },
);
app.post(
  '/api/admin/categories',
  auth,
  requirePermission('categories.create_edit'),
  async (req, res, next) => {
    try {
      const names = req.body.names,
        space = activeSpace(req),
        languages = await languageKeys(),
        icon = String(req.body.icon || 'fa-folder');
      if (!validStoredIcon(icon))
        return res
          .status(400)
          .json({
            error:
              'El ícono debe ser una clase Font Awesome válida o una imagen que se haya subido al servidor.',
          });
      if (
        !names ||
        typeof names !== 'object' ||
        Array.isArray(names) ||
        languages.some(
          (language) =>
            typeof names[language] !== 'string' || !names[language].trim() || names[language].length > 120,
        ) ||
        Object.entries(names).some(
          ([language, value]) =>
            !validLanguageCode(language) || typeof value !== 'string' || value.length > 120,
        )
      )
        return res.status(400).json({ error: 'Completa el nombre de la categoría en todos los idiomas.' });
      const parentId = req.body.parentId ? Number(req.body.parentId) : null;
      if (parentId) {
        const [parent] = await query('SELECT id FROM categories WHERE id=? AND space_slug=?', [
          parentId,
          space,
        ]);
        if (!parent)
          return res.status(400).json({ error: 'La categoría principal no pertenece a esta wiki.' });
      }
      const result = await pool.execute(
        'INSERT INTO categories (space_slug,parent_id,icon,names,sort_order,is_open) VALUES (?,?,?,?,?,?)',
        [
          space,
          parentId,
          icon,
          JSON.stringify(names),
          Number(req.body.order || 0),
          req.body.isOpen === false ? 0 : 1,
        ],
      );
      res.status(201).json({ id: result[0].insertId });
    } catch (e) {
      next(e);
    }
  },
);
app.delete(
  '/api/admin/categories/:id',
  auth,
  requirePermission('categories.delete'),
  async (req, res, next) => {
    try {
      const result = await pool.execute('DELETE FROM categories WHERE id=? AND space_slug=?', [
        req.params.id,
        activeSpace(req),
      ]);
      if (!result[0].affectedRows) return res.status(404).json({ error: 'Categoría no encontrada.' });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);
app.put(
  '/api/admin/categories/order',
  auth,
  requirePermission('categories.create_edit'),
  async (req, res, next) => {
    const categoryIds = req.body.categoryIds,
      space = activeSpace(req);
    if (
      !Array.isArray(categoryIds) ||
      categoryIds.length > 500 ||
      categoryIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1) ||
      new Set(categoryIds.map(Number)).size !== categoryIds.length
    )
      return res.status(400).json({ error: 'El orden de las categorías no es válido.' });
    let conn;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();
      const [rows] = await conn.execute('SELECT id FROM categories WHERE space_slug=? FOR UPDATE', [space]);
      const existing = new Set(rows.map((row) => Number(row.id))),
        submitted = new Set(categoryIds.map(Number));
      if (existing.size !== submitted.size || [...existing].some((id) => !submitted.has(id)))
        throw Object.assign(
          new Error('La lista de categorías cambió. Actualiza la página e inténtalo de nuevo.'),
          { status: 409 },
        );
      for (let index = 0; index < categoryIds.length; index++)
        await conn.execute('UPDATE categories SET sort_order=? WHERE id=? AND space_slug=?', [
          index,
          Number(categoryIds[index]),
          space,
        ]);
      await conn.commit();
      res.json({ ok: true });
    } catch (error) {
      if (conn) await conn.rollback().catch(() => {});
      next(error);
    } finally {
      conn?.release();
    }
  },
);
app.put(
  '/api/admin/categories/:id',
  auth,
  requirePermission('categories.create_edit'),
  async (req, res, next) => {
    try {
      const names = req.body.names,
        space = activeSpace(req),
        languages = await languageKeys(),
        parentId = req.body.parentId ? Number(req.body.parentId) : null,
        icon = String(req.body.icon || 'fa-folder');
      if (!validStoredIcon(icon))
        return res
          .status(400)
          .json({
            error:
              'El ícono debe ser una clase Font Awesome válida o una imagen que se haya subido al servidor.',
          });
      if (
        !names ||
        typeof names !== 'object' ||
        Array.isArray(names) ||
        languages.some(
          (language) =>
            typeof names[language] !== 'string' || !names[language].trim() || names[language].length > 120,
        ) ||
        Object.entries(names).some(
          ([language, value]) =>
            !validLanguageCode(language) || typeof value !== 'string' || value.length > 120,
        )
      )
        return res.status(400).json({ error: 'Completa los nombres de categoría en todos los idiomas.' });
      if (parentId) {
        let ancestorId = parentId,
          seen = new Set();
        while (ancestorId) {
          if (ancestorId === Number(req.params.id))
            return res.status(400).json({ error: 'Una categoría no puede estar dentro de sí misma.' });
          if (seen.has(ancestorId))
            return res.status(400).json({ error: 'La jerarquía de categorías contiene un ciclo.' });
          seen.add(ancestorId);
          const [ancestor] = await query('SELECT id,parent_id FROM categories WHERE id=? AND space_slug=?', [
            ancestorId,
            space,
          ]);
          if (!ancestor)
            return res.status(400).json({ error: 'La categoría principal no pertenece a esta wiki.' });
          ancestorId = ancestor.parent_id ? Number(ancestor.parent_id) : null;
        }
      }
      const result = await pool.execute(
        'UPDATE categories SET names=?,icon=?,parent_id=?,sort_order=?,is_open=? WHERE id=? AND space_slug=?',
        [
          JSON.stringify(names),
          icon,
          parentId,
          Number(req.body.order || 0),
          req.body.isOpen === false ? 0 : 1,
          req.params.id,
          space,
        ],
      );
      if (!result[0].affectedRows) return res.status(404).json({ error: 'Categoría no encontrada.' });
      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  },
);
app.post(
  '/api/admin/uploads',
  auth,
  uploadLimiter,
  requireAnyPermission([
    'settings.identity',
    'settings.seo',
    'spaces.create',
    'spaces.edit',
    'pages.create_edit',
    'categories.create_edit',
  ]),
  uploadImageMiddleware,
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Selecciona un archivo de imagen.' });
      const purpose = String(req.body.purpose || 'wiki-posts');
      const purposePermissions = {
        logo: ['settings.identity'], favicon: ['settings.seo'], seo_image: ['settings.seo'],
        categories: ['categories.create_edit'], 'docs-spaces': ['spaces.create', 'spaces.edit'],
        'wiki-posts': ['pages.create_edit', 'settings.identity', 'settings.seo', 'spaces.create', 'spaces.edit', 'categories.create_edit'],
      };
      if (!Object.hasOwn(purposePermissions, purpose)) return res.status(400).json({ error: 'Invalid image purpose.' });
      if (!await canUser(req.session.user.id, purposePermissions[purpose])) return res.sendStatus(403);
      const imageName = slugify(req.body.name || '');
      if (['categories', 'docs-spaces'].includes(purpose) && !imageName)
        return res.status(400).json({ error: 'Enter the category or space name before uploading its image.' });
      const b = req.file.buffer;
      let metadata;
      try {
        metadata = await sharp(b, { animated: true, limitInputPixels: 16000000 }).metadata();
      } catch {
        return res
          .status(400)
          .json({
            error: 'El archivo está dañado o no contiene una imagen compatible. Usa PNG, JPG, GIF o WebP.',
          });
      }
      if (
        !['png', 'jpeg', 'jpg', 'gif', 'webp'].includes(metadata.format) ||
        !metadata.width ||
        !metadata.height
      )
        return res.status(415).json({ error: 'Formato no compatible. Usa una imagen PNG, JPG, GIF o WebP.' });
      if (metadata.width * metadata.height > 16000000)
        return res.status(413).json({ error: 'La imagen supera el máximo de 16 megapíxeles.' });
      let optimized;
      try {
        optimized = await sharp(b, { animated: Number(metadata.pages || 1) > 1, limitInputPixels: 16000000 })
          .rotate()
          .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
      } catch {
        return res
          .status(400)
          .json({ error: 'No se pudo convertir esta imagen. Prueba con otro archivo PNG, JPG, GIF o WebP.' });
      }
      const alt = String(req.body.alt || '')
          .trim()
          .slice(0, 300),
        dir = path.resolve(__dirname, 'uploads', ['logo', 'favicon', 'seo_image'].includes(purpose) ? 'site-identity' : purpose);
      await require('./scripts/media/upload-storage').ensureDirectory(dir);
      let filename,
        saved = false;
      for (let attempt = 0; attempt < 5 && !saved; attempt++) {
        filename = purpose === 'wiki-posts'
          ? `${crypto.randomBytes(24 + attempt).toString('base64url').replace(/[-_]/g, '')}.png`
          : ['logo', 'favicon', 'seo_image'].includes(purpose) ? `site-${purpose}.png`
          : `${purpose === 'categories' ? 'category' : 'space'}-${imageName}.png`;
        try {
          await require('./scripts/media/upload-storage').writeImage(dir, filename, optimized, { replace: purpose !== 'wiki-posts' });
          saved = true;
        } catch (error) {
          if (error.code === 'EEXIST' && attempt < 4) continue;
          if (error.code === 'ENOSPC')
            return res
              .status(507)
              .json({ error: 'El servidor no tiene espacio disponible para guardar la imagen.' });
          if (['EACCES', 'EPERM', 'EROFS'].includes(error.code))
            return res
              .status(500)
              .json({
                error: 'El servidor no tiene permiso para guardar archivos en la carpeta de imágenes.',
              });
          throw error;
        }
      }
      if (!saved) throw new Error('Could not generate an available image name.');
      res.status(201).json({ url: `/media/${filename}`, mime: 'image/png', alt });
    } catch (error) {
      const code = String(error.code || '');
      if (['ENOSPC', 'EDQUOT'].includes(code)) {
        console.error('[Teralth Wiki] Image upload storage full', JSON.stringify({ code }));
        return res
          .status(507)
          .json({ error: 'El almacenamiento del servidor está lleno; no se pudo guardar la imagen.' });
      }
      if (['EACCES', 'EPERM', 'EROFS'].includes(code)) {
        console.error('[Teralth Wiki] Image upload folder is not writable', JSON.stringify({ code }));
        return res
          .status(500)
          .json({ error: 'El servidor no tiene permisos de escritura en la carpeta images del proyecto.' });
      }
      if (['EIO', 'EMFILE', 'ENFILE'].includes(code)) {
        console.error('[Teralth Wiki] Image upload I/O failure', JSON.stringify({ code }));
        return res
          .status(500)
          .json({
            error: 'El servidor tuvo un problema de disco o de recursos al guardar la imagen (' + code + ').',
          });
      }
      console.error(
        '[Teralth Wiki] Image upload failed',
        JSON.stringify({
          code: code || 'UNKNOWN',
          name: String(error.name || 'Error'),
          message: String(error.message || 'Error')
            .replace(/[\r\n\t]+/g, ' ')
            .slice(0, 500),
        }),
      );
      return res
        .status(500)
        .json({
          error:
            'El servidor no pudo completar la carga de la imagen por un error interno (' +
            (code || 'UNKNOWN') +
            '). Revisa la consola del servidor.',
        });
    }
  },
);
app.get('/media/:filename', async (req, res, next) => {
  try {
    const filename = String(req.params.filename);
    const avatarAccess = await require('./scripts/public-profiles').profileAvatarAccess({
      filename: `/media/${filename}`,
      viewerId: req.session.user?.id,
      query,
    });
    if (!avatarAccess.allowed) return res.sendStatus(404);
    const storage = require('./scripts/media/upload-storage');
    if (!storage.mediaName.test(filename) || /^(?:banner_|profile_)/.test(filename)) return res.sendStatus(404);
    let file = await storage.resolveImage(__dirname, filename, path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data')));
    let extension = filename.split('.').pop(),
      type = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[extension];
    if (extension !== 'webp' && !/^(?:avatar_|site-|category-|space-)/.test(filename)) {
      const cacheDir = path.resolve(__dirname, process.env.DATA_DIR || 'data', 'media-cache'),
        cacheFile = path.join(cacheDir, path.basename(filename) + '.webp');
      await fs.promises.mkdir(cacheDir, { recursive: true, mode: 0o700 });
      try {
        await fs.promises.access(cacheFile);
      } catch {
        const optimized = await sharp(file, { animated: true, limitInputPixels: 16000000 })
          .rotate()
          .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 82, effort: 4, smartSubsample: true })
          .toBuffer();
        try {
          await fs.promises.writeFile(cacheFile, optimized, { flag: 'wx', mode: 0o640 });
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
        }
      }
      file = cacheFile;
      type = 'image/webp';
    }
    const cacheControl = /^(?:avatar_|site-|category-|space-)/.test(filename) ? 'private, no-store' : avatarAccess.managed
      ? avatarAccess.public
        ? 'public, max-age=31536000, immutable'
        : 'private, no-store'
      : 'public, max-age=31536000, immutable';
    res.set({
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': 'inline',
      'Cache-Control': cacheControl,
    });
    if (avatarAccess.managed) res.vary('Cookie');
    res.sendFile(file, (err) => {
      if (err && !res.headersSent) next(err);
    });
  } catch (e) {
    next(e);
  }
});
const escapeHeadValue = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
function replaceOpeningTag(html, prefix, requiredAttribute, replacement) {
  const start = html.toLowerCase().indexOf(prefix.toLowerCase());
  if (start < 0) return html;
  const end = html.indexOf('>', start);
  if (end < 0) return html;
  if (requiredAttribute && !html.slice(start, end).toLowerCase().includes(requiredAttribute.toLowerCase()))
    return html;
  return html.slice(0, start) + replacement + html.slice(end + 1);
}
function replaceElementContents(html, tag, replacement) {
  const lowered = html.toLowerCase();
  const start = lowered.indexOf(`<${tag}`);
  if (start < 0) return html;
  const openingEnd = html.indexOf('>', start);
  if (openingEnd < 0) return html;
  const boundary = lowered[start + tag.length + 1];
  if (boundary !== '>' && boundary !== ' ' && boundary !== '\t') return html;
  const closingStart = lowered.indexOf(`</${tag}>`, openingEnd + 1);
  if (closingStart < 0) return html;
  const closingEnd = closingStart + tag.length + 3;
  return html.slice(0, start) + `<${tag}>${replacement}</${tag}>` + html.slice(closingEnd);
}
function canonicalSeoBase(site) {
  for (const candidate of [site?.seo?.canonicalBase, process.env.BASE_URL]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
        continue;
      return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    } catch {}
  }
  return '';
}
const xmlEscape = (value) =>
  String(value).replace(/[<>&"']/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character]);
async function publicPageMetadata(req) {
  let segments;
  try {
    segments = req.path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { notFound: true };
  }
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return { notFound: true };
  if (segments[0] === 'user') return { notFound: true };
  if (segments[0] === 'settings') {
    if (segments.length > 2) return { notFound: true };
    return { noindex: true, canonicalPath: req.path.replace(/\/+$/, '') || '/settings' };
  }
  if (segments[0] === 'profile') {
    if (!/^[1-9]\d{0,14}$/.test(segments[1] || '') || segments.length>3 || (segments[2]&&!['profile','feed','activity','followers','following'].includes(segments[2]))) return {notFound:true};
    const [profile] = await query('SELECT u.username,p.is_public,p.show_activity,p.show_followers FROM public_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.verified_at IS NOT NULL',[Number(segments[1])]);
    if(!profile || (!Number(profile.is_public)&&Number(req.session?.user?.id)!==Number(segments[1])) || (segments[2]==='activity'&&!Number(profile.show_activity)) || (['followers','following'].includes(segments[2])&&!Number(profile.show_followers)&&Number(req.session?.user?.id)!==Number(segments[1])))return {notFound:true};
    return {title:Number(profile.is_public)?profile.username:'Profile',description:'Public user profile',canonicalPath:'/profile/'+Number(segments[1])+(segments[2]?'/'+segments[2]:''),noindex:!Number(profile.is_public)};
  }
  const spaces = await query('SELECT slug,home_page_slug FROM spaces');
  const requestedSpace = spaces.find((space) => space.slug.toLowerCase() === String(segments[0] || '').toLowerCase());
  const mainSpace = spaces.find((space) => space.slug === 'main');
  let space = requestedSpace || mainSpace,
    slug = requestedSpace ? segments.slice(1).join('/') : segments.join('/');
  if (!space || (segments.length > 1 && !requestedSpace)) return { notFound: true };
  if (!slug) slug = space.home_page_slug || '';
  if (!slug) return { notFound: true };
  const [page] = await query(
    "SELECT page_type,titles,content,is_wip FROM pages WHERE space_slug=? AND slug=? AND publication_status='published' LIMIT 1",
    [space.slug, slug],
  );
  if (!page || page.page_type === 'redirect') return { notFound: true };
  const titles = json(page.titles) || {},
    pageTitle = String(titles.en || titles['en-US'] || Object.values(titles).find((value) => typeof value === 'string' && value.trim()) || '').trim();
  if (!pageTitle) return { notFound: true };
  let content = {};
  try { content = Number(page.is_wip) ? {} : safePageContent(page.content); } catch {}
  const html = String(content.en || content['en-US'] || Object.values(content).find((value) => typeof value === 'string') || '');
  const description = editorContent.publicText(html).slice(0,160);
  const homePath = space.slug === 'main' ? '/' : `/${encodeURIComponent(space.slug)}`;
  return {
    title: pageTitle,
    description,
    canonicalPath: slug === space.home_page_slug ? homePath : req.path === '/' ? '/' : req.path.replace(/\/+$/, ''),
  };
}
const sendAppIndex = sendPublicHtml('index.html', async (html, req) => {
  const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='site' LIMIT 1"),
    site = row ? json(row.setting_value) : {},
    name = String(site.name || site.pageTitle || process.env.SITE_NAME || 'Teralth Wiki')
      .trim()
      .slice(0, 120),
    favicon = /^\/media\/(?:[A-Za-z0-9_-]{16,96}|avatar_[1-9]\d{0,14}|site-(?:logo|favicon|seo_image)|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120})\.(?:png|jpg|gif|webp)$/.test(String(site.favicon || ''))
      ? String(site.favicon)
      : '/assets/favicon.svg',
    seo = site.seo || {},
    privatePage = /^\/(?:admin|login|register|reset|verify|change-password|two-factor(?:-setup)?|settings)(?:\/|$)/.test(req.path || ''),
    meta = (key, value, attr = 'name') =>
      `<meta ${attr}="${key}" content="${escapeHeadValue(value)}">`;
  const pageMetadata = !privatePage && seo.indexable !== false ? await publicPageMetadata(req) : null,
    pageTitle = pageMetadata?.title ? `${pageMetadata.title} | ${name}` : name,
    pageDescription = pageMetadata?.description || seo.description || '',
    canonicalBase = !privatePage && !pageMetadata?.notFound ? canonicalSeoBase(site) : '';
  let head = meta(
    'robots',
    privatePage || seo.indexable === false || pageMetadata?.notFound || pageMetadata?.noindex ? 'noindex, nofollow' : 'index, follow',
  );
  if (pageDescription) head += meta('description', pageDescription);
  if (seo.socialDescription || pageDescription)
    head += meta('og:description', pageMetadata ? pageDescription : seo.socialDescription || pageDescription, 'property');
  if (!privatePage) head += meta('og:type', pageMetadata ? 'article' : 'website', 'property');
  if (seo.socialImage) {
    const imageBase = seo.canonicalBase || process.env.BASE_URL;
    const image = seo.socialImage.startsWith('/') && imageBase ? new URL(seo.socialImage, imageBase).href : seo.socialImage;
    head += meta('og:image', image, 'property');
  }
  if (canonicalBase) {
    const base = new URL(canonicalBase);
    const requestPath = pageMetadata?.canonicalPath || (req.path === '/' ? '/' : (req.path || '/').replace(/\/+$/, ''));
    const canonical = base.origin + base.pathname.replace(/\/+$/, '') + requestPath;
    head += meta('wiki-canonical-base', canonicalBase);
    head += `<link rel="canonical" href="${escapeHeadValue(canonical)}">`;
  }
  const headEnd = html.indexOf('</head>');
  if (headEnd >= 0) html = html.slice(0, headEnd) + head + html.slice(headEnd);
  html = replaceElementContents(html, 'title', escapeHeadValue(pageTitle));
  html = replaceOpeningTag(
    html,
    '<meta name="application-name"',
    'content="',
    '<meta name="application-name" content="' + escapeHeadValue(name) + '">',
  );
  html = replaceOpeningTag(
    html,
    '<meta property="og:title"',
    'content="',
    '<meta property="og:title" content="' + escapeHeadValue(pageMetadata ? pageTitle : seo.socialTitle || name) + '">',
  );
  html = replaceOpeningTag(
    html,
    '<link id="siteFavicon"',
    '',
    '<link id="siteFavicon" rel="icon" type="' +
      (favicon.startsWith('/media/') ? 'image/webp' : 'image/svg+xml') +
      '" href="' +
      escapeHeadValue(favicon) +
      '">',
  );
  return {
    html,
    status: !privatePage && pageMetadata?.notFound ? 404 : 200,
  };
});
app.get('/robots.txt', async (req, res, next) => {
  try {
    const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='site' LIMIT 1"),
      site = row ? json(row.setting_value) : {},
      sitemapBase = site.seo?.indexable === false ? '' : canonicalSeoBase(site),
      sitemapPath = sitemapBase ? new URL(sitemapBase).pathname.replace(/\/+$/, '') : '',
      lines = [
        'User-agent: *',
        'Allow: /',
        `Disallow: ${sitemapPath}/admin`,
        `Disallow: ${sitemapPath}/api/`,
        `Disallow: ${sitemapPath}/login`,
        `Disallow: ${sitemapPath}/register`,
        `Disallow: ${sitemapPath}/reset`,
        `Disallow: ${sitemapPath}/verify`,
        `Disallow: ${sitemapPath}/change-password`,
        `Disallow: ${sitemapPath}/two-factor`,
      ];
    if (sitemapBase) lines.push(`Sitemap: ${sitemapBase}/sitemap.xml`);
    res.set('Cache-Control', 'public, max-age=300').type('text/plain').send(`${lines.join('\n')}\n`);
  } catch (error) {
    next(error);
  }
});
app.get('/sitemap.xml', async (req, res, next) => {
  try {
    const [row] = await query("SELECT setting_value FROM settings WHERE setting_key='site' LIMIT 1"),
      site = row ? json(row.setting_value) : {},
      base = site.seo?.indexable === false ? '' : canonicalSeoBase(site);
    if (!base) return res.status(404).type('text/plain').send('Sitemap unavailable. Configure a canonical base URL or BASE_URL.');
    if (site.seo?.indexable === false) return res.status(404).type('text/plain').send('Sitemap indexing is disabled.');
    const [spaces, pages] = await Promise.all([
      query('SELECT slug,home_page_slug FROM spaces ORDER BY sort_order,slug'),
      query("SELECT space_slug,slug,updated_at FROM pages WHERE page_type='content' AND publication_status='published' AND is_wip=0 ORDER BY space_slug,slug"),
    ]);
    const locations = new Map();
    const addLocation = (path, updatedAt = null) => {
      const normalized = path === '/' ? '/' : path.replace(/\/+$/, '');
      const lastmod = updatedAt ? new Date(updatedAt) : null;
      locations.set(normalized, lastmod && Number.isFinite(lastmod.getTime()) ? lastmod.toISOString() : '');
    };
    for (const space of spaces) {
      const spacePath = space.slug === 'main' ? '' : `/${encodeURIComponent(space.slug)}`;
      addLocation(spacePath || '/', null);
    }
    for (const page of pages) {
      const space = spaces.find((item) => item.slug === page.space_slug);
      if (!space || (space.home_page_slug && page.slug === space.home_page_slug)) continue;
      const pagePath = `/${page.space_slug === 'main' ? '' : `${encodeURIComponent(page.space_slug)}/`}${encodeURIComponent(page.slug)}`;
      addLocation(pagePath, page.updated_at);
    }
    if (locations.size > 50000) return res.status(500).type('text/plain').send('Sitemap exceeds the 50,000 URL limit.');
    const prefix = new URL(base).pathname.replace(/\/+$/, '');
    const entries = [...locations].map(([path, lastmod]) => {
      const loc = `${new URL(base).origin}${prefix}${path}`;
      return `<url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
    });
    const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>`;
    res.set('Cache-Control', 'public, max-age=300').type('application/xml').send(xml);
  } catch (error) {
    next(error);
  }
});
app.get(['/login', '/register', '/reset', '/verify'], sendAppIndex);
const adminPanelPermissions = ['admin.view'];
const sendUpdaterPage = sendStandaloneUpdaterHtml();
app.get('/admin/updates/progress', async (req, res, next) => {
  if (!req.session.user) return res.redirect(303, '/login?next=%2Fadmin%2Fupdates%2Fprogress');
  try {
    const [current] = await query('SELECT must_change_password FROM users WHERE id=?', [req.session.user.id]);
    if (!current) return res.redirect(303, '/login?next=%2Fadmin%2Fupdates%2Fprogress');
    if (current.must_change_password) return res.redirect(303, '/change-password');
    if (!(await canUser(req.session.user.id, 'updates.install'))) return res.sendStatus(404);
    return sendUpdaterPage(req, res, next);
  } catch (error) {
    next(error);
  }
});
app.get(/^\/admin(?:\/.*)?$/, async (req, res, next) => {
  const loginUrl = '/login?next=' + encodeURIComponent(req.originalUrl || '/admin');
  if (!req.session.user) return res.redirect(303, loginUrl);
  try {
    const [current] = await query('SELECT must_change_password FROM users WHERE id=?', [req.session.user.id]);
    if (!current) return res.redirect(303, loginUrl);
    if (current.must_change_password) return res.redirect(303, '/change-password');
    const allowed = await Promise.all(
      adminPanelPermissions.map((permission) => canUser(req.session.user.id, permission)),
    );
    if (!allowed[0]) return res.sendStatus(404);
    return sendAppIndex(req, res, next);
  } catch (error) {
    next(error);
  }
});
app.get(/^\/errors\/[45]\d{2}\.html$/, (req, res) =>
  require('./scripts/error-pages').sendErrorPage(res, Number(req.path.slice(8, 11))),
);
app.get(/^\/(?:[^/]+(?:\/[^/]+)*)?\/?$/, sendAppIndex);
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const code = String(err.code || err.name || 'Error'),
    message = String(err.sqlMessage || err.message || 'Request failed')
      .replace(/[\r\n\t]+/g, ' ')
      .slice(0, 1200),
    status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599 ? err.status : 500;
  if (status === 404 && code === 'ENOENT' && req.path.startsWith('/media/')) return res.sendStatus(404);
  if (status >= 500)
    console.error(
      '[Teralth Wiki] Request error',
      JSON.stringify({
        method: req.method,
        path: req.path,
        status,
        code,
        message,
        stack: String(err.stack || '').slice(0, 3000),
      }),
    );
  const publicCode =
    status >= 500 && /^[A-Z0-9_]{1,60}$/.test(String(err.code || ''))
      ? String(err.code)
      : status >= 500
        ? 'INTERNAL_SERVER_ERROR'
        : undefined;
  if (!req.path.startsWith('/api/') && req.accepts('html'))
    return require('./scripts/error-pages').sendErrorPage(res, status);
  res
    .status(status)
    .json({
      ...(publicCode ? { code: publicCode } : {}),
      error:
        status >= 500
          ? 'Ocurrió un error. Inténtalo de nuevo.'
          : String(err.message || 'No se pudo completar la solicitud.'),
    });
});

initialize()
  .then(async () => {
    await fs.promises.mkdir(backupRoot, { recursive: true, mode: 0o700 });
    await pruneBackups();
    const timer = setInterval(
      () =>
        expireTemporaryPasswords().catch((error) =>
          console.error(
            'Could not check temporary password expiration:',
            error.code || error.name || 'Error',
          ),
        ),
      60_000,
    );
    timer.unref();
    const rateLimitCleanupTimer = setInterval(
      () =>
        pool
          .execute('DELETE FROM rate_limit_buckets WHERE reset_at<?', [Date.now()])
          .catch((error) =>
            console.error(
              'Could not clear request rate limits:',
              error.code || error.name || 'Error',
            ),
          ),
      3_600_000,
    );
    rateLimitCleanupTimer.unref();
    const schemaTimer = setInterval(
      () =>
        repairMissingTables().catch((error) =>
          console.error('Could not check the MySQL schema:', error.code || error.name || 'Error'),
        ),
      60_000,
    );
    schemaTimer.unref();
    expireTemporaryPasswords().catch(() => {});
    startBackgroundJobWorker();
    scheduleBackupJob();
    const port = Number(process.env.PORT || 3000);
    const host =
      process.env.NODE_ENV === 'production' && ['127.0.0.1', 'localhost'].includes(process.env.HOST)
        ? '0.0.0.0'
        : process.env.HOST || '127.0.0.1';
    await preparePublicAssets();
    httpServer = app.listen(port, host, () => console.log(`Teralth Wiki escucha en ${host}:${port}`));
  })
  .catch((err) => {
    console.error('Could not start the application:', err.code || err.message);
    if (err.sqlMessage || err.message)
      console.error('Detalle MySQL:', String(err.sqlMessage || err.message).slice(0, 1200));
    if (err.teralthSchemaStatement)
      console.error('Schema operation:', String(err.teralthSchemaStatement).slice(0, 700));
    process.exitCode = 1;
  });
