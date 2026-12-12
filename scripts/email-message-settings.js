const fs = require('node:fs');
const path = require('node:path');
const sanitizeHtml = require('sanitize-html');

const account = ['username', 'email'];
const event = [...account, 'date', 'hour', 'login_ip', 'login_platform', 'login_device'];
const messages = {
  smtp_test: ['Teralth Wiki SMTP test', ['test_email']],
  register: ['Confirm your account', [...account, 'date', 'hour', 'verify_link']],
  password_reset: ['Reset your password', [...account, 'reset_link']],
  password_changed: ['Password updated', account],
  temporary_password: ['Temporary password', [...account, 'temporary_password', 'expires_at']],
  new_follower: ['New follower', ['username', 'actor_name', 'profile_link']],
  feed_post: ['New post on your feed', ['username', 'actor_name', 'feed_link', 'message']],
  feed_reply: ['New reply on your feed', ['username', 'actor_name', 'feed_link', 'message']],
  login_success: ['New sign-in', event],
  two_factor_enabled: ['2FA enabled', event],
  two_factor_disabled: ['2FA disabled', event],
  passkey_created: ['Passkey added', [...event, 'passkey_name']],
  passkey_deleted: ['Passkey removed', [...event, 'passkey_name']],
  email_change_confirmation: ['Confirm your new email address', ['username', 'new_email', 'confirmation_link']],
  email_change_requested: ['Email change requested', ['username', 'current_email', 'new_email']],
};
const descriptions = {
  username: 'Username', email: 'Account email address', date: 'Date of the event', hour: 'Time of the event',
  login_ip: 'IP address', login_platform: 'Device platform', login_device: 'Device or browser',
  verify_link: 'Account verification link', reset_link: 'Password reset link', temporary_password: 'Temporary password',
  expires_at: 'Expiration date', passkey_name: 'Passkey name', new_email: 'New email address',
  current_email: 'Current email address', confirmation_link: 'Email change confirmation link',
  test_email: 'Test email address', actor_name: 'Username of the person who performed the action', profile_link: 'Link to your followers',
  feed_link: 'Link to the profile feed', message: 'Text of the post or reply',
};
const descriptionsEs = {
  username: 'Nombre de usuario', email: 'Correo de la cuenta', date: 'Fecha del evento', hour: 'Hora del evento',
  login_ip: 'Dirección IP', login_platform: 'Plataforma del dispositivo', login_device: 'Dispositivo o navegador',
  verify_link: 'Enlace de verificación de cuenta', reset_link: 'Enlace de restablecimiento', temporary_password: 'Contraseña temporal',
  expires_at: 'Fecha de vencimiento', passkey_name: 'Nombre de la llave de acceso', new_email: 'Nuevo correo',
  current_email: 'Correo actual', confirmation_link: 'Enlace de confirmación del nuevo correo', test_email: 'Correo de prueba',
  actor_name: 'Nombre de usuario de la persona que realizó la acción', profile_link: 'Enlace a tus seguidores',
  feed_link: 'Enlace a las publicaciones del perfil', message: 'Texto de la publicación o respuesta',
};
const variables = /\{\{\s*([a-z_]+)\s*\}\}/g;
const bodyOnly = new Set(['verify_link', 'reset_link', 'temporary_password', 'confirmation_link', 'message']);
const smtpTestText = 'This is a test message confirming that Teralth Wiki can send email with this SMTP configuration.';
const key = id => 'smtp_message_' + id;
function validateMessage(id, input) {
  if (!Object.hasOwn(messages, id)) throw Object.assign(new Error('Email template not found.'), { status: 404 });
  const { subject, html } = input || {};
  if (typeof subject !== 'string' || !subject.trim() || subject.length > 200 || /[\u0000-\u001f\u007f]/.test(subject) ||
      typeof html !== 'string' || !html.trim() || Buffer.byteLength(html, 'utf8') > 65536)
    throw Object.assign(new Error('Enter a valid subject and message body.'), { status: 400 });
  const allowed = messages[id][1];
  if ([...subject.matchAll(variables)].some(([, name]) => bodyOnly.has(name)) ||
      [...subject.matchAll(variables), ...html.matchAll(variables)].some(([, name]) => !allowed.includes(name)))
    throw Object.assign(new Error('The message contains an unsupported variable.'), { status: 400 });
  return { subject: subject.trim(), html };
}

const escapeHtml = value => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function renderMessage(template, values, htmlToText) {
  const subject = template.subject.replace(variables, (_, name) => String(values[name] ?? '').replace(/[\u0000-\u001f\u007f]/g, ' '));
  const html = sanitizeHtml(template.html.replace(variables, (_, name) => escapeHtml(String(values[name] ?? ''))), {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img'],
    allowedAttributes: { a: ['href', 'title'], img: ['src', 'alt', 'width', 'height'], '*': ['align'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
  });
  return { subject, html, text: htmlToText(html) };
}
const readTemplate = value => typeof value === 'string' ? JSON.parse(value) : value;

async function storedMessage(query, id) {
  const [row] = await query('SELECT setting_value FROM settings WHERE setting_key=?', [key(id)]);
  return row ? readTemplate(row.setting_value) : null;
}

function registerEmailMessageSettings(app, { auth, authorize, limiter, query, directory }) {
  const route = '/api/admin/smtp/messages';
  app.get(route, auth, authorize, async (req, res, next) => {
    try {
      const rows = await query("SELECT setting_key,setting_value FROM settings WHERE setting_key LIKE 'smtp_message_%'");
      const stored = new Map(rows.map(row => [row.setting_key, row.setting_value]));
      res.set('Cache-Control', 'no-store').json({ messages: Object.entries(messages).map(([id, [subject]]) => ({
        id, subject: stored.has(key(id)) ? readTemplate(stored.get(key(id))).subject : subject,
      })) });
    } catch (error) { next(error); }
  });
  app.get(route + '/:id', auth, authorize, async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!Object.hasOwn(messages, id)) return res.sendStatus(404);
      const [subject, allowed] = messages[id];
      let template = await storedMessage(query, id);
      if (!template) {
        const body = id === 'smtp_test' ? smtpTestText : await fs.promises.readFile(path.join(directory, id + '.html'), 'utf8');
        const html = /<[a-z][^>]*>/i.test(body) ? body : body.trim().split(/\r?\n\s*\r?\n/).map(paragraph =>
          '<p>' + escapeHtml(paragraph).replace(/\r?\n/g, '<br>') + '</p>').join('\n');
        template = { subject, html };
      }
      res.set('Cache-Control', 'no-store').json({ ...template, variables: allowed.map(name => ({
        name, description: descriptions[name], descriptionEs: descriptionsEs[name], bodyOnly: bodyOnly.has(name),
      })) });
    } catch (error) { next(error); }
  });
  app.put(route + '/:id', auth, authorize, limiter, async (req, res, next) => {
    try {
      const { id } = req.params;
      const template = validateMessage(id, req.body);
      await query('INSERT INTO settings (setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)', [key(id), JSON.stringify(template)]);
      res.set('Cache-Control', 'no-store').json({ ok: true });
    } catch (error) { next(error); }
  });
}

module.exports = { key, messages, renderMessage, registerEmailMessageSettings, validateMessage, storedMessage, smtpTestText };
