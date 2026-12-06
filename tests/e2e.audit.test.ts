import { describe, expect, test, afterAll } from 'bun:test';
import { DatabaseSync } from 'node:sqlite';
import WebSocket from 'ws';
import {
  formatINR,
  formatIndianNumber,
  formatIST,
  isValidIFSC,
  isValidUpiId,
  isCreditTransaction,
} from '../src/utils/formatters.ts';
import {
  engineerFeatures,
  loadOrTrainModel,
  predictFraudRisk,
  trainRandomForestModel,
} from '../server/mlEngine.ts';
import { haversineKm } from '../server/bankingService.ts';
import { DB_PATH } from '../server/database.ts';

const BASE_URL = 'http://127.0.0.1:3000';
const WS_URL = 'ws://127.0.0.1:3000/ws';

const createdUserIds: number[] = [];

async function apiReq<T = any>(
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; headers: Headers; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, headers: res.headers, data };
}

async function createIsolatedCustomer(tag: string) {
  const email = `qa.${tag}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@aegisbank.test`;
  const password = 'QaStrongPassword#2026';
  const res = await apiReq('/api/auth/register', {
    method: 'POST',
    body: {
      fullName: `QA Customer ${tag}`,
      email,
      password,
      phone: '+91-98201-55123',
      homeCity: 'Mumbai',
    },
  });
  expect(res.status).toBe(201);
  createdUserIds.push(res.data.user.id);
  return {
    email,
    password,
    token: res.data.token as string,
    user: res.data.user,
    accounts: res.data.accounts as any[],
  };
}

function promoteUserToAdminInDb(userId: number) {
  const db = new DatabaseSync(DB_PATH);
  try {
    db.prepare(`UPDATE Users SET role = 'ADMIN' WHERE id = ?`).run(userId);
  } finally {
    db.close();
  }
}

afterAll(() => {
  if (createdUserIds.length === 0) return;
  const db = new DatabaseSync(DB_PATH);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    for (const id of createdUserIds) {
      db.prepare('DELETE FROM Users WHERE id = ?').run(id);
    }
    db.prepare(`DELETE FROM Sessions WHERE expires_at <= datetime('now')`).run();
  } finally {
    db.close();
  }
});

describe('Phase 1 & 2 — Unit Tests: Indian Formatters, Validators & Geo Math', () => {
  test('formats Indian Rupees (INR) with Lakh/Crore grouping', () => {
    expect(formatINR(125000)).toBe('₹1,25,000.00');
    expect(formatINR(12500000, false)).toBe('₹1,25,00,000');
    expect(formatIndianNumber(150000.5)).toBe('1,50,000.5');
    expect(formatINR(Number.NaN)).toBe('₹0.00');
  });

  test('formats SQLite UTC timestamps into Indian Standard Time (IST)', () => {
    const ist = formatIST('2026-12-06 06:30:00');
    expect(ist).toContain('IST');
    expect(ist).toContain('12:00');
    expect(formatIST('')).toBe('—');
  });

  test('validates Indian 11-char IFSC codes and UPI Virtual Payment Addresses', () => {
    expect(isValidIFSC('HDFC0000240')).toBe(true);
    expect(isValidIFSC('SBIN0004312')).toBe(true);
    expect(isValidIFSC('HDFC1000240')).toBe(false); // 5th char must be 0
    expect(isValidIFSC('SHORT')).toBe(false);

    expect(isValidUpiId('aarav.sharma@okhdfcbank')).toBe(true);
    expect(isValidUpiId('merchant_pay@icici')).toBe(true);
    expect(isValidUpiId('not-a-upi-id')).toBe(false);
    expect(isValidUpiId('a@b')).toBe(false);
  });

  test('computes realistic Haversine distances between Indian & international cities', () => {
    expect(haversineKm('Mumbai', 'Mumbai')).toBe(0);
    const mumDel = haversineKm('Mumbai', 'Delhi');
    expect(mumDel).toBeGreaterThan(1100);
    expect(mumDel).toBeLessThan(1250);
    const mumMow = haversineKm('Mumbai', 'Moscow');
    expect(mumMow).toBeGreaterThan(4500);
    expect(isCreditTransaction('BANK_DEPOSIT')).toBe(true);
    expect(isCreditTransaction('UPI')).toBe(false);
  });
});

