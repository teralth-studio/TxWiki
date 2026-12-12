'use strict';

function decodeSetting(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
}

function normalizeCreationDate(value) {
  const decoded = decodeSetting(value);
  if (!(decoded instanceof Date) && (typeof decoded !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[T ]|$)/.test(decoded)))
    return null;
  const date = new Date(typeof decoded === 'string' && /^\d{4}-\d{2}-\d{2} \d/.test(decoded)
    ? decoded.replace(' ', 'T') + 'Z'
    : decoded);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

async function optionalOverviewData(section, read) {
  try { return await read(); }
  catch (error) {
    const code = /^[A-Z0-9_]{1,80}$/.test(error.code || '') ? error.code : 'UNKNOWN';
    console.warn('[Teralth Wiki] Overview data unavailable', { section, code });
    return null;
  }
}

async function readOverview({ query, canReadActivity, checkStorage, checkSmtp, proxy, backups }) {
  const probe = async callback => {
    try { await callback(); return 'operational'; } catch { return 'offline'; }
  };
  const checkedAt = new Date().toISOString();
  const [database, storage, smtp, status, info, activity, logs, scheduledBackups] = await Promise.all([
    probe(() => query('SELECT 1')),
    probe(checkStorage),
    checkSmtp ? probe(checkSmtp) : 'notConfigured',
    optionalOverviewData('jobs', () => query("SELECT category,COUNT(*) AS total FROM background_job_history WHERE status='error' AND updated_at>=? GROUP BY category",
      [new Date(Date.now() - 86400000)])),
    query("SELECT setting_key,setting_value FROM settings WHERE setting_key IN ('site_access','site_created_at')"),
    canReadActivity ? optionalOverviewData('registration activity', () => query("SELECT username,created_at AS occurredAt FROM users ORDER BY created_at DESC,id DESC LIMIT 5")) : [],
    canReadActivity ? optionalOverviewData('audit activity', () => query(`SELECT username,action_key AS actionKey,occurred_at AS occurredAt FROM admin_logs
      WHERE action_key LIKE 'page%' OR action_key LIKE 'theme%' OR action_key LIKE 'backup%' OR action_key LIKE 'update%'
        OR action_key LIKE '%.updated' OR action_key='user.created'
      ORDER BY occurred_at DESC,id DESC LIMIT 5`)) : [],
    canReadActivity ? optionalOverviewData('backup activity', () => query("SELECT updated_at AS occurredAt FROM background_job_history WHERE LOWER(category) IN ('backup','backups') AND status='success' ORDER BY updated_at DESC,id DESC LIMIT 5")) : [],
  ]);
  const savedCreation = info.find(row => row.setting_key === 'site_created_at');
  let createdAt = normalizeCreationDate(savedCreation?.setting_value);
  if (!createdAt) {
    const [space] = await optionalOverviewData('creation date', () => query("SELECT created_at FROM spaces WHERE slug='main'")) || [];
    createdAt = normalizeCreationDate(space?.created_at);
    if (!savedCreation && createdAt) {
      const fallback = createdAt;
      createdAt = await optionalOverviewData('persist creation date', async () => {
        await query("INSERT IGNORE INTO settings (setting_key,setting_value) VALUES ('site_created_at',?)", [JSON.stringify(fallback)]);
        const [saved] = await query("SELECT setting_value FROM settings WHERE setting_key='site_created_at'");
        return normalizeCreationDate(saved?.setting_value);
      }) || fallback;
    }
  }
  const errors = status?.reduce((sum, row) => sum + Number(row.total), 0);
  const backupErrors = status?.filter(row => /^backups?$/i.test(row.category)).reduce((sum, row) => sum + Number(row.total), 0);
  const secure = proxy.secure;
  const health = {
    database, storage, smtp, reverseProxy: !proxy.configured ? 'notConfigured' : secure ? 'operational' : 'degraded',
    jobs: !status ? 'unknown' : errors ? 'degraded' : 'operational',
    backups: !backups.enabled ? 'notConfigured' : backupErrors ? 'degraded' : backups.hasBackup ? 'operational' : 'unknown',
  };
  const recent = [...(logs || []), ...(activity || []).map(row => ({ ...row, actionKey: 'account.register' })),
    ...(scheduledBackups || []).map(row => ({ ...row, username: '', actionKey: 'backup.created' }))]
    .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt)).slice(0, 5);
  const access = info.find(row => row.setting_key === 'site_access');
  const mode = decodeSetting(access?.setting_value)?.mode;
  return {
    visibility: access ? (['public', 'private', 'account', 'password'].includes(mode) ? mode : 'unknown') : 'public',
    createdAt, checkedAt, health, recent,
    attention: {
      errors, backupErrors, backupsDisabled: !backups.enabled, backupMissing: backups.enabled && backups.hasBackup === false,
      storage: storage === 'offline', smtp: smtp === 'offline', reverseProxy: proxy.configured && !secure,
      insecure: !secure,
    },
  };
}

module.exports = { readOverview, optionalOverviewData };
