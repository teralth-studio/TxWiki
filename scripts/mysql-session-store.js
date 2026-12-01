'use strict';

const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const { sessionExpiresAt } = require('./session-security');

// Keep the existing MySQL schema while expiring sessions according to their cookie.
class PersistentMySQLSessionStore extends MySQLStore {
  complete(promise, callback) {
    if (typeof callback === 'function') promise.then(value => callback(null, value), callback);
    return promise;
  }

  expiration(data) {
    return Math.ceil(sessionExpiresAt(data) / 1000);
  }

  get(sid, callback) {
    return this.complete(this.query('SELECT data,expires FROM sessions WHERE session_id=?', [sid]).then(async ([rows]) => {
      const row = rows[0];
      if (!row) return null;
      const expires = Number(row.expires);
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      if (!Number.isFinite(expires) || (expires !== 0 && expires <= Date.now() / 1000) || sessionExpiresAt(data) <= Date.now()) {
        await this.query('DELETE FROM sessions WHERE session_id=?', [sid]);
        return null;
      }
      return data;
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
