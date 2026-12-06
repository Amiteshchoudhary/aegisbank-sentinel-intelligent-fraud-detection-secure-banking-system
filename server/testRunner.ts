import crypto from 'node:crypto';
import {
  db,
  getRiskThresholds,
  hashPassword,
  setConfigValue,
  verifyPassword,
} from './database.ts';
import {
  BankingError,
  createBankAccountForUser,
  createDefaultAccountsForUser,
  formatInrLog,
  processBankingTransaction,
  verifySecondaryAuthOtp,
} from './bankingService.ts';
import { predictFraudRisk } from './mlEngine.ts';
import type { AutomatedTestResult } from '../src/types.ts';

async function runCase(
  id: string,
  name: string,
  fn: () => Promise<string>
): Promise<AutomatedTestResult> {
  const start = performance.now();
  try {
    const detail = await fn();
    return {
      id,
      name,
      passed: true,
      durationMs: Number((performance.now() - start).toFixed(1)),
      detail,
    };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      durationMs: Number((performance.now() - start).toFixed(1)),
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runAutomatedValidationSuite(
  mlEndpointBaseUrl: string
): Promise<{ passed: number; failed: number; total: number; results: AutomatedTestResult[] }> {
  const results: AutomatedTestResult[] = [];
  const suffix = crypto.randomBytes(4).toString('hex');
  const testEmail = `qa.india.${suffix}@aegisbank.sim`;
  const testSecret = `TestPass!${suffix}`;
  const prevDownFlag = db
    .prepare("SELECT value FROM System_Config WHERE key = 'ml_service_simulated_down'")
    .get() as { value: string } | undefined;

  let testUserId = 0;
  let testAccountId = 0;
  let pendingAuthIdForSuccess = 0;
  let pendingAuthIdForFailure = 0;
  let validOtpForSuccess = '';
  let balanceAfterNormalUpi = 0;

  try {
    setConfigValue('ml_service_simulated_down', 'false');

    const userRes = db
      .prepare('INSERT INTO Users (full_name, email, phone, home_city, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)')
      .run('Aarav Deshmukh (QA)', testEmail, '+91-98201-99100', 'Mumbai', hashPassword(testSecret), 'CUSTOMER');
    testUserId = Number(userRes.lastInsertRowid);
    const accounts = createDefaultAccountsForUser(testUserId, 'Aarav Deshmukh (QA)', 'Mumbai', false);
    testAccountId = accounts[0].id;
    const initialBalance = accounts[0].balance;

    // T01: Successful login & scrypt verification
    results.push(
      await runCase('T01', 'Customer authentication & salted scrypt verification', async () => {
        const row = db
          .prepare('SELECT id, password_hash FROM Users WHERE email = ?')
          .get(testEmail) as { id: number; password_hash: string } | undefined;
        if (!row || !verifyPassword(testSecret, row.password_hash)) {
          throw new Error('Expected scrypt password verification to succeed.');
        }
        return `Verified salted scrypt hash for ${testEmail}.`;
      })
    );

    // T02: Invalid login rejected
    results.push(
      await runCase('T02', 'Invalid password rejected with constant-time comparison', async () => {
        const row = db
          .prepare('SELECT id, password_hash FROM Users WHERE email = ?')
          .get(testEmail) as { id: number; password_hash: string };
        if (verifyPassword('WrongPass!999', row.password_hash)) {
          throw new Error('Invalid password should have been rejected.');
        }
        return 'Invalid password cleanly rejected.';
      })
    );

    // T03: Indian Bank Account creation with IFSC & UPI handle
    results.push(
      await runCase('T03', 'New Indian Current Account creation with valid IFSC & UPI ID', async () => {
        const created = createBankAccountForUser({
          userId: testUserId,
          fullName: 'Aarav Deshmukh',
          accountType: 'CURRENT',
          homeCity: 'Bengaluru',
          initialDeposit: 350000,
        });
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(created.ifscCode)) {
          throw new Error(`Invalid IFSC generated: ${created.ifscCode}`);
        }
        if (!created.upiId.includes('@aegisbank')) {
          throw new Error(`Invalid UPI handle generated: ${created.upiId}`);
        }
        return `Created ${created.accountType} #${created.accountNumber} (${created.ifscCode}, ${created.upiId}) with ${formatInrLog(created.balance)}.`;
      })
    );

    // T04: Normal low-risk UPI payment
    results.push(
      await runCase('T04', 'Normal low-risk UPI transfer settled & Fraud_Predictions logged', async () => {
        const outcome = await processBankingTransaction({
          userId: testUserId,
          accountId: testAccountId,
          txType: 'UPI',
          amount: 2400,
          counterpartyAccount: 'swiggy.instamart@icici',
          locationCity: 'Mumbai',
          txHour: 13,
          simulatedFrequencyOverride: 1,
          isNewDevice: false,
          behaviorAnomalyScore: 0.05,
          description: 'QA Normal UPI Payment',
          idempotencyKey: `qa-upi-${suffix}`,
          mlEndpointBaseUrl,
        });
        if (outcome.transaction.status !== 'COMPLETED') {
          throw new Error(`Expected COMPLETED, got ${outcome.transaction.status}`);
        }
        const predRow = db
          .prepare('SELECT id FROM Fraud_Predictions WHERE transaction_id = ?')
          .get(outcome.transaction.id);
        if (!predRow) throw new Error('Expected Fraud_Predictions record to persist.');
        const expected = Number((initialBalance - 2400).toFixed(2));
        if (Math.abs(outcome.updatedBalance - expected) > 0.01) {
          throw new Error(`Expected ${expected}, got ${outcome.updatedBalance}`);
        }
        balanceAfterNormalUpi = outcome.updatedBalance;
        return `Settled ${outcome.transaction.referenceId} (${outcome.prediction.riskScore}/100 LOW). Balance ${formatInrLog(initialBalance)} → ${formatInrLog(outcome.updatedBalance)}.`;
      })
    );

    // T05: IFSC & RTGS guardrail validation
    results.push(
      await runCase('T05', 'Indian IFSC format & RTGS minimum ₹2,00,000 validation enforced', async () => {
        try {
          await processBankingTransaction({
            userId: testUserId,
            accountId: testAccountId,
            txType: 'IMPS',
            amount: 15000,
            counterpartyAccount: '304411889021',
            counterpartyIfsc: 'INVALID123',
            locationCity: 'Mumbai',
            mlEndpointBaseUrl,
          });
          throw new Error('Expected invalid IFSC error.');
        } catch (err) {
          if (!(err instanceof BankingError) || err.code !== 'INVALID_IFSC') throw err;
        }
        try {
          await processBankingTransaction({
            userId: testUserId,
            accountId: testAccountId,
            txType: 'RTGS',
            amount: 50000,
            counterpartyAccount: '304411889021',
            counterpartyIfsc: 'HDFC0000240',
            locationCity: 'Mumbai',
            mlEndpointBaseUrl,
          });
          throw new Error('Expected RTGS minimum amount error.');
        } catch (err) {
          if (!(err instanceof BankingError) || err.code !== 'RTGS_MIN_AMOUNT') throw err;
        }
        return 'Rejected malformed IFSC and sub-₹2,00,000 RTGS request cleanly.';
      })
    );

    // T06: High-risk cross-border late-night IMPS held for OTP
    results.push(
      await runCase('T06', 'High-risk anomaly held in PENDING_AUTH without balance deduction', async () => {
        const outcome = await processBankingTransaction({
          userId: testUserId,
          accountId: testAccountId,
          txType: 'IMPS',
          amount: 295000,
          counterpartyAccount: '91802004411289',
          counterpartyIfsc: 'UTIB0000192',
          locationCity: 'Moscow',
          txHour: 2,
          simulatedFrequencyOverride: 10,
          isNewDevice: true,
          behaviorAnomalyScore: 0.88,
          description: 'QA High-Risk Overseas Night IMPS',
          idempotencyKey: `qa-high-${suffix}`,
          mlEndpointBaseUrl,
        });
        if (outcome.transaction.status !== 'PENDING_AUTH' || !outcome.authRequest) {
          throw new Error(`Expected PENDING_AUTH with OTP challenge, got ${outcome.transaction.status}`);
        }
        if (Math.abs(outcome.updatedBalance - balanceAfterNormalUpi) > 0.01) {
          throw new Error('Balance mutated during PENDING_AUTH!');
        }
        pendingAuthIdForSuccess = outcome.authRequest.id;
        validOtpForSuccess = outcome.authRequest.otpSimulationCode;
        return `Held ${outcome.transaction.referenceId} at risk ${outcome.prediction.riskScore}/100 (HIGH). Balance untouched at ${formatInrLog(outcome.updatedBalance)}.`;
      })
    );

    // T07: Secondary OTP approval settles transaction
    results.push(
      await runCase('T07', 'Secondary 6-digit OTP verification settles held transaction', async () => {
        if (!pendingAuthIdForSuccess) throw new Error('Prerequisite OTP request missing.');
        const res = verifySecondaryAuthOtp(pendingAuthIdForSuccess, testUserId, validOtpForSuccess);
        if (!res.verified || res.transaction.status !== 'COMPLETED') {
          throw new Error('Expected OTP verification to complete transaction.');
        }
        const expected = Number((balanceAfterNormalUpi - 295000).toFixed(2));
        if (Math.abs(res.updatedBalance - expected) > 0.01) {
          throw new Error(`Expected ${expected}, got ${res.updatedBalance}`);
        }
        return `OTP verified; balance updated to ${formatInrLog(res.updatedBalance)}.`;
      })
    );

    // T08: Failed OTP blocks transaction & preserves balance
    results.push(
      await runCase('T08', '3 failed OTP attempts block high-risk ATM withdrawal & preserve balance', async () => {
        const balBefore = Number(
          (db.prepare('SELECT balance FROM Bank_Accounts WHERE id = ?').get(testAccountId) as { balance: number })
            .balance
        );
        const highTx = await processBankingTransaction({
          userId: testUserId,
          accountId: testAccountId,
          txType: 'ATM_WITHDRAWAL',
          amount: 145000,
          locationCity: 'Lagos',
          txHour: 3,
          simulatedFrequencyOverride: 11,
          isNewDevice: true,
          behaviorAnomalyScore: 0.91,
          description: 'QA High-Risk Overseas ATM Withdrawal',
          idempotencyKey: `qa-high-fail-${suffix}`,
          mlEndpointBaseUrl,
        });
        if (!highTx.authRequest) throw new Error('Expected OTP challenge for high-risk ATM withdrawal.');
        pendingAuthIdForFailure = highTx.authRequest.id;

        verifySecondaryAuthOtp(pendingAuthIdForFailure, testUserId, '000000');
        verifySecondaryAuthOtp(pendingAuthIdForFailure, testUserId, '111111');
        const lastRes = verifySecondaryAuthOtp(pendingAuthIdForFailure, testUserId, '222222');

        if (!lastRes.blocked || lastRes.transaction.status !== 'BLOCKED') {
          throw new Error(`Expected BLOCKED, got ${lastRes.transaction.status}`);
        }
        if (Math.abs(lastRes.updatedBalance - balBefore) > 0.01) {
          throw new Error('Blocked transaction mutated account balance!');
        }
        return `Blocked after 3 invalid OTP codes; balance strictly preserved at ${formatInrLog(lastRes.updatedBalance)}.`;
      })
    );

    // T09: Random Forest determinism & risk separation
    results.push(
      await runCase('T09', 'Random Forest 12-feature inference is deterministic with strong separation', async () => {
        const thresholds = getRiskThresholds();
        const lowA = predictFraudRisk(
          {
            amount: 2500,
            txFrequency24h: 1,
            txType: 'UPI',
            accountBalance: 450000,
            txHour: 14,
            prevAvgAmount: 8000,
            locationDeviationKm: 5,
            accountAgeDays: 500,
            isNewDevice: false,
            behaviorAnomalyScore: 0.05,
          },
          thresholds
        );
        const lowB = predictFraudRisk(
          {
            amount: 2500,
            txFrequency24h: 1,
            txType: 'UPI',
            accountBalance: 450000,
            txHour: 14,
            prevAvgAmount: 8000,
            locationDeviationKm: 5,
            accountAgeDays: 500,
            isNewDevice: false,
            behaviorAnomalyScore: 0.05,
          },
          thresholds
        );
        const high = predictFraudRisk(
          {
            amount: 340000,
            txFrequency24h: 11,
            txType: 'ATM_WITHDRAWAL',
            accountBalance: 400000,
            txHour: 2,
            prevAvgAmount: 8000,
            locationDeviationKm: 3200,
            accountAgeDays: 14,
            isNewDevice: true,
            behaviorAnomalyScore: 0.9,
          },
          thresholds
        );
        if (lowA.fraudProbability !== lowB.fraudProbability) {
          throw new Error('Model prediction is non-deterministic.');
        }
        if (high.riskScore <= lowA.riskScore + 45) {
          throw new Error(`Insufficient separation: low=${lowA.riskScore}, high=${high.riskScore}`);
        }
        return `Deterministic RF verified: normal=${lowA.riskScore}/100 vs anomaly=${high.riskScore}/100 (${high.treeVotes.fraudTrees}/${high.treeVotes.totalTrees} trees).`;
      })
    );

    // T10: Insufficient balance rejected
    results.push(
      await runCase('T10', 'Overdraft / insufficient INR balance cleanly rejected', async () => {
        const balBefore = Number(
          (db.prepare('SELECT balance FROM Bank_Accounts WHERE id = ?').get(testAccountId) as { balance: number })
            .balance
        );
        try {
          await processBankingTransaction({
            userId: testUserId,
            accountId: testAccountId,
            txType: 'NEFT',
            amount: balBefore + 50000,
            counterpartyAccount: '304411889021',
            counterpartyIfsc: 'SBIN0004312',
            locationCity: 'Mumbai',
            idempotencyKey: `qa-insuff-${suffix}`,
            mlEndpointBaseUrl,
          });
          throw new Error('Expected insufficient balance error.');
        } catch (err) {
          if (!(err instanceof BankingError) || err.code !== 'INSUFFICIENT_BALANCE') throw err;
        }
        return `Overdraft rejected cleanly; balance unchanged at ${formatInrLog(balBefore)}.`;
      })
    );

    // T11: Duplicate idempotency key blocked
    results.push(
      await runCase('T11', 'Duplicate transaction idempotency key blocked (HTTP 409)', async () => {
        try {
          await processBankingTransaction({
            userId: testUserId,
            accountId: testAccountId,
            txType: 'UPI',
            amount: 2400,
            counterpartyAccount: 'swiggy.instamart@icici',
            locationCity: 'Mumbai',
            idempotencyKey: `qa-upi-${suffix}`,
            mlEndpointBaseUrl,
          });
          throw new Error('Expected duplicate rejection.');
        } catch (err) {
          if (!(err instanceof BankingError) || err.code !== 'DUPLICATE_TRANSACTION') throw err;
        }
        return 'Replayed idempotency key rejected without double debit.';
      })
    );

    // T12: ML service outage fail-closed protection
    results.push(
      await runCase('T12', 'ML service outage (503) fails closed & protects customer funds', async () => {
        const balBefore = Number(
          (db.prepare('SELECT balance FROM Bank_Accounts WHERE id = ?').get(testAccountId) as { balance: number })
            .balance
        );
        setConfigValue('ml_service_simulated_down', 'true');
        try {
          await processBankingTransaction({
            userId: testUserId,
            accountId: testAccountId,
            txType: 'UPI',
            amount: 1500,
            counterpartyAccount: 'zomato@okhdfcbank',
            locationCity: 'Mumbai',
            idempotencyKey: `qa-down-${suffix}`,
            mlEndpointBaseUrl,
          });
          throw new Error('Expected 503 ML_SERVICE_UNAVAILABLE.');
        } catch (err) {
          if (!(err instanceof BankingError) || err.code !== 'ML_SERVICE_UNAVAILABLE') throw err;
        } finally {
          setConfigValue('ml_service_simulated_down', prevDownFlag?.value ?? 'false');
        }
        const balAfter = Number(
          (db.prepare('SELECT balance FROM Bank_Accounts WHERE id = ?').get(testAccountId) as { balance: number })
            .balance
        );
        if (balBefore !== balAfter) throw new Error('Balance changed during ML outage!');
        return `Safely halted on HTTP 503; balance preserved at ${formatInrLog(balAfter)}.`;
      })
    );
  } finally {
    setConfigValue('ml_service_simulated_down', prevDownFlag?.value ?? 'false');
    if (testUserId > 0) {
      db.prepare('DELETE FROM Users WHERE id = ?').run(testUserId);
    }
  }

  const passed = results.filter((r) => r.passed).length;
  return {
    passed,
    failed: results.length - passed,
    total: results.length,
    results,
  };
}
