-- 011: connected apps and phones (ADR-042). Each one holds an access key (only its SHA-256 is stored), the
--      permissions it was given and when it was last used. Webhooks tell an app's own server about new meetings.
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'app',
  key_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  last_ip TEXT,
  revoked_at TEXT
);

CREATE TABLE pair_codes (
  code_hash TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  scopes TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE webhooks (
  id TEXT PRIMARY KEY,
  app_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  secret TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_at TEXT,
  last_status INTEGER,
  last_error TEXT
);
