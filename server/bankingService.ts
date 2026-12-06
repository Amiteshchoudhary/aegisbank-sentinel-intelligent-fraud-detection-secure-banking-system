import crypto from 'node:crypto';
import {
  BRANCH_DIRECTORY,
  db,
  generateIfscCode,
  generateIndianAccountNumber,
  generateOtpCode,
  generateReferenceId,
  generateUpiId,
  getBranchName,
  getConfigValue,
  getRiskThresholds,
  hashPassword,
  logSecurityEvent,
  verifyPassword,
  withTransaction,
} from './database.ts';
import { predictFraudRisk, type PredictionResult } from './mlEngine.ts';
import { broadcastToUserAndAdmins } from './realtimeHub.ts';
import type {
  AccountType,
  AuthRequestRecord,
  BankAccount,
  FraudAlertRecord,
  RiskFactorSignal,
  SecurityLogRecord,
  TransactionRecord,
  TransactionType,
} from '../src/types.ts';

export const INTERNAL_ML_SECRET = crypto.randomBytes(32).toString('hex');

export const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Patna: { lat: 25.5941, lng: 85.1376 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Dubai: { lat: 25.2048, lng: 55.2708 },
  Singapore: { lat: 1.3521, lng: 103.8198 },
  London: { lat: 51.5072, lng: -0.1276 },
  Lagos: { lat: 6.5244, lng: 3.3792 },
  Moscow: { lat: 55.7558, lng: 37.6173 },
};

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;

