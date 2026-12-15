'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const yazl = require('yazl');
const { createUpdatePackage } = require('../../scripts/create-update-package');
const { collectInstallationFiles, collectReleaseMigrations, createReleasePackage } = require('../../scripts/create-release-package');
const {
  UpdateError,
  applyUpdatePackage,
  preflightUpdatePackage,
  formatSshPublicKey,
  parseUpdatePublicKey,
  safeInstallationPath,
  safeFilePath,
  singleSqlStatement,
  verifyUpdatePackage,
} = require('../../scripts/site-updater');

async function temporaryDirectory(run) {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'teralth-update-test-'));
  try {
    await run(directory);
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
}

async function writePackage(directory, manifest, fileEntries = {}, signatureOverride) {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  const signature = signatureOverride || crypto.sign(null, manifestBytes, privateKey).toString('base64');
  const publicKey = formatSshPublicKey(crypto.createPublicKey(privateKey));
  const file = path.join(directory, 'package.zip');
  await new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const output = fs.createWriteStream(file);
    output.once('error', reject);
    output.once('close', resolve);
    zip.outputStream.once('error', reject);
    zip.outputStream.pipe(output);
    zip.addBuffer(manifestBytes, 'manifest.json');
    zip.addBuffer(Buffer.from(signature), 'manifest.sig');
    zip.addBuffer(Buffer.from(publicKey), 'manifest.pub');
    for (const [name, content] of Object.entries(fileEntries))
      zip.addBuffer(Buffer.isBuffer(content) ? content : Buffer.from(content), name);
    zip.end();
  });
  return { file, publicKey };
}

