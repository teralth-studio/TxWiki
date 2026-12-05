'use strict';

async function ensureBackgroundJobHistory(pool, databaseType) {
  await pool.query(databaseType === 'sqlite'
    ? "CREATE TABLE IF NOT EXISTS background_job_history (id INTEGER PRIMARY KEY,status TEXT NOT NULL DEFAULT 'queued',category TEXT NOT NULL,action TEXT NOT NULL,error_code TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    : "CREATE TABLE IF NOT EXISTS background_job_history (id BIGINT UNSIGNED NOT NULL PRIMARY KEY,status ENUM('queued','running','success','error') NOT NULL DEFAULT 'queued',category VARCHAR(40) NOT NULL,action VARCHAR(120) NOT NULL,error_code VARCHAR(100) NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)");

  const indexes = databaseType === 'sqlite'
    ? [
        'CREATE INDEX IF NOT EXISTS idx_background_job_history_status_date ON background_job_history(status,created_at,id)',
        'CREATE INDEX IF NOT EXISTS idx_background_job_history_category_date ON background_job_history(category,created_at,id)',
      ]
    : [
        'CREATE INDEX idx_background_job_history_status_date ON background_job_history(status,created_at,id)',
        'CREATE INDEX idx_background_job_history_category_date ON background_job_history(category,created_at,id)',
      ];
  for (const statement of indexes) {
    try {
      await pool.query(statement);
    } catch (error) {
      if (databaseType !== 'mysql' || !['ER_DUP_KEYNAME', 'ER_DUP_FIELDNAME'].includes(error.code)) throw error;
    }
  }

  await pool.query(
    "INSERT IGNORE INTO background_job_history (id,status,category,action,error_code,created_at,updated_at) SELECT id,CASE status WHEN 'queued' THEN 'queued' WHEN 'processing' THEN 'running' WHEN 'done' THEN 'success' ELSE 'error' END,CASE job_type WHEN 'mail' THEN 'SMTP' WHEN 'backup' THEN 'Backups' ELSE 'System' END,CASE job_type WHEN 'mail' THEN 'Send email' WHEN 'backup' THEN 'Create backup' ELSE 'Execute system task' END,CASE WHEN status='failed' THEN 'JOB_FAILED' ELSE NULL END,created_at,COALESCE(completed_at,created_at) FROM background_jobs",
  );
  const [history] = await pool.query('SELECT COALESCE(MAX(id),0) AS last_id FROM background_job_history');
  const last = Number(history[0]?.last_id || 0);
  if (!Number.isSafeInteger(last) || last < 0) throw new Error('JOB_HISTORY_SEQUENCE_INVALID');
  if (last) {
    const [queued] = await pool.query('SELECT COALESCE(MAX(id),0) AS last_id FROM background_jobs');
    if (Number(queued[0]?.last_id || 0) >= last) return;
    if (databaseType === 'sqlite') {
      await pool.query("UPDATE sqlite_sequence SET seq=MAX(seq,?) WHERE name='background_jobs'", [last]);
      await pool.query("INSERT INTO sqlite_sequence (name,seq) SELECT 'background_jobs',? WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='background_jobs')", [last]);
    } else {
      const [sequence] = await pool.query("SELECT AUTO_INCREMENT AS next_id FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='background_jobs'");
      if (Number(sequence[0]?.next_id || 0) > last) return;
      // The value comes from the database, is range-checked above, and is never
      // interpolated from a request. Imported history IDs must not be reused.
      await pool.query(`ALTER TABLE background_jobs AUTO_INCREMENT=${last + 1}`);
    }
  }
}

module.exports = { ensureBackgroundJobHistory };
