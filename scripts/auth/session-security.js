const crypto = require('node:crypto');
const ANONYMOUS_SESSION_MS = 30 * 60 * 1000;
// Browsers cap persistent cookies; renew this window on every authenticated visit.
// The database session itself has no time-based expiry.
const PERSISTENT_COOKIE_MS = 400 * 24 * 60 * 60 * 1000;

// Bind authentication to the credential actually checked at sign-in. Deleting
// stored sessions alone cannot revoke an already loaded request that saves later.
function credentialBinding(userId, passwordHash) {
  if (typeof passwordHash !== 'string' || !passwordHash) return null;
  return crypto.createHash('sha256').update(`${userId}:${passwordHash}`).digest('hex');
}

function persistAuthenticatedSession(session) {
  if (session?.user && session.cookie) session.cookie.maxAge = PERSISTENT_COOKIE_MS;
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
};
