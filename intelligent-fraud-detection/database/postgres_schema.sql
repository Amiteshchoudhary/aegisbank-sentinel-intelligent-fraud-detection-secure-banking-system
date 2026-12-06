-- AegisBank Sentinel — Production PostgreSQL Schema (Indian Digital Banking Edition)
-- Compatible with PostgreSQL 15+ (mirrors local SQLite development schema)

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(24) NOT NULL DEFAULT '+91-98201-44100',
  home_city VARCHAR(64) NOT NULL DEFAULT 'Mumbai',
  default_upi_id VARCHAR(120) NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('CUSTOMER', 'ADMIN')) DEFAULT 'CUSTOMER',
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_number VARCHAR(32) NOT NULL UNIQUE,
  account_type VARCHAR(16) NOT NULL CHECK (account_type IN ('SAVINGS', 'CURRENT', 'SALARY')) DEFAULT 'SAVINGS',
  ifsc_code VARCHAR(11) NOT NULL,
  branch_name VARCHAR(120) NOT NULL,
  upi_id VARCHAR(120) NOT NULL DEFAULT '',
  daily_limit NUMERIC(14, 2) NOT NULL DEFAULT 500000.00,
  balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0.00),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  home_city VARCHAR(64) NOT NULL DEFAULT 'Mumbai',
  status VARCHAR(16) NOT NULL CHECK (status IN ('ACTIVE', 'FROZEN')) DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id BIGSERIAL PRIMARY KEY,
  reference_id VARCHAR(32) NOT NULL UNIQUE,
  idempotency_key VARCHAR(128) UNIQUE,
  account_id BIGINT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  counterparty_account VARCHAR(128),
  counterparty_ifsc VARCHAR(11),
  tx_type VARCHAR(24) NOT NULL CHECK (
    tx_type IN ('UPI', 'IMPS', 'NEFT', 'RTGS', 'ATM_WITHDRAWAL', 'CARD_PAYMENT', 'BANK_DEPOSIT')
  ),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  balance_before NUMERIC(14, 2) NOT NULL,
  balance_after NUMERIC(14, 2) NOT NULL,
  location_city VARCHAR(64) NOT NULL DEFAULT 'Mumbai',
  location_deviation_km DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  tx_hour SMALLINT NOT NULL DEFAULT 12,
  tx_frequency_24h INTEGER NOT NULL DEFAULT 1,
  device_type VARCHAR(96) NOT NULL DEFAULT 'Registered Android Handset',
  is_new_device BOOLEAN NOT NULL DEFAULT FALSE,
  behavior_anomaly_score DOUBLE PRECISION NOT NULL DEFAULT 0.08,
  fraud_probability DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  risk_score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  risk_category VARCHAR(12) NOT NULL CHECK (risk_category IN ('LOW', 'MEDIUM', 'HIGH')) DEFAULT 'LOW',
  status VARCHAR(20) NOT NULL CHECK (status IN ('COMPLETED', 'PENDING_AUTH', 'BLOCKED', 'FAILED')) DEFAULT 'COMPLETED',
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fraud_predictions (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  model_version VARCHAR(64) NOT NULL,
  fraud_probability DOUBLE PRECISION NOT NULL,
  risk_score DOUBLE PRECISION NOT NULL,
  risk_category VARCHAR(12) NOT NULL CHECK (risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
  tree_votes_fraud INTEGER NOT NULL DEFAULT 0,
  tree_votes_total INTEGER NOT NULL DEFAULT 35,
  latency_ms DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  explainability_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fraud_alerts (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  account_id BIGINT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  risk_score DOUBLE PRECISION NOT NULL,
  risk_category VARCHAR(12) NOT NULL CHECK (risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
  fraud_probability DOUBLE PRECISION NOT NULL,
  reason_summary TEXT NOT NULL,
  alert_status VARCHAR(20) NOT NULL CHECK (alert_status IN ('OPEN', 'REVIEWED', 'RESOLVED', 'FALSE_POSITIVE')) DEFAULT 'OPEN',
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS authentication_requests (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  otp_simulation_code VARCHAR(8) NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0,
  max_attempts SMALLINT NOT NULL DEFAULT 3,
  status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING', 'VERIFIED', 'FAILED', 'EXPIRED')) DEFAULT 'PENDING',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS security_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  event_type VARCHAR(64) NOT NULL,
  severity VARCHAR(16) NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')) DEFAULT 'INFO',
  details TEXT NOT NULL,
  ip_address VARCHAR(64) NOT NULL DEFAULT '127.0.0.1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pg_accounts_user ON bank_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_pg_tx_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_pg_tx_created ON transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pg_alerts_status ON fraud_alerts(alert_status);
CREATE INDEX IF NOT EXISTS idx_pg_alerts_account ON fraud_alerts(account_id);
CREATE INDEX IF NOT EXISTS idx_pg_alerts_tx ON fraud_alerts(transaction_id);
CREATE INDEX IF NOT EXISTS idx_pg_logs_created ON security_logs(created_at DESC);
