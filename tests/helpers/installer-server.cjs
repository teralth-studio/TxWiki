'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFile } = require('node:child_process');
const { collectInstallationFiles } = require('../../scripts/create-release-package');

async function startInstallerServer() {
  const root = path.resolve(__dirname, '../..');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'txwiki-installer-e2e-'));
  let child;
  const close = async () => {
    if (child?.exitCode === null) {
      if (process.platform === 'win32') await new Promise(resolve => execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => resolve()));
      else { try { process.kill(-child.pid, 'SIGTERM'); } catch {} }
      await new Promise(resolve => { if (child.exitCode !== null) return resolve(); child.once('exit', resolve); setTimeout(resolve, 5000).unref(); });
    }
    if (path.dirname(directory) !== os.tmpdir() || !path.basename(directory).startsWith('txwiki-installer-e2e-')) throw Error('Unsafe installer fixture directory');
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    for (const relative of await collectInstallationFiles(root)) {
      const target = path.join(directory, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(path.join(root, relative), target);
    }
    const port = await new Promise(resolve => { const listener = net.createServer(); listener.listen(0, '127.0.0.1', () => { const port = listener.address().port; listener.close(() => resolve(port)); }); });
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (/^(?:DB_|SMTP_|ADMIN_|SESSION_|BASE_URL$|SITE_|P_SERVER_UUID$|DATA_DIR$)/.test(name)) delete env[name];
    Object.assign(env, { NODE_PATH: path.join(root, 'node_modules'), NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port), DATA_DIR: './data' });
    child = spawn(process.execPath, ['launcher.js'], { cwd: directory, env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-16000); });
    child.on('error', error => { output += error.code; });
    const origin = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw Error('Installer fixture failed: ' + output);
      try { if ((await fetch(origin + '/api/setup/status')).ok) return { directory, origin, close, setupKey: (await fs.readFile(path.join(directory, 'setup.key'), 'utf8')).trim(), output: () => output }; } catch {}
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw Error('Installer fixture startup timed out: ' + output);
  } catch (error) { await close(); throw error; }
}
module.exports = { startInstallerServer };
