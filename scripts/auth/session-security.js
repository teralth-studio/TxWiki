const crypto = require('node:crypto');
const ANONYMOUS_SESSION_MS = 30 * 60 * 1000;
// Browsers cap persistent cookies at roughly 400 days.
const PERSISTENT_COOKIE_MS = 400 * 24 * 60 * 60 * 1000;

// Bind authentication to the credential actually checked at sign-in. Deleting
// stored sessions alone cannot revoke an already loaded request that saves later.
function credentialBinding(userId, passwordHash) {
  if (typeof passwordHash !== 'string' || !passwordHash) return null;
  return crypto.createHash('sha256').update(`${userId}:${passwordHash}`).digest('hex');
}

function sessionExpiresAt(session, now = Date.now()) {
  const expiresAt = Date.parse(session?.cookie?.expires || '');
  if (!Number.isFinite(expiresAt)) return now + ANONYMOUS_SESSION_MS;

  const originalMaxAge = Number(session.cookie.originalMaxAge);
  if (session?.user && session.rememberMe !== true && originalMaxAge > ANONYMOUS_SESSION_MS)
    return expiresAt - originalMaxAge + ANONYMOUS_SESSION_MS;

  return expiresAt;
}

function persistAuthenticatedSession(session) {
  if (session?.user && session.cookie)
    session.cookie.maxAge = session.rememberMe === true ? PERSISTENT_COOKIE_MS : ANONYMOUS_SESSION_MS;
}

function refreshAuthenticatedSession(req, res, next) {
  persistAuthenticatedSession(req.session);
  next();
}

module.exports = {
  ANONYMOUS_SESSION_MS,
  PERSISTENT_COOKIE_MS,
  credentialBinding,
  persistAuthenticatedSession,
  refreshAuthenticatedSession,
  sessionExpiresAt,
};
