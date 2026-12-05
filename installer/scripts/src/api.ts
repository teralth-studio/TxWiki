import type { InstallerState } from './installer/model';

export function databasePayload(db: InstallerState['db']) {
  return { dbType: db.engine, dbHost: db.host, dbPort: db.port, dbName: db.database, dbUser: db.user,
    dbPassword: db.password, dbSsl: db.ssl, dbSqliteFile: db.sqliteFile };
}
export function smtpPayload(smtp: InstallerState['smtp']) {
  const name = smtp.fromName.trim().replace(/[<>"\r\n]/g, '');
  return { smtpEnabled: smtp.enabled, smtpHost: smtp.host, smtpPort: smtp.port, smtpUser: smtp.user,
    smtpPassword: smtp.password, smtpSecure: smtp.secure, smtpFrom: name ? `${name} <${smtp.fromEmail}>` : smtp.fromEmail,
    smtpTestEmail: smtp.testRecipient };
}
export async function setupRequest(action: string, setupKey: string, body: unknown = {}, signal?: AbortSignal) {
  const response = await fetch('/api/setup/' + action, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Setup-Key': setupKey }, body: JSON.stringify(body), signal });
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'The request could not be completed.'); }
  return response;
}
export async function readProgress(response: Response, onProgress: (item: any) => void) {
  if (!response.body) throw Error('The server did not return progress.');
  const reader = response.body.getReader(); const decoder = new TextDecoder(); let pending = ''; let final: any;
  try {
    while (true) {
      const { done, value } = await reader.read(); pending += decoder.decode(value, { stream: !done });
      if (pending.length > 1024 * 1024) throw Error('The server returned an invalid progress response.');
      let position;
      while ((position = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, position).trim(); pending = pending.slice(position + 1);
        if (!line) continue; const item = JSON.parse(line); if (item.error) throw Error(item.error);
        onProgress(item); final = item;
      }
      if (done) break;
    }
    if (pending.trim()) { final = JSON.parse(pending); if (final.error) throw Error(final.error); onProgress(final); }
    return final;
  } finally { reader.releaseLock(); }
}
async function imageData(file: InstallerState['logo']) {
  if (!file) return undefined;
  if (!file.file) throw Error('Select the image again before installing.');
  return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(Error('The image could not be read.')); reader.readAsDataURL(file.file!); });
}
export async function installationPayload(state: InstallerState, language: string) {
  return { ...databasePayload(state.db), ...smtpPayload(state.smtp), language,
    siteName: state.site.name, baseUrl: state.site.publicUrl, nodeEnv: state.site.environment,
    appHost: state.site.listenHost, appPort: state.site.appPort, adminUsername: state.admin.username,
    adminEmail: state.admin.email, adminPassword: state.admin.password, adminPasswordConfirm: state.admin.confirm,
    siteLogo: await imageData(state.logo), siteFavicon: await imageData(state.favicon), importToken: state.importToken };
}