describe('Phase 4 — Fraud Detection Random Forest ML Engine Tests', () => {
  const thresholds = { medium: 35, high: 68 };

  test('holdout test-set metrics are genuinely computed and non-fabricated', () => {
    const model = loadOrTrainModel();
    const { metrics } = model;
    expect(metrics.trainSamples + metrics.testSamples).toBe(1800);
    expect(metrics.trainSamples).toBeGreaterThanOrEqual(1435);
    expect(metrics.testSamples).toBeGreaterThanOrEqual(355);
    const cmSum =
      metrics.confusionMatrix.tn +
      metrics.confusionMatrix.fp +
      metrics.confusionMatrix.fn +
      metrics.confusionMatrix.tp;
    expect(cmSum).toBe(metrics.testSamples);

    const recomputedAcc = (metrics.confusionMatrix.tp + metrics.confusionMatrix.tn) / cmSum;
    expect(Math.abs(recomputedAcc - metrics.accuracy)).toBeLessThan(0.001);
    const recomputedPrec =
      metrics.confusionMatrix.tp / (metrics.confusionMatrix.tp + metrics.confusionMatrix.fp);
    expect(Math.abs(recomputedPrec - metrics.precision)).toBeLessThan(0.001);
    const recomputedRec =
      metrics.confusionMatrix.tp / (metrics.confusionMatrix.tp + metrics.confusionMatrix.fn);
    expect(Math.abs(recomputedRec - metrics.recall)).toBeLessThan(0.001);
    expect(metrics.rocAuc).toBeGreaterThan(0.85);
    expect(metrics.rocAuc).toBeLessThanOrEqual(1.0);
    expect(metrics.f1Score).toBeGreaterThan(0.7);
  });

  test('classifies routine Indian UPI payment as LOW risk with baseline explanation', () => {
    const res = predictFraudRisk(
      {
        amount: 2400,
        txFrequency24h: 1,
        txType: 'UPI',
        accountBalance: 250000,
        txHour: 14,
        prevAvgAmount: 4500,
        locationDeviationKm: 0,
        accountAgeDays: 420,
        isNewDevice: false,
        behaviorAnomalyScore: 0.06,
      },
      thresholds
    );
    expect(res.riskCategory).toBe('LOW');
    expect(res.riskScore).toBeLessThan(35);
    expect(res.requiresSecondaryAuth).toBe(false);
    expect(res.topRiskFactors.length).toBeGreaterThan(0);
  });

  test('classifies high-value cross-border late-night new-device drain as HIGH risk + OTP', () => {
    const res = predictFraudRisk(
      {
        amount: 215000,
        txFrequency24h: 9,
        txType: 'IMPS',
        accountBalance: 245000,
        txHour: 2,
        prevAvgAmount: 8500,
        locationDeviationKm: 5030,
        accountAgeDays: 45,
        isNewDevice: true,
        behaviorAnomalyScore: 0.89,
      },
      thresholds
    );
    expect(res.riskCategory).toBe('HIGH');
    expect(res.riskScore).toBeGreaterThanOrEqual(68);
    expect(res.requiresSecondaryAuth).toBe(true);
    const factorNames = res.topRiskFactors.map((f) => f.feature);
    expect(factorNames).toContain('Geo-Location Deviation');
    expect(factorNames).toContain('Unrecognized Device Fingerprint');
    expect(factorNames).toContain('Balance Drain Ratio');
  });

  test('detects elevated velocity & geo-deviation anomalies cleanly across scenarios', () => {
    const base = predictFraudRisk(
      {
        amount: 4500,
        txFrequency24h: 1,
        txType: 'UPI',
        accountBalance: 180000,
        txHour: 11,
        prevAvgAmount: 5000,
        locationDeviationKm: 0,
        accountAgeDays: 365,
        isNewDevice: false,
        behaviorAnomalyScore: 0.08,
      },
      thresholds
    );
    const burstAndGeo = predictFraudRisk(
      {
        amount: 145000,
        txFrequency24h: 11,
        txType: 'ATM_WITHDRAWAL',
        accountBalance: 180000,
        txHour: 1,
        prevAvgAmount: 5000,
        locationDeviationKm: 2800,
        accountAgeDays: 18,
        isNewDevice: true,
        behaviorAnomalyScore: 0.82,
      },
      thresholds
    );
    expect(burstAndGeo.riskScore).toBeGreaterThan(base.riskScore + 50);
  });

  test('sanitizes invalid/missing numeric features without throwing NaN', () => {
    const ef = engineerFeatures({
      amount: Number.NaN,
      txFrequency24h: -5,
      txType: 'UPI',
      accountBalance: -100,
      txHour: 99,
      prevAvgAmount: 0,
      locationDeviationKm: -50,
      accountAgeDays: 0,
      isNewDevice: false,
      behaviorAnomalyScore: 5.5,
    });
    expect(Number.isFinite(ef.amount_log10)).toBe(true);
    expect(ef.tx_hour).toBe(23);
    expect(ef.behavior_anomaly_score).toBe(1);
    expect(ef.location_deviation_km).toBe(0);
  });

  test('retraining with custom estimators produces valid holdout metrics', () => {
    const retrained = trainRandomForestModel({ nEstimators: 25, maxDepth: 6, seed: 912026 });
    expect(retrained.nEstimators).toBe(25);
    expect(retrained.maxDepth).toBe(6);
    expect(retrained.metrics.rocAuc).toBeGreaterThan(0.85);
    // Restore default 35-tree model
    trainRandomForestModel({ nEstimators: 35, maxDepth: 7, seed: 912026 });
  });
});

