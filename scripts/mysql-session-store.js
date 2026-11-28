'use strict';

const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const { ANONYMOUS_SESSION_MS } = require('./session-security');

// Keep the existing MySQL schema. expires=0 marks sessions with no automatic expiry.
class PersistentMySQLSessionStore extends MySQLStore {
  complete(promise, callback) {
    if (typeof callback === 'function') promise.then(value => callback(null, value), callback);
    return promise;
  }

  expiration(data) {
    if (data?.user) return 0;
    const parsed = Date.parse(data?.cookie?.expires || '');
    return Math.ceil((Number.isFinite(parsed) ? parsed : Date.now() + ANONYMOUS_SESSION_MS) / 1000);
  }

  get(sid, callback) {
    return this.complete(this.query('SELECT data,expires FROM sessions WHERE session_id=?', [sid]).then(([rows]) => {
      const row = rows[0];
      if (!row) return null;
      const expires = Number(row.expires);
      if (!Number.isFinite(expires) || (expires !== 0 && expires < Date.now() / 1000)) return null;
      return typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    }), callback);
  }

  set(sid, data, callback) {
    return this.complete(this.query(
      'INSERT INTO sessions (session_id,expires,data) VALUES (?,?,?) ON DUPLICATE KEY UPDATE expires=VALUES(expires),data=VALUES(data)',
      [sid, this.expiration(data), JSON.stringify(data)],
    ), callback);
  }

  touch(sid, data, callback) {
    return this.complete(this.query('UPDATE sessions SET expires=? WHERE session_id=?', [this.expiration(data), sid]), callback);
  }

  clearExpiredSessions() {
    return this.query('DELETE FROM sessions WHERE expires<>0 AND expires<?', [Math.floor(Date.now() / 1000)]);
  }

  length(callback) {
    return this.complete(this.query('SELECT COUNT(*) AS count FROM sessions WHERE expires=0 OR expires>=?', [Math.floor(Date.now() / 1000)])
      .then(([rows]) => Number(rows[0]?.count || 0)), callback);
  }

  all(callback) {
    return this.complete(this.query('SELECT data FROM sessions WHERE expires=0 OR expires>=?', [Math.floor(Date.now() / 1000)])
      .then(([rows]) => rows.map(row => typeof row.data === 'string' ? JSON.parse(row.data) : row.data)), callback);
  }
}

module.exports = PersistentMySQLSessionStore;
