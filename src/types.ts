export type UserRole = 'CUSTOMER' | 'ADMIN';
export type RiskCategory = 'LOW' | 'MEDIUM' | 'HIGH';

export type AccountType = 'SAVINGS' | 'CURRENT' | 'SALARY';

export type TransactionType =
  | 'UPI'
  | 'IMPS'
  | 'NEFT'
  | 'RTGS'
  | 'ATM_WITHDRAWAL'
  | 'CARD_PAYMENT'
  | 'BANK_DEPOSIT';

export type TransactionStatus = 'COMPLETED' | 'PENDING_AUTH' | 'BLOCKED' | 'FAILED';

export type AuthProvider = 'LOCAL' | 'GOOGLE' | 'HYBRID';

export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  phone: string;
  homeCity: string;
  defaultUpiId: string;
  role: UserRole;
  authProvider?: AuthProvider;
  avatarUrl?: string;
  createdAt: string;
}

export interface BankAccount {
  id: number;
  userId: number;
  accountNumber: string;
  accountType: AccountType;
  ifscCode: string;
  branchName: string;
  upiId: string;
  dailyLimit: number;
  balance: number;
  currency: string;
  homeCity: string;
  status: 'ACTIVE' | 'FROZEN';
  createdAt: string;
}

export interface RiskFactorSignal {
  feature: string;
  value: string;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  contributionPoints?: number;
}

export interface TransactionRecord {
  id: number;
  referenceId: string;
  idempotencyKey: string | null;
  accountId: number;
  accountNumber?: string;
  ifscCode?: string;
  ownerName?: string;
  counterpartyAccount: string | null;
  counterpartyIfsc: string | null;
  txType: TransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  locationCity: string;
  locationDeviationKm: number;
  txHour: number;
  txFrequency24h: number;
  deviceType: string;
  isNewDevice: boolean;
  behaviorAnomalyScore: number;
  fraudProbability: number;
  riskScore: number;
  riskCategory: RiskCategory;
  status: TransactionStatus;
  description: string;
  explainability?: RiskFactorSignal[];
  treeVotes?: { fraudTrees: number; totalTrees: number };
  createdAt: string;
}

export interface FraudAlertRecord {
  id: number;
  transactionId: number;
  referenceId?: string;
  accountId: number;
  accountNumber?: string;
  ownerName?: string;
  txType?: TransactionType;
  amount?: number;
  txStatus?: TransactionStatus;
  locationCity?: string;
  riskScore: number;
  riskCategory: RiskCategory;
  fraudProbability: number;
  reasonSummary: string;
  alertStatus: 'OPEN' | 'REVIEWED' | 'RESOLVED' | 'FALSE_POSITIVE';
  createdAt: string;
  resolvedAt: string | null;
}

export interface AuthRequestRecord {
  id: number;
  transactionId: number;
  referenceId?: string;
  txType?: TransactionType;
  userId: number;
  accountNumber?: string;
  counterpartyAccount?: string | null;
  amount?: number;
  locationCity?: string;
  riskScore?: number;
  fraudProbability?: number;
  otpSimulationCode: string;
  attempts: number;
  maxAttempts: number;
  status: 'PENDING' | 'VERIFIED' | 'FAILED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
  verifiedAt: string | null;
}

export interface SecurityLogRecord {
  id: number;
  userId: number | null;
  userEmail?: string | null;
  eventType: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface ActiveSessionRecord {
  id: number;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AdminUserSummary {
  id: number;
  fullName: string;
  email: string;
  phone: string;
  homeCity: string;
  role: UserRole;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  accountCount: number;
  totalBalance: number;
  transactionCount: number;
  highRiskCount: number;
  createdAt: string;
}

export interface ModelInfoResponse {
  version: string;
  algorithm: string;
  trainedAt: string;
  nEstimators: number;
  maxDepth: number;
  minSamplesSplit: number;
  serviceAvailable: boolean;
  thresholds: { medium: number; high: number };
  featureImportances: { feature: string; label: string; importance: number }[];
  metrics: {
    accuracy: number;
    precision: number;
    recall: number;
    f1Score: number;
    rocAuc: number;
    confusionMatrix: { tn: number; fp: number; fn: number; tp: number };
    rocCurve: { fpr: number; tpr: number }[];
    trainSamples: number;
    testSamples: number;
    fraudRate: number;
  };
}

export interface DailyRiskTrendPoint {
  date: string;
  label: string;
  avgRiskScore: number | null;
  transactionCount: number;
  highRiskCount: number;
  totalVolume: number;
}

export interface RailVolumePoint {
  rail: TransactionType;
  label: string;
  count: number;
  volume: number;
  flaggedCount: number;
}

export interface ProbabilityBucket {
  range: string;
  count: number;
  riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface FraudStatsResponse {
  totalTransactions: number;
  successfulTransactions: number;
  normalTransactions: number;
  suspiciousTransactions: number;
  highRiskTransactions: number;
  highRiskWithdrawals: number;
  pendingAuthRequests: number;
  blockedTransactions: number;
  totalVolumeInr: number;
  flaggedVolumeInr: number;
  avgRiskScore: number;
  openAlerts: number;
  dailyRiskTrend: DailyRiskTrendPoint[];
  probabilityDistribution: ProbabilityBucket[];
  railBreakdown: RailVolumePoint[];
}

export interface PredictionPayload {
  fraudProbability: number;
  riskScore: number;
  riskCategory: RiskCategory;
  requiresSecondaryAuth: boolean;
  decisionAdvisory: string;
  topRiskFactors: RiskFactorSignal[];
  modelVersion: string;
  treeVotes: { fraudTrees: number; totalTrees: number };
  latencyMs: number;
}

export interface TransactionOutcome {
  transaction: TransactionRecord;
  prediction: PredictionPayload;
  authRequest?: AuthRequestRecord;
  updatedBalance: number;
}

export interface AutomatedTestResult {
  id: string;
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

export interface ProjectFileEntry {
  path: string;
  category: string;
  sizeBytes: number;
}

export interface LiveWsEvent {
  type:
    | 'ws:authenticated'
    | 'transaction:created'
    | 'transaction:updated'
    | 'alert:updated'
    | 'account:updated'
    | 'ml:updated'
    | 'audit:created'
    | 'user:updated';
  timestamp: string;
  payload?: Record<string, unknown>;
}
