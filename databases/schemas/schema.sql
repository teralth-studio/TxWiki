CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(254) NOT NULL UNIQUE,
  username VARCHAR(60) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(64) NOT NULL DEFAULT 'user',
  is_primary_admin BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at DATETIME NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  previous_password_hash VARCHAR(255) NULL,
  temporary_password_expires_at DATETIME NULL,
  two_factor_secret TEXT NULL,
  two_factor_recovery_codes JSON NULL,
  two_factor_last_step BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_users_temporary_expiration (must_change_password,temporary_password_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS spaces (
  slug VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  titles JSON NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'fa-book-open',
  logo VARCHAR(500) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  home_page_slug VARCHAR(150) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  space_slug VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'fa-file-lines',
  sort_order INT NOT NULL DEFAULT 0,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  names JSON NOT NULL,
  KEY idx_categories_space_order (space_slug, sort_order, id),
  FOREIGN KEY (space_slug) REFERENCES spaces(slug) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS pages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  space_slug VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  slug VARCHAR(150) NOT NULL,
  icon VARCHAR(80) NOT NULL DEFAULT 'fa-file-lines',
  page_type ENUM('content','redirect') NOT NULL DEFAULT 'content',
  redirect_url VARCHAR(2048) NULL,
  publication_status VARCHAR(16) NOT NULL DEFAULT 'published',
  is_wip INTEGER NOT NULL DEFAULT 0,
  tags JSON NULL,
  sort_order INT NOT NULL DEFAULT 0,
  titles JSON NOT NULL,
  content JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_page_space_slug (space_slug, slug),
  KEY idx_pages_space_navigation (space_slug, category_id, sort_order, slug),
  FOREIGN KEY (space_slug) REFERENCES spaces(slug) ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS page_revisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  space_slug VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  page_slug VARCHAR(150) NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  icon VARCHAR(80) NOT NULL,
  page_type ENUM('content','redirect') NOT NULL,
  redirect_url VARCHAR(2048) NULL,
  publication_status VARCHAR(16) NOT NULL DEFAULT 'published',
  is_wip INTEGER NOT NULL DEFAULT 0,
  tags JSON NULL,
  sort_order INT NOT NULL DEFAULT 0,
  titles JSON NOT NULL,
  content JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  page_updated_at TIMESTAMP NULL,
  revision_by BIGINT UNSIGNED NULL,
  revision_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_page_revisions_lookup (space_slug,page_slug,id),
  FOREIGN KEY (space_slug) REFERENCES spaces(slug) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS settings (
  setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS reactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  space_slug VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  page_id BIGINT UNSIGNED NOT NULL,
  ip_hash CHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  mood ENUM('happy','neutral','sad') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_reaction_ip_page (page_id, ip_hash),
  KEY idx_reactions_page_mood (page_id, mood),
  KEY idx_reactions_page_user (page_id, user_id),
  FOREIGN KEY (space_slug) REFERENCES spaces(slug) ON DELETE CASCADE,
  FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS account_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  purpose ENUM('verify','reset') NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_token_user_purpose (user_id, purpose),
  INDEX idx_token_expiration (purpose, expires_at, used_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS roles (
  role_key VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  color CHAR(7) NOT NULL DEFAULT '#64748b',
  permissions JSON NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS background_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  job_type VARCHAR(32) NOT NULL,
  dedupe_key VARCHAR(191) NULL UNIQUE,
  payload MEDIUMTEXT NULL,
  status ENUM('queued','processing','done','failed') NOT NULL DEFAULT 'queued',
  attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  available_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_until DATETIME NULL,
  lock_token CHAR(36) NULL,
  last_error VARCHAR(120) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  KEY idx_background_jobs_claim (status, available_at, id),
  KEY idx_background_jobs_expiry (status, locked_until, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS background_job_history (
  id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  status ENUM('queued','running','success','error') NOT NULL DEFAULT 'queued',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  category VARCHAR(40) NOT NULL,
  action VARCHAR(120) NOT NULL,
  error_code VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_background_job_history_status_date (status, created_at, id),
  KEY idx_background_job_history_category_date (category, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dashboard_visitors (
  visit_day CHAR(10) NOT NULL,
  visitor_hash CHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (visit_day, visitor_hash),
  KEY idx_dashboard_visitors_day (visit_day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dashboard_stats (
  snapshot_day CHAR(10) NOT NULL PRIMARY KEY,
  visitor_count INT UNSIGNED NOT NULL DEFAULT 0,
  users_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  pages_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  happy_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  neutral_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  sad_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  captured_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key CHAR(64) NOT NULL PRIMARY KEY,
  total_hits INT UNSIGNED NOT NULL,
  reset_at BIGINT UNSIGNED NOT NULL,
  KEY idx_rate_limit_reset (reset_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actor_user_id BIGINT UNSIGNED NULL,
  username VARCHAR(60) NOT NULL,
  action_key VARCHAR(80) NOT NULL,
  detail VARCHAR(180) NOT NULL DEFAULT '',
  KEY idx_admin_logs_date (occurred_at,id),
  KEY idx_admin_logs_user_date (username,occurred_at,id),
  KEY idx_admin_logs_action_date (action_key,occurred_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_profiles (user_id BIGINT NOT NULL PRIMARY KEY,full_name VARCHAR(120) NOT NULL DEFAULT '',avatar VARCHAR(255) NOT NULL DEFAULT '',preferred_language VARCHAR(20) NOT NULL DEFAULT 'en',time_zone VARCHAR(64) NULL,login_notifications INT NOT NULL DEFAULT 1,follower_notifications INT NOT NULL DEFAULT 1,feed_post_notifications INT NOT NULL DEFAULT 1,feed_reply_notifications INT NOT NULL DEFAULT 1);

CREATE TABLE IF NOT EXISTS oauth_connections (provider VARCHAR(20) NOT NULL PRIMARY KEY,client_id VARCHAR(255) NOT NULL,secret_ciphertext TEXT NOT NULL,redirect_uri VARCHAR(1000) NOT NULL,updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS oauth_identities (provider VARCHAR(20) NOT NULL,subject VARCHAR(255) NOT NULL,user_id BIGINT NOT NULL,display_name VARCHAR(255) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(provider,subject),UNIQUE(user_id,provider));

CREATE TABLE IF NOT EXISTS profile_email_changes (user_id BIGINT NOT NULL PRIMARY KEY,email VARCHAR(254) NOT NULL,token_hash CHAR(64) NOT NULL,expires_at BIGINT NOT NULL);

CREATE TABLE IF NOT EXISTS page_attachments (id VARCHAR(32) PRIMARY KEY, space_slug VARCHAR(100) NOT NULL, filename VARCHAR(150) NOT NULL, byte_size INTEGER NOT NULL, content MEDIUMTEXT NOT NULL, created_by INTEGER NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS user_passkeys (id CHAR(64) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,credential_id TEXT NOT NULL,public_key TEXT NOT NULL,counter BIGINT NOT NULL DEFAULT 0,user_handle VARCHAR(86) NOT NULL,transports TEXT NOT NULL,name VARCHAR(80) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,last_used_at TIMESTAMP NULL);
CREATE TABLE IF NOT EXISTS passkey_challenges (id CHAR(64) NOT NULL PRIMARY KEY,session_hash CHAR(64) NOT NULL,purpose VARCHAR(20) NOT NULL,user_id BIGINT NULL,account_binding CHAR(64) NULL,challenge VARCHAR(128) NOT NULL,user_handle VARCHAR(86) NULL,expires_at BIGINT NOT NULL);

CREATE TABLE IF NOT EXISTS public_profiles (user_id BIGINT NOT NULL PRIMARY KEY,is_public INT NOT NULL DEFAULT 0,banner VARCHAR(50) NOT NULL DEFAULT '',biography TEXT NOT NULL,show_name INT NOT NULL DEFAULT 0,show_email INT NOT NULL DEFAULT 0,show_avatar INT NOT NULL DEFAULT 1,show_role INT NOT NULL DEFAULT 1,show_joined INT NOT NULL DEFAULT 0,show_presence INT NOT NULL DEFAULT 0,show_followers INT NOT NULL DEFAULT 1,show_activity INT NOT NULL DEFAULT 0,feed_policy VARCHAR(20) NOT NULL DEFAULT 'nobody',last_seen BIGINT NULL,last_activity VARCHAR(30) NULL);
CREATE TABLE IF NOT EXISTS profile_follows (follower_id BIGINT NOT NULL,followed_id BIGINT NOT NULL,PRIMARY KEY(follower_id,followed_id));
CREATE TABLE IF NOT EXISTS profile_feed (id VARCHAR(32) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,author_id BIGINT NOT NULL,parent_id VARCHAR(32) NULL,body TEXT NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS profile_activity (id VARCHAR(32) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,action VARCHAR(30) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS profile_images (id VARCHAR(32) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,filename VARCHAR(50) NOT NULL,content MEDIUMTEXT NOT NULL);

CREATE TABLE IF NOT EXISTS profile_username_changes (user_id BIGINT NOT NULL PRIMARY KEY,changed_at BIGINT NOT NULL);