function digest(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function makePool({ failMigration = false } = {}) {
  const calls = [];
  const connection = {
    async query(sql) {
      calls.push(['connection', sql]);
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (failMigration && sql === 'CREATE TABLE widgets (id INT)') throw new Error('Migration failed');
      if (sql === 'SELECT 1 AS ready') return [[{ ready: 1 }]];
      return [[], []];
    },
    async execute(sql) {
      calls.push(['connection-execute', sql]);
      return [[], []];
    },
    release() {
      calls.push(['release']);
    },
  };
  return {
    calls,
    async getConnection() {
      return connection;
    },
    async query(sql) {
      calls.push(['pool', sql]);
      if (sql.includes('SELECT release_version')) return [[], []];
      if (sql.includes('CREATE TABLE')) return [{ affectedRows: 0 }, []];
      return [{ affectedRows: 1 }, []];
    },
    async execute(sql) {
      calls.push(['execute', sql]);
      return [[], []];
    },
  };
}

test('signed update packages verify their signature, file hashes, and migration hashes', async () => {
  await temporaryDirectory(async (directory) => {
    const fileContent = 'window.updated = true;';
    const migrationContent = 'CREATE TABLE widgets (id INT);';
    const manifest = {
      format: 'teralth-wiki-update-v1',
      id: 'release-1-0-1',
      version: '1.0.1',
      files: [{ path: 'public/app.js', sha256: digest(fileContent) }],
      migrations: [{ id: 'create-widgets', path: 'create-widgets.sql', sha256: digest(migrationContent) }],
    };
    const archive = await writePackage(directory, manifest, {
      'files/public/app.js': fileContent,
      'migrations/create-widgets.sql': migrationContent,
    });
    const pkg = await verifyUpdatePackage(archive.file, archive.publicKey);
    assert.equal(pkg.version, '1.0.1');
    assert.equal(pkg.files[0].content.toString(), fileContent);
    assert.equal(pkg.migrations[0].sql, migrationContent);
  });
});

test('signed update packages reject invalid signatures, unsafe paths, and changed file contents', async () => {
  await temporaryDirectory(async (directory) => {
    const content = 'safe';
    const manifest = {
      format: 'teralth-wiki-update-v1',
      id: 'release-1-0-1',
      version: '1.0.1',
      files: [{ path: 'public/app.js', sha256: digest(content) }],
      migrations: [],
    };
    const invalidSignature = await writePackage(directory, manifest, { 'files/public/app.js': content }, 'invalid');
    await assert.rejects(verifyUpdatePackage(invalidSignature.file, invalidSignature.publicKey), UpdateError);

    const unsafe = { ...manifest, id: 'unsafe', files: [{ path: '../outside.js', sha256: digest(content) }] };
    const unsafeArchive = await writePackage(directory, unsafe);
    await assert.rejects(
      verifyUpdatePackage(unsafeArchive.file, unsafeArchive.publicKey),
      /Invalid update file list: entry #1 .*outside\.js.*unsafe or unsupported/,
    );

    const altered = await writePackage(directory, manifest, { 'files/public/app.js': 'changed' });
    await assert.rejects(verifyUpdatePackage(altered.file, altered.publicKey), /verificación del archivo/);
  });
});

test('manifest errors identify the entry and cause without crashing on malformed records', async () => {
  await temporaryDirectory(async directory => {
    const hash = digest('safe');
    const base = { format: 'teralth-wiki-update-v1', id: 'diagnostics', version: '2.0.1', migrations: [] };
    const cases = [
      { files: [null], expected: /entry #1 .*missing path.*expected only path and sha256/ },
      { files: [{ path: 'public/app.js', sha256: hash, extra: true }], expected: /entry #1 "public\/app\.js".*expected only path and sha256/ },
      { files: [{ path: 'public/app.js', sha256: 'invalid' }], expected: /entry #1 "public\/app\.js".*invalid SHA-256/ },
      { files: [{ path: 'scripts/Example.js', sha256: hash }, { path: 'scripts/example.js', sha256: hash }], expected: /entry #2 .*duplicate path/ },
      { files: [{ path: 'public/app.js', sha256: hash }], installation: [null], expected: /Invalid installation file list: entry #1 .*missing path/ },
    ];
    for (const { expected, ...records } of cases) {
      const archive = await writePackage(directory, { ...base, ...records });
      await assert.rejects(verifyUpdatePackage(archive.file, archive.publicKey), error => {
        assert.ok(error instanceof UpdateError);
        assert.equal(error.status, 400);
        assert.match(error.message, expected);
        assert.ok(!error.message.includes(directory));
        return true;
      });
    }
  });
});

test('the updater permits the 2.0.1 public assets while retaining a restricted path policy', () => {
  for (const file of ['public/oauth-complete.js', 'public/public/user_settings/profile-ui.js', 'public/public/profile/public-profile.js', 'public/public/shared/public-ui.css', 'public/public/view/view.css', 'public/public/profile/profile.css', 'public/public/user_settings/user-settings.css', 'public/error-screen.js', 'public/errors.css', 'public/buttons.css', 'public/errors/404.html', 'public/errors/500.html', 'public/errors/README.txt'])
    assert.equal(safeFilePath(file), true, file);
  for (const file of ['public/unknown.php', 'public/errors/../server.js', 'scripts/runtime.test.js', '.env', 'package.json'])
    assert.equal(safeFilePath(file), false, file);
});

test('renamed release migrations retain their legacy IDs and exclude reference bundles', async () => {
  const root = path.join(__dirname, '../..');
  const migrations = await collectReleaseMigrations(root);
  const expected = new Map([
    ['0001_create_background_job_history.sql', 'background-job-history-2026-11-23'],
    ['0003_create_dashboard_stats.sql', '20261127-dashboard-stats'],
    ['0004_create_dashboard_visitors.sql', '20261127-dashboard-visitors'],
    ['0006_create_profile_email_changes.sql', '20261127-profile-email-changes'],
    ['0007_create_oauth_connections.sql', '20261127-profile-oauth-connections'],
    ['0008_create_oauth_identities.sql', '20261127-profile-oauth-identities'],
    ['0009_create_user_profiles.sql', '20261127-profile-users'],
    ['0010_add_page_publication_status.sql', '20261127-publication-1'],
    ['0011_add_page_wip_flag.sql', '20261127-publication-2'],
    ['0012_add_page_tags.sql', '20261127-publication-3'],
    ['0013_add_revision_publication_status.sql', '20261127-publication-4'],
    ['0014_add_revision_wip_flag.sql', '20261127-publication-5'],
    ['0015_add_revision_tags.sql', '20261127-publication-6'],
    ['0016_add_space_localized_titles.sql', '20261127-space-titles'],
    ['0017_create_page_attachments.sql', '20261129-editor-attachments'],
    ['0018_create_user_passkeys.sql', '20261202-passkeys-1'],
    ['0019_create_passkey_challenges.sql', '20261202-passkeys-2'],
    ['0020_track_profile_username_changes.sql', '20261202-profile-username-changes'],
    ['0021_create_public_profiles.sql', '20261202-public-profiles-1'],
    ['0022_create_profile_follows.sql', '20261202-public-profiles-2'],
    ['0023_create_profile_feed.sql', '20261202-public-profiles-3'],
    ['0024_create_profile_activity.sql', '20261202-public-profiles-4'],
    ['0025_create_profile_images.sql', '20261202-public-profiles-5'],
  ]);
  assert.equal(migrations.length, expected.size);
  for (const [file, id] of expected)
    assert.equal(migrations.find(item => item.path === file)?.id, id, file);
  assert.ok(!migrations.some(item => item.path === '0002_dashboard_reference_bundle.sql'));
  assert.ok(!migrations.some(item => item.path === '0005_profile_connections_reference_bundle.sql'));
  assert.equal(new Set(migrations.map(item => item.id)).size, migrations.length);
  for (const migration of migrations) singleSqlStatement(await fs.promises.readFile(path.join(root, migration.source), 'utf8'));
});

test('updates install new signed scripts, styles and binary assets from the shared inventory', async () => {
  await temporaryDirectory(async directory => {
    const font = Buffer.from([0x77,0x4f,0x46,0x32,0,1,2,3]);
    const resources = { 'public/new-feature.css': Buffer.from('.new-feature{display:grid}'), 'public/assets/fonts/new-font.woff2': font, 'scripts/new-feature.json': Buffer.from('{"enabled":true}') };
    const manifest = {
      format: 'teralth-wiki-update-v1', id: 'new-resources', version: '2.0.4', migrations: [],
      files: [{ path: 'server.js', sha256: digest('module.exports = true;') }],
      installation: [...Object.entries(resources).map(([name, content]) => ({ path: name, sha256: digest(content) })), { path: '.env.example', sha256: digest('DB_HOST=localhost') }],
    };
    const archive = await writePackage(directory, manifest, { 'files/server.js': 'module.exports = true;', ...resources, '.env.example': 'DB_HOST=localhost' });
    const pkg = await verifyUpdatePackage(archive.file, archive.publicKey);
    assert.ok(!pkg.files.some(file => file.path === '.env.example'));
    const target = path.join(directory, 'existing-installation');
    await fs.promises.mkdir(target);
    await fs.promises.writeFile(path.join(target, '.env'), 'PRIVATE_CONFIGURATION_MUST_STAY');
    await applyUpdatePackage({ pkg, root: target, pool: makePool(), installedVersion: '2.0.3', createBackup: async () => ({ name: 'dummy' }), restart: async () => {} });
    for (const [name, content] of Object.entries(resources)) assert.ok((await fs.promises.readFile(path.join(target, name))).equals(content), name);
    assert.equal(await fs.promises.readFile(path.join(target, '.env'), 'utf8'), 'PRIVATE_CONFIGURATION_MUST_STAY');
  });
});

test('updates admin status reports the installed version regardless of update history', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const start = source.indexOf("app.get('/api/admin/updates'");
  const end = source.indexOf("\napp.get('/api/updates/progress'", start);
  assert.ok(start >= 0 && end > start);
  let handler;
  const context = {
    app: { get: (_path, ...args) => { handler = args.at(-1); } },
    auth() {},
    requirePermission: () => () => {},
    ensureUpdateTables: async () => {},
    pool: { query: async (sql) => sql.includes('COUNT(*)') ? [[{ total: 0 }]] : [[]] },
    updatePublicKey: require('../../scripts/update-public-key'),
    systemVersion: () => '1.2.3',
    process: { env: {} },
    require: name => {
      if (name === './package.json') return { version: '1.2.3' };
      throw new Error(`Unexpected require: ${name}`);
    },
  };
  vm.runInNewContext(source.slice(start, end), context);
  const response = {
    set() { return this; },
    json(payload) { this.payload = payload; return this; },
  };
  await handler({ query: {} }, response, error => { throw error; });
  assert.equal(response.payload.configured, true);
  assert.equal(response.payload.currentVersion, '1.2.3');
  assert.deepEqual(Array.from(response.payload.updates), []);

  const updates = [{ update_id: 'release-1-2-4', release_version: '1.2.4', applied_at: '2026-11-08' }];
  context.pool.query = async sql => sql.includes('COUNT(*)') ? [[{ total: 1 }]] : [updates];
  await handler({ query: {} }, response, error => { throw error; });
  assert.equal(response.payload.currentVersion, '1.2.3');
  assert.deepEqual(Array.from(response.payload.updates), updates);
});

test('bundled update verification key is a valid Ed25519 public key', () => {
  const publicKey = parseUpdatePublicKey(require('../../scripts/update-public-key'));
  assert.equal(publicKey.asymmetricKeyType, 'ed25519');
  assert.match(require('../../scripts/update-public-key'), /^ssh-ed25519 /);
  assert.throws(() => parseUpdatePublicKey('ssh-ed25519 AAAA'), /Malformed SSH public key/);
});

test('update package SSH key must match the configured trusted key', async () => {
  await temporaryDirectory(async directory => {
    const content = 'window.updated = true;';
    const manifest = {
      format: 'teralth-wiki-update-v1',
      id: 'release-1-0-1',
      version: '1.0.1',
      files: [{ path: 'public/app.js', sha256: digest(content) }],
      migrations: [],
    };
    const archive = await writePackage(directory, manifest, { 'files/public/app.js': content });
    await assert.rejects(
      verifyUpdatePackage(archive.file, require('../../scripts/update-public-key')),
      /no coincide con la clave oficial/,
    );
    const verified = await verifyUpdatePackage(archive.file, archive.publicKey);
    assert.equal(verified.version, manifest.version);
  });
});

test('release builder creates a ZIP with the trusted OpenSSH key and valid signature', async () => {
  await temporaryDirectory(async directory => {
    const projectRoot = path.join(directory, 'project');
    const outputDirectory = path.join(directory, 'update_zips');
    const signingKeyPath = path.join(directory, 'release-private.pem');
    await fs.promises.mkdir(path.join(projectRoot, 'public'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'work', 'migrations'), { recursive: true });
    await fs.promises.writeFile(path.join(projectRoot, 'public', 'app.js'), 'window.releaseReady = true;');
    await fs.promises.writeFile(
      path.join(projectRoot, 'work', 'migrations', 'feature.sql'),
      'CREATE TABLE feature_flags (id INT);',
    );
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    await fs.promises.writeFile(signingKeyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const trustedPublicKey = formatSshPublicKey(publicKey);
    const packagePath = await createUpdatePackage({
      id: 'release-1-0-1',
      version: '1.0.1',
      files: ['public/app.js'],
      migrations: [{ id: 'create-feature-flags', path: 'feature-flags.sql', source: 'work/migrations/feature.sql' }],
      projectRoot,
      destinationDirectory: outputDirectory,
      signingKeyPath,
      trustedPublicKey,
    });
    const pkg = await verifyUpdatePackage(packagePath, trustedPublicKey);
    assert.equal(pkg.id, 'release-1-0-1');
    assert.equal(pkg.files[0].content.toString(), 'window.releaseReady = true;');
    assert.equal(pkg.migrations[0].sql, 'CREATE TABLE feature_flags (id INT);');
    const pemOverride = publicKey.export({ type: 'spki', format: 'pem' }).replace(/\n/g, '\\n');
    const verificationOutput = execFileSync(
      process.execPath,
      [path.join(__dirname, '..', '..', 'scripts', 'verify-update-package.js'), packagePath],
      { encoding: 'utf8', env: { ...process.env, UPDATE_PUBLIC_KEY: pemOverride } },
    );
    assert.match(verificationOutput, /Package signature and all declared hashes are valid/);
    assert.match(verificationOutput, /Trusted signer: ed25519 SHA256:/);
    assert.deepEqual((await fs.promises.readdir(outputDirectory)), ['1.0.1-release-1-0-1.zip']);
    const projectSigningKeyPath = path.join(projectRoot, 'release-private.pem');
    await fs.promises.copyFile(signingKeyPath, projectSigningKeyPath);
    await assert.rejects(
      createUpdatePackage({
        id: 'release-in-project-key',
        version: '1.0.1',
        files: ['public/app.js'],
        projectRoot,
        signingKeyPath: projectSigningKeyPath,
        trustedPublicKey,
      }),
      /outside the project root/,
    );
    await assert.rejects(createUpdatePackage({
      id: 'release-1-0-1',
      version: '1.0.1',
      files: ['public/app.js'],
      migrations: [],
      projectRoot,
      destinationDirectory: outputDirectory,
      signingKeyPath,
      trustedPublicKey,
    }), { code: 'EEXIST' });
  });
});

test('one signed release package carries verified installer files and update files without local secrets', async () => {
  await temporaryDirectory(async directory => {
    const projectRoot = path.join(directory, 'project');
    const outputDirectory = path.join(directory, 'update_zips');
    const signingKeyPath = path.join(directory, 'release-private.pem');
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
    const trustedPublicKey = formatSshPublicKey(publicKey);
    await fs.promises.writeFile(signingKeyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    await fs.promises.mkdir(path.join(projectRoot, 'public'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'scripts'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'migrations'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'themes'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, '.github', 'modernize'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'update_zips'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'data'), { recursive: true });
    await fs.promises.writeFile(path.join(projectRoot, 'server.js'), 'module.exports = true;');
    await fs.promises.writeFile(path.join(projectRoot, 'version.json'), '{"version":"1.0.1"}\n');
    await fs.promises.writeFile(path.join(projectRoot, 'schema.sql'), 'CREATE TABLE background_job_history (id BIGINT);');
    await fs.promises.writeFile(
      path.join(projectRoot, 'migrations', '0001_create_background_job_history.sql'),
      'CREATE TABLE IF NOT EXISTS background_job_history (id BIGINT NOT NULL PRIMARY KEY);',
    );
    await fs.promises.writeFile(path.join(projectRoot, 'schema.sqlite.sql'), 'CREATE TABLE pages (id INTEGER);');
    await fs.promises.writeFile(
      path.join(projectRoot, 'pterodactyl-start.js'),
      "process.stdout.write('start');",
    );
    await fs.promises.writeFile(path.join(projectRoot, '.env.example'), 'DB_HOST=localhost\n');
    await fs.promises.writeFile(path.join(projectRoot, '.env'), 'DB_PASSWORD=secret\n');
    await fs.promises.writeFile(path.join(projectRoot, 'public', 'app.js'), 'window.releaseReady = true;');
    await fs.promises.mkdir(path.join(projectRoot, 'public', 'public', 'shared'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'public', 'assets', 'fonts'), { recursive: true });
    await fs.promises.writeFile(
      path.join(projectRoot, 'public', 'public', 'shared', 'migration-ui.css'),
      'body { color: black; }',
    );
    await fs.promises.writeFile(
      path.join(projectRoot, 'public', 'assets', 'fonts', 'dm-sans-latin-wght-normal.woff2'),
      Buffer.from([0, 1, 2]),
    );
    await fs.promises.writeFile(path.join(projectRoot, 'scripts', 'runtime.js'), 'module.exports = 1;');
    await fs.promises.writeFile(path.join(projectRoot, 'scripts', 'background-job-history.js'), 'module.exports = {};');
    await fs.promises.writeFile(path.join(projectRoot, 'scripts', 'runtime.test.js'), 'test secret');
    await fs.promises.mkdir(path.join(projectRoot, 'scripts', 'backup'), { recursive: true });
    await fs.promises.writeFile(
      path.join(projectRoot, 'scripts', 'backup', 'backup-crypto.js'),
      "module.exports = require('./backup-crypto-core');",
    );
    await fs.promises.mkdir(path.join(projectRoot, 'scripts', 'default-theme'), { recursive: true });
    await fs.promises.writeFile(path.join(projectRoot, 'scripts', 'default-theme', 'settings.json'), '{}');
    await fs.promises.writeFile(path.join(projectRoot, 'scripts', 'default-theme', 'theme.css'), 'body {}');
    await fs.promises.mkdir(path.join(projectRoot, 'custom', 'templates'), { recursive: true });
    await fs.promises.writeFile(path.join(projectRoot, 'custom', 'templates', 'templates_default.zip'), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    await fs.promises.writeFile(path.join(projectRoot, 'themes', 'README.md'), 'editable theme source');
    await fs.promises.writeFile(path.join(projectRoot, 'themes', 'default.zip'), 'theme archive');
    await fs.promises.writeFile(path.join(projectRoot, '.github', 'modernize', 'board.md'), 'local workflow state');
    await fs.promises.writeFile(path.join(projectRoot, 'update_zips', 'update-private.pem'), 'do not include');
    await fs.promises.writeFile(path.join(projectRoot, 'data', 'user-upload.png'), 'user data');
    const installationFiles = await collectInstallationFiles(projectRoot);
    assert.ok(installationFiles.includes('.env.example'));
    assert.ok(installationFiles.includes('server.js'));
    assert.ok(installationFiles.includes('version.json'));
    assert.ok(installationFiles.includes('schema.sql'));
    assert.ok(installationFiles.includes('scripts/background-job-history.js'));
    assert.ok(!installationFiles.includes('.env'));
    assert.ok(!installationFiles.some(file => file.startsWith('update_zips/')));
    assert.ok(!installationFiles.some(file => file.startsWith('releases/')));
    assert.ok(!installationFiles.some(file => file.startsWith('data/')));
    assert.ok(!installationFiles.some(file => file.startsWith('.github/modernize/')));
    assert.ok(installationFiles.includes('scripts/backup/backup-crypto.js'));
    assert.ok(installationFiles.includes('scripts/default-theme/settings.json'));
    assert.ok(installationFiles.includes('scripts/default-theme/theme.css'));
    assert.ok(installationFiles.includes('custom/templates/templates_default.zip'));

    const packagePath = await createReleasePackage({
      version: '1.0.1',
      id: 'release-1-0-1',
      projectRoot,
      destinationDirectory: outputDirectory,
      signingKeyPath,
      trustedPublicKey,
    });
    const pkg = await verifyUpdatePackage(packagePath, trustedPublicKey);
    assert.equal(pkg.version, '1.0.1');
    assert.ok(pkg.files.some(file => file.path === 'server.js'));
    assert.ok(pkg.files.some(file => file.path === 'scripts/background-job-history.js'));
    assert.ok(pkg.files.some(file => file.path === 'public/public/shared/migration-ui.css'));
    assert.ok(pkg.files.some(file => file.path === 'public/assets/fonts/dm-sans-latin-wght-normal.woff2'));
    assert.ok(pkg.migrations.some(migration => migration.path === '0001_create_background_job_history.sql' && migration.id === 'background-job-history-2026-11-23'));
    assert.ok(pkg.files.some(file => file.path === 'version.json'));
    assert.ok(pkg.files.some(file => file.path === 'pterodactyl-start.js'));
    assert.ok(pkg.installation.some(file => file.path === '.env.example'));
    assert.ok(pkg.installation.some(file => file.path === 'version.json'));
    assert.ok(pkg.installation.some(file => file.path === 'schema.sqlite.sql'));
    assert.ok(pkg.installation.some(file => file.path === 'schema.sql'));
    assert.ok(pkg.installation.some(file => file.path === 'scripts/background-job-history.js'));
    assert.ok(pkg.installation.some(file => file.path === 'pterodactyl-start.js'));
    assert.ok(pkg.installation.some(file => file.path === 'scripts/default-theme/settings.json'));
    assert.ok(pkg.installation.some(file => file.path === 'scripts/default-theme/theme.css'));
    assert.ok(pkg.files.some(file => file.path === 'scripts/default-theme/settings.json'));
    assert.ok(pkg.files.some(file => file.path === 'scripts/default-theme/theme.css'));
    assert.ok(pkg.files.some(file => file.path === 'schema.sql'));
    assert.ok(pkg.installation.some(file => file.path === 'themes/README.md'));
    assert.ok(pkg.installation.some(file => file.path === 'themes/default.zip'));
    assert.ok(pkg.installation.some(file => file.path === 'custom/templates/templates_default.zip'));
    assert.ok(pkg.files.some(file => file.path === 'themes/README.md'));
    assert.ok(pkg.files.some(file => file.path === 'themes/default.zip'));
    assert.equal(safeInstallationPath('custom/templates/templates_default.zip'), true);
    assert.ok(!pkg.installation.some(file => file.path === '.env'));
    assert.ok(!pkg.installation.some(file => file.path.includes('update-private.pem')));
    assert.equal(
      pkg.installation.find(file => file.path === 'public/app.js').content.toString(),
      'window.releaseReady = true;',
    );
    assert.equal(safeInstallationPath('data/credentials.json'), false);
    assert.equal(safeInstallationPath('backup/private.zip'), false);
    assert.equal(safeInstallationPath('scripts/backup/backup-crypto.js'), true);
    assert.equal(safeInstallationPath('releases/unsigned.zip'), false);
    assert.equal(safeInstallationPath('updates_zip/legacy.zip'), false);
    assert.equal(safeInstallationPath('../outside.js'), false);
    assert.equal(safeInstallationPath('.env.example'), true);
    assert.equal(safeFilePath('pterodactyl-start.js'), true);
    assert.equal(safeFilePath('version.json'), true);
    assert.equal(safeFilePath('emails/passkey_created.html'), true);
    assert.equal(safeFilePath('emails/passkey_created.txt'), false);
    assert.equal(safeFilePath('emails/not-a-template.json'), false);
    assert.equal(safeFilePath('package.json'), false);
  });
});

test('a legacy-signed bridge package installs the next trusted update key', async () => {
  await temporaryDirectory(async directory => {
    const projectRoot = path.join(directory, 'project');
    const outputDirectory = path.join(directory, 'releases');
    const signingKeyPath = path.join(directory, 'legacy-signing-key.pem');
    const { privateKey: legacyPrivateKey, publicKey: legacyPublicKey } = crypto.generateKeyPairSync('ed25519');
    const { publicKey: nextPublicKey } = crypto.generateKeyPairSync('ed25519');
    const legacyTrustedKey = formatSshPublicKey(legacyPublicKey);
    const nextTrustedKey = formatSshPublicKey(nextPublicKey);

    await fs.promises.mkdir(path.join(projectRoot, 'public'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'scripts'), { recursive: true });
    await fs.promises.mkdir(path.join(projectRoot, 'migrations'), { recursive: true });
    await fs.promises.writeFile(
      signingKeyPath,
      legacyPrivateKey.export({ type: 'pkcs8', format: 'pem' }),
    );
    await fs.promises.writeFile(path.join(projectRoot, 'server.js'), 'module.exports = true;');
    await fs.promises.writeFile(path.join(projectRoot, 'public', 'app.js'), 'window.releaseReady = true;');
    await fs.promises.writeFile(
      path.join(projectRoot, 'scripts', 'update-public-key.js'),
      `module.exports = '${nextTrustedKey}';\n`,
    );
    await fs.promises.writeFile(
      path.join(projectRoot, 'migrations', '0001_create_background_job_history.sql'),
      'CREATE TABLE IF NOT EXISTS background_job_history (id BIGINT NOT NULL PRIMARY KEY);',
    );

    const packagePath = await createReleasePackage({
      version: '1.0.2',
      id: 'release-1-0-2-bridge',
      projectRoot,
      destinationDirectory: outputDirectory,
      signingKeyPath,
      trustedPublicKey: legacyTrustedKey,
    });
    const bridge = await verifyUpdatePackage(packagePath, legacyTrustedKey);
    assert.ok(bridge.files.some(file => file.path === 'scripts/update-public-key.js'));
    assert.equal(
      bridge.installation.find(file => file.path === 'scripts/update-public-key.js').content.toString(),
      `module.exports = '${nextTrustedKey}';\n`,
    );
  });
});

test('release packages include the complete local module graph of every runtime entrypoint', async () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const installationFiles = new Set(await collectInstallationFiles(projectRoot));
  const visited = new Set();
  const pending = ['server.js', 'launcher.js', 'pterodactyl-start.js'];
  const localRequire = /require\s*\(\s*(['"])(\.[^'"]+)\1\s*\)/g;

  while (pending.length) {
    const relativePath = pending.pop();
    if (visited.has(relativePath)) continue;
    visited.add(relativePath);
    assert.ok(installationFiles.has(relativePath), `Installer package omits ${relativePath}`);
    const absolutePath = path.join(projectRoot, relativePath);
    if (!relativePath.endsWith('.js')) continue;
    const source = await fs.promises.readFile(absolutePath, 'utf8');
    const requireFromFile = Module.createRequire(absolutePath);
    for (const match of source.matchAll(localRequire)) {
      const resolved = requireFromFile.resolve(match[2]);
      const dependencyPath = path.relative(projectRoot, resolved).split(path.sep).join('/');
      if (dependencyPath.startsWith('..') || path.isAbsolute(dependencyPath)) continue;
      assert.ok(
        installationFiles.has(dependencyPath),
        `${relativePath} requires ${dependencyPath}, which is absent from the installer package`,
      );
      if (dependencyPath.endsWith('.js')) {
        assert.ok(safeFilePath(dependencyPath), `Updater package cannot include ${dependencyPath}`);
        pending.push(dependencyPath);
      }
    }
  }
});

test('release verifier rejects a modified installation file even when update files are intact', async () => {
  await temporaryDirectory(async directory => {
    const installContent = 'trusted install source';
    const updateContent = 'window.updated = true;';
    const manifest = {
      format: 'teralth-wiki-update-v1',
      id: 'release-1-0-1',
      version: '1.0.1',
      files: [{ path: 'public/app.js', sha256: digest(updateContent) }],
      migrations: [],
      installation: [{ path: 'server.js', sha256: digest(installContent) }],
    };
    const archive = await writePackage(directory, manifest, {
      'files/public/app.js': updateContent,
      'server.js': 'modified install source',
    });
    await assert.rejects(
      verifyUpdatePackage(archive.file, archive.publicKey),
      /verificación del archivo de instalación server\.js falló/,
    );
  });
});

test('update file allowlist and SQL parser reject paths and multiple statements', () => {
  assert.equal(safeFilePath('public/admin-updates.js'), true);
  assert.equal(safeFilePath('public/maintenance.js'), true);
  assert.equal(safeFilePath('public/maintenance.css'), true);
  assert.equal(safeFilePath('public/maintenance.html'), true);
  assert.equal(safeFilePath('schema.sql'), true);
  assert.equal(safeFilePath('public/../server.js'), false);
  assert.equal(singleSqlStatement("INSERT INTO names VALUES ('one;two');"), "INSERT INTO names VALUES ('one;two')");
  assert.equal(
    singleSqlStatement('CREATE TABLE widgets (id INT); -- one statement\n'),
    'CREATE TABLE widgets (id INT); -- one statement',
  );
  assert.throws(() => singleSqlStatement('SELECT 1; DROP TABLE users'), /una sola sentencia/);
  assert.throws(() => singleSqlStatement('   '), /está vacía/);
});

test('update validation rejects missing uploads before package verification', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf('function beginUpdateValidation(stage)');
  const end = source.indexOf("\napp.post(\n  '/api/admin/updates/automatic/validate'", start);
  assert.ok(start >= 0 && end > start);
  let handlers = [], verified = false;
  const context = {
    app: { post: (...args) => { handlers = args.slice(1); } },
    auth: (_req, _res, next) => next(),
    requirePermission: () => (_req, _res, next) => next(),
    updateLimiter: (_req, _res, next) => next(),
    updateMaintenance: { active: false },
    updateValidationBusy: false,
    updateUploadRoot: 'updates',
    clearPendingValidatedUpdate() {},
    setUpdateValidation() {},
    updateValidationState: { progress: 0 },
    updateUpload: { single: () => (_req, _res, next) => next() },
    UpdateError,
    generatedUploadPath() { throw new Error('Should not resolve a missing upload.'); },
    verifyUpdatePackage() { verified = true; },
    removeTemporaryUpload: async () => {},
  };
  vm.runInNewContext(source.slice(start, end), context);
  const req = { session: { user: { id: 8 } } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  for (const middleware of handlers.slice(0, -1)) {
    await new Promise((resolve, reject) => {
      try {
        middleware(req, res, error => error ? reject(error) : resolve());
      } catch (error) {
        reject(error);
      }
    });
  }
  await handlers.at(-1)(req, res, error => { throw error; });
  assert.equal(res.statusCode, 400);
  assert.equal(verified, false);
  assert.equal(context.updateValidationBusy, false);
});

test('update preflight rejects invalid code and tests database and disk readiness before backup', async () => {
  await temporaryDirectory(async (directory) => {
    const calls = [];
    const connection = {
      async query(sql) {
        calls.push(sql);
        return [[{ ready: 1 }]];
      },
    };
    const pkg = {
      files: [{ path: 'public/app.js', content: Buffer.from('window.value = ;') }],
      migrations: [],
    };
    await assert.rejects(
      preflightUpdatePackage(pkg, { root: directory, connection }),
      /sintaxis falló/,
    );
    assert.deepEqual(calls, []);

    pkg.files[0].content = Buffer.from('window.value = true;');
    let progress = 0;
    await preflightUpdatePackage(pkg, {
      root: directory,
      connection,
      onProgress: (stage, value) => {
        assert.equal(stage, 'preflight');
        progress = value;
      },
    });
    assert.deepEqual(calls, ['SELECT 1 AS ready']);
    assert.equal(progress, 28);
  });
});

test('update preflight validates JavaScript syntax without executing package code', async () => {
  await temporaryDirectory(async (directory) => {
    const marker = `__teralth_preflight_${crypto.randomBytes(8).toString('hex')}`;
    const source = `globalThis[${JSON.stringify(marker)}] = true;`;
    const connection = { async query() { return [[{ ready: 1 }]]; } };
    const pkg = { files: [{ path: 'public/app.js', content: Buffer.from(source) }], migrations: [] };
    delete globalThis[marker];
    try {
      await preflightUpdatePackage(pkg, { root: directory, connection });
      assert.equal(globalThis[marker], undefined);

      const diagramEntry = await fs.promises.readFile(
        path.join(__dirname, '../../scripts/assets/editor-diagram-entry.js'),
      );
      await preflightUpdatePackage(
        {
          files: [{ path: 'scripts/assets/editor-diagram-entry.js', content: diagramEntry }],
          migrations: [],
        },
        { root: directory, connection },
      );

      await assert.rejects(
        preflightUpdatePackage(
          {
            files: [{ path: 'public/module.js', content: Buffer.from('export const invalid = ;') }],
            migrations: [],
          },
          { root: directory, connection },
        ),
        /sintaxis falló/,
      );
    } finally {
      delete globalThis[marker];
    }
  });
});

test('update preflight validates every JavaScript file in the install inventory', async () => {
  await temporaryDirectory(async (directory) => {
    const javascriptPaths = (await collectInstallationFiles())
      .filter(file => file.endsWith('.js') && safeFilePath(file));
    for (const buildOnlySource of [
      'scripts/assets/editor-diagram-entry.js',
      'scripts/assets/editor-format-entry.js',
      'scripts/assets/editor-math-entry.js',
      'scripts/assets/editor-source-entry.js',
      'scripts/assets/optional-elk-entry.js',
      'scripts/assets/react-toastify-entry.js',
    ])
      assert.equal(javascriptPaths.includes(buildOnlySource), false);
    const publicFile = require('../../scripts/project-layout').publicFile;
    const html = await fs.promises.readFile(publicFile('index.html'), 'utf8');
    const entrypoint = html.match(/src="\/wiki-assets\/([a-z0-9_.-]+\.js)"/i)?.[1];
    assert.ok(entrypoint, 'Installer package omits the generated React entrypoint');
    assert.ok(javascriptPaths.includes('scripts/wiki-assets/' + entrypoint));
    for (const name of ['tinymce-', 'diagram-render-', 'admin.updates-']) {
      assert.ok(javascriptPaths.some(file => file.startsWith('scripts/wiki-assets/' + name)), name);
    }
    const files = await Promise.all(
      javascriptPaths.map(async relativePath => ({
        path: relativePath,
        content: await fs.promises.readFile(path.join(__dirname, '../..', relativePath)),
      })),
    );
    for (const file of files)
      assert.doesNotThrow(
        () => {
          if (file.path.startsWith('scripts/wiki-assets/') || file.path.startsWith('custom/templates/default/build/wiki-assets/'))
            require('acorn').parse(file.content.toString('utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
          else new vm.Script(file.content.toString('utf8'), { filename: file.path });
        },
        `Installer contains invalid JavaScript in ${file.path}`,
      );
    await preflightUpdatePackage(
      { files, migrations: [] },
      { root: directory, connection: { async query() { return [[{ ready: 1 }]]; } } },
    );
  });
});

test('applying an update creates a backup, installs files, and releases its database lock', async () => {
  await temporaryDirectory(async (directory) => {
    await fs.promises.mkdir(path.join(directory, 'public'));
    await fs.promises.writeFile(path.join(directory, 'public', 'app.js'), 'old content');
    const pool = makePool();
    let restarted = false;
    const result = await applyUpdatePackage({
      pkg: { id: 'release-1-0-1', version: '1.0.1', files: [{ path: 'public/app.js', content: Buffer.from('window.updateReady = true;') }], migrations: [] },
      root: directory,
      pool,
      createBackup: async () => ({ name: 'backup-1' }),
      restart: async () => { restarted = true; },
      installedVersion: '1.0.0',
    });
    assert.equal(
      await fs.promises.readFile(path.join(directory, 'public', 'app.js'), 'utf8'),
      'window.updateReady = true;',
    );
    assert.equal(result.backup, 'backup-1');
    assert.equal(restarted, true);
    assert.ok(pool.calls.some(([owner, sql]) => owner === 'connection' && sql.includes('RELEASE_LOCK')));
    assert.ok(pool.calls.some(([owner]) => owner === 'release'));
  });
});

test('updates preserve customized mail templates and install missing templates', async () => {
  await temporaryDirectory(async directory => {
    await fs.promises.mkdir(path.join(directory, 'emails'));
    await fs.promises.writeFile(path.join(directory, 'emails', 'register.html'), 'Operator custom template');
    await applyUpdatePackage({
      pkg: { id: 'mail-preservation', version: '1.0.1', files: [
        { path: 'emails/register.html', content: Buffer.from('New default template') },
        { path: 'emails/passkey_created.html', content: Buffer.from('Missing default template') },
      ], migrations: [] },
      root: directory, pool: makePool(), installedVersion: '1.0.0',
      createBackup: async () => ({ name: 'backup-mail' }), restart: async () => {},
    });
    assert.equal(await fs.promises.readFile(path.join(directory, 'emails/register.html'), 'utf8'), 'Operator custom template');
    assert.equal(await fs.promises.readFile(path.join(directory, 'emails/passkey_created.html'), 'utf8'), 'Missing default template');
    assert.equal(safeInstallationPath('uploads/avatars/avatar_1.png'), false);
    assert.equal(safeFilePath('databases/schemas/schema.sqlite.sql'), true);
    assert.equal(safeFilePath('databases/migrations/../../data/private.sql'), false);
  });
});

test('a verified release reset can replace an older installation with a higher semantic version', async () => {
  await temporaryDirectory(async (directory) => {
    await fs.promises.mkdir(path.join(directory, 'public'));
    const pkg = {
      id: 'v0.1.1',
      version: '0.1.1',
      files: [{ path: 'public/app.js', content: Buffer.from('window.updateReady = true;') }],
      migrations: [],
    };
    const options = {
      pkg,
      root: directory,
      pool: makePool(),
      createBackup: async () => ({ name: 'backup-reset' }),
      restart: async () => {},
      installedVersion: '2.2.7',
    };

    await assert.rejects(applyUpdatePackage(options), /La versión debe ser superior/);
    const result = await applyUpdatePackage({ ...options, allowVersionReset: true });

    assert.equal(result.version, '0.1.1');
    assert.equal(
      await fs.promises.readFile(path.join(directory, 'public', 'app.js'), 'utf8'),
      'window.updateReady = true;',
    );
  });
});

test('failed migrations restore files installed by the same update', async () => {
  await temporaryDirectory(async (directory) => {
    await fs.promises.mkdir(path.join(directory, 'public'));
    const target = path.join(directory, 'public', 'app.js');
    await fs.promises.writeFile(target, 'previous version');
    const pool = makePool({ failMigration: true });
    await assert.rejects(
      applyUpdatePackage({
        pkg: {
          id: 'release-1-0-1',
          version: '1.0.1',
          files: [{ path: 'public/app.js', content: Buffer.from('window.updateReady = true;') }],
          migrations: [{ id: 'create-widgets', sha256: digest('CREATE TABLE widgets (id INT);'), sql: 'CREATE TABLE widgets (id INT);' }],
        },
        root: directory,
        pool,
        createBackup: async () => ({ name: 'backup-1' }),
        restart: async () => {},
        installedVersion: '1.0.0',
      }),
      /Migration failed/,
    );
    assert.equal(await fs.promises.readFile(target, 'utf8'), 'previous version');
    assert.ok(pool.calls.some(([owner, sql]) => owner === 'connection' && sql.includes('RELEASE_LOCK')));
  });
});

test('column migrations work before and after automatic schema repair without losing page data', async () => {
  const { SqlitePool } = require('../../scripts/database');
  for (const repaired of [false, true]) await temporaryDirectory(async directory => {
    const pool = new SqlitePool(path.join(directory, 'migration.sqlite'));
    try {
      await pool.query(`CREATE TABLE pages (id INTEGER PRIMARY KEY,content TEXT${repaired ? ',tags JSON NULL' : ''})`);
      await pool.query("INSERT INTO pages(id,content) VALUES(1,'Keep this content')");
      const sql = 'ALTER TABLE pages ADD COLUMN tags JSON NULL;';
      await applyUpdatePackage({
        pkg: { id: 'publication-update', version: '1.0.1', files: [], migrations: [{ id: 'add-tags', path: 'add-tags.sql', sha256: crypto.createHash('sha256').update(sql).digest('hex'), sql }] },
        root: directory, pool, createBackup: async () => ({ name: 'test-backup' }), restart: async () => {}, installedVersion: '1.0.0',
      });
      const [[page]] = await pool.query('SELECT content,tags FROM pages WHERE id=1');
      assert.equal(page.content, 'Keep this content'); assert.equal(page.tags, null);
      const [[record]] = await pool.query("SELECT migration_id FROM wiki_update_migrations WHERE migration_id='add-tags'");
      assert.equal(record.migration_id, 'add-tags');
    } finally { await pool.end(); }
  });
});
