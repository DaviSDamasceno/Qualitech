-- QualiTech Base Schema: Users, Sessions, Page Access, Settings & Audit Logs

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(254) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  display_name_customized BOOLEAN NOT NULL DEFAULT FALSE,
  job_title VARCHAR(120) NOT NULL DEFAULT '',
  role VARCHAR(16) NOT NULL CHECK (role IN ('admin', 'member')),
  status VARCHAR(16) NOT NULL CHECK (status IN ('invited', 'active', 'suspended')),
  password_hash TEXT,
  signature_data_ciphertext TEXT,
  signature_pin_hash TEXT,
  signature_pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
  signature_pin_locked_until TIMESTAMPTZ,
  login_failed_attempts INTEGER NOT NULL DEFAULT 0,
  login_locked_until TIMESTAMPTZ,
  invited_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  CONSTRAINT admin_must_be_active CHECK (role <> 'admin' OR status = 'active')
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (lower(email));
CREATE INDEX IF NOT EXISTS users_status_index ON users (status);

CREATE TABLE IF NOT EXISTS user_sessions (
  sid VARCHAR(255) PRIMARY KEY,
  sess JSON NOT NULL,
  expire TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS user_sessions_expire_index ON user_sessions (expire);

CREATE TABLE IF NOT EXISTS user_page_access (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_key VARCHAR(40) NOT NULL,
  granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, page_key)
);

CREATE INDEX IF NOT EXISTS user_page_access_page_index ON user_page_access (page_key, user_id);

CREATE TABLE IF NOT EXISTS application_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by BIGINT REFERENCES users(id)
);

INSERT INTO application_settings (setting_key, setting_value)
VALUES ('session_timeout_minutes', '60'::jsonb)
ON CONFLICT (setting_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS system_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_name VARCHAR(160) NOT NULL DEFAULT '',
  action VARCHAR(80) NOT NULL,
  resource_type VARCHAR(60) NOT NULL,
  resource_id VARCHAR(120) NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS system_audit_logs_created_idx ON system_audit_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS system_audit_logs_resource_idx ON system_audit_logs (resource_type, resource_id);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name VARCHAR(255) PRIMARY KEY,
  checksum VARCHAR(64) NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
