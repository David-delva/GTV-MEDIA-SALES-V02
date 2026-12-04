CREATE TABLE IF NOT EXISTS auth_login_attempt (
  attempt_key CHAR(64) PRIMARY KEY,
  attempt_count INTEGER NOT NULL CHECK (attempt_count > 0),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_login_attempt_expires_at
  ON auth_login_attempt(expires_at);
