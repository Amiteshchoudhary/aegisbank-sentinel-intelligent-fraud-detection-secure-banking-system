import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  BRANCH_DIRECTORY,
  DATABASE_DIALECT,
  db,
  generateSessionToken,
  getBranchName,
  getRiskThresholds,
  hashPassword,
  hashToken,
  initializeDatabase,
  logSecurityEvent,
  pruneExpiredSessions,
  setConfigValue,
  verifyPassword,
} from './server/database.ts';
import {
  BankingError,
  createBankAccountForUser,
  createDefaultAccountsForUser,
  INTERNAL_ML_SECRET,
  isMlServiceSimulatedDown,
  mapAccount,
  mapAlert,
  mapAuthRequest,
  mapSecurityLog,
  mapTransaction,
  processBankingTransaction,
  verifySecondaryAuthOtp,
} from './server/bankingService.ts';
import { loadOrTrainModel, predictFraudRisk, trainRandomForestModel } from './server/mlEngine.ts';
import {
  attachWebSocketHub,
  broadcastToAllAuthenticated,
  broadcastToUserAndAdmins,
  getActiveWsClientCount,
} from './server/realtimeHub.ts';
import { runAutomatedValidationSuite } from './server/testRunner.ts';
import { getFirebaseProjectId, GoogleTokenError, verifyFirebaseGoogleIdToken } from './server/googleAuth.ts';
import type {
  AccountType,
  AdminUserSummary,
  AuthProvider,
  AuthUser,
  ProjectFileEntry,
  TransactionType,
} from './src/types.ts';

initializeDatabase();

const PORT = Number(process.env.PORT) || 3000;
const SELF_BASE_URL = `http://127.0.0.1:${PORT}`;
const PROJECT_REPO_DIR = path.resolve(process.cwd(), 'intelligent-fraud-detection');

const VALID_TX_TYPES: TransactionType[] = [
  'UPI',
  'IMPS',
  'NEFT',
  'RTGS',
  'ATM_WITHDRAWAL',
  'CARD_PAYMENT',
  'BANK_DEPOSIT',
];

const TX_TYPE_LABELS: Record<TransactionType, string> = {
  UPI: 'UPI',
  IMPS: 'IMPS',
  NEFT: 'NEFT',
  RTGS: 'RTGS',
  ATM_WITHDRAWAL: 'ATM',
  CARD_PAYMENT: 'Card',
  BANK_DEPOSIT: 'Deposit',
};

interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

function mapUser(row: Record<string, unknown>): AuthUser {
  return {
    id: Number(row.id),
    fullName: String(row.full_name),
    email: String(row.email),
    phone: String(row.phone),
    homeCity: String(row.home_city || 'Mumbai'),
    defaultUpiId: String(row.default_upi_id || ''),
    role: String(row.role) as 'CUSTOMER' | 'ADMIN',
    authProvider: (String(row.auth_provider || 'LOCAL') as AuthProvider),
    avatarUrl: String(row.avatar_url || ''),
    createdAt: String(row.created_at),
  };
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '127.0.0.1';
}

