import type {
  AccountType,
  ActiveSessionRecord,
  AdminUserSummary,
  AuthRequestRecord,
  AuthUser,
  AutomatedTestResult,
  BankAccount,
  FraudAlertRecord,
  FraudStatsResponse,
  ModelInfoResponse,
  PredictionPayload,
  ProjectFileEntry,
  SecurityLogRecord,
  TransactionOutcome,
  TransactionRecord,
  TransactionType,
} from './types';

// In-memory session token (never persisted to localStorage or sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}, retries = 1): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  let lastError: unknown;
  const maxAttempts = (init.method || 'GET').toUpperCase() === 'GET' ? retries + 1 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch(path, { ...init, headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(data.error || `Request failed (${response.status})`, response.status, data.code);
      }
      return data as T;
    } catch (err) {
      lastError = err;
      if (err instanceof ApiError || attempt + 1 >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }

  throw lastError;
}

export const api = {
  getSetupStatus: () =>
    apiRequest<{ adminClaimed: boolean; envAdminConfigured: boolean; googleAuthEnabled: boolean }>(
      '/api/auth/setup-status'
    ),

  googleLogin: (payload: { idToken: string; homeCity?: string; claimAdmin?: boolean }) =>
    apiRequest<{ token: string; user: AuthUser; accounts: BankAccount[]; isNewUser: boolean }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    apiRequest<{ token: string; user: AuthUser; accounts: BankAccount[] }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    phone: string;
    homeCity: string;
  }) =>
    apiRequest<{ token: string; user: AuthUser; accounts: BankAccount[] }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  claimAdmin: (payload: {
    fullName: string;
    email: string;
    password: string;
    homeCity?: string;
    adminPasscode?: string;
  }) =>
    apiRequest<{ token: string; user: AuthUser; accounts: BankAccount[] }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  startDemoSession: () =>
    apiRequest<{ token: string; user: AuthUser; accounts: BankAccount[] }>('/api/auth/demo-session', {
      method: 'POST',
    }),

  logout: () => apiRequest<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),

  // Accounts
  getAccounts: () => apiRequest<{ accounts: BankAccount[] }>('/api/accounts'),

  createAccount: (payload: {
    accountType: AccountType;
    homeCity: string;
    initialDeposit: number;
    dailyLimit: number;
  }) =>
    apiRequest<{ account: BankAccount }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAccountStatus: (accountId: number, status: 'ACTIVE' | 'FROZEN') =>
    apiRequest<{ account: BankAccount }>(`/api/accounts/${accountId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  updateAccountSettings: (accountId: number, payload: { homeCity: string; dailyLimit: number }) =>
    apiRequest<{ account: BankAccount }>(`/api/accounts/${accountId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Transactions & OTP
  submitTransaction: (payload: {
    accountId: number;
    txType: TransactionType;
    amount: number;
    counterpartyAccount?: string;
    counterpartyIfsc?: string;
    locationCity: string;
    txHour: number;
    simulatedFrequencyOverride?: number;
    deviceType?: string;
    isNewDevice?: boolean;
    behaviorAnomalyScore?: number;
    description: string;
    idempotencyKey: string;
  }) =>
    apiRequest<TransactionOutcome>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getTransactions: (scope: 'mine' | 'all' = 'mine') =>
    apiRequest<{ transactions: TransactionRecord[] }>(`/api/transactions?scope=${scope}`),

  getAuthRequests: (scope: 'mine' | 'all' = 'mine') =>
    apiRequest<{ authRequests: AuthRequestRecord[] }>(`/api/auth-requests?scope=${scope}`),

  verifyOtp: (authRequestId: number, otp: string) =>
    apiRequest<{
      verified: boolean;
      blocked: boolean;
      remainingAttempts: number;
      message: string;
      authRequest: AuthRequestRecord;
      transaction: TransactionRecord;
      updatedBalance: number;
    }>(`/api/auth-requests/${authRequestId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ otp }),
    }),

  cancelAuthRequest: (authRequestId: number) =>
    apiRequest<{ success: boolean }>(`/api/auth-requests/${authRequestId}/cancel`, {
      method: 'POST',
    }),

  // Security & Alerts
  getAlerts: () => apiRequest<{ alerts: FraudAlertRecord[] }>('/api/security/alerts'),

  updateAlertStatus: (alertId: number, alertStatus: 'REVIEWED' | 'RESOLVED' | 'FALSE_POSITIVE') =>
    apiRequest<{ success: boolean }>(`/api/security/alerts/${alertId}`, {
      method: 'PATCH',
      body: JSON.stringify({ alertStatus }),
    }),

  getSecurityLogs: () => apiRequest<{ logs: SecurityLogRecord[] }>('/api/security/logs'),

  // ML Microservice
  getModelInfo: () => apiRequest<ModelInfoResponse>('/api/ml/model-info'),

  getFraudStats: () => apiRequest<FraudStatsResponse>('/api/ml/fraud-stats'),

  predictWhatIf: (payload: {
    amount: number;
    txType: TransactionType;
    accountBalance: number;
    txHour: number;
    txFrequency24h: number;
    prevAvgAmount: number;
    locationDeviationKm: number;
    accountAgeDays: number;
    isNewDevice: boolean;
    behaviorAnomalyScore: number;
  }) =>
    apiRequest<PredictionPayload>('/api/ml/predict', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  retrainModel: (nEstimators: number, maxDepth: number) =>
    apiRequest<ModelInfoResponse>('/api/ml/train', {
      method: 'POST',
      body: JSON.stringify({ nEstimators, maxDepth }),
    }),

  updateRiskThresholds: (medium: number, high: number) =>
    apiRequest<{ thresholds: { medium: number; high: number } }>('/api/ml/config', {
      method: 'PUT',
      body: JSON.stringify({ medium, high }),
    }),

  toggleMlServiceOutage: (simulatedDown: boolean) =>
    apiRequest<{ serviceAvailable: boolean }>('/api/ml/service-toggle', {
      method: 'PUT',
      body: JSON.stringify({ simulatedDown }),
    }),

  // Profile & Sessions
  updateProfile: (payload: {
    fullName: string;
    phone: string;
    homeCity: string;
    defaultUpiId: string;
  }) =>
    apiRequest<{ user: AuthUser }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ success: boolean; user?: AuthUser }>('/api/profile/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getSessions: () => apiRequest<{ sessions: ActiveSessionRecord[] }>('/api/profile/sessions'),

  revokeOtherSessions: () => apiRequest<{ revokedCount: number }>('/api/profile/sessions', { method: 'DELETE' }),

  // Admin User Management & QA Suite
  getAdminUsers: () => apiRequest<{ users: AdminUserSummary[] }>('/api/admin/users'),

  adminUserAction: (userId: number, action: 'unlock' | 'lock' | 'toggle_role') =>
    apiRequest<{ success: boolean }>(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    }),

  runAutomatedTests: () =>
    apiRequest<{
      passed: number;
      failed: number;
      total: number;
      results: AutomatedTestResult[];
    }>('/api/tests/run', { method: 'POST' }),

  getProjectFiles: () => apiRequest<{ files: ProjectFileEntry[] }>('/api/project/files'),

  getProjectFileContent: (filePath: string) =>
    apiRequest<{ path: string; content: string }>(
      `/api/project/file?path=${encodeURIComponent(filePath)}`
    ),
};
