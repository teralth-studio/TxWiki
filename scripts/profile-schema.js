const statements = [
  `CREATE TABLE IF NOT EXISTS profile_username_changes (user_id BIGINT NOT NULL PRIMARY KEY,changed_at BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS user_profiles (user_id BIGINT NOT NULL PRIMARY KEY,full_name VARCHAR(120) NOT NULL DEFAULT '',avatar VARCHAR(255) NOT NULL DEFAULT '',preferred_language VARCHAR(20) NOT NULL DEFAULT 'en',time_zone VARCHAR(64) NULL,login_notifications INT NOT NULL DEFAULT 1,follower_notifications INT NOT NULL DEFAULT 1,feed_post_notifications INT NOT NULL DEFAULT 1,feed_reply_notifications INT NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS oauth_connections (provider VARCHAR(20) NOT NULL PRIMARY KEY,client_id VARCHAR(255) NOT NULL,secret_ciphertext TEXT NOT NULL,redirect_uri VARCHAR(1000) NOT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS oauth_identities (provider VARCHAR(20) NOT NULL,subject VARCHAR(255) NOT NULL,user_id BIGINT NOT NULL,display_name VARCHAR(255) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(provider,subject),UNIQUE(user_id,provider))`,
  `CREATE TABLE IF NOT EXISTS profile_email_changes (user_id BIGINT NOT NULL PRIMARY KEY,email VARCHAR(254) NOT NULL,token_hash CHAR(64) NOT NULL,expires_at BIGINT NOT NULL)`,
];
async function ensureProfileSchema(pool) {
  for (const statement of statements) await pool.query(statement);
  const [columns] = await pool.query(
    'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',
    ['user_profiles'],
  );
  const definitions = {
    time_zone: 'VARCHAR(64) NULL',
    follower_notifications: 'INT NOT NULL DEFAULT 1',
    feed_post_notifications: 'INT NOT NULL DEFAULT 1',
    feed_reply_notifications: 'INT NOT NULL DEFAULT 1',
  };
  for (const [column, definition] of Object.entries(definitions)) {
    if (columns.some(existing => existing.COLUMN_NAME === column)) continue;
    try {
      await pool.query(`ALTER TABLE user_profiles ADD COLUMN ${column} ${definition}`);
    } catch (error) {
      if (error.code !== 'ER_DUP_FIELDNAME' && !String(error.message).includes('duplicate column name: ' + column)) throw error;
    }
  }
}
module.exports = { statements, ensureProfileSchema };
