'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { collectReleaseMigrations } = require('./create-release-package');
const { ensureUpdateTables } = require('./site-updater');

// Called only after constructing a fresh schema, never to mark an upgrade done.
async function recordInitialSchemaMigrations(pool, root = path.resolve(__dirname, '..')) {
  const migrations = await collectReleaseMigrations(root);
  await ensureUpdateTables(pool);
  for (const migration of migrations) {
    const content = await fs.readFile(path.join(root, migration.source));
    const digest = crypto.createHash('sha256').update(content).digest('hex');
    await pool.query(
      'INSERT IGNORE INTO wiki_update_migrations (migration_id,update_id,sha256) VALUES (?,?,?)',
      [migration.id, 'initial-schema', digest],
    );
  }
}

module.exports = { recordInitialSchemaMigrations };