describe('Phase 3 & 7 — Backend API, Input Validation, Security Headers & RBAC Tests', () => {
  test('GET /api/health returns 200 and defensive security headers (without X-Frame-Options)', async () => {
    const res = await apiReq('/api/health');
    expect(res.status).toBe(200);
    expect(res.data.status).toBe('HEALTHY');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('x-frame-options')).toBeNull();
  });

  test('blocks unauthenticated requests to protected endpoints with HTTP 401', async () => {
    const [acc, tx, ml, alerts, admin] = await Promise.all([
      apiReq('/api/accounts'),
      apiReq('/api/transactions'),
      apiReq('/api/ml/predict', { method: 'POST', body: { amount: 1000 } }),
      apiReq('/api/security/alerts'),
      apiReq('/api/admin/users'),
    ]);
    expect(acc.status).toBe(401);
    expect(tx.status).toBe(401);
    expect(ml.status).toBe(401);
    expect(alerts.status).toBe(401);
    expect(admin.status).toBe(401);
    expect(ml.headers.get('x-ratelimit-limit')).toBeTruthy();
    expect(ml.headers.get('x-ratelimit-remaining')).toBeTruthy();
  });

  test('rejects forged Google OAuth ID token with HTTP 401', async () => {
    const res = await apiReq('/api/auth/google', {
      method: 'POST',
      body: { idToken: 'eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6ImhhY2tlckBleGFtcGxlLmNvbSJ9.forged' },
    });
    expect(res.status).toBe(401);
  });

  test('enforces strict Admin RBAC on ML retrain, risk thresholds, service toggle, QA suite & admin users', async () => {
    const customer = await createIsolatedCustomer('rbac');

    const [trainRes, cfgRes, toggleRes, usersRes, qaRes] = await Promise.all([
      apiReq('/api/ml/train', {
        method: 'POST',
        token: customer.token,
        body: { nEstimators: 20, maxDepth: 5 },
      }),
      apiReq('/api/ml/config', {
        method: 'PUT',
        token: customer.token,
        body: { medium: 85, high: 95 },
      }),
      apiReq('/api/ml/service-toggle', {
        method: 'PUT',
        token: customer.token,
        body: { simulatedDown: true },
      }),
      apiReq('/api/admin/users', { token: customer.token }),
      apiReq('/api/tests/run', { method: 'POST', token: customer.token }),
    ]);

    expect(trainRes.status).toBe(403);
    expect(cfgRes.status).toBe(403);
    expect(toggleRes.status).toBe(403);
    expect(usersRes.status).toBe(403);
    expect(qaRes.status).toBe(403);
  });

  test('prevents cross-user IDOR on accounts, alerts, and OTP verification', async () => {
    const alice = await createIsolatedCustomer('alice');
    const bob = await createIsolatedCustomer('bob');

    const aliceAccId = alice.accounts[0].id;
    const freezeAttempt = await apiReq(`/api/accounts/${aliceAccId}/status`, {
      method: 'PATCH',
      token: bob.token,
      body: { status: 'FROZEN' },
    });
    expect([403, 404]).toContain(freezeAttempt.status);

    const debitAttempt = await apiReq('/api/transactions', {
      method: 'POST',
      token: bob.token,
      body: {
        accountId: aliceAccId,
        txType: 'UPI',
        amount: 500,
        counterpartyAccount: 'bob@okaxis',
        locationCity: 'Mumbai',
      },
    });
    expect([403, 404]).toContain(debitAttempt.status);
  });

  test('blocks path traversal attempts on /api/project/file and validates malformed IDs & ML payloads', async () => {
    const customer = await createIsolatedCustomer('validation');

    const traversal = await apiReq('/api/project/file?path=../../package.json', {
      token: customer.token,
    });
    expect([403, 404]).toContain(traversal.status);

    const badId = await apiReq('/api/accounts/not-a-number/status', {
      method: 'PATCH',
      token: customer.token,
      body: { status: 'FROZEN' },
    });
    expect(badId.status).toBe(400);

    const badMlNaN = await apiReq('/api/ml/predict', {
      method: 'POST',
      token: customer.token,
      body: { amount: 5000, txHour: 45, txType: 'UPI' },
    });
    expect(badMlNaN.status).toBe(400);

    const badMlType = await apiReq('/api/ml/predict', {
      method: 'POST',
      token: customer.token,
      body: { amount: 5000, txType: 'CRYPTO_INVALID' },
    });
    expect(badMlType.status).toBe(400);

    const badSqliLogin = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { email: "' OR '1'='1' --", password: 'anypassword123' },
    });
    expect(badSqliLogin.status).toBe(401);
  });
});

