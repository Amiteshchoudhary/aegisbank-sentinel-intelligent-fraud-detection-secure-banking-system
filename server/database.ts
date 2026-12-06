import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
  : path.join(DATA_DIR, 'aegisbank.db');

const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const DATABASE_DIALECT = process.env.DATABASE_URL?.startsWith('postgres')
  ? 'postgresql-configured-local-sqlite-runtime'
  : 'sqlite';

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export const BRANCH_DIRECTORY: Record<string, { ifscPrefix: string; branchName: string; code: string }> = {
  Mumbai: { ifscPrefix: 'AEGS0MUM', branchName: 'Mumbai BKC Financial Hub', code: '001' },
  Delhi: { ifscPrefix: 'AEGS0DEL', branchName: 'New Delhi Connaught Place', code: '002' },
  Bengaluru: { ifscPrefix: 'AEGS0BLR', branchName: 'Bengaluru Indiranagar 100ft Rd', code: '003' },
  Hyderabad: { ifscPrefix: 'AEGS0HYD', branchName: 'Hyderabad HITEC City Cyber Towers', code: '004' },
  Patna: { ifscPrefix: 'AEGS0PAT', branchName: 'Patna Boring Road Main Branch', code: '005' },
  Pune: { ifscPrefix: 'AEGS0PUN', branchName: 'Pune Koregaon Park Branch', code: '006' },
  Chennai: { ifscPrefix: 'AEGS0CHN', branchName: 'Chennai Anna Salai Corporate', code: '007' },
  Kolkata: { ifscPrefix: 'AEGS0KOL', branchName: 'Kolkata Park Street Branch', code: '008' },
};

export function generateIfscCode(city: string): string {
  const entry = BRANCH_DIRECTORY[city] || BRANCH_DIRECTORY.Mumbai;
  const suffix = String(crypto.randomInt(100, 999));
  return `${entry.ifscPrefix}${suffix}`;
}

export function getBranchName(city: string): string {
  return (BRANCH_DIRECTORY[city] || BRANCH_DIRECTORY.Mumbai).branchName;
}

export function generateIndianAccountNumber(accountType: 'SAVINGS' | 'CURRENT' | 'SALARY'): string {
  const typePrefix = accountType === 'SAVINGS' ? '5010' : accountType === 'CURRENT' ? '6020' : '5030';
  const partA = crypto.randomInt(1000, 9999).toString();
  const partB = crypto.randomInt(100000, 999999).toString();
  return `${typePrefix}${partA}${partB}`;
}

export function generateUpiId(fullName: string, suffix?: string): string {
  const cleaned = fullName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^\.|\.$/g, '')
    .slice(0, 18) || 'customer';
  const tag = suffix || crypto.randomInt(10, 99).toString();
  return `${cleaned}.${tag}@aegisbank`;
}

export function generateReferenceId(txType: string): string {
  const prefixMap: Record<string, string> = {
    UPI: 'UPI',
    IMPS: 'IMPS',
    NEFT: 'NEFT',
    RTGS: 'RTGS',
    ATM_WITHDRAWAL: 'ATM',
    CARD_PAYMENT: 'CRD',
    BANK_DEPOSIT: 'DEP',
  };
  const prefix = prefixMap[txType] || 'TXN';
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomInt(100000, 999999).toString();
  return `${prefix}${yy}${mm}${dd}${rand}`;
}

function tableHasColumn(tableName: string, columnName: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all() as { name: string }[];
  return cols.some((c) => c.name === columnName);
}

function createCoreTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS Users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      phone TEXT NOT NULL DEFAULT '+91-98201-44100',
      home_city TEXT NOT NULL DEFAULT 'Mumbai',
      default_upi_id TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      auth_provider TEXT NOT NULL DEFAULT 'LOCAL',
      google_uid TEXT,
      avatar_url TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('CUSTOMER', 'ADMIN')) DEFAULT 'CUSTOMER',
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS Bank_Accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      account_number TEXT NOT NULL UNIQUE,
      account_type TEXT NOT NULL CHECK(account_type IN ('SAVINGS', 'CURRENT', 'SALARY')) DEFAULT 'SAVINGS',
      ifsc_code TEXT NOT NULL DEFAULT 'AEGS0MUM001',
      branch_name TEXT NOT NULL DEFAULT 'Mumbai BKC Financial Hub',
      upi_id TEXT NOT NULL DEFAULT '',
      daily_limit REAL NOT NULL DEFAULT 500000.0,
      balance REAL NOT NULL DEFAULT 0.0 CHECK(balance >= 0.0),
      currency TEXT NOT NULL DEFAULT 'INR',
      home_city TEXT NOT NULL DEFAULT 'Mumbai',
      status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'FROZEN')) DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      account_id INTEGER NOT NULL,
      counterparty_account TEXT,
      counterparty_ifsc TEXT,
      tx_type TEXT NOT NULL CHECK(tx_type IN ('UPI', 'IMPS', 'NEFT', 'RTGS', 'ATM_WITHDRAWAL', 'CARD_PAYMENT', 'BANK_DEPOSIT')),
      amount REAL NOT NULL CHECK(amount > 0),
      balance_before REAL NOT NULL,
      balance_after REAL NOT NULL,
      location_city TEXT NOT NULL DEFAULT 'Mumbai',
      location_deviation_km REAL NOT NULL DEFAULT 0.0,
      tx_hour INTEGER NOT NULL DEFAULT 12,
      tx_frequency_24h INTEGER NOT NULL DEFAULT 1,
      device_type TEXT NOT NULL DEFAULT 'Registered Android Handset',
      is_new_device INTEGER NOT NULL DEFAULT 0,
      behavior_anomaly_score REAL NOT NULL DEFAULT 0.05,
      fraud_probability REAL NOT NULL DEFAULT 0.0,
      risk_score REAL NOT NULL DEFAULT 0.0,
      risk_category TEXT NOT NULL CHECK(risk_category IN ('LOW', 'MEDIUM', 'HIGH')) DEFAULT 'LOW',
      status TEXT NOT NULL CHECK(status IN ('COMPLETED', 'PENDING_AUTH', 'BLOCKED', 'FAILED')) DEFAULT 'COMPLETED',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES Bank_Accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Fraud_Predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL UNIQUE,
      model_version TEXT NOT NULL,
      fraud_probability REAL NOT NULL,
      risk_score REAL NOT NULL,
      risk_category TEXT NOT NULL CHECK(risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
      tree_votes_fraud INTEGER NOT NULL DEFAULT 0,
      tree_votes_total INTEGER NOT NULL DEFAULT 35,
      latency_ms REAL NOT NULL DEFAULT 1.0,
      explainability_json TEXT NOT NULL DEFAULT '[]',
      features_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (transaction_id) REFERENCES Transactions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Fraud_Alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      risk_score REAL NOT NULL,
      risk_category TEXT NOT NULL CHECK(risk_category IN ('LOW', 'MEDIUM', 'HIGH')),
      fraud_probability REAL NOT NULL,
      reason_summary TEXT NOT NULL,
      alert_status TEXT NOT NULL CHECK(alert_status IN ('OPEN', 'REVIEWED', 'RESOLVED', 'FALSE_POSITIVE')) DEFAULT 'OPEN',
      reviewed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (transaction_id) REFERENCES Transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES Bank_Accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES Users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS Authentication_Requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      otp_hash TEXT NOT NULL,
      otp_simulation_code TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      status TEXT NOT NULL CHECK(status IN ('PENDING', 'VERIFIED', 'FAILED', 'EXPIRED')) DEFAULT 'PENDING',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      verified_at TEXT,
      FOREIGN KEY (transaction_id) REFERENCES Transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Security_Logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('INFO', 'WARNING', 'CRITICAL')) DEFAULT 'INFO',
      details TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '127.0.0.1',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS Sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS System_Config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_google_uid ON Users(google_uid);
    CREATE INDEX IF NOT EXISTS idx_accounts_user ON Bank_Accounts(user_id);
    CREATE INDEX IF NOT EXISTS idx_tx_account ON Transactions(account_id);
    CREATE INDEX IF NOT EXISTS idx_tx_created ON Transactions(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_type ON Transactions(tx_type);
    CREATE INDEX IF NOT EXISTS idx_pred_tx ON Fraud_Predictions(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_status ON Fraud_Alerts(alert_status);
    CREATE INDEX IF NOT EXISTS idx_alerts_account ON Fraud_Alerts(account_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_tx ON Fraud_Alerts(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_auth_req_user ON Authentication_Requests(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_logs_created ON Security_Logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON Sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON Sessions(expires_at);
  `);
}

export function pruneExpiredSessions(): number {
  const res = db.prepare("DELETE FROM Sessions WHERE expires_at <= datetime('now')").run();
  return Number(res.changes || 0);
}

function migrateLegacySchemaIfNeeded(): void {
  const txMaster = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'Transactions'")
    .get() as { sql: string } | undefined;

  if (!txMaster) {
    createCoreTables();
    return;
  }

  // Already on Indian Banking v2 schema
  if (txMaster.sql.includes("'UPI'") && tableHasColumn('Transactions', 'reference_id')) {
    // Ensure Users has home_city and default_upi_id
    if (!tableHasColumn('Users', 'home_city')) {
      db.exec("ALTER TABLE Users ADD COLUMN home_city TEXT NOT NULL DEFAULT 'Mumbai';");
    }
    if (!tableHasColumn('Users', 'default_upi_id')) {
      db.exec("ALTER TABLE Users ADD COLUMN default_upi_id TEXT NOT NULL DEFAULT '';");
    }
    if (!tableHasColumn('Users', 'auth_provider')) {
      db.exec("ALTER TABLE Users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'LOCAL';");
    }
    if (!tableHasColumn('Users', 'google_uid')) {
      db.exec('ALTER TABLE Users ADD COLUMN google_uid TEXT;');
    }
    if (!tableHasColumn('Users', 'avatar_url')) {
      db.exec("ALTER TABLE Users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';");
    }
    createCoreTables();
    return;
  }

  // Upgrade v1 USD schema -> v2 Indian Banking INR schema cleanly
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('PRAGMA legacy_alter_table = ON;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    // Preserve Users and Sessions; rebuild Bank_Accounts and Transactions with Indian banking schema
    if (!tableHasColumn('Users', 'home_city')) {
      db.exec("ALTER TABLE Users ADD COLUMN home_city TEXT NOT NULL DEFAULT 'Mumbai';");
    }
    if (!tableHasColumn('Users', 'default_upi_id')) {
      db.exec("ALTER TABLE Users ADD COLUMN default_upi_id TEXT NOT NULL DEFAULT '';");
    }

    db.exec('ALTER TABLE Bank_Accounts RENAME TO Bank_Accounts_v1;');
    db.exec('ALTER TABLE Transactions RENAME TO Transactions_v1;');

    createCoreTables();

    const oldAccounts = db.prepare('SELECT * FROM Bank_Accounts_v1').all() as Record<string, unknown>[];
    const insertAcc = db.prepare(
      `INSERT INTO Bank_Accounts (
        id, user_id, account_number, account_type, ifsc_code, branch_name, upi_id,
        daily_limit, balance, currency, home_city, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?)`
    );

    const cityMap: Record<string, string> = {
      'New York': 'Mumbai',
      Boston: 'Pune',
      Chicago: 'Delhi',
      Miami: 'Bengaluru',
      'San Francisco': 'Hyderabad',
    };

    for (const acc of oldAccounts) {
      const oldCity = String(acc.home_city || 'Mumbai');
      const mappedCity = BRANCH_DIRECTORY[oldCity] ? oldCity : cityMap[oldCity] || 'Mumbai';
      const oldType = String(acc.account_type || 'SAVINGS');
      const mappedType = oldType === 'CHECKING' ? 'CURRENT' : 'SAVINGS';
      const oldBal = Number(acc.balance || 0);
      const inrBal = String(acc.currency) === 'INR' ? oldBal : Number((oldBal * 84).toFixed(2));
      const userRow = db.prepare('SELECT full_name FROM Users WHERE id = ?').get(Number(acc.user_id)) as
        | { full_name: string }
        | undefined;
      const upi = generateUpiId(userRow?.full_name || 'user', String(acc.id));

      insertAcc.run(
        Number(acc.id),
        Number(acc.user_id),
        String(acc.account_number),
        mappedType,
        generateIfscCode(mappedCity),
        getBranchName(mappedCity),
        upi,
        mappedType === 'CURRENT' ? 1500000 : 500000,
        inrBal,
        mappedCity,
        String(acc.status || 'ACTIVE'),
        String(acc.created_at)
      );
    }

    const oldTxs = db.prepare('SELECT * FROM Transactions_v1').all() as Record<string, unknown>[];
    const insertTx = db.prepare(
      `INSERT INTO Transactions (
        id, reference_id, idempotency_key, account_id, counterparty_account, counterparty_ifsc,
        tx_type, amount, balance_before, balance_after, location_city, location_deviation_km,
        tx_hour, tx_frequency_24h, device_type, is_new_device, behavior_anomaly_score,
        fraud_probability, risk_score, risk_category, status, description, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Registered Android Handset', 0, 0.08, ?, ?, ?, ?, ?, ?)`
    );

    const txTypeMap: Record<string, string> = {
      DEPOSIT: 'BANK_DEPOSIT',
      WITHDRAWAL: 'ATM_WITHDRAWAL',
      TRANSFER: 'IMPS',
    };

    for (const tx of oldTxs) {
      const mappedType = txTypeMap[String(tx.tx_type)] || 'UPI';
      const oldCity = String(tx.location_city || 'Mumbai');
      const mappedCity = BRANCH_DIRECTORY[oldCity] ? oldCity : cityMap[oldCity] || oldCity;
      insertTx.run(
        Number(tx.id),
        generateReferenceId(mappedType),
        tx.idempotency_key ? String(tx.idempotency_key) : null,
        Number(tx.account_id),
        tx.counterparty_account ? String(tx.counterparty_account) : null,
        mappedType === 'IMPS' ? 'HDFC0000240' : null,
        mappedType,
        Number((Number(tx.amount) * 84).toFixed(2)),
        Number((Number(tx.balance_before) * 84).toFixed(2)),
        Number((Number(tx.balance_after) * 84).toFixed(2)),
        mappedCity,
        Number(tx.location_deviation_km || 0),
        Number(tx.tx_hour || 12),
        Number(tx.tx_frequency_24h || 1),
        Number(tx.fraud_probability || 0),
        Number(tx.risk_score || 0),
        String(tx.risk_category || 'LOW'),
        String(tx.status || 'COMPLETED'),
        String(tx.description || ''),
        String(tx.created_at)
      );
    }

    db.exec('DROP TABLE Bank_Accounts_v1;');
    db.exec('DROP TABLE Transactions_v1;');
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA legacy_alter_table = OFF;');
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function repairStaleV1ForeignKeysIfNeeded(): void {
  const broken = db
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND (sql LIKE '%_v1%' OR sql LIKE '%_v1\"%')")
    .all() as { name: string; sql: string }[];

  if (broken.length === 0) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('PRAGMA legacy_alter_table = ON;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const tbl of broken) {
      if (tbl.name === 'Fraud_Alerts') {
        const rows = db.prepare('SELECT * FROM Fraud_Alerts').all() as Record<string, unknown>[];
        db.exec('DROP TABLE Fraud_Alerts;');
        createCoreTables();
        const ins = db.prepare(
          `INSERT INTO Fraud_Alerts (
            id, transaction_id, account_id, risk_score, risk_category, fraud_probability,
            reason_summary, alert_status, reviewed_by, created_at, resolved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const r of rows) {
          ins.run(
            Number(r.id),
            Number(r.transaction_id),
            Number(r.account_id),
            Number(r.risk_score),
            String(r.risk_category),
            Number(r.fraud_probability),
            String(r.reason_summary),
            String(r.alert_status),
            r.reviewed_by != null ? Number(r.reviewed_by) : null,
            String(r.created_at),
            r.resolved_at != null ? String(r.resolved_at) : null
          );
        }
      } else if (tbl.name === 'Authentication_Requests') {
        const rows = db.prepare('SELECT * FROM Authentication_Requests').all() as Record<string, unknown>[];
        db.exec('DROP TABLE Authentication_Requests;');
        createCoreTables();
        const ins = db.prepare(
          `INSERT INTO Authentication_Requests (
            id, transaction_id, user_id, otp_hash, otp_simulation_code, attempts,
            max_attempts, status, expires_at, created_at, verified_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const r of rows) {
          ins.run(
            Number(r.id),
            Number(r.transaction_id),
            Number(r.user_id),
            String(r.otp_hash),
            String(r.otp_simulation_code),
            Number(r.attempts),
            Number(r.max_attempts),
            String(r.status),
            String(r.expires_at),
            String(r.created_at),
            r.verified_at != null ? String(r.verified_at) : null
          );
        }
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA legacy_alter_table = OFF;');
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function initializeDatabase(): void {
  migrateLegacySchemaIfNeeded();
  repairStaleV1ForeignKeysIfNeeded();
  pruneExpiredSessions();

  const setDefault = db.prepare('INSERT OR IGNORE INTO System_Config (key, value) VALUES (?, ?)');
  setDefault.run('risk_medium_threshold', process.env.RISK_MEDIUM_THRESHOLD || '35');
  setDefault.run('risk_high_threshold', process.env.RISK_HIGH_THRESHOLD || '68');
  setDefault.run('ml_service_simulated_down', 'false');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateOtpCode(): string {
  return crypto.randomInt(100000, 999999).toString();
}

export function withTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function logSecurityEvent(
  userId: number | null,
  eventType: string,
  severity: 'INFO' | 'WARNING' | 'CRITICAL',
  details: string,
  ipAddress = '127.0.0.1'
): number {
  const res = db
    .prepare(
      'INSERT INTO Security_Logs (user_id, event_type, severity, details, ip_address) VALUES (?, ?, ?, ?, ?)'
    )
    .run(userId, eventType, severity, details, ipAddress);
  return Number(res.lastInsertRowid);
}

export function getConfigValue(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM System_Config WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setConfigValue(key: string, value: string): void {
  db.prepare(
    'INSERT INTO System_Config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function getRiskThresholds(): { medium: number; high: number } {
  const medium = Number(getConfigValue('risk_medium_threshold', '35'));
  const high = Number(getConfigValue('risk_high_threshold', '68'));
  return {
    medium: Number.isFinite(medium) ? medium : 35,
    high: Number.isFinite(high) ? high : 68,
  };
}