function createSession(userId: number): string {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  db.prepare(
    "INSERT INTO Sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+12 hours'))"
  ).run(tokenHash, userId);
  return rawToken;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token.' });
    return;
  }
  const tokenHash = hashToken(token);
  const sessionRow = db
    .prepare(
      `SELECT u.* FROM Sessions s
       JOIN Users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!sessionRow) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.user = mapUser(sessionRow);
  req.tokenHash = tokenHash;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Administrator privileges required for this action.' });
    return;
  }
  next();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function parsePositiveIntId(raw: unknown): number | null {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const buckets = new Map<string, number[]>();
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) buckets.delete(key);
      else buckets.set(key, kept);
    }
  }, Math.max(30_000, options.windowMs));
  cleanup.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const prev = (buckets.get(ip) || []).filter((t) => t > cutoff);
    if (prev.length >= options.max) {
      const retrySec = Math.max(1, Math.ceil((prev[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.status(429).json({ error: options.message });
      return;
    }
    prev.push(now);
    buckets.set(ip, prev);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - prev.length)));
    next();
  };
}

function requireAuthOrInternalMl(req: AuthedRequest, res: Response, next: NextFunction): void {
  const internalHeader = req.headers['x-internal-ml-auth'];
  if (typeof internalHeader === 'string' && internalHeader.length > 0) {
    const a = Buffer.from(internalHeader);
    const b = Buffer.from(INTERNAL_ML_SECRET);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      next();
      return;
    }
  }
  requireAuth(req, res, next);
}

function collectProjectFiles(dir: string, baseDir: string, out: ProjectFileEntry[]): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectProjectFiles(full, baseDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      const stat = fs.statSync(full);
      let category = 'Root & Config';
      if (rel.startsWith('java-banking-app/')) category = 'Java Swing Application';
      else if (rel.startsWith('python-ml-service/')) category = 'Python FastAPI ML Service';
      else if (rel.startsWith('database/')) category = 'SQLite & PostgreSQL Schemas';
      else if (rel.startsWith('docs/')) category = 'Documentation & Architecture';
      out.push({ path: rel, category, sizeBytes: stat.size });
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 120,
    message: 'Too many authentication requests from this address. Please wait a minute and try again.',
  });
  const mlRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 300,
    message: 'ML prediction rate limit exceeded. Please retry shortly.',
  });
  const txRateLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 240,
    message: 'Transaction submission rate limit exceeded. Please retry shortly.',
  });

  // =========================================================================
  // 1. PYTHON-COMPATIBLE ML MICROSERVICE REST ENDPOINTS (/api/ml/*)
  // =========================================================================

  const handleHealthCheck = (_req: Request, res: Response) => {
    if (isMlServiceSimulatedDown()) {
      res.status(503).json({
        status: 'UNAVAILABLE',
        service: 'fraud-detection-ml-microservice',
        modelLoaded: false,
        databaseDialect: DATABASE_DIALECT,
        wsClients: getActiveWsClientCount(),
        timestamp: new Date().toISOString(),
      });
      return;
    }
    const model = loadOrTrainModel();
    res.json({
      status: 'HEALTHY',
      service: 'fraud-detection-ml-microservice',
      modelLoaded: true,
      modelVersion: model.version,
      nEstimators: model.nEstimators,
      databaseDialect: DATABASE_DIALECT,
      wsClients: getActiveWsClientCount(),
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/api/health', handleHealthCheck);
  app.get('/api/ml/health', handleHealthCheck);

  app.post('/api/ml/predict', mlRateLimiter, requireAuthOrInternalMl, (req, res) => {
    if (isMlServiceSimulatedDown()) {
      res.status(503).json({
        error: 'ML fraud detection microservice is temporarily unavailable (simulated outage active).',
      });
      return;
    }

    const body = req.body ?? {};
    const amount = Number(body.amount);
    const txFrequency24h = Number(body.txFrequency24h ?? body.tx_frequency_24h ?? 1);
    const rawType = String(body.txType ?? body.tx_type ?? 'UPI').toUpperCase();
    const legacyMap: Record<string, TransactionType> = {
      DEPOSIT: 'BANK_DEPOSIT',
      WITHDRAWAL: 'ATM_WITHDRAWAL',
      TRANSFER: 'IMPS',
    };
    const txType = (VALID_TX_TYPES.includes(rawType as TransactionType)
      ? rawType
      : legacyMap[rawType]) as TransactionType | undefined;

    const accountBalance = Number(body.accountBalance ?? body.account_balance ?? 250000);
    const txHour = Number(body.txHour ?? body.tx_hour ?? 12);
    const prevAvgAmount = Number(body.prevAvgAmount ?? body.prev_avg_amount ?? 16000);
    const locationDeviationKm = Number(body.locationDeviationKm ?? body.location_deviation_km ?? 0);
    const accountAgeDays = Number(body.accountAgeDays ?? body.account_age_days ?? 365);
    const isNewDevice = Boolean(body.isNewDevice ?? body.is_new_device ?? false);
    const behaviorAnomalyScore = Number(body.behaviorAnomalyScore ?? body.behavior_anomaly_score ?? 0.08);

    if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
      res.status(400).json({ error: 'Valid positive transaction amount (₹1 to ₹5,00,00,000) is required for ML prediction.' });
      return;
    }
    if (!txType) {
      res.status(400).json({ error: `txType must be one of: ${VALID_TX_TYPES.join(', ')}.` });
      return;
    }
    if (!Number.isFinite(txFrequency24h) || txFrequency24h < 0 || txFrequency24h > 500) {
      res.status(400).json({ error: 'txFrequency24h must be a valid number between 0 and 500.' });
      return;
    }
    if (!Number.isFinite(accountBalance) || accountBalance < 0 || accountBalance > 1_000_000_000) {
      res.status(400).json({ error: 'accountBalance must be a non-negative number.' });
      return;
    }
    if (!Number.isFinite(txHour) || txHour < 0 || txHour > 23) {
      res.status(400).json({ error: 'txHour must be an IST hour between 0 and 23.' });
      return;
    }
    if (!Number.isFinite(prevAvgAmount) || prevAvgAmount <= 0) {
      res.status(400).json({ error: 'prevAvgAmount must be a positive number.' });
      return;
    }
    if (!Number.isFinite(locationDeviationKm) || locationDeviationKm < 0 || locationDeviationKm > 25_000) {
      res.status(400).json({ error: 'locationDeviationKm must be between 0 and 25,000 km.' });
      return;
    }
    if (!Number.isFinite(accountAgeDays) || accountAgeDays < 1 || accountAgeDays > 36_500) {
      res.status(400).json({ error: 'accountAgeDays must be at least 1.' });
      return;
    }
    if (!Number.isFinite(behaviorAnomalyScore) || behaviorAnomalyScore < 0 || behaviorAnomalyScore > 1) {
      res.status(400).json({ error: 'behaviorAnomalyScore must be between 0 and 1.' });
      return;
    }

    const thresholds = getRiskThresholds();
    const prediction = predictFraudRisk(
      {
        amount,
        txFrequency24h,
        txType,
        accountBalance,
        txHour,
        prevAvgAmount,
        locationDeviationKm,
        accountAgeDays,
        isNewDevice,
        behaviorAnomalyScore,
      },
      thresholds
    );

    res.json(prediction);
  });

  app.get('/api/ml/model-info', (_req, res) => {
    const model = loadOrTrainModel();
    res.json({
      version: model.version,
      algorithm: model.algorithm,
      trainedAt: model.trainedAt,
      nEstimators: model.nEstimators,
      maxDepth: model.maxDepth,
      minSamplesSplit: model.minSamplesSplit,
      serviceAvailable: !isMlServiceSimulatedDown(),
      thresholds: getRiskThresholds(),
      featureImportances: model.featureImportances,
      metrics: model.metrics,
    });
  });

  app.post('/api/ml/train', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const nEstimators = req.body?.nEstimators ? Number(req.body.nEstimators) : 35;
    const maxDepth = req.body?.maxDepth ? Number(req.body.maxDepth) : 7;
    const model = trainRandomForestModel({ nEstimators, maxDepth });
    logSecurityEvent(
      req.user!.id,
      'ML_MODEL_RETRAINED',
      'INFO',
      `Random Forest model retrained (${model.nEstimators} trees, depth ${model.maxDepth}). Holdout F1=${(model.metrics.f1Score * 100).toFixed(1)}%, Recall=${(model.metrics.recall * 100).toFixed(1)}%, ROC-AUC=${(model.metrics.rocAuc * 100).toFixed(1)}%.`,
      getClientIp(req)
    );
    broadcastToAllAuthenticated({
      type: 'ml:updated',
      timestamp: new Date().toISOString(),
      payload: { version: model.version, action: 'retrained' },
    });
    res.json({
      version: model.version,
      algorithm: model.algorithm,
      trainedAt: model.trainedAt,
      nEstimators: model.nEstimators,
      maxDepth: model.maxDepth,
      minSamplesSplit: model.minSamplesSplit,
      serviceAvailable: !isMlServiceSimulatedDown(),
      thresholds: getRiskThresholds(),
      featureImportances: model.featureImportances,
      metrics: model.metrics,
    });
  });

  app.get('/api/ml/fraud-stats', requireAuth, (req: AuthedRequest, res) => {
    const isAdmin = req.user!.role === 'ADMIN';
    const scopeJoin = isAdmin ? '' : 'JOIN Bank_Accounts a ON a.id = t.account_id';
    const scopeWhere = isAdmin ? '' : 'WHERE a.user_id = ?';
    const params = isAdmin ? [] : [req.user!.id];

    const txAgg = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN t.status = 'COMPLETED' THEN 1 ELSE 0 END) as successful_count,
          SUM(CASE WHEN t.risk_category = 'LOW' THEN 1 ELSE 0 END) as normal_count,
          SUM(CASE WHEN t.risk_category IN ('MEDIUM', 'HIGH') THEN 1 ELSE 0 END) as suspicious_count,
          SUM(CASE WHEN t.risk_category = 'HIGH' THEN 1 ELSE 0 END) as high_risk_count,
          SUM(CASE WHEN t.risk_category = 'HIGH' AND t.tx_type = 'ATM_WITHDRAWAL' THEN 1 ELSE 0 END) as high_risk_withdrawals,
          SUM(CASE WHEN t.status = 'BLOCKED' THEN 1 ELSE 0 END) as blocked_count,
          COALESCE(SUM(t.amount), 0) as total_volume,
          COALESCE(SUM(CASE WHEN t.risk_category IN ('MEDIUM', 'HIGH') THEN t.amount ELSE 0 END), 0) as flagged_volume,
          COALESCE(AVG(t.risk_score), 0) as avg_risk
         FROM Transactions t ${scopeJoin} ${scopeWhere}`
      )
      .get(...params) as Record<string, number>;

    const pendingAuth = (
      isAdmin
        ? db.prepare("SELECT COUNT(*) as c FROM Authentication_Requests WHERE status = 'PENDING'").get()
        : db
            .prepare("SELECT COUNT(*) as c FROM Authentication_Requests WHERE status = 'PENDING' AND user_id = ?")
            .get(req.user!.id)
    ) as { c: number };

    const openAlerts = (
      isAdmin
        ? db.prepare("SELECT COUNT(*) as c FROM Fraud_Alerts WHERE alert_status = 'OPEN'").get()
        : db
            .prepare(
              `SELECT COUNT(*) as c FROM Fraud_Alerts f
               JOIN Bank_Accounts a ON a.id = f.account_id
               WHERE f.alert_status = 'OPEN' AND a.user_id = ?`
            )
            .get(req.user!.id)
    ) as { c: number };

    const trendWhere = isAdmin
      ? "WHERE date(t.created_at) >= date('now', '-29 days')"
      : "WHERE a.user_id = ? AND date(t.created_at) >= date('now', '-29 days')";

    const trendRows = db
      .prepare(
        `SELECT
          date(t.created_at) as day,
          AVG(t.risk_score) as avg_risk,
          COUNT(*) as tx_count,
          SUM(CASE WHEN t.risk_category = 'HIGH' THEN 1 ELSE 0 END) as high_count,
          COALESCE(SUM(t.amount), 0) as total_vol
         FROM Transactions t ${scopeJoin}
         ${trendWhere}
         GROUP BY date(t.created_at)
         ORDER BY day ASC`
      )
      .all(...params) as {
      day: string;
      avg_risk: number;
      tx_count: number;
      high_count: number;
      total_vol: number;
    }[];

    const byDay = new Map(trendRows.map((row) => [row.day, row]));
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const nowUtc = new Date();
    const dailyRiskTrend = [];

    for (let offset = 29; offset >= 0; offset--) {
      const d = new Date(
        Date.UTC(nowUtc.getUTCFullYear(), nowUtc.getUTCMonth(), nowUtc.getUTCDate() - offset)
      );
      const isoDate = d.toISOString().slice(0, 10);
      const label = `${d.getUTCDate()} ${monthNames[d.getUTCMonth()]}`;
      const match = byDay.get(isoDate);
      dailyRiskTrend.push({
        date: isoDate,
        label,
        avgRiskScore: match ? Number(Number(match.avg_risk).toFixed(1)) : null,
        transactionCount: match ? Number(match.tx_count) : 0,
        highRiskCount: match ? Number(match.high_count) : 0,
        totalVolume: match ? Number(Number(match.total_vol).toFixed(2)) : 0,
      });
    }

    const probRows = db
      .prepare(
        `SELECT
          SUM(CASE WHEN t.risk_score < 20 THEN 1 ELSE 0 END) as b0,
          SUM(CASE WHEN t.risk_score >= 20 AND t.risk_score < 40 THEN 1 ELSE 0 END) as b1,
          SUM(CASE WHEN t.risk_score >= 40 AND t.risk_score < 60 THEN 1 ELSE 0 END) as b2,
          SUM(CASE WHEN t.risk_score >= 60 AND t.risk_score < 80 THEN 1 ELSE 0 END) as b3,
          SUM(CASE WHEN t.risk_score >= 80 THEN 1 ELSE 0 END) as b4
         FROM Transactions t ${scopeJoin} ${scopeWhere}`
      )
      .get(...params) as Record<string, number>;

    const probabilityDistribution = [
      { range: '0–20%', count: Number(probRows?.b0 || 0), riskTier: 'LOW' as const },
      { range: '20–40%', count: Number(probRows?.b1 || 0), riskTier: 'LOW' as const },
      { range: '40–60%', count: Number(probRows?.b2 || 0), riskTier: 'MEDIUM' as const },
      { range: '60–80%', count: Number(probRows?.b3 || 0), riskTier: 'HIGH' as const },
      { range: '80–100%', count: Number(probRows?.b4 || 0), riskTier: 'HIGH' as const },
    ];

    const railRows = db
      .prepare(
        `SELECT
          t.tx_type as rail,
          COUNT(*) as cnt,
          COALESCE(SUM(t.amount), 0) as vol,
          SUM(CASE WHEN t.risk_category IN ('MEDIUM', 'HIGH') THEN 1 ELSE 0 END) as flagged
         FROM Transactions t ${scopeJoin} ${scopeWhere}
         GROUP BY t.tx_type`
      )
      .all(...params) as { rail: TransactionType; cnt: number; vol: number; flagged: number }[];

    const railMap = new Map(railRows.map((r) => [r.rail, r]));
    const railBreakdown = VALID_TX_TYPES.map((rail) => {
      const m = railMap.get(rail);
      return {
        rail,
        label: TX_TYPE_LABELS[rail],
        count: m ? Number(m.cnt) : 0,
        volume: m ? Number(Number(m.vol).toFixed(2)) : 0,
        flaggedCount: m ? Number(m.flagged) : 0,
      };
    });

    res.json({
      totalTransactions: Number(txAgg.total || 0),
      successfulTransactions: Number(txAgg.successful_count || 0),
      normalTransactions: Number(txAgg.normal_count || 0),
      suspiciousTransactions: Number(txAgg.suspicious_count || 0),
      highRiskTransactions: Number(txAgg.high_risk_count || 0),
      highRiskWithdrawals: Number(txAgg.high_risk_withdrawals || 0),
      pendingAuthRequests: Number(pendingAuth.c || 0),
      blockedTransactions: Number(txAgg.blocked_count || 0),
      totalVolumeInr: Number(Number(txAgg.total_volume || 0).toFixed(2)),
      flaggedVolumeInr: Number(Number(txAgg.flagged_volume || 0).toFixed(2)),
      avgRiskScore: Number(Number(txAgg.avg_risk || 0).toFixed(1)),
      openAlerts: Number(openAlerts.c || 0),
      dailyRiskTrend,
      probabilityDistribution,
      railBreakdown,
    });
  });

  app.put('/api/ml/config', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const medium = Number(req.body?.medium);
    const high = Number(req.body?.high);
    if (!Number.isFinite(medium) || !Number.isFinite(high) || medium < 10 || high > 95 || medium >= high - 5) {
      res.status(400).json({ error: 'Thresholds must satisfy 10 <= medium < high - 5 <= 90.' });
      return;
    }
    setConfigValue('risk_medium_threshold', String(Math.round(medium)));
    setConfigValue('risk_high_threshold', String(Math.round(high)));
    logSecurityEvent(
      req.user!.id,
      'RISK_THRESHOLDS_UPDATED',
      'INFO',
      `Risk scoring gates updated to MEDIUM >= ${Math.round(medium)}, HIGH >= ${Math.round(high)}.`,
      getClientIp(req)
    );
    broadcastToAllAuthenticated({
      type: 'ml:updated',
      timestamp: new Date().toISOString(),
      payload: { action: 'thresholds' },
    });
    res.json({ thresholds: getRiskThresholds() });
  });

  app.put('/api/ml/service-toggle', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const down = Boolean(req.body?.simulatedDown);
    setConfigValue('ml_service_simulated_down', down ? 'true' : 'false');
    logSecurityEvent(
      req.user!.id,
      down ? 'ML_OUTAGE_SIMULATION_ENABLED' : 'ML_OUTAGE_SIMULATION_CLEARED',
      down ? 'WARNING' : 'INFO',
      `ML microservice simulated outage set to ${down}.`,
      getClientIp(req)
    );
    broadcastToAllAuthenticated({
      type: 'ml:updated',
      timestamp: new Date().toISOString(),
      payload: { serviceAvailable: !down },
    });
    res.json({ serviceAvailable: !down });
  });

  // =========================================================================
  // 2. SECURE AUTHENTICATION & FIRST-RUN ADMIN SETUP (/api/auth/*)
  // =========================================================================

  app.get('/api/auth/setup-status', (_req, res) => {
    const adminRow = db.prepare("SELECT id FROM Users WHERE role = 'ADMIN' LIMIT 1").get();
    const envAdminConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    res.json({
      adminClaimed: Boolean(adminRow),
      envAdminConfigured,
      googleAuthEnabled: Boolean(getFirebaseProjectId()),
    });
  });

  app.post('/api/auth/google', authRateLimiter, async (req, res) => {
    const ip = getClientIp(req);
    const idToken = String(req.body?.idToken || '').trim();
    const homeCity = BRANCH_DIRECTORY[String(req.body?.homeCity || '')] ? String(req.body.homeCity) : 'Mumbai';
    const claimAdmin = Boolean(req.body?.claimAdmin);

    if (!idToken) {
      res.status(400).json({ error: 'Google ID token is required.' });
      return;
    }

    try {
      const identity = await verifyFirebaseGoogleIdToken(idToken);

      const existingRow = db
        .prepare('SELECT * FROM Users WHERE google_uid = ? OR email = ? LIMIT 1')
        .get(identity.uid, identity.email) as Record<string, unknown> | undefined;

      if (existingRow) {
        const userId = Number(existingRow.id);
        if (existingRow.locked_until) {
          const lockedUntilMs = new Date(String(existingRow.locked_until) + 'Z').getTime();
          if (Number.isFinite(lockedUntilMs) && Date.now() < lockedUntilMs) {
            logSecurityEvent(
              userId,
              'GOOGLE_LOGIN_LOCKED_ATTEMPT',
              'CRITICAL',
              `Blocked Google sign-in attempt on locked account ${identity.email}.`,
              ip
            );
            res.status(429).json({
              error: 'Account temporarily locked for security. Please wait 5 minutes or contact admin.',
            });
            return;
          }
        }

        const currentProvider = String(existingRow.auth_provider || 'LOCAL');
        const nextProvider = currentProvider === 'LOCAL' ? 'HYBRID' : currentProvider;
        const nextAvatar = identity.picture || String(existingRow.avatar_url || '');

        db.prepare(
          `UPDATE Users
           SET google_uid = ?, auth_provider = ?, avatar_url = ?, failed_login_attempts = 0, locked_until = NULL
           WHERE id = ?`
        ).run(identity.uid, nextProvider, nextAvatar, userId);

        const refreshedUser = db.prepare('SELECT * FROM Users WHERE id = ?').get(userId) as Record<string, unknown>;
        let accounts = (
          db.prepare('SELECT * FROM Bank_Accounts WHERE user_id = ? ORDER BY id ASC').all(userId) as Record<
            string,
            unknown
          >[]
        ).map(mapAccount);

        if (accounts.length === 0) {
          accounts = createDefaultAccountsForUser(
            userId,
            String(refreshedUser.full_name),
            String(refreshedUser.home_city || homeCity),
            true
          );
        }

        const token = createSession(userId);
        logSecurityEvent(
          userId,
          'GOOGLE_LOGIN_SUCCESS',
          'INFO',
          `Verified Google Sign-In session for ${identity.email} (${String(refreshedUser.role)}).`,
          ip
        );
        res.json({ token, user: mapUser(refreshedUser), accounts, isNewUser: false });
        return;
      }

      // New Google user -> create Indian banking profile + seeded Savings & Salary accounts
      let assignedRole: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER';
      if (claimAdmin) {
        const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
        const existingAdmin = db.prepare("SELECT id FROM Users WHERE role = 'ADMIN' LIMIT 1").get();
        if (!existingAdmin && !envPasscode) {
          assignedRole = 'ADMIN';
        }
      }

      const internalPasswordHash = hashPassword(crypto.randomBytes(32).toString('hex'));
      const insertRes = db
        .prepare(
          `INSERT INTO Users (full_name, email, phone, home_city, password_hash, auth_provider, google_uid, avatar_url, role)
           VALUES (?, ?, ?, ?, ?, 'GOOGLE', ?, ?, ?)`
        )
        .run(
          identity.name,
          identity.email,
          '+91-98201-44100',
          homeCity,
          internalPasswordHash,
          identity.uid,
          identity.picture,
          assignedRole
        );

      const userId = Number(insertRes.lastInsertRowid);
      const accounts = createDefaultAccountsForUser(userId, identity.name, homeCity, true);
      const token = createSession(userId);
      const userRow = db.prepare('SELECT * FROM Users WHERE id = ?').get(userId) as Record<string, unknown>;

      logSecurityEvent(
        userId,
        assignedRole === 'ADMIN' ? 'GOOGLE_ADMIN_REGISTERED' : 'GOOGLE_USER_REGISTERED',
        'INFO',
        `New Google user registered (${identity.email}, ${homeCity}) with Indian Savings & Salary accounts.`,
        ip
      );
      res.status(201).json({ token, user: mapUser(userRow), accounts, isNewUser: true });
    } catch (err) {
      if (err instanceof GoogleTokenError) {
        logSecurityEvent(null, 'GOOGLE_LOGIN_FAILED', 'WARNING', err.message, ip);
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      logSecurityEvent(null, 'GOOGLE_LOGIN_ERROR', 'WARNING', 'Unexpected error during Google authentication.', ip);
      res.status(500).json({ error: 'Unable to complete Google sign-in right now. Please try again.' });
    }
  });

  app.post('/api/auth/claim-admin', authRateLimiter, (req, res) => {
    const ip = getClientIp(req);
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const homeCity = BRANCH_DIRECTORY[String(req.body?.homeCity || '')] ? String(req.body.homeCity) : 'Mumbai';
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existingAdmin = db.prepare("SELECT id FROM Users WHERE role = 'ADMIN' LIMIT 1").get();
    if (existingAdmin && !envPasscode) {
      res.status(403).json({ error: 'Admin account has already been claimed. Please sign in normally.' });
      return;
    }

    if (envPasscode) {
      const providedCode = String(req.body?.adminPasscode || '');
      const a = Buffer.from(providedCode);
      const b = Buffer.from(envPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({ error: 'Invalid server ADMIN_PASSCODE.' });
        return;
      }
    }

    const existingUser = db.prepare('SELECT id FROM Users WHERE email = ?').get(email);
    if (existingUser) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO Users (full_name, email, phone, home_city, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)')
      .run(fullName, email, '+91-98201-00101', homeCity, passwordHash, 'ADMIN');
    const userId = Number(result.lastInsertRowid);
    const accounts = createDefaultAccountsForUser(userId, fullName, homeCity, true);
    const token = createSession(userId);
    const userRow = db.prepare('SELECT * FROM Users WHERE id = ?').get(userId) as Record<string, unknown>;

    logSecurityEvent(userId, 'ADMIN_ACCOUNT_CLAIMED', 'INFO', `Security Administrator initialized for ${email} (${homeCity}).`, ip);
    res.status(201).json({ token, user: mapUser(userRow), accounts });
  });

  app.post('/api/auth/register', authRateLimiter, (req, res) => {
    const ip = getClientIp(req);
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '+91-98201-44100').trim();
    const homeCity = BRANCH_DIRECTORY[String(req.body?.homeCity || '')] ? String(req.body.homeCity) : 'Mumbai';
    const password = String(req.body?.password || '');

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Please provide your full name.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM Users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO Users (full_name, email, phone, home_city, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)')
      .run(fullName, email, phone, homeCity, passwordHash, 'CUSTOMER');
    const userId = Number(result.lastInsertRowid);
    const accounts = createDefaultAccountsForUser(userId, fullName, homeCity, true);
    const token = createSession(userId);
    const userRow = db.prepare('SELECT * FROM Users WHERE id = ?').get(userId) as Record<string, unknown>;

    logSecurityEvent(userId, 'USER_REGISTERED', 'INFO', `New customer registered (${email}, ${homeCity}) with Savings & Salary INR accounts.`, ip);
    res.status(201).json({ token, user: mapUser(userRow), accounts });
  });

  app.post('/api/auth/demo-session', authRateLimiter, (req, res) => {
    const ip = getClientIp(req);
    const suffix = crypto.randomBytes(3).toString('hex');
    const email = `demo.${suffix}@aegisbank.sim`;
    const randomPass = crypto.randomBytes(24).toString('hex');
    const demoName = 'Aarav Kulkarni (Demo Customer)';
    const result = db
      .prepare('INSERT INTO Users (full_name, email, phone, home_city, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)')
      .run(demoName, email, '+91-98204-77120', 'Mumbai', hashPassword(randomPass), 'CUSTOMER');
    const userId = Number(result.lastInsertRowid);
    const accounts = createDefaultAccountsForUser(userId, demoName, 'Mumbai', true);
    const token = createSession(userId);
    const userRow = db.prepare('SELECT * FROM Users WHERE id = ?').get(userId) as Record<string, unknown>;

    logSecurityEvent(userId, 'DEMO_CUSTOMER_SESSION', 'INFO', `Simulated Indian banking sandbox launched (${email}).`, ip);
    res.status(201).json({ token, user: mapUser(userRow), accounts });
  });

  app.post('/api/auth/login', authRateLimiter, (req, res) => {
    const ip = getClientIp(req);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db.prepare('SELECT * FROM Users WHERE email = ?').get(email) as
      | Record<string, unknown>
      | undefined;

    if (!userRow) {
      logSecurityEvent(null, 'LOGIN_FAILED_UNKNOWN_USER', 'WARNING', `Failed login attempt for unregistered email ${email}.`, ip);
      res.status(401).json({
        error: 'Invalid email or password. New here? Continue with Google or switch to Register.',
      });
      return;
    }

    const userId = Number(userRow.id);
    if (userRow.locked_until) {
      const lockedUntilMs = new Date(String(userRow.locked_until) + 'Z').getTime();
      if (Number.isFinite(lockedUntilMs) && Date.now() < lockedUntilMs) {
        logSecurityEvent(userId, 'LOGIN_LOCKED_ATTEMPT', 'CRITICAL', `Blocked login attempt on locked account ${email}.`, ip);
        res.status(429).json({
          error: 'Account temporarily locked after multiple failed sign-in attempts. Please wait 5 minutes or contact admin.',
        });
        return;
      }
    }

    if (String(userRow.auth_provider || 'LOCAL') === 'GOOGLE') {
      logSecurityEvent(
        userId,
        'LOGIN_GOOGLE_PROVIDER_REQUIRED',
        'INFO',
        `Password sign-in attempted for Google-linked account ${email}.`,
        ip
      );
      res.status(401).json({
        error: 'This email uses Google Sign-In. Click "Continue with Google" above to sign in.',
      });
      return;
    }

    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const isAdminEnvOverride =
      String(userRow.role) === 'ADMIN' &&
      envPasscode.length > 0 &&
      password.length === envPasscode.length &&
      crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envPasscode));

    if (!isAdminEnvOverride && !verifyPassword(password, String(userRow.password_hash))) {
      const nextFails = Number(userRow.failed_login_attempts || 0) + 1;
      if (nextFails >= 5) {
        db.prepare(
          "UPDATE Users SET failed_login_attempts = ?, locked_until = datetime('now', '+5 minutes') WHERE id = ?"
        ).run(nextFails, userId);
        logSecurityEvent(
          userId,
          'ACCOUNT_LOCKED_BRUTE_FORCE',
          'CRITICAL',
          `Account ${email} locked for 5 minutes after ${nextFails} consecutive failed login attempts.`,
          ip
        );
      } else {
        db.prepare('UPDATE Users SET failed_login_attempts = ? WHERE id = ?').run(nextFails, userId);
        logSecurityEvent(
          userId,
          'LOGIN_FAILED_PASSWORD',
          'WARNING',
          `Invalid password attempt ${nextFails}/5 for ${email}.`,
          ip
        );
      }
      res.status(401).json({
        error:
          nextFails >= 5
            ? 'Account locked for 5 minutes after 5 failed attempts.'
            : `Invalid email or password. (${5 - nextFails} attempts remaining)`,
      });
      return;
    }

    db.prepare('UPDATE Users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(userId);
    const token = createSession(userId);
    const accounts = (
      db.prepare('SELECT * FROM Bank_Accounts WHERE user_id = ? ORDER BY id ASC').all(userId) as Record<
        string,
        unknown
      >[]
    ).map(mapAccount);

    logSecurityEvent(userId, 'LOGIN_SUCCESS', 'INFO', `Authenticated ${String(userRow.role)} session for ${email}.`, ip);
    res.json({ token, user: mapUser(userRow), accounts });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.tokenHash) {
      db.prepare('DELETE FROM Sessions WHERE token_hash = ?').run(req.tokenHash);
    }
    logSecurityEvent(req.user!.id, 'LOGOUT', 'INFO', `Session terminated for ${req.user!.email}.`, getClientIp(req));
    res.json({ success: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const accounts = (
      db.prepare('SELECT * FROM Bank_Accounts WHERE user_id = ? ORDER BY id ASC').all(req.user!.id) as Record<
        string,
        unknown
      >[]
    ).map(mapAccount);
    res.json({ user: req.user, accounts });
  });

  // =========================================================================
  // 3. USER PROFILE & SECURITY SETTINGS (/api/profile/*)
  // =========================================================================

  app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const homeCity = BRANCH_DIRECTORY[String(req.body?.homeCity || '')]
      ? String(req.body.homeCity)
      : req.user!.homeCity;
    const defaultUpiId = String(req.body?.defaultUpiId || '').trim();

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (phone.length < 8 || phone.length > 20) {
      res.status(400).json({ error: 'Please enter a valid Indian phone number (e.g. +91-98201-44100).' });
      return;
    }
    if (defaultUpiId && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(defaultUpiId)) {
      res.status(400).json({ error: 'Invalid UPI handle format (e.g. name@aegisbank).' });
      return;
    }

    db.prepare('UPDATE Users SET full_name = ?, phone = ?, home_city = ?, default_upi_id = ? WHERE id = ?').run(
      fullName,
      phone,
      homeCity,
      defaultUpiId || req.user!.defaultUpiId,
      req.user!.id
    );

    logSecurityEvent(req.user!.id, 'PROFILE_UPDATED', 'INFO', `Profile settings updated (${homeCity}, ${phone}).`, getClientIp(req));
    const updatedRow = db.prepare('SELECT * FROM Users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
    res.json({ user: mapUser(updatedRow) });
  });

  app.post('/api/profile/password', requireAuth, (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const row = db.prepare('SELECT password_hash, auth_provider FROM Users WHERE id = ?').get(req.user!.id) as {
      password_hash: string;
      auth_provider: string;
    };

    const isGoogleOnly = String(row.auth_provider || 'LOCAL') === 'GOOGLE';
    if (!isGoogleOnly && !verifyPassword(currentPassword, row.password_hash)) {
      logSecurityEvent(req.user!.id, 'PASSWORD_CHANGE_FAILED', 'WARNING', 'Incorrect current password during password update.', getClientIp(req));
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextProvider = isGoogleOnly ? 'HYBRID' : String(row.auth_provider || 'LOCAL');
    db.prepare('UPDATE Users SET password_hash = ?, auth_provider = ? WHERE id = ?').run(
      hashPassword(newPassword),
      nextProvider,
      req.user!.id
    );
    logSecurityEvent(
      req.user!.id,
      isGoogleOnly ? 'LOCAL_PASSWORD_ADDED' : 'PASSWORD_CHANGED',
      'INFO',
      isGoogleOnly
        ? 'Local backup password configured for Google-authenticated account.'
        : 'User password updated with fresh salted scrypt hash.',
      getClientIp(req)
    );
    const updatedRow = db.prepare('SELECT * FROM Users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
    res.json({ success: true, user: mapUser(updatedRow) });
  });

  app.get('/api/profile/sessions', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, token_hash, created_at, expires_at
         FROM Sessions
         WHERE user_id = ? AND expires_at > datetime('now')
         ORDER BY id DESC`
      )
      .all(req.user!.id) as { id: number; token_hash: string; created_at: string; expires_at: string }[];

    res.json({
      sessions: rows.map((r) => ({
        id: Number(r.id),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        isCurrent: r.token_hash === req.tokenHash,
      })),
    });
  });

  app.delete('/api/profile/sessions', requireAuth, (req: AuthedRequest, res) => {
    const del = db
      .prepare('DELETE FROM Sessions WHERE user_id = ? AND token_hash != ?')
      .run(req.user!.id, req.tokenHash || '');
    logSecurityEvent(
      req.user!.id,
      'OTHER_SESSIONS_REVOKED',
      'INFO',
      `Revoked ${del.changes} other active session(s).`,
      getClientIp(req)
    );
    res.json({ revokedCount: Number(del.changes) });
  });

  // =========================================================================
  // 4. BANKING ACCOUNTS, TRANSACTIONS & SECONDARY OTP
  // =========================================================================

  app.get('/api/accounts', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM Bank_Accounts WHERE user_id = ? ORDER BY id ASC')
      .all(req.user!.id) as Record<string, unknown>[];
    res.json({ accounts: rows.map(mapAccount) });
  });

  app.post('/api/accounts', requireAuth, (req: AuthedRequest, res) => {
    const rawType = String(req.body?.accountType || 'SAVINGS').toUpperCase();
    if (!['SAVINGS', 'CURRENT', 'SALARY'].includes(rawType)) {
      res.status(400).json({ error: 'accountType must be SAVINGS, CURRENT, or SALARY.' });
      return;
    }
    const homeCity = BRANCH_DIRECTORY[String(req.body?.homeCity || '')]
      ? String(req.body.homeCity)
      : req.user!.homeCity || 'Mumbai';
    const initialDeposit = Number(req.body?.initialDeposit ?? 50000);
    const dailyLimit = Number(req.body?.dailyLimit ?? (rawType === 'CURRENT' ? 2000000 : 500000));

    if (!Number.isFinite(initialDeposit) || initialDeposit < 0 || initialDeposit > 10_000_000) {
      res.status(400).json({ error: 'Initial simulated deposit must be between ₹0 and ₹1,00,00,000.' });
      return;
    }
    if (!Number.isFinite(dailyLimit) || dailyLimit < 25000 || dailyLimit > 50_000_000) {
      res.status(400).json({ error: 'Daily limit must be between ₹25,000 and ₹5,00,00,000.' });
      return;
    }

    const existingCount = (
      db.prepare('SELECT COUNT(*) as c FROM Bank_Accounts WHERE user_id = ?').get(req.user!.id) as { c: number }
    ).c;
    if (existingCount >= 6) {
      res.status(400).json({ error: 'Maximum of 6 simulated accounts per customer profile reached.' });
      return;
    }

    const account = createBankAccountForUser({
      userId: req.user!.id,
      fullName: req.user!.fullName,
      accountType: rawType as AccountType,
      homeCity,
      initialDeposit,
      dailyLimit,
    });

    logSecurityEvent(
      req.user!.id,
      'BANK_ACCOUNT_OPENED',
      'INFO',
      `Opened ${account.accountType} account ${account.accountNumber} (${account.ifscCode}, ${account.homeCity}).`,
      getClientIp(req)
    );
    broadcastToUserAndAdmins(req.user!.id, {
      type: 'account:updated',
      timestamp: new Date().toISOString(),
      payload: { accountId: account.id, action: 'created' },
    });
    res.status(201).json({ account });
  });

  app.patch('/api/accounts/:id/status', requireAuth, (req: AuthedRequest, res) => {
    const accId = parsePositiveIntId(req.params.id);
    if (!accId) {
      res.status(400).json({ error: 'Invalid account identifier.' });
      return;
    }
    const status = String(req.body?.status || '').toUpperCase();
    if (!['ACTIVE', 'FROZEN'].includes(status)) {
      res.status(400).json({ error: 'Status must be ACTIVE or FROZEN.' });
      return;
    }
    const acc = db
      .prepare('SELECT * FROM Bank_Accounts WHERE id = ? AND user_id = ?')
      .get(accId, req.user!.id) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    db.prepare('UPDATE Bank_Accounts SET status = ? WHERE id = ?').run(status, accId);
    logSecurityEvent(
      req.user!.id,
      status === 'FROZEN' ? 'ACCOUNT_FROZEN' : 'ACCOUNT_UNFROZEN',
      status === 'FROZEN' ? 'WARNING' : 'INFO',
      `Account ${String(acc.account_number)} status changed to ${status}.`,
      getClientIp(req)
    );
    broadcastToUserAndAdmins(req.user!.id, {
      type: 'account:updated',
      timestamp: new Date().toISOString(),
      payload: { accountId: accId, status },
    });
    const updated = db.prepare('SELECT * FROM Bank_Accounts WHERE id = ?').get(accId) as Record<string, unknown>;
    res.json({ account: mapAccount(updated) });
  });

  app.patch('/api/accounts/:id/settings', requireAuth, (req: AuthedRequest, res) => {
    const accId = parsePositiveIntId(req.params.id);
    if (!accId) {
      res.status(400).json({ error: 'Invalid account identifier.' });
      return;
    }
    const acc = db
      .prepare('SELECT * FROM Bank_Accounts WHERE id = ? AND user_id = ?')
      .get(accId, req.user!.id) as Record<string, unknown> | undefined;
    if (!acc) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const nextCity = BRANCH_DIRECTORY[String(req.body?.homeCity || '')]
      ? String(req.body.homeCity)
      : String(acc.home_city);
    const nextLimit = req.body?.dailyLimit !== undefined ? Number(req.body.dailyLimit) : Number(acc.daily_limit);
    if (!Number.isFinite(nextLimit) || nextLimit < 25000 || nextLimit > 50_000_000) {
      res.status(400).json({ error: 'Daily limit must be between ₹25,000 and ₹5,00,00,000.' });
      return;
    }

    db.prepare('UPDATE Bank_Accounts SET home_city = ?, branch_name = ?, daily_limit = ? WHERE id = ?').run(
      nextCity,
      getBranchName(nextCity),
      nextLimit,
      accId
    );
    logSecurityEvent(
      req.user!.id,
      'ACCOUNT_SETTINGS_UPDATED',
      'INFO',
      `Account ${String(acc.account_number)} updated: home branch ${nextCity}, daily limit ₹${nextLimit.toLocaleString('en-IN')}.`,
      getClientIp(req)
    );
    broadcastToUserAndAdmins(req.user!.id, {
      type: 'account:updated',
      timestamp: new Date().toISOString(),
      payload: { accountId: accId, action: 'settings' },
    });
    const updated = db.prepare('SELECT * FROM Bank_Accounts WHERE id = ?').get(accId) as Record<string, unknown>;
    res.json({ account: mapAccount(updated) });
  });

  app.post('/api/transactions', txRateLimiter, requireAuth, async (req: AuthedRequest, res) => {
    try {
      const txType = String(req.body?.txType || '').toUpperCase();
      if (!VALID_TX_TYPES.includes(txType as TransactionType)) {
        res.status(400).json({ error: `txType must be one of: ${VALID_TX_TYPES.join(', ')}.` });
        return;
      }
      const outcome = await processBankingTransaction({
        userId: req.user!.id,
        accountId: Number(req.body?.accountId),
        txType: txType as TransactionType,
        amount: Number(req.body?.amount),
        counterpartyAccount: req.body?.counterpartyAccount,
        counterpartyIfsc: req.body?.counterpartyIfsc,
        locationCity: req.body?.locationCity,
        txHour: req.body?.txHour !== undefined ? Number(req.body.txHour) : undefined,
        simulatedFrequencyOverride:
          req.body?.simulatedFrequencyOverride !== undefined
            ? Number(req.body.simulatedFrequencyOverride)
            : undefined,
        deviceType: req.body?.deviceType ? String(req.body.deviceType) : undefined,
        isNewDevice: Boolean(req.body?.isNewDevice),
        behaviorAnomalyScore:
          req.body?.behaviorAnomalyScore !== undefined ? Number(req.body.behaviorAnomalyScore) : undefined,
        description: String(req.body?.description || ''),
        idempotencyKey: req.body?.idempotencyKey ? String(req.body.idempotencyKey) : undefined,
        ipAddress: getClientIp(req),
        mlEndpointBaseUrl: SELF_BASE_URL,
      });
      res.status(201).json(outcome);
    } catch (err) {
      if (err instanceof BankingError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Transaction processing failed unexpectedly.' });
    }
  });

  app.get('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
    const scopeAll = req.query.scope === 'all' && req.user!.role === 'ADMIN';
    const limit = Math.min(250, Math.max(10, Number(req.query.limit || 120)));

    const rows = (
      scopeAll
        ? db
            .prepare(
              `SELECT t.*, a.account_number, a.ifsc_code, u.full_name as owner_name,
                      fp.explainability_json, fp.tree_votes_fraud, fp.tree_votes_total
               FROM Transactions t
               JOIN Bank_Accounts a ON a.id = t.account_id
               JOIN Users u ON u.id = a.user_id
               LEFT JOIN Fraud_Predictions fp ON fp.transaction_id = t.id
               ORDER BY t.id DESC LIMIT ?`
            )
            .all(limit)
        : db
            .prepare(
              `SELECT t.*, a.account_number, a.ifsc_code, u.full_name as owner_name,
                      fp.explainability_json, fp.tree_votes_fraud, fp.tree_votes_total
               FROM Transactions t
               JOIN Bank_Accounts a ON a.id = t.account_id
               JOIN Users u ON u.id = a.user_id
               LEFT JOIN Fraud_Predictions fp ON fp.transaction_id = t.id
               WHERE a.user_id = ?
               ORDER BY t.id DESC LIMIT ?`
            )
            .all(req.user!.id, limit)
    ) as Record<string, unknown>[];

    res.json({ transactions: rows.map(mapTransaction) });
  });

  app.get('/api/auth-requests', requireAuth, (req: AuthedRequest, res) => {
    const scopeAll = req.query.scope === 'all' && req.user!.role === 'ADMIN';
    const rows = (
      scopeAll
        ? db
            .prepare(
              `SELECT ar.*, a.account_number, t.reference_id, t.tx_type, t.counterparty_account,
                      t.amount, t.location_city, t.risk_score, t.fraud_probability
               FROM Authentication_Requests ar
               JOIN Transactions t ON t.id = ar.transaction_id
               JOIN Bank_Accounts a ON a.id = t.account_id
               ORDER BY ar.id DESC LIMIT 60`
            )
            .all()
        : db
            .prepare(
              `SELECT ar.*, a.account_number, t.reference_id, t.tx_type, t.counterparty_account,
                      t.amount, t.location_city, t.risk_score, t.fraud_probability
               FROM Authentication_Requests ar
               JOIN Transactions t ON t.id = ar.transaction_id
               JOIN Bank_Accounts a ON a.id = t.account_id
               WHERE ar.user_id = ?
               ORDER BY ar.id DESC LIMIT 60`
            )
            .all(req.user!.id)
    ) as Record<string, unknown>[];

    res.json({ authRequests: rows.map(mapAuthRequest) });
  });

  app.post('/api/auth-requests/:id/verify', requireAuth, (req: AuthedRequest, res) => {
    try {
      const reqId = parsePositiveIntId(req.params.id);
      if (!reqId) {
        res.status(400).json({ error: 'Invalid authentication request identifier.' });
        return;
      }
      const otp = String(req.body?.otp || '');
      const result = verifySecondaryAuthOtp(reqId, req.user!.id, otp, getClientIp(req));
      res.json(result);
    } catch (err) {
      if (err instanceof BankingError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({ error: 'Unable to verify authentication code.' });
    }
  });

  app.post('/api/auth-requests/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
    const reqId = parsePositiveIntId(req.params.id);
    if (!reqId) {
      res.status(400).json({ error: 'Invalid authentication request identifier.' });
      return;
    }
    const existing = db
      .prepare('SELECT * FROM Authentication_Requests WHERE id = ? AND user_id = ?')
      .get(reqId, req.user!.id) as Record<string, unknown> | undefined;
    if (!existing || String(existing.status) !== 'PENDING') {
      res.status(404).json({ error: 'Pending authentication request not found.' });
      return;
    }
    db.prepare("UPDATE Authentication_Requests SET status = 'FAILED' WHERE id = ?").run(reqId);
    db.prepare("UPDATE Transactions SET status = 'BLOCKED' WHERE id = ?").run(Number(existing.transaction_id));
    logSecurityEvent(
      req.user!.id,
      'SECONDARY_AUTH_CANCELLED',
      'WARNING',
      `Customer declined and blocked pending high-risk transaction #${String(existing.transaction_id)}. Balance untouched.`,
      getClientIp(req)
    );
    broadcastToUserAndAdmins(req.user!.id, {
      type: 'transaction:updated',
      timestamp: new Date().toISOString(),
      payload: { transactionId: Number(existing.transaction_id), status: 'BLOCKED' },
    });
    res.json({ success: true });
  });

  // =========================================================================
  // 5. SECURITY ALERTS, AUDIT LOGS, ADMIN USER MANAGEMENT & QA TESTS
  // =========================================================================

  app.get('/api/security/alerts', requireAuth, (req: AuthedRequest, res) => {
    const scopeAll = req.user!.role === 'ADMIN';
    const rows = (
      scopeAll
        ? db
            .prepare(
              `SELECT f.*, a.account_number, u.full_name as owner_name,
                      t.reference_id, t.tx_type, t.amount, t.status as tx_status, t.location_city
               FROM Fraud_Alerts f
               JOIN Transactions t ON t.id = f.transaction_id
               JOIN Bank_Accounts a ON a.id = f.account_id
               JOIN Users u ON u.id = a.user_id
               ORDER BY f.id DESC LIMIT 120`
            )
            .all()
        : db
            .prepare(
              `SELECT f.*, a.account_number, u.full_name as owner_name,
                      t.reference_id, t.tx_type, t.amount, t.status as tx_status, t.location_city
               FROM Fraud_Alerts f
               JOIN Transactions t ON t.id = f.transaction_id
               JOIN Bank_Accounts a ON a.id = f.account_id
               JOIN Users u ON u.id = a.user_id
               WHERE a.user_id = ?
               ORDER BY f.id DESC LIMIT 120`
            )
            .all(req.user!.id)
    ) as Record<string, unknown>[];

    res.json({ alerts: rows.map(mapAlert) });
  });

  app.patch('/api/security/alerts/:id', requireAuth, (req: AuthedRequest, res) => {
    const alertId = parsePositiveIntId(req.params.id);
    if (!alertId) {
      res.status(400).json({ error: 'Invalid alert identifier.' });
      return;
    }
    const status = String(req.body?.alertStatus || '').toUpperCase();
    if (!['REVIEWED', 'RESOLVED', 'FALSE_POSITIVE'].includes(status)) {
      res.status(400).json({ error: 'Invalid alert status.' });
      return;
    }

    const alertRow = db
      .prepare(
        `SELECT f.*, a.user_id FROM Fraud_Alerts f
         JOIN Bank_Accounts a ON a.id = f.account_id
         WHERE f.id = ?`
      )
      .get(alertId) as Record<string, unknown> | undefined;

    if (!alertRow || (req.user!.role !== 'ADMIN' && Number(alertRow.user_id) !== req.user!.id)) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }

    db.prepare(
      "UPDATE Fraud_Alerts SET alert_status = ?, reviewed_by = ?, resolved_at = datetime('now') WHERE id = ?"
    ).run(status, req.user!.id, alertId);

    logSecurityEvent(
      req.user!.id,
      'FRAUD_ALERT_UPDATED',
      'INFO',
      `Fraud alert #${alertId} marked as ${status}.`,
      getClientIp(req)
    );
    broadcastToUserAndAdmins(Number(alertRow.user_id), {
      type: 'alert:updated',
      timestamp: new Date().toISOString(),
      payload: { alertId, alertStatus: status },
    });
    res.json({ success: true });
  });

  app.get('/api/security/logs', requireAuth, (req: AuthedRequest, res) => {
    const isAdmin = req.user!.role === 'ADMIN';
    const rows = (
      isAdmin
        ? db
            .prepare(
              `SELECT l.*, u.email as user_email
               FROM Security_Logs l
               LEFT JOIN Users u ON u.id = l.user_id
               ORDER BY l.id DESC LIMIT 120`
            )
            .all()
        : db
            .prepare(
              `SELECT l.*, u.email as user_email
               FROM Security_Logs l
               LEFT JOIN Users u ON u.id = l.user_id
               WHERE l.user_id = ?
               ORDER BY l.id DESC LIMIT 80`
            )
            .all(req.user!.id)
    ) as Record<string, unknown>[];

    res.json({ logs: rows.map(mapSecurityLog) });
  });

  app.get('/api/admin/users', requireAuth, requireAdmin, (_req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT
          u.id, u.full_name, u.email, u.phone, u.home_city, u.role,
          u.failed_login_attempts, u.locked_until, u.created_at,
          (SELECT COUNT(*) FROM Bank_Accounts a WHERE a.user_id = u.id) as account_count,
          (SELECT COALESCE(SUM(a.balance), 0) FROM Bank_Accounts a WHERE a.user_id = u.id) as total_balance,
          (SELECT COUNT(*) FROM Transactions t JOIN Bank_Accounts a ON a.id = t.account_id WHERE a.user_id = u.id) as tx_count,
          (SELECT COUNT(*) FROM Transactions t JOIN Bank_Accounts a ON a.id = t.account_id WHERE a.user_id = u.id AND t.risk_category = 'HIGH') as high_risk_count
         FROM Users u
         ORDER BY u.id DESC
         LIMIT 100`
      )
      .all() as Record<string, unknown>[];

    const users: AdminUserSummary[] = rows.map((r) => ({
      id: Number(r.id),
      fullName: String(r.full_name),
      email: String(r.email),
      phone: String(r.phone),
      homeCity: String(r.home_city || 'Mumbai'),
      role: String(r.role) as 'CUSTOMER' | 'ADMIN',
      failedLoginAttempts: Number(r.failed_login_attempts || 0),
      lockedUntil: r.locked_until ? String(r.locked_until) : null,
      accountCount: Number(r.account_count || 0),
      totalBalance: Number(r.total_balance || 0),
      transactionCount: Number(r.tx_count || 0),
      highRiskCount: Number(r.high_risk_count || 0),
      createdAt: String(r.created_at),
    }));

    res.json({ users });
  });

  app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const targetId = parsePositiveIntId(req.params.id);
    if (!targetId) {
      res.status(400).json({ error: 'Invalid user identifier.' });
      return;
    }
    const target = db.prepare('SELECT * FROM Users WHERE id = ?').get(targetId) as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const action = String(req.body?.action || '');
    if (action === 'unlock') {
      db.prepare('UPDATE Users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(targetId);
      logSecurityEvent(req.user!.id, 'ADMIN_USER_UNLOCKED', 'INFO', `Admin unlocked account ${String(target.email)}.`, getClientIp(req));
    } else if (action === 'lock') {
      if (targetId === req.user!.id) {
        res.status(400).json({ error: 'You cannot lock your own administrator account.' });
        return;
      }
      db.prepare("UPDATE Users SET locked_until = datetime('now', '+24 hours') WHERE id = ?").run(targetId);
      logSecurityEvent(req.user!.id, 'ADMIN_USER_LOCKED', 'WARNING', `Admin temporarily locked account ${String(target.email)}.`, getClientIp(req));
    } else if (action === 'toggle_role') {
      if (targetId === req.user!.id) {
        res.status(400).json({ error: 'You cannot change your own role.' });
        return;
      }
      const nextRole = String(target.role) === 'ADMIN' ? 'CUSTOMER' : 'ADMIN';
      db.prepare('UPDATE Users SET role = ? WHERE id = ?').run(nextRole, targetId);
      logSecurityEvent(req.user!.id, 'ADMIN_ROLE_CHANGED', 'WARNING', `Admin updated ${String(target.email)} role to ${nextRole}.`, getClientIp(req));
    } else {
      res.status(400).json({ error: 'Unsupported admin user action.' });
      return;
    }

    broadcastToAllAuthenticated({
      type: 'user:updated',
      timestamp: new Date().toISOString(),
      payload: { userId: targetId, action },
    });
    res.json({ success: true });
  });

  app.post('/api/tests/run', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const report = await runAutomatedValidationSuite(SELF_BASE_URL);
    logSecurityEvent(
      req.user!.id,
      'AUTOMATED_QA_SUITE_EXECUTED',
      'INFO',
      `Executed ${report.total}-case Indian banking & ML validation suite: ${report.passed}/${report.total} passed.`,
      getClientIp(req)
    );
    res.json(report);
  });

  // =========================================================================
  // 6. PROJECT REPOSITORY EXPLORER (/intelligent-fraud-detection)
  // =========================================================================

  app.get('/api/project/files', requireAuth, (_req, res) => {
    const files: ProjectFileEntry[] = [];
    collectProjectFiles(PROJECT_REPO_DIR, PROJECT_REPO_DIR, files);
    files.sort((a, b) => a.path.localeCompare(b.path));
    res.json({ files });
  });

  app.get('/api/project/file', requireAuth, (req, res) => {
    const relPath = String(req.query.path || '');
    if (!relPath || relPath.includes('\0')) {
      res.status(400).json({ error: 'File path is required.' });
      return;
    }
    const resolved = path.resolve(PROJECT_REPO_DIR, relPath);
    if (!resolved.startsWith(PROJECT_REPO_DIR + path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      res.status(404).json({ error: 'Requested project file was not found.' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf-8');
    res.json({ path: relPath, content });
  });

  // =========================================================================
  // 7. FRONTEND DEV MIDDLEWARE / PRODUCTION STATIC SERVING + WEBSOCKETS
  // =========================================================================

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = http.createServer(app);
  attachWebSocketHub(httpServer);

  const sessionPruneTimer = setInterval(() => {
    try {
      pruneExpiredSessions();
    } catch {
      // ignore background cleanup error
    }
  }, 60 * 60 * 1000);
  sessionPruneTimer.unref();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AegisBank Sentinel (Indian FinTech Edition) running on http://0.0.0.0:${PORT}`);
    setImmediate(() => {
      try {
        loadOrTrainModel();
      } catch (err) {
        console.error('Background ML model warmup failed:', err);
      }
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start AegisBank Sentinel server:', err);
  process.exit(1);
});