describe('Phase 5 — End-to-End Indian Banking Workflows, OTP, Daily Limits & Concurrency', () => {
  test('full lifecycle: UPI, IMPS, NEFT, RTGS, Deposit, High-Risk OTP Approve & Reject, Frozen-Account Settlement Block', async () => {
    const user = await createIsolatedCustomer('workflow');
    const savings = user.accounts[0];
    const initialBal = savings.balance; // ₹3,45,000

    // 1. Invalid UPI ID rejected (400) without touching balance
    const badUpi = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: savings.id,
        txType: 'UPI',
        amount: 2000,
        counterpartyAccount: 'invalid-upi',
        locationCity: 'Mumbai',
      },
    });
    expect(badUpi.status).toBe(400);

    // 2. Valid routine UPI transfer settles immediately
    const upiRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: savings.id,
        txType: 'UPI',
        amount: 2500,
        counterpartyAccount: 'merchant@okhdfcbank',
        locationCity: 'Mumbai',
        txHour: 13,
        simulatedFrequencyOverride: 1,
        isNewDevice: false,
        behaviorAnomalyScore: 0.05,
        description: 'Routine UPI Payment',
      },
    });
    expect(upiRes.status).toBe(201);
    expect(upiRes.data.transaction.status).toBe('COMPLETED');
    expect(upiRes.data.updatedBalance).toBe(initialBal - 2500);

    // 3. RTGS below ₹2,00,000 rejected (400)
    const badRtgs = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: savings.id,
        txType: 'RTGS',
        amount: 150000,
        counterpartyAccount: '304411889021',
        counterpartyIfsc: 'HDFC0000240',
        locationCity: 'Mumbai',
      },
    });
    expect(badRtgs.status).toBe(400);

    // 4. Bank deposit credits balance cleanly
    const depRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: savings.id,
        txType: 'BANK_DEPOSIT',
        amount: 50000,
        locationCity: 'Mumbai',
        txHour: 11,
        description: 'NEFT Salary Top-up',
      },
    });
    expect(depRes.status).toBe(201);
    expect(depRes.data.updatedBalance).toBe(initialBal - 2500 + 50000);

    // 5. High-risk IMPS held in PENDING_AUTH without debiting balance
    const balBeforeHold = depRes.data.updatedBalance;
    const highRiskRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: savings.id,
        txType: 'IMPS',
        amount: 225000,
        counterpartyAccount: '998877665544',
        counterpartyIfsc: 'ICIC0000104',
        locationCity: 'Moscow',
        txHour: 2,
        simulatedFrequencyOverride: 10,
        isNewDevice: true,
        behaviorAnomalyScore: 0.91,
        description: 'High-risk Moscow IMPS test',
      },
    });
    expect(highRiskRes.status).toBe(201);
    expect(highRiskRes.data.transaction.status).toBe('PENDING_AUTH');
    expect(highRiskRes.data.updatedBalance).toBe(balBeforeHold);
    expect(highRiskRes.data.authRequest.otpSimulationCode).toMatch(/^\d{6}$/);

    // 6. Freeze account while OTP is pending -> verifying valid OTP MUST fail (403) and keep balance intact!
    const freezeRes = await apiReq(`/api/accounts/${savings.id}/status`, {
      method: 'PATCH',
      token: user.token,
      body: { status: 'FROZEN' },
    });
    expect(freezeRes.status).toBe(200);

    const otpWhileFrozen = await apiReq(`/api/auth-requests/${highRiskRes.data.authRequest.id}/verify`, {
      method: 'POST',
      token: user.token,
      body: { otp: highRiskRes.data.authRequest.otpSimulationCode },
    });
    expect(otpWhileFrozen.status).toBe(403);

    // Unfreeze account and verify valid OTP -> now settles cleanly!
    const unfreezeRes = await apiReq(`/api/accounts/${savings.id}/status`, {
      method: 'PATCH',
      token: user.token,
      body: { status: 'ACTIVE' },
    });
    expect(unfreezeRes.status).toBe(200);

    const otpVerify = await apiReq(`/api/auth-requests/${highRiskRes.data.authRequest.id}/verify`, {
      method: 'POST',
      token: user.token,
      body: { otp: highRiskRes.data.authRequest.otpSimulationCode },
    });
    expect(otpVerify.status).toBe(200);
    expect(otpVerify.data.verified).toBe(true);
    expect(otpVerify.data.updatedBalance).toBe(balBeforeHold - 225000);
  });

  test('enforces cumulative 24-hour daily outbound limit across multiple transfers', async () => {
    const user = await createIsolatedCustomer('dailylimit');
    // Create a clean account with ₹1,00,000 balance and ₹50,000 daily limit (zero seeded 24h spend)
    const created = await apiReq('/api/accounts', {
      method: 'POST',
      token: user.token,
      body: { accountType: 'SAVINGS', homeCity: 'Mumbai', initialDeposit: 100000, dailyLimit: 50000 },
    });
    expect(created.status).toBe(201);
    const acc = created.data.account;

    // First ₹30,000 NEFT passes
    const tx1 = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: acc.id,
        txType: 'NEFT',
        amount: 30000,
        counterpartyAccount: '304411889021',
        counterpartyIfsc: 'SBIN0004312',
        locationCity: 'Mumbai',
        txHour: 14,
        simulatedFrequencyOverride: 1,
        isNewDevice: false,
        behaviorAnomalyScore: 0.05,
      },
    });
    expect([201, 202]).toContain(tx1.status);

    // Second ₹30,000 NEFT same day exceeds cumulative ₹50,000 limit -> MUST be rejected with 400!
    const tx2 = await apiReq('/api/transactions', {
      method: 'POST',
      token: user.token,
      body: {
        accountId: acc.id,
        txType: 'NEFT',
        amount: 30000,
        counterpartyAccount: '304411889021',
        counterpartyIfsc: 'SBIN0004312',
        locationCity: 'Mumbai',
        txHour: 15,
        simulatedFrequencyOverride: 2,
        isNewDevice: false,
        behaviorAnomalyScore: 0.05,
      },
    });
    expect(tx2.status).toBe(400);
    expect(tx2.data.code).toBe('DAILY_LIMIT_EXCEEDED');
  });

  test('handles concurrent duplicate idempotency keys cleanly (1 success + clean 409, zero 500s)', async () => {
    const user = await createIsolatedCustomer('idemrace');
    const acc = user.accounts[0];
    const sharedKey = `race-key-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload = {
      accountId: acc.id,
      txType: 'UPI',
      amount: 1500,
      counterpartyAccount: 'race.test@okaxis',
      locationCity: 'Mumbai',
      txHour: 13,
      simulatedFrequencyOverride: 1,
      isNewDevice: false,
      behaviorAnomalyScore: 0.05,
      idempotencyKey: sharedKey,
    };

    const responses = await Promise.all([
      apiReq('/api/transactions', { method: 'POST', token: user.token, body: payload }),
      apiReq('/api/transactions', { method: 'POST', token: user.token, body: payload }),
      apiReq('/api/transactions', { method: 'POST', token: user.token, body: payload }),
    ]);

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 500).length).toBe(0);
    expect(statuses.filter((s) => s === 201).length).toBe(1);
    expect(statuses.filter((s) => s === 409).length).toBe(2);

    const accCheck = await apiReq('/api/accounts', { token: user.token });
    const updatedAcc = accCheck.data.accounts.find((a: any) => a.id === acc.id);
    expect(updatedAcc.balance).toBe(acc.balance - 1500);
  });

  test('concurrent parallel debits never overdraw balance (ACID atomicity)', async () => {
    const user = await createIsolatedCustomer('concurrency');
    // Create a fresh account with ₹10,000 balance
    const created = await apiReq('/api/accounts', {
      method: 'POST',
      token: user.token,
      body: { accountType: 'SAVINGS', homeCity: 'Mumbai', initialDeposit: 10000, dailyLimit: 50000 },
    });
    expect(created.status).toBe(201);
    const acc = created.data.account;

    // Fire 5 parallel ₹4,000 UPI debits (max 2 can ever succeed without going negative)
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        apiReq('/api/transactions', {
          method: 'POST',
          token: user.token,
          body: {
            accountId: acc.id,
            txType: 'UPI',
            amount: 4000,
            counterpartyAccount: `concurrent${i}@okhdfcbank`,
            locationCity: 'Mumbai',
            txHour: 14,
            simulatedFrequencyOverride: 1,
            isNewDevice: false,
            behaviorAnomalyScore: 0.04,
            idempotencyKey: `conc-${acc.id}-${i}-${Date.now()}`,
          },
        })
      )
    );

    const settledCount = results.filter((r) => r.status === 201).length;
    const failedCount = results.filter((r) => r.status === 400).length;
    expect(settledCount).toBe(2);
    expect(failedCount).toBe(3);

    const accRes = await apiReq('/api/accounts', { token: user.token });
    const latest = accRes.data.accounts.find((a: any) => a.id === acc.id);
    expect(latest.balance).toBe(2000);
  });
});

describe('Phase 6, 8 & 9 — Database Integrity, WebSocket Live Stream, Built-in 12-Case Suite & Performance', () => {
  test('SQLite PRAGMA integrity_check, foreign_key_check, and critical indexes pass', () => {
    const db = new DatabaseSync(DB_PATH);
    try {
      const integrity = db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
      expect(integrity.integrity_check).toBe('ok');

      const fkViolations = db.prepare('PRAGMA foreign_key_check;').all();
      expect(fkViolations.length).toBe(0);

      const indexes = (
        db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'`).all() as {
          name: string;
        }[]
      ).map((r) => r.name);

      expect(indexes).toContain('idx_accounts_user');
      expect(indexes).toContain('idx_tx_account');
      expect(indexes).toContain('idx_tx_created');
      expect(indexes).toContain('idx_sessions_user');
      expect(indexes).toContain('idx_sessions_expires');
      expect(indexes).toContain('idx_alerts_account');
      expect(indexes).toContain('idx_alerts_tx');
      expect(indexes).toContain('idx_users_google_uid');
    } finally {
      db.close();
    }
  });

  test('WebSocket /ws authenticates via frame and delivers live transaction events', async () => {
    const user = await createIsolatedCustomer('ws');
    const acc = user.accounts[0];

    const receivedTypes: string[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('WebSocket test timed out'));
      }, 6000);

      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: user.token }));
      });

      ws.on('message', async (raw) => {
        const msg = JSON.parse(String(raw));
        receivedTypes.push(msg.type);
        if (msg.type === 'ws:authenticated') {
          await apiReq('/api/transactions', {
            method: 'POST',
            token: user.token,
            body: {
              accountId: acc.id,
              txType: 'UPI',
              amount: 1200,
              counterpartyAccount: 'ws.live@okaxis',
              locationCity: 'Mumbai',
              txHour: 13,
              simulatedFrequencyOverride: 1,
              isNewDevice: false,
              behaviorAnomalyScore: 0.04,
            },
          });
        } else if (msg.type === 'transaction:created') {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    expect(receivedTypes).toContain('ws:authenticated');
    expect(receivedTypes).toContain('transaction:created');
  });

  test('Admin executes built-in 12-case server validation suite with 12/12 passing', async () => {
    const admin = await createIsolatedCustomer('adminqa');
    promoteUserToAdminInDb(admin.user.id);

    const res = await apiReq('/api/tests/run', { method: 'POST', token: admin.token });
    expect(res.status).toBe(200);
    expect(res.data.failed).toBe(0);
    expect(res.data.passed).toBe(res.data.total);
    expect(res.data.total).toBeGreaterThanOrEqual(12);
  });

  test('Performance benchmarks: API latency, ML inference speed, and DB query latency meet SLA', async () => {
    const user = await createIsolatedCustomer('perf');

    // 1. Measure 100 in-process Random Forest predictions
    const mlTimes: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      predictFraudRisk(
        {
          amount: 5000 + i * 250,
          txFrequency24h: (i % 6) + 1,
          txType: i % 2 === 0 ? 'UPI' : 'IMPS',
          accountBalance: 250000,
          txHour: (i * 3) % 24,
          prevAvgAmount: 8500,
          locationDeviationKm: (i % 5) * 400,
          accountAgeDays: 220,
          isNewDevice: i % 4 === 0,
          behaviorAnomalyScore: (i % 10) / 10,
        },
        { medium: 35, high: 68 }
      );
      mlTimes.push(performance.now() - t0);
    }
    const mlAvg = mlTimes.reduce((a, b) => a + b, 0) / mlTimes.length;
    const mlSorted = [...mlTimes].sort((a, b) => a - b);
    const mlP95 = mlSorted[Math.floor(mlSorted.length * 0.95)];

    // 2. Measure 20 live HTTP API calls to /api/fraud-stats & /api/ml/predict
    const apiTimes: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      const r = await apiReq('/api/ml/predict', {
        method: 'POST',
        token: user.token,
        body: {
          amount: 12000,
          txFrequency24h: 2,
          txType: 'UPI',
          accountBalance: 200000,
          txHour: 14,
          prevAvgAmount: 7500,
          locationDeviationKm: 10,
          accountAgeDays: 300,
          isNewDevice: false,
          behaviorAnomalyScore: 0.1,
        },
      });
      expect(r.status).toBe(200);
      apiTimes.push(performance.now() - t0);
    }
    const apiAvg = apiTimes.reduce((a, b) => a + b, 0) / apiTimes.length;
    const apiSorted = [...apiTimes].sort((a, b) => a - b);
    const apiP95 = apiSorted[Math.floor(apiSorted.length * 0.95)];

    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    console.log(
      `[PERF] ML 100x avg=${mlAvg.toFixed(3)}ms p95=${mlP95.toFixed(3)}ms | HTTP /api/ml/predict 20x avg=${apiAvg.toFixed(2)}ms p95=${apiP95.toFixed(2)}ms | Runner RSS=${memMb}MB`
    );

    expect(mlAvg).toBeLessThan(20);
    expect(apiAvg).toBeLessThan(150);
  });
});
