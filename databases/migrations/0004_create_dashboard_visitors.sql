CREATE TABLE IF NOT EXISTS dashboard_visitors (
  visit_day CHAR(10) NOT NULL,
  visitor_hash CHAR(64) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (visit_day, visitor_hash)
);