export function formatInrLog(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function haversineKm(cityA: string, cityB: string): number {
  const a = CITY_COORDINATES[cityA];
  const b = CITY_COORDINATES[cityB];
  if (!a || !b) return cityA.toLowerCase() === cityB.toLowerCase() ? 0 : 1200;
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * sinLng * sinLng;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

export function mapAccount(row: Record<string, unknown>): BankAccount {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    accountNumber: String(row.account_number),
    accountType: String(row.account_type) as AccountType,
    ifscCode: String(row.ifsc_code || 'AEGS0MUM001'),
    branchName: String(row.branch_name || 'Mumbai BKC Financial Hub'),
    upiId: String(row.upi_id || ''),
    dailyLimit: Number(row.daily_limit ?? 500000),
    balance: Number(row.balance),
    currency: String(row.currency || 'INR'),
    homeCity: String(row.home_city || 'Mumbai'),
    status: String(row.status) as 'ACTIVE' | 'FROZEN',
    createdAt: String(row.created_at),
  };
}

export function mapTransaction(row: Record<string, unknown>): TransactionRecord {
  let explainability: RiskFactorSignal[] | undefined;
  if (typeof row.explainability_json === 'string' && row.explainability_json.length > 0) {
    try {
      explainability = JSON.parse(row.explainability_json) as RiskFactorSignal[];
    } catch {
      explainability = undefined;
    }
  }

  return {
    id: Number(row.id),
    referenceId: String(row.reference_id || `TXN${row.id}`),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    accountId: Number(row.account_id),
    accountNumber: row.account_number ? String(row.account_number) : undefined,
    ifscCode: row.ifsc_code ? String(row.ifsc_code) : undefined,
    ownerName: row.owner_name ? String(row.owner_name) : undefined,
    counterpartyAccount: row.counterparty_account ? String(row.counterparty_account) : null,
    counterpartyIfsc: row.counterparty_ifsc ? String(row.counterparty_ifsc) : null,
    txType: String(row.tx_type) as TransactionType,
    amount: Number(row.amount),
    balanceBefore: Number(row.balance_before),
    balanceAfter: Number(row.balance_after),
    locationCity: String(row.location_city),
    locationDeviationKm: Number(row.location_deviation_km),
    txHour: Number(row.tx_hour),
    txFrequency24h: Number(row.tx_frequency_24h),
    deviceType: String(row.device_type || 'Registered Android Handset'),
    isNewDevice: Boolean(Number(row.is_new_device || 0)),
    behaviorAnomalyScore: Number(row.behavior_anomaly_score || 0),
    fraudProbability: Number(row.fraud_probability),
    riskScore: Number(row.risk_score),
    riskCategory: String(row.risk_category) as 'LOW' | 'MEDIUM' | 'HIGH',
    status: String(row.status) as 'COMPLETED' | 'PENDING_AUTH' | 'BLOCKED' | 'FAILED',
    description: String(row.description || ''),
    explainability,
    treeVotes:
      row.tree_votes_total !== undefined && row.tree_votes_total !== null
        ? {
            fraudTrees: Number(row.tree_votes_fraud || 0),
            totalTrees: Number(row.tree_votes_total || 35),
          }
        : undefined,
    createdAt: String(row.created_at),
  };
}

export function mapAlert(row: Record<string, unknown>): FraudAlertRecord {
  return {
    id: Number(row.id),
    transactionId: Number(row.transaction_id),
    referenceId: row.reference_id ? String(row.reference_id) : undefined,
    accountId: Number(row.account_id),
    accountNumber: row.account_number ? String(row.account_number) : undefined,
    ownerName: row.owner_name ? String(row.owner_name) : undefined,
    txType: row.tx_type ? (String(row.tx_type) as TransactionType) : undefined,
    amount: row.amount !== undefined ? Number(row.amount) : undefined,
    txStatus: row.tx_status ? (String(row.tx_status) as TransactionRecord['status']) : undefined,
    locationCity: row.location_city ? String(row.location_city) : undefined,
    riskScore: Number(row.risk_score),
    riskCategory: String(row.risk_category) as 'LOW' | 'MEDIUM' | 'HIGH',
    fraudProbability: Number(row.fraud_probability),
    reasonSummary: String(row.reason_summary),
    alertStatus: String(row.alert_status) as FraudAlertRecord['alertStatus'],
    createdAt: String(row.created_at),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
  };
}

export function mapAuthRequest(row: Record<string, unknown>): AuthRequestRecord {
  return {
    id: Number(row.id),
    transactionId: Number(row.transaction_id),
    referenceId: row.reference_id ? String(row.reference_id) : undefined,
    txType: row.tx_type ? (String(row.tx_type) as TransactionType) : undefined,
    userId: Number(row.user_id),
    accountNumber: row.account_number ? String(row.account_number) : undefined,
    counterpartyAccount: row.counterparty_account ? String(row.counterparty_account) : null,
    amount: row.amount !== undefined ? Number(row.amount) : undefined,
    locationCity: row.location_city ? String(row.location_city) : undefined,
    riskScore: row.risk_score !== undefined ? Number(row.risk_score) : undefined,
    fraudProbability: row.fraud_probability !== undefined ? Number(row.fraud_probability) : undefined,
    otpSimulationCode: String(row.otp_simulation_code),
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    status: String(row.status) as AuthRequestRecord['status'],
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
  };
}

export function mapSecurityLog(row: Record<string, unknown>): SecurityLogRecord {
  return {
    id: Number(row.id),
    userId: row.user_id !== null && row.user_id !== undefined ? Number(row.user_id) : null,
    userEmail: row.user_email ? String(row.user_email) : null,
    eventType: String(row.event_type),
    severity: String(row.severity) as SecurityLogRecord['severity'],
    details: String(row.details),
    ipAddress: String(row.ip_address),
    createdAt: String(row.created_at),
  };
}

export function createBankAccountForUser(params: {
  userId: number;
  fullName: string;
  accountType: AccountType;
  homeCity: string;
  initialDeposit?: number;
  dailyLimit?: number;
}): BankAccount {
  const city = BRANCH_DIRECTORY[params.homeCity] ? params.homeCity : 'Mumbai';
  const accountNumber = generateIndianAccountNumber(params.accountType);
  const ifscCode = generateIfscCode(city);
  const branchName = getBranchName(city);
  const upiId = generateUpiId(params.fullName);
  const balance = Number.isFinite(params.initialDeposit) && Number(params.initialDeposit) >= 0
    ? Number(Number(params.initialDeposit).toFixed(2))
    : params.accountType === 'CURRENT'
      ? 250000
      : 100000;
  const dailyLimit = Number.isFinite(params.dailyLimit) && Number(params.dailyLimit) >= 25000
    ? Number(params.dailyLimit)
    : params.accountType === 'CURRENT'
      ? 2000000
      : 500000;

  const res = db
    .prepare(
      `INSERT INTO Bank_Accounts (
        user_id, account_number, account_type, ifsc_code, branch_name, upi_id,
        daily_limit, balance, currency, home_city, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, 'ACTIVE')`
    )
    .run(params.userId, accountNumber, params.accountType, ifscCode, branchName, upiId, dailyLimit, balance, city);

  const row = db
    .prepare('SELECT * FROM Bank_Accounts WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
  return mapAccount(row);
}

export function createDefaultAccountsForUser(
  userId: number,
  fullName: string,
  homeCity = 'Mumbai',
  seedDemoHistory = false
): BankAccount[] {
  const city = BRANCH_DIRECTORY[homeCity] ? homeCity : 'Mumbai';
  const savingsAcc = createBankAccountForUser({
    userId,
    fullName,
    accountType: 'SAVINGS',
    homeCity: city,
    initialDeposit: 485000,
    dailyLimit: 500000,
  });

  const salaryAcc = createBankAccountForUser({
    userId,
    fullName,
    accountType: 'SALARY',
    homeCity: city,
    initialDeposit: 245000,
    dailyLimit: 1000000,
  });

  db.prepare('UPDATE Users SET home_city = ?, default_upi_id = ? WHERE id = ?').run(
    city,
    savingsAcc.upiId,
    userId
  );

  if (seedDemoHistory) {
    const thresholds = getRiskThresholds();
    const otherDomesticCity = city === 'Mumbai' ? 'Bengaluru' : 'Mumbai';
    const thirdDomesticCity = city === 'Delhi' ? 'Hyderabad' : 'Delhi';

    const seedEvents: {
      type: TransactionType;
      amount: number;
      city: string;
      hour: number;
      freq: number;
      isNewDevice: boolean;
      behaviorAnomaly: number;
      deviceType: string;
      desc: string;
      counterparty: string | null;
      counterpartyIfsc: string | null;
      hoursAgo: number;
    }[] = [
      {
        type: 'BANK_DEPOSIT',
        amount: 145000,
        city,
        hour: 10,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.04,
        deviceType: 'NEFT Inward Clearing',
        desc: 'NEFT Salary Credit - TechCorp India Pvt Ltd',
        counterparty: 'TECHCORP-PAYROLL-908',
        counterpartyIfsc: 'HDFC0000060',
        hoursAgo: 672,
      },
      {
        type: 'UPI',
        amount: 2450,
        city,
        hour: 13,
        freq: 2,
        isNewDevice: false,
        behaviorAnomaly: 0.05,
        deviceType: 'Registered Android Handset',
        desc: 'UPI Payment - Swiggy Instamart Groceries',
        counterparty: 'swiggy.instamart@icici',
        counterpartyIfsc: null,
        hoursAgo: 620,
      },
      {
        type: 'IMPS',
        amount: 32000,
        city,
        hour: 11,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.07,
        deviceType: 'Registered Android Handset',
        desc: 'IMPS Monthly Apartment Rent Transfer',
        counterparty: '304411889021',
        counterpartyIfsc: 'SBIN0004312',
        hoursAgo: 552,
      },
      {
        type: 'ATM_WITHDRAWAL',
        amount: 10000,
        city,
        hour: 17,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.06,
        deviceType: 'RuPay Select Debit Card',
        desc: `ATM Cash Withdrawal - ${city} Main Branch`,
        counterparty: null,
        counterpartyIfsc: null,
        hoursAgo: 480,
      },
      {
        type: 'CARD_PAYMENT',
        amount: 18499,
        city: otherDomesticCity,
        hour: 21,
        freq: 3,
        isNewDevice: false,
        behaviorAnomaly: 0.28,
        deviceType: 'Visa Signature POS',
        desc: `Debit Card Spend - Reliance Digital ${otherDomesticCity}`,
        counterparty: 'RELIANCE-DIGI-POS',
        counterpartyIfsc: null,
        hoursAgo: 412,
      },
      {
        type: 'UPI',
        amount: 6850,
        city,
        hour: 19,
        freq: 2,
        isNewDevice: false,
        behaviorAnomaly: 0.05,
        deviceType: 'Registered Android Handset',
        desc: 'UPI Bill Pay - Tata Power Electricity & Fiber',
        counterparty: 'tatapower.bbps@axisbank',
        counterpartyIfsc: null,
        hoursAgo: 356,
      },
      {
        type: 'NEFT',
        amount: 45000,
        city,
        hour: 14,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.08,
        deviceType: 'AegisBank Web Portal',
        desc: 'NEFT Mutual Fund SIP - HDFC Mid-Cap Opportunities',
        counterparty: 'MF-CLEARING-ICCL09',
        counterpartyIfsc: 'ICIC0000104',
        hoursAgo: 288,
      },
      {
        type: 'IMPS',
        amount: 88000,
        city: thirdDomesticCity,
        hour: 23,
        freq: 5,
        isNewDevice: true,
        behaviorAnomaly: 0.52,
        deviceType: 'Unrecognized Chrome Linux Session',
        desc: `Late-Night Outstation IMPS Transfer (${thirdDomesticCity})`,
        counterparty: '91802004411289',
        counterpartyIfsc: 'UTIB0000192',
        hoursAgo: 216,
      },
      {
        type: 'BANK_DEPOSIT',
        amount: 145000,
        city,
        hour: 10,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.04,
        deviceType: 'NEFT Inward Clearing',
        desc: 'NEFT Salary Credit - TechCorp India Pvt Ltd',
        counterparty: 'TECHCORP-PAYROLL-909',
        counterpartyIfsc: 'HDFC0000060',
        hoursAgo: 144,
      },
      {
        type: 'UPI',
        amount: 4200,
        city,
        hour: 15,
        freq: 2,
        isNewDevice: false,
        behaviorAnomaly: 0.05,
        deviceType: 'Registered Android Handset',
        desc: 'UPI Merchant - IndiGo Airlines Seat Upgrade',
        counterparty: 'indigo.air@hdfcbank',
        counterpartyIfsc: null,
        hoursAgo: 96,
      },
      {
        type: 'RTGS',
        amount: 225000,
        city,
        hour: 12,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.14,
        deviceType: 'AegisBank Web Portal',
        desc: 'RTGS Residential Interiors Milestone Payment',
        counterparty: '00240500991822',
        counterpartyIfsc: 'ICIC0000024',
        hoursAgo: 48,
      },
      {
        type: 'UPI',
        amount: 1890,
        city,
        hour: 18,
        freq: 1,
        isNewDevice: false,
        behaviorAnomaly: 0.04,
        deviceType: 'Registered Android Handset',
        desc: 'UPI Transfer - Zomato Dining & Apollo Pharmacy',
        counterparty: 'zomato.pay@okhdfcbank',
        counterpartyIfsc: null,
        hoursAgo: 18,
      },
      {
        type: 'CARD_PAYMENT',
        amount: 64500,
        city: 'Patna',
        hour: 22,
        freq: 4,
        isNewDevice: true,
        behaviorAnomaly: 0.44,
        deviceType: 'New iOS Browser Session',
        desc: 'Outstation Electronics Purchase - Croma Retail',
        counterparty: 'CROMA-ONLINE-8812',
        counterpartyIfsc: null,
        hoursAgo: 6,
      },
    ];

    let runningBal = 540000;
    for (const ev of seedEvents) {
      const dist = haversineKm(city, ev.city);
      const pred = predictFraudRisk(
        {
          amount: ev.amount,
          txFrequency24h: ev.freq,
          txType: ev.type,
          accountBalance: runningBal,
          txHour: ev.hour,
          prevAvgAmount: 18500,
          locationDeviationKm: dist,
          accountAgeDays: 520,
          isNewDevice: ev.isNewDevice,
          behaviorAnomalyScore: ev.behaviorAnomaly,
        },
        thresholds
      );
      const before = runningBal;
      const after = ev.type === 'BANK_DEPOSIT' ? before + ev.amount : before - ev.amount;
      runningBal = after;

      const refId = generateReferenceId(ev.type);
      const txRes = db
        .prepare(
          `INSERT INTO Transactions (
            reference_id, account_id, counterparty_account, counterparty_ifsc, tx_type, amount,
            balance_before, balance_after, location_city, location_deviation_km, tx_hour, tx_frequency_24h,
            device_type, is_new_device, behavior_anomaly_score, fraud_probability, risk_score,
            risk_category, status, description, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`
        )
        .run(
          refId,
          savingsAcc.id,
          ev.counterparty,
          ev.counterpartyIfsc,
          ev.type,
          ev.amount,
          before,
          after,
          ev.city,
          dist,
          ev.hour,
          ev.freq,
          ev.deviceType,
          ev.isNewDevice ? 1 : 0,
          ev.behaviorAnomaly,
          pred.fraudProbability,
          pred.riskScore,
          pred.riskCategory,
          'COMPLETED',
          ev.desc,
          `-${ev.hoursAgo} hours`
        );

      const txId = Number(txRes.lastInsertRowid);
      db.prepare(
        `INSERT INTO Fraud_Predictions (
          transaction_id, model_version, fraud_probability, risk_score, risk_category,
          tree_votes_fraud, tree_votes_total, latency_ms, explainability_json, features_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`
      ).run(
        txId,
        pred.modelVersion,
        pred.fraudProbability,
        pred.riskScore,
        pred.riskCategory,
        pred.treeVotes.fraudTrees,
        pred.treeVotes.totalTrees,
        pred.latencyMs,
        JSON.stringify(pred.topRiskFactors),
        JSON.stringify(pred.engineeredFeatures),
        `-${ev.hoursAgo} hours`
      );

      if (pred.riskCategory !== 'LOW') {
        db.prepare(
          `INSERT INTO Fraud_Alerts (transaction_id, account_id, risk_score, risk_category, fraud_probability, reason_summary, alert_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'OPEN', datetime('now', ?))`
        ).run(
          txId,
          savingsAcc.id,
          pred.riskScore,
          pred.riskCategory,
          pred.fraudProbability,
          pred.topRiskFactors.map((f) => `${f.feature}: ${f.value}`).join(' | '),
          `-${ev.hoursAgo} hours`
        );
      }
    }

    db.prepare('UPDATE Bank_Accounts SET balance = ? WHERE id = ?').run(runningBal, savingsAcc.id);
  }

  const rows = db
    .prepare('SELECT * FROM Bank_Accounts WHERE user_id = ? ORDER BY id ASC')
    .all(userId) as Record<string, unknown>[];
  return rows.map(mapAccount);
}

export interface ProcessTransactionParams {
  userId: number;
  accountId: number;
  txType: TransactionType;
  amount: number;
  counterpartyAccount?: string;
  counterpartyIfsc?: string;
  locationCity?: string;
  txHour?: number;
  simulatedFrequencyOverride?: number;
  deviceType?: string;
  isNewDevice?: boolean;
  behaviorAnomalyScore?: number;
  description?: string;
  idempotencyKey?: string;
  ipAddress?: string;
  mlEndpointBaseUrl: string;
}

export class BankingError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function processBankingTransaction(params: ProcessTransactionParams): Promise<{
  transaction: TransactionRecord;
  prediction: PredictionResult;
  authRequest?: AuthRequestRecord;
  updatedBalance: number;
}> {
  const {
    userId,
    accountId,
    txType,
    amount,
    counterpartyAccount,
    counterpartyIfsc,
    deviceType = 'Registered Android Handset',
    isNewDevice = false,
    behaviorAnomalyScore = 0.08,
    description = '',
    idempotencyKey,
    ipAddress = '127.0.0.1',
    mlEndpointBaseUrl,
  } = params;

  if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) {
    throw new BankingError('Transaction amount must be between ₹1.00 and ₹5,00,00,000.00.', 400, 'INVALID_AMOUNT');
  }

  // Indian banking rail validation rules
  if (txType === 'RTGS' && amount < 200_000) {
    throw new BankingError('RTGS transfers require a minimum amount of ₹2,00,000.00.', 400, 'RTGS_MIN_AMOUNT');
  }
  if (txType === 'UPI' && amount > 100_000) {
    throw new BankingError('Standard UPI transfers are capped at ₹1,00,000.00 per transaction. Use IMPS or NEFT for higher amounts.', 400, 'UPI_MAX_LIMIT');
  }

  // Duplicate idempotency check
  if (idempotencyKey) {
    const existing = db
      .prepare('SELECT id FROM Transactions WHERE idempotency_key = ?')
      .get(idempotencyKey) as { id: number } | undefined;
    if (existing) {
      logSecurityEvent(
        userId,
        'DUPLICATE_TRANSACTION_BLOCKED',
        'WARNING',
        `Duplicate transaction request blocked for idempotency key ${idempotencyKey}`,
        ipAddress
      );
      throw new BankingError(
        'Duplicate transaction request detected. Original request was already processed.',
        409,
        'DUPLICATE_TRANSACTION'
      );
    }
  }

  const accountRow = db
    .prepare('SELECT * FROM Bank_Accounts WHERE id = ? AND user_id = ?')
    .get(accountId, userId) as Record<string, unknown> | undefined;

  if (!accountRow) {
    throw new BankingError('Bank account not found or access denied.', 404, 'ACCOUNT_NOT_FOUND');
  }

  const account = mapAccount(accountRow);
  if (account.status !== 'ACTIVE') {
    throw new BankingError('Account is currently frozen and cannot process transactions.', 403, 'ACCOUNT_FROZEN');
  }

  const isOutbound = txType !== 'BANK_DEPOSIT';

  const getSpent24h = (accId: number): number => {
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as spent
         FROM Transactions
         WHERE account_id = ?
           AND tx_type != 'BANK_DEPOSIT'
           AND status IN ('COMPLETED', 'PENDING_AUTH')
           AND created_at >= datetime('now', '-24 hours')`
      )
      .get(accId) as { spent: number };
    return Number(row?.spent || 0);
  };

  if (isOutbound && account.balance < amount) {
    logSecurityEvent(
      userId,
      'INSUFFICIENT_BALANCE',
      'INFO',
      `Declined ${txType} of ${formatInrLog(amount)} on ${account.accountNumber}; available ${formatInrLog(account.balance)}`,
      ipAddress
    );
    throw new BankingError(
      `Insufficient available balance (${formatInrLog(account.balance)}) for ${formatInrLog(amount)} ${txType.replace('_', ' ')}.`,
      400,
      'INSUFFICIENT_BALANCE'
    );
  }

  if (isOutbound) {
    const spent24h = getSpent24h(account.id);
    if (spent24h + amount > account.dailyLimit) {
      const remaining = Math.max(0, Number((account.dailyLimit - spent24h).toFixed(2)));
      throw new BankingError(
        `Amount ${formatInrLog(amount)} exceeds your remaining 24-hour daily limit (${formatInrLog(remaining)} left of ${formatInrLog(account.dailyLimit)}).`,
        400,
        'DAILY_LIMIT_EXCEEDED'
      );
    }
  }

  let destAccount: BankAccount | null = null;
  const cleanedCounterparty = counterpartyAccount?.trim() || '';
  const cleanedIfsc = counterpartyIfsc?.trim().toUpperCase() || '';

  if (txType === 'UPI') {
    if (!UPI_ID_REGEX.test(cleanedCounterparty)) {
      throw new BankingError('Please enter a valid UPI ID (e.g. priya.sharma@okhdfcbank).', 400, 'INVALID_UPI_ID');
    }
    if (cleanedCounterparty.toLowerCase() === account.upiId.toLowerCase()) {
      throw new BankingError('Cannot transfer to your own UPI handle.', 400, 'SAME_ACCOUNT');
    }
    const internalUpi = db
      .prepare('SELECT * FROM Bank_Accounts WHERE lower(upi_id) = lower(?)')
      .get(cleanedCounterparty) as Record<string, unknown> | undefined;
    if (internalUpi) destAccount = mapAccount(internalUpi);
  } else if (txType === 'IMPS' || txType === 'NEFT' || txType === 'RTGS') {
    if (cleanedCounterparty.length < 6) {
      throw new BankingError('Please enter a valid beneficiary bank account number.', 400, 'INVALID_COUNTERPARTY');
    }
    if (cleanedCounterparty === account.accountNumber) {
      throw new BankingError('Source and beneficiary account numbers cannot be identical.', 400, 'SAME_ACCOUNT');
    }
    if (!IFSC_REGEX.test(cleanedIfsc)) {
      throw new BankingError(
        'Invalid Indian IFSC code format. Must be 11 characters (e.g. HDFC0000240 or SBIN0004312).',
        400,
        'INVALID_IFSC'
      );
    }
    const internalDest = db
      .prepare('SELECT * FROM Bank_Accounts WHERE account_number = ?')
      .get(cleanedCounterparty) as Record<string, unknown> | undefined;
    if (internalDest) destAccount = mapAccount(internalDest);
  }

  // Gather historical baseline features (exclude HIGH-risk events from normal baseline)
  const histStats = db
    .prepare(
      `SELECT
        COUNT(*) as freq24h,
        COALESCE(AVG(CASE WHEN risk_category = 'LOW' AND status = 'COMPLETED' THEN amount END), 16000) as avg_amount
       FROM Transactions
       WHERE account_id = ? AND created_at >= datetime('now', '-24 hours')`
    )
    .get(account.id) as { freq24h: number; avg_amount: number };

  const userRow = db
    .prepare('SELECT created_at FROM Users WHERE id = ?')
    .get(userId) as { created_at: string };
  const createdMs = new Date(userRow.created_at + 'Z').getTime();
  const accountAgeDays = Number.isFinite(createdMs)
    ? Math.max(1, Math.round((Date.now() - createdMs) / 86_400_000))
    : 365;

  const locationCity = params.locationCity?.trim() || account.homeCity;
  const locationDeviationKm = haversineKm(account.homeCity, locationCity);
  const txHour =
    params.txHour !== undefined && Number.isFinite(params.txHour)
      ? Math.min(23, Math.max(0, Math.round(params.txHour)))
      : (new Date().getUTCHours() + 5 + (new Date().getUTCMinutes() >= 30 ? 1 : 0)) % 24;
  const txFrequency24h =
    params.simulatedFrequencyOverride !== undefined && Number.isFinite(params.simulatedFrequencyOverride)
      ? Math.max(1, Math.round(params.simulatedFrequencyOverride))
      : Number(histStats.freq24h) + 1;

  const mlPayload = {
    amount,
    txFrequency24h,
    txType,
    accountBalance: account.balance,
    txHour,
    prevAvgAmount: Number(histStats.avg_amount) || 16000,
    locationDeviationKm,
    accountAgeDays,
    isNewDevice,
    behaviorAnomalyScore,
  };

  let prediction: PredictionResult;
  try {
    const response = await fetch(`${mlEndpointBaseUrl}/api/ml/predict`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-ML-Auth': INTERNAL_ML_SECRET,
      },
      body: JSON.stringify(mlPayload),
      signal: AbortSignal.timeout(4000),
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({ error: 'ML service returned an error' }));
      throw new BankingError(
        errBody.error || 'Fraud detection ML microservice is temporarily unavailable. Transaction safely halted without debiting funds.',
        503,
        'ML_SERVICE_UNAVAILABLE'
      );
    }
    prediction = (await response.json()) as PredictionResult;
  } catch (err) {
    if (err instanceof BankingError) {
      db.prepare(
        `INSERT INTO Transactions (
          reference_id, idempotency_key, account_id, counterparty_account, counterparty_ifsc,
          tx_type, amount, balance_before, balance_after, location_city, location_deviation_km,
          tx_hour, tx_frequency_24h, device_type, is_new_device, behavior_anomaly_score,
          fraud_probability, risk_score, risk_category, status, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'HIGH', 'FAILED', ?)`
      ).run(
        generateReferenceId(txType),
        idempotencyKey || null,
        account.id,
        cleanedCounterparty || null,
        cleanedIfsc || null,
        txType,
        amount,
        account.balance,
        account.balance,
        locationCity,
        locationDeviationKm,
        txHour,
        txFrequency24h,
        deviceType,
        isNewDevice ? 1 : 0,
        behaviorAnomalyScore,
        `Halted: ML Fraud Service Unavailable (${description || txType})`
      );
      logSecurityEvent(
        userId,
        'ML_SERVICE_UNAVAILABLE',
        'CRITICAL',
        `ML fraud scoring endpoint unavailable during ${txType} of ${formatInrLog(amount)}. Balance preserved.`,
        ipAddress
      );
      throw err;
    }
    logSecurityEvent(
      userId,
      'ML_SERVICE_CONNECTION_ERROR',
      'CRITICAL',
      `Failed to contact ML microservice during ${txType} of ${formatInrLog(amount)}. Balance preserved.`,
      ipAddress
    );
    throw new BankingError(
      'Unable to reach the fraud detection ML microservice. Transaction was safely cancelled and no funds were deducted.',
      503,
      'ML_SERVICE_UNAVAILABLE'
    );
  }

  const outcome = withTransaction(() => {
    if (idempotencyKey) {
      const dupInsideTx = db
        .prepare('SELECT id FROM Transactions WHERE idempotency_key = ?')
        .get(idempotencyKey) as { id: number } | undefined;
      if (dupInsideTx) {
        logSecurityEvent(
          userId,
          'DUPLICATE_TRANSACTION_BLOCKED',
          'WARNING',
          `Concurrent duplicate transaction request blocked for idempotency key ${idempotencyKey}`,
          ipAddress
        );
        throw new BankingError(
          'Duplicate transaction request detected. Original request was already processed.',
          409,
          'DUPLICATE_TRANSACTION'
        );
      }
    }

    const freshAccountRow = db
      .prepare('SELECT * FROM Bank_Accounts WHERE id = ?')
      .get(account.id) as Record<string, unknown>;
    if (String(freshAccountRow.status) !== 'ACTIVE') {
      throw new BankingError('Account is currently frozen and cannot process transactions.', 403, 'ACCOUNT_FROZEN');
    }
    const currentBalance = Number(freshAccountRow.balance);
    const freshDailyLimit = Number(freshAccountRow.daily_limit);

    if (isOutbound && currentBalance < amount) {
      throw new BankingError('Insufficient available balance.', 400, 'INSUFFICIENT_BALANCE');
    }

    if (isOutbound) {
      const spent24h = getSpent24h(account.id);
      if (spent24h + amount > freshDailyLimit) {
        const remaining = Math.max(0, Number((freshDailyLimit - spent24h).toFixed(2)));
        throw new BankingError(
          `Amount ${formatInrLog(amount)} exceeds your remaining 24-hour daily limit (${formatInrLog(remaining)} left of ${formatInrLog(freshDailyLimit)}).`,
          400,
          'DAILY_LIMIT_EXCEEDED'
        );
      }
    }

    const holdForSecondaryAuth = prediction.requiresSecondaryAuth;
    const status: TransactionRecord['status'] = holdForSecondaryAuth ? 'PENDING_AUTH' : 'COMPLETED';

    let newBalance = currentBalance;
    if (!holdForSecondaryAuth) {
      if (txType === 'BANK_DEPOSIT') {
        newBalance = Number((currentBalance + amount).toFixed(2));
      } else {
        newBalance = Number((currentBalance - amount).toFixed(2));
      }
      db.prepare('UPDATE Bank_Accounts SET balance = ? WHERE id = ?').run(newBalance, account.id);

      if (destAccount && isOutbound) {
        const destFresh = db
          .prepare('SELECT balance, status FROM Bank_Accounts WHERE id = ?')
          .get(destAccount.id) as { balance: number; status: string } | undefined;
        if (destFresh && destFresh.status === 'ACTIVE') {
          const destNewBal = Number((destFresh.balance + amount).toFixed(2));
          db.prepare('UPDATE Bank_Accounts SET balance = ? WHERE id = ?').run(destNewBal, destAccount.id);
        }
      }
    }

    const referenceId = generateReferenceId(txType);
    const txRes = db
      .prepare(
        `INSERT INTO Transactions (
          reference_id, idempotency_key, account_id, counterparty_account, counterparty_ifsc,
          tx_type, amount, balance_before, balance_after, location_city, location_deviation_km,
          tx_hour, tx_frequency_24h, device_type, is_new_device, behavior_anomaly_score,
          fraud_probability, risk_score, risk_category, status, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        referenceId,
        idempotencyKey || null,
        account.id,
        cleanedCounterparty || null,
        cleanedIfsc || null,
        txType,
        amount,
        currentBalance,
        newBalance,
        locationCity,
        locationDeviationKm,
        txHour,
        txFrequency24h,
        deviceType,
        isNewDevice ? 1 : 0,
        behaviorAnomalyScore,
        prediction.fraudProbability,
        prediction.riskScore,
        prediction.riskCategory,
        status,
        description.trim() || `${txType.replace('_', ' ')} via AegisBank Sentinel`
      );

    const txId = Number(txRes.lastInsertRowid);

    db.prepare(
      `INSERT INTO Fraud_Predictions (
        transaction_id, model_version, fraud_probability, risk_score, risk_category,
        tree_votes_fraud, tree_votes_total, latency_ms, explainability_json, features_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      txId,
      prediction.modelVersion,
      prediction.fraudProbability,
      prediction.riskScore,
      prediction.riskCategory,
      prediction.treeVotes.fraudTrees,
      prediction.treeVotes.totalTrees,
      prediction.latencyMs,
      JSON.stringify(prediction.topRiskFactors),
      JSON.stringify(prediction.engineeredFeatures || {})
    );

    if (prediction.riskCategory === 'MEDIUM' || prediction.riskCategory === 'HIGH') {
      const reasonSummary = prediction.topRiskFactors.map((f) => `${f.feature}: ${f.value}`).join(' | ');
      db.prepare(
        `INSERT INTO Fraud_Alerts (transaction_id, account_id, risk_score, risk_category, fraud_probability, reason_summary, alert_status)
         VALUES (?, ?, ?, ?, ?, ?, 'OPEN')`
      ).run(
        txId,
        account.id,
        prediction.riskScore,
        prediction.riskCategory,
        prediction.fraudProbability,
        reasonSummary
      );
    }

    let authRequest: AuthRequestRecord | undefined;
    if (holdForSecondaryAuth) {
      const otpCode = generateOtpCode();
      const otpHash = hashPassword(otpCode);
      const authRes = db
        .prepare(
          `INSERT INTO Authentication_Requests (
            transaction_id, user_id, otp_hash, otp_simulation_code, attempts, max_attempts, status, expires_at
          ) VALUES (?, ?, ?, ?, 0, 3, 'PENDING', datetime('now', '+5 minutes'))`
        )
        .run(txId, userId, otpHash, otpCode);

      const authRow = db
        .prepare(
          `SELECT ar.*, a.account_number, t.reference_id, t.tx_type, t.counterparty_account,
                  t.amount, t.location_city, t.risk_score, t.fraud_probability
           FROM Authentication_Requests ar
           JOIN Transactions t ON t.id = ar.transaction_id
           JOIN Bank_Accounts a ON a.id = t.account_id
           WHERE ar.id = ?`
        )
        .get(Number(authRes.lastInsertRowid)) as Record<string, unknown>;
      authRequest = mapAuthRequest(authRow);

      logSecurityEvent(
        userId,
        'HIGH_RISK_TX_HELD_OTP',
        'CRITICAL',
        `${txType} ${referenceId} (${formatInrLog(amount)}, risk ${prediction.riskScore}/100) held pending secondary OTP verification. Funds not deducted.`,
        ipAddress
      );
    } else {
      logSecurityEvent(
        userId,
        `TRANSACTION_${txType}_${prediction.riskCategory}`,
        prediction.riskCategory === 'LOW' ? 'INFO' : 'WARNING',
        `${txType} ${referenceId} (${formatInrLog(amount)}) settled with ${prediction.riskCategory} risk (${prediction.riskScore}/100).`,
        ipAddress
      );
    }

    const txRow = db
      .prepare(
        `SELECT t.*, a.account_number, a.ifsc_code, u.full_name as owner_name,
                fp.explainability_json, fp.tree_votes_fraud, fp.tree_votes_total
         FROM Transactions t
         JOIN Bank_Accounts a ON a.id = t.account_id
         JOIN Users u ON u.id = a.user_id
         LEFT JOIN Fraud_Predictions fp ON fp.transaction_id = t.id
         WHERE t.id = ?`
      )
      .get(txId) as Record<string, unknown>;

    return {
      transaction: mapTransaction(txRow),
      prediction,
      authRequest,
      updatedBalance: newBalance,
    };
  });

  broadcastToUserAndAdmins(userId, {
    type: 'transaction:created',
    timestamp: new Date().toISOString(),
    payload: {
      transactionId: outcome.transaction.id,
      referenceId: outcome.transaction.referenceId,
      txType: outcome.transaction.txType,
      amount: outcome.transaction.amount,
      riskCategory: outcome.transaction.riskCategory,
      status: outcome.transaction.status,
    },
  });

  return outcome;
}

export function verifySecondaryAuthOtp(
  authRequestId: number,
  userId: number,
  otpInput: string,
  ipAddress = '127.0.0.1'
): {
  verified: boolean;
  blocked: boolean;
  remainingAttempts: number;
  message: string;
  authRequest: AuthRequestRecord;
  transaction: TransactionRecord;
  updatedBalance: number;
} {
  const result = withTransaction(() => {
    const reqRow = db
      .prepare('SELECT * FROM Authentication_Requests WHERE id = ? AND user_id = ?')
      .get(authRequestId, userId) as Record<string, unknown> | undefined;

    if (!reqRow) {
      throw new BankingError('Authentication request not found.', 404, 'AUTH_REQ_NOT_FOUND');
    }

    if (String(reqRow.status) !== 'PENDING') {
      throw new BankingError(
        `Authentication request is already ${String(reqRow.status).toLowerCase()}.`,
        400,
        'AUTH_REQ_CLOSED'
      );
    }

    const txId = Number(reqRow.transaction_id);
    const txRow = db.prepare('SELECT * FROM Transactions WHERE id = ?').get(txId) as Record<string, unknown>;
    const accRow = db
      .prepare('SELECT * FROM Bank_Accounts WHERE id = ?')
      .get(Number(txRow.account_id)) as Record<string, unknown>;

    const expiresMs = new Date(String(reqRow.expires_at) + 'Z').getTime();
    if (Number.isFinite(expiresMs) && Date.now() > expiresMs) {
      db.prepare("UPDATE Authentication_Requests SET status = 'EXPIRED' WHERE id = ?").run(authRequestId);
      db.prepare("UPDATE Transactions SET status = 'BLOCKED' WHERE id = ?").run(txId);
      logSecurityEvent(
        userId,
        'OTP_EXPIRED_TX_BLOCKED',
        'WARNING',
        `Secondary OTP expired for transaction ${String(txRow.reference_id)}. Transaction blocked without debiting balance.`,
        ipAddress
      );
      throw new BankingError('OTP verification window expired. Transaction remains blocked.', 400, 'OTP_EXPIRED');
    }

    const isMatch = verifyPassword(otpInput.trim(), String(reqRow.otp_hash));
    const currentBalance = Number(accRow.balance);
    const txAmount = Number(txRow.amount);

    if (isMatch) {
      if (String(accRow.status) !== 'ACTIVE') {
        logSecurityEvent(
          userId,
          'FROZEN_ACCOUNT_OTP_BLOCKED',
          'WARNING',
          `Blocked OTP settlement for ${String(txRow.reference_id)} because source account ${String(accRow.account_number)} is frozen.`,
          ipAddress
        );
        throw new BankingError(
          'Source account is currently frozen and cannot settle pending transactions.',
          403,
          'ACCOUNT_FROZEN'
        );
      }

      if (currentBalance < txAmount) {
        db.prepare("UPDATE Authentication_Requests SET status = 'FAILED' WHERE id = ?").run(authRequestId);
        db.prepare("UPDATE Transactions SET status = 'FAILED' WHERE id = ?").run(txId);
        throw new BankingError(
          'Insufficient balance at settlement time. Transaction could not be completed.',
          400,
          'INSUFFICIENT_BALANCE'
        );
      }

      const newBalance = Number((currentBalance - txAmount).toFixed(2));
      db.prepare('UPDATE Bank_Accounts SET balance = ? WHERE id = ?').run(newBalance, Number(accRow.id));

      // Credit internal destination account if matched by account number or UPI ID and active
      const counterparty = txRow.counterparty_account ? String(txRow.counterparty_account) : null;
      if (counterparty) {
        const destRow = db
          .prepare('SELECT id, balance, status FROM Bank_Accounts WHERE account_number = ? OR lower(upi_id) = lower(?)')
          .get(counterparty, counterparty) as { id: number; balance: number; status: string } | undefined;
        if (destRow && destRow.id !== Number(accRow.id) && destRow.status === 'ACTIVE') {
          db.prepare('UPDATE Bank_Accounts SET balance = ? WHERE id = ?').run(
            Number((destRow.balance + txAmount).toFixed(2)),
            destRow.id
          );
        }
      }

      db.prepare(
        "UPDATE Transactions SET status = 'COMPLETED', balance_before = ?, balance_after = ? WHERE id = ?"
      ).run(currentBalance, newBalance, txId);
      db.prepare(
        "UPDATE Authentication_Requests SET status = 'VERIFIED', attempts = attempts + 1, verified_at = datetime('now') WHERE id = ?"
      ).run(authRequestId);
      db.prepare(
        "UPDATE Fraud_Alerts SET alert_status = 'RESOLVED', resolved_at = datetime('now') WHERE transaction_id = ?"
      ).run(txId);

      logSecurityEvent(
        userId,
        'SECONDARY_AUTH_VERIFIED',
        'INFO',
        `OTP verified for ${String(txRow.tx_type)} ${String(txRow.reference_id)} (${formatInrLog(txAmount)}). Funds settled.`,
        ipAddress
      );

      const updatedReq = db
        .prepare(
          `SELECT ar.*, a.account_number, t.reference_id, t.tx_type, t.counterparty_account,
                  t.amount, t.location_city, t.risk_score, t.fraud_probability
           FROM Authentication_Requests ar
           JOIN Transactions t ON t.id = ar.transaction_id
           JOIN Bank_Accounts a ON a.id = t.account_id
           WHERE ar.id = ?`
        )
        .get(authRequestId) as Record<string, unknown>;
      const updatedTx = db
        .prepare(
          `SELECT t.*, a.account_number, a.ifsc_code, u.full_name as owner_name,
                  fp.explainability_json, fp.tree_votes_fraud, fp.tree_votes_total
           FROM Transactions t
           JOIN Bank_Accounts a ON a.id = t.account_id
           JOIN Users u ON u.id = a.user_id
           LEFT JOIN Fraud_Predictions fp ON fp.transaction_id = t.id
           WHERE t.id = ?`
        )
        .get(txId) as Record<string, unknown>;

      return {
        verified: true,
        blocked: false,
        remainingAttempts: Number(reqRow.max_attempts) - (Number(reqRow.attempts) + 1),
        message: 'Secondary OTP verified. Simulated payment approved and settled.',
        authRequest: mapAuthRequest(updatedReq),
        transaction: mapTransaction(updatedTx),
        updatedBalance: newBalance,
      };
    }

    const nextAttempts = Number(reqRow.attempts) + 1;
    const maxAttempts = Number(reqRow.max_attempts);
    const exhausted = nextAttempts >= maxAttempts;

    if (exhausted) {
      db.prepare("UPDATE Authentication_Requests SET attempts = ?, status = 'FAILED' WHERE id = ?").run(
        nextAttempts,
        authRequestId
      );
      db.prepare("UPDATE Transactions SET status = 'BLOCKED' WHERE id = ?").run(txId);
      logSecurityEvent(
        userId,
        'SECONDARY_AUTH_BLOCKED',
        'CRITICAL',
        `Secondary OTP failed after ${nextAttempts} attempts for ${String(txRow.reference_id)}. Transaction permanently blocked; balance preserved.`,
        ipAddress
      );
    } else {
      db.prepare('UPDATE Authentication_Requests SET attempts = ? WHERE id = ?').run(nextAttempts, authRequestId);
      logSecurityEvent(
        userId,
        'SECONDARY_AUTH_FAILED_ATTEMPT',
        'WARNING',
        `Invalid OTP attempt ${nextAttempts}/${maxAttempts} for ${String(txRow.reference_id)}.`,
        ipAddress
      );
    }

    const updatedReq = db
      .prepare(
        `SELECT ar.*, a.account_number, t.reference_id, t.tx_type, t.counterparty_account,
                t.amount, t.location_city, t.risk_score, t.fraud_probability
         FROM Authentication_Requests ar
         JOIN Transactions t ON t.id = ar.transaction_id
         JOIN Bank_Accounts a ON a.id = t.account_id
         WHERE ar.id = ?`
      )
      .get(authRequestId) as Record<string, unknown>;
    const updatedTx = db
      .prepare(
        `SELECT t.*, a.account_number, a.ifsc_code, u.full_name as owner_name,
                fp.explainability_json, fp.tree_votes_fraud, fp.tree_votes_total
         FROM Transactions t
         JOIN Bank_Accounts a ON a.id = t.account_id
         JOIN Users u ON u.id = a.user_id
         LEFT JOIN Fraud_Predictions fp ON fp.transaction_id = t.id
         WHERE t.id = ?`
      )
      .get(txId) as Record<string, unknown>;

    return {
      verified: false,
      blocked: exhausted,
      remainingAttempts: Math.max(0, maxAttempts - nextAttempts),
      message: exhausted
        ? 'Maximum OTP attempts exceeded. Transaction has been blocked and your balance was not deducted.'
        : `Incorrect 6-digit OTP code. ${maxAttempts - nextAttempts} attempt(s) remaining.`,
      authRequest: mapAuthRequest(updatedReq),
      transaction: mapTransaction(updatedTx),
      updatedBalance: currentBalance,
    };
  });

  broadcastToUserAndAdmins(userId, {
    type: 'transaction:updated',
    timestamp: new Date().toISOString(),
    payload: {
      transactionId: result.transaction.id,
      status: result.transaction.status,
      verified: result.verified,
    },
  });

  return result;
}

export function isMlServiceSimulatedDown(): boolean {
  return getConfigValue('ml_service_simulated_down', 'false') === 'true';
}
