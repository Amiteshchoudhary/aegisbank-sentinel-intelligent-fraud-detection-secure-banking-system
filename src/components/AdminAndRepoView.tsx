import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileCode2,
  Lock,
  Play,
  Power,
  Radio,
  Search,
  Shield,
  Unlock,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../api';
import { TransactionStatusIndicator } from './TransactionMonitorTable';
import type { WsConnectionStatus } from '../hooks/useRealtimeStream';
import type {
  AdminUserSummary,
  AuthUser,
  AutomatedTestResult,
  FraudStatsResponse,
  ModelInfoResponse,
  ProjectFileEntry,
  SecurityLogRecord,
  TransactionRecord,
} from '../types';
import { formatINR, formatIST, TX_TYPE_SHORT } from '../utils/formatters';
import { AnimatedCounter } from './MotionPrimitives';

interface AdminMonitoringViewProps {
  user: AuthUser;
  modelInfo: ModelInfoResponse | null;
  fraudStats: FraudStatsResponse | null;
  transactions: TransactionRecord[];
  logs: SecurityLogRecord[];
  wsStatus: WsConnectionStatus;
  onRefreshAll: () => void;
  onSelectTransaction?: (tx: TransactionRecord) => void;
  onNotify?: (type: 'success' | 'warning' | 'error', title: string, message: string) => void;
}

type AdminTab = 'analytics' | 'users' | 'audit' | 'qa' | 'codebase';

const RAIL_COLORS = ['#EC4899', '#DC2626', '#16A34A', '#EAB308', '#F43F5E', '#22C55E', '#FACC15'];

export const AdminMonitoringView: React.FC<AdminMonitoringViewProps> = ({
  user,
  modelInfo,
  fraudStats,
  transactions,
  logs,
  wsStatus,
  onRefreshAll,
  onSelectTransaction,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const [runningTests, setRunningTests] = useState(false);
  const [testReport, setTestReport] = useState<{
    passed: number;
    failed: number;
    total: number;
    results: AutomatedTestResult[];
  } | null>(null);
  const [togglingOutage, setTogglingOutage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [adminUsers, setAdminUsers] = useState<AdminUserSummary[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [actingUserId, setActingUserId] = useState<number | null>(null);

  const [logSearch, setLogSearch] = useState('');
  const [logSeverity, setLogSeverity] = useState<'ALL' | 'INFO' | 'WARNING' | 'CRITICAL'>('ALL');

  const fetchAdminUsers = async () => {
    if (user.role !== 'ADMIN') return;
    setLoadingUsers(true);
    try {
      const res = await api.getAdminUsers();
      setAdminUsers(res.users);
    } catch {
      // ignore
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (user.role === 'ADMIN' && activeTab === 'users') {
      fetchAdminUsers();
    }
  }, [user.role, activeTab]);

  const handleRunSuite = async () => {
    setActiveTab('qa');
    setRunningTests(true);
    setError(null);
    try {
      const report = await api.runAutomatedTests();
      setTestReport(report);
      onRefreshAll();
      onNotify?.(
        report.failed === 0 ? 'success' : 'warning',
        'QA Suite Complete',
        `${report.passed} of ${report.total} Indian banking & ML tests passed.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Automated test suite failed to execute.');
    } finally {
      setRunningTests(false);
    }
  };

  const handleToggleOutage = async () => {
    if (!modelInfo) return;
    setTogglingOutage(true);
    setError(null);
    try {
      await api.toggleMlServiceOutage(modelInfo.serviceAvailable);
      onRefreshAll();
      onNotify?.(
        modelInfo.serviceAvailable ? 'warning' : 'success',
        modelInfo.serviceAvailable ? 'ML Outage Simulated (503)' : 'ML Service Restored',
        modelInfo.serviceAvailable
          ? 'High-risk & standard scoring now fail closed until restored.'
          : 'Random Forest fraud engine is back online.'
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Admin role required to simulate ML outage.');
    } finally {
      setTogglingOutage(false);
    }
  };

  const handleUserAction = async (target: AdminUserSummary, action: 'unlock' | 'lock' | 'toggle_role') => {
    setActingUserId(target.id);
    setError(null);
    try {
      await api.adminUserAction(target.id, action);
      await fetchAdminUsers();
      onRefreshAll();
      onNotify?.('success', 'User Security Updated', `Applied "${action.replace('_', ' ')}" on ${target.email}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to perform user action.');
    } finally {
      setActingUserId(null);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((log) => {
      if (logSeverity !== 'ALL' && log.severity !== logSeverity) return false;
      if (!q) return true;
      return (
        log.eventType.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        (log.userEmail || '').toLowerCase().includes(q)
      );
    });
  }, [logs, logSearch, logSeverity]);

  const railData = fraudStats?.railBreakdown ?? [];

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6F4C58]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#2D161E]">
              <Radio
                className={`w-3.5 h-3.5 ${
                  wsStatus === 'connected'
                    ? 'text-[#16A34A]'
                    : wsStatus === 'reconnecting'
                      ? 'text-[#CA8A04]'
                      : 'text-[#946E7B]'
                }`}
              />
              <span>
                WebSocket Stream:{' '}
                {wsStatus === 'connected'
                  ? 'Connected (/ws)'
                  : wsStatus === 'reconnecting'
                    ? 'Reconnecting'
                    : 'Standby'}
              </span>
            </span>
            <span className="text-[#E5C6D2]">·</span>
            <span>{user.role === 'ADMIN' ? 'Global Cross-Account Telemetry' : 'Personal Account Scope'}</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#2D161E]">
            Admin Monitoring, Analytics &amp; QA Center
          </h1>
          <p className="mt-1 text-sm text-[#6F4C58]">
            Live INR volume analytics, Indian rail risk breakdown, user access controls, IST audit logs, 12-case QA
            validation, and reference architecture source code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {user.role === 'ADMIN' && modelInfo && (
            <button
              type="button"
              disabled={togglingOutage}
              onClick={handleToggleOutage}
              className={`py-2 px-4 rounded-xl border text-xs font-semibold transition-colors flex items-center gap-2 whitespace-nowrap ${
                modelInfo.serviceAvailable
                  ? 'border-[#F3DCE5] bg-white text-[#2D161E] hover:bg-[#FFF0F6]'
                  : 'border-red-300 bg-red-50 text-[#DC2626]'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{modelInfo.serviceAvailable ? 'Simulate ML Outage (503)' : 'Restore ML Service'}</span>
            </button>
          )}

          <motion.button
            whileHover={user.role === 'ADMIN' ? { y: -1 } : undefined}
            whileTap={user.role === 'ADMIN' ? { scale: 0.98 } : undefined}
            type="button"
            disabled={runningTests || user.role !== 'ADMIN'}
            title={user.role !== 'ADMIN' ? 'Security Admin role required to run global QA suite' : undefined}
            onClick={handleRunSuite}
            className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] hover:opacity-95 disabled:opacity-55 text-white text-xs font-semibold shadow-sm transition-opacity flex items-center gap-2 whitespace-nowrap"
          >
            {user.role === 'ADMIN' ? <Play className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>
              {user.role !== 'ADMIN'
                ? 'QA Suite (Admin Only)'
                : runningTests
                  ? 'Running 12 Tests...'
                  : 'Run 12-Case QA Suite'}
            </span>
          </motion.button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626]">{error}</div>
      )}

      {user.role !== 'ADMIN' && (
        <div className="p-4 rounded-2xl bg-[#FEFCE8] border border-yellow-200 text-xs text-[#6F4C58]">
          You are signed in as a <strong className="text-[#2D161E]">Customer</strong> — monitoring data is scoped to
          your own accounts. Sign out and claim or sign in as <strong className="text-[#2D161E]">Security Admin</strong>{' '}
          to unlock cross-account surveillance, user lock/role management, and ML outage resilience testing.
        </div>
      )}

      {/* Sub-navigation Tabs with Framer Motion shared highlight */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#F3DCE5] pb-3">
        {(
          [
            { id: 'analytics', label: 'Live Analytics & Stream', icon: Activity },
            { id: 'users', label: 'User Management', icon: Users },
            { id: 'audit', label: `Audit Logs (${logs.length})`, icon: Shield },
            { id: 'qa', label: '12-Case QA Suite', icon: CheckCircle2 },
            { id: 'codebase', label: 'Java / Python / SQL Codebase', icon: Code2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                active ? 'text-white' : 'bg-white border border-[#F3DCE5] text-[#6F4C58] hover:text-[#2D161E]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="adminActiveTab"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] shadow-xs"
                />
              )}
              <Icon className="w-3.5 h-3.5 relative z-10" />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: LIVE ANALYTICS & STREAM */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#F3DCE5] rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#F8E9EE]">
            <div className="p-5">
              <p className="text-xs text-[#6F4C58]">Total Monitored Volume</p>
              <p className="mt-1.5 text-2xl font-bold text-[#2D161E]">
                <AnimatedCounter value={fraudStats?.totalVolumeInr ?? 0} prefix="₹" decimals={0} />
              </p>
              <p className="mt-1 text-[11px] text-[#946E7B] font-mono tabular-nums">
                {fraudStats?.totalTransactions ?? transactions.length} Indian payment records
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#6F4C58]">Flagged / High-Risk Volume</p>
              <p className="mt-1.5 text-2xl font-bold text-[#DC2626]">
                <AnimatedCounter value={fraudStats?.flaggedVolumeInr ?? 0} prefix="₹" decimals={0} />
              </p>
              <p className="mt-1 text-[11px] text-[#946E7B] font-mono tabular-nums">
                {fraudStats?.suspiciousTransactions ?? 0} suspicious · {fraudStats?.blockedTransactions ?? 0} blocked
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#6F4C58]">Average Risk Score</p>
              <p className="mt-1.5 text-2xl font-bold text-[#DB2777]">
                <AnimatedCounter value={fraudStats?.avgRiskScore ?? 0} decimals={1} suffix=" / 100" />
              </p>
              <p className="mt-1 text-[11px] text-[#946E7B]">Across active SQLite ledger</p>
            </div>
            <div className="p-5">
              <p className="text-xs text-[#6F4C58]">Open Alerts &amp; Pending OTP</p>
              <p className="mt-1.5 text-2xl font-bold text-[#CA8A04]">
                <AnimatedCounter
                  value={(fraudStats?.openAlerts ?? 0) + (fraudStats?.pendingAuthRequests ?? 0)}
                />
              </p>
              <p className="mt-1 text-[11px] text-[#946E7B] font-mono tabular-nums">
                {fraudStats?.openAlerts ?? 0} alerts · {fraudStats?.pendingAuthRequests ?? 0} OTP holds
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0">
              <div className="pb-4 border-b border-[#F8E9EE]">
                <h2 className="font-display text-base font-semibold text-[#2D161E]">
                  Indian Payment Rail Volume (₹)
                </h2>
                <p className="mt-0.5 text-xs text-[#6F4C58]">
                  Actual transaction value aggregated across UPI, IMPS, NEFT, RTGS, ATM, Card &amp; Deposits
                </p>
              </div>
              <div className="h-64 mt-4 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={railData} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                      tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const item = payload[0].payload as {
                          label: string;
                          volume: number;
                          count: number;
                          flaggedCount: number;
                        };
                        return (
                          <div className="bg-white text-[#2D161E] px-3.5 py-2.5 rounded-xl border border-[#F3DCE5] shadow-lg text-xs font-mono space-y-0.5">
                            <p className="text-[#DB2777] font-semibold">{item.label}</p>
                            <p>Volume: {formatINR(item.volume, false)}</p>
                            <p className="text-[#6F4C58]">
                              Count: {item.count} · Flagged: {item.flaggedCount}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="volume" radius={[6, 6, 0, 0]} maxBarSize={44}>
                      {railData.map((r, idx) => (
                        <Cell key={r.rail} fill={RAIL_COLORS[idx % RAIL_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0">
              <div className="pb-4 border-b border-[#F8E9EE]">
                <h2 className="font-display text-base font-semibold text-[#2D161E]">Rail Risk Summary</h2>
                <p className="mt-0.5 text-xs text-[#6F4C58]">Flagged transaction rate by Indian payment channel</p>
              </div>
              <div className="mt-4 divide-y divide-[#F8E9EE] text-xs">
                {railData.map((r) => {
                  const pct = r.count > 0 ? Math.round((r.flaggedCount / r.count) * 100) : 0;
                  return (
                    <div key={r.rail} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#2D161E]">{r.label}</p>
                        <p className="text-[11px] text-[#946E7B] font-mono tabular-nums">
                          {r.count} tx · {formatINR(r.volume, false)}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <span className={r.flaggedCount > 0 ? 'text-[#DC2626] font-semibold' : 'text-[#16A34A]'}>
                          {r.flaggedCount} flagged ({pct}%)
                        </span>
                      </div>
                    </div>
                  );
                })}
                {railData.length === 0 && (
                  <p className="py-6 text-center text-[#6F4C58]">No rail volume recorded yet.</p>
                )}
              </div>
            </div>
          </div>

          {/* Live Incoming Transaction Stream */}
          <div className="bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F3DCE5] flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#2D161E]">
                Real-Time Monitored Transaction Stream
              </h2>
              <span className="text-xs text-[#946E7B] font-mono tabular-nums">{transactions.length} records</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#F3DCE5] bg-[#FFF9FB] text-[#6F4C58]">
                    <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Ref &amp; Account</th>
                    <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Rail / City</th>
                    <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">Amount (₹)</th>
                    <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">Risk Score</th>
                    <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">Timestamp (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F8E9EE]">
                  {transactions.slice(0, 15).map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => onSelectTransaction?.(tx)}
                      className="hover:bg-[#FFF5F8] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                        <p className="text-[#DB2777] font-medium">{tx.referenceId || `#${tx.id}`}</p>
                        <p className="text-[11px] text-[#946E7B]">{tx.accountNumber}</p>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-semibold text-[#2D161E]">{TX_TYPE_SHORT[tx.txType] || tx.txType}</span>
                        <span className="text-[#6F4C58]">
                          {' '}
                          · {tx.locationCity} ({tx.locationDeviationKm} km)
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right font-semibold text-[#2D161E] tabular-nums whitespace-nowrap">
                        {formatINR(tx.amount)}
                      </td>
                      <td
                        className={`py-2.5 px-4 font-mono text-right font-semibold tabular-nums whitespace-nowrap ${
                          tx.riskCategory === 'HIGH'
                            ? 'text-[#DC2626]'
                            : tx.riskCategory === 'MEDIUM'
                              ? 'text-[#CA8A04]'
                              : 'text-[#16A34A]'
                        }`}
                      >
                        {tx.riskScore.toFixed(1)} / 100 · {tx.riskCategory}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <TransactionStatusIndicator status={tx.status} />
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right text-[#6F4C58] tabular-nums whitespace-nowrap">
                        {formatIST(tx.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: USER MANAGEMENT */}
      {activeTab === 'users' && (
        <div className="bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#F3DCE5] flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#2D161E]">Registered Users &amp; Access Control</h2>
              <p className="text-xs text-[#6F4C58] mt-0.5">
                Inspect account balances, high-risk counts, lock compromised users, or adjust admin roles.
              </p>
            </div>
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={fetchAdminUsers}
                className="px-3 py-1.5 rounded-lg border border-[#F3DCE5] text-xs font-medium text-[#2D161E] hover:bg-[#FFF0F6]"
              >
                Refresh Users
              </button>
            )}
          </div>

          {user.role !== 'ADMIN' ? (
            <div className="p-10 text-center text-xs text-[#6F4C58]">
              Admin privileges are required to view and manage platform users.
            </div>
          ) : loadingUsers ? (
            <div className="p-10 text-center text-xs text-[#6F4C58]">Loading registered users...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#F3DCE5] bg-[#FFF9FB] text-[#6F4C58]">
                    <th className="py-3 px-4 font-semibold">User</th>
                    <th className="py-3 px-4 font-semibold">City / Phone</th>
                    <th className="py-3 px-4 font-semibold">Role</th>
                    <th className="py-3 px-4 font-semibold text-right">Accounts &amp; Balance</th>
                    <th className="py-3 px-4 font-semibold text-right">Activity / High-Risk</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Security Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F8E9EE]">
                  {adminUsers.map((u) => {
                    const isLocked = Boolean(u.lockedUntil && new Date(u.lockedUntil) > new Date());
                    const isSelf = u.id === user.id;
                    return (
                      <tr key={u.id} className="hover:bg-[#FFF5F8]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#2D161E]">{u.fullName}</p>
                          <p className="font-mono text-[11px] text-[#6F4C58]">{u.email}</p>
                        </td>
                        <td className="py-3 px-4 text-[#6F4C58]">
                          <p>{u.homeCity}</p>
                          <p className="font-mono text-[11px] text-[#946E7B]">{u.phone || '—'}</p>
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-[#DB2777]">{u.role}</td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums whitespace-nowrap">
                          <p className="font-semibold text-[#2D161E]">{formatINR(u.totalBalance, false)}</p>
                          <p className="text-[11px] text-[#946E7B]">{u.accountCount} accounts</p>
                        </td>
                        <td className="py-3 px-4 font-mono text-right tabular-nums whitespace-nowrap">
                          <p className="text-[#2D161E]">{u.transactionCount} tx</p>
                          <p className={u.highRiskCount > 0 ? 'text-[#DC2626]' : 'text-[#946E7B]'}>
                            {u.highRiskCount} high-risk
                          </p>
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          {isLocked ? (
                            <span className="text-[#DC2626]">Locked</span>
                          ) : (
                            <span className="text-[#16A34A]">Active</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isSelf ? (
                            <span className="text-[11px] text-[#946E7B] font-mono">Current Admin</span>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actingUserId === u.id}
                                onClick={() => handleUserAction(u, isLocked ? 'unlock' : 'lock')}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 ${
                                  isLocked
                                    ? 'border-green-200 text-[#16A34A] hover:bg-green-50'
                                    : 'border-red-200 text-[#DC2626] hover:bg-red-50'
                                }`}
                              >
                                {isLocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                                <span>{isLocked ? 'Unlock' : 'Lock 30m'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={actingUserId === u.id}
                                onClick={() => handleUserAction(u, 'toggle_role')}
                                className="px-2.5 py-1.5 rounded-lg border border-[#F3DCE5] text-[#2D161E] hover:bg-[#FFF0F6] text-[11px] font-medium"
                              >
                                {u.role === 'ADMIN' ? 'Set Customer' : 'Promote Admin'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SECURITY AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#F3DCE5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold text-[#2D161E]">
              Immutable Security Audit Logs (SQLite · IST)
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#946E7B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search event, email..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-[#E9D5DD] rounded-lg bg-[#FFF9FB] w-48"
                />
              </div>
              {(['ALL', 'INFO', 'WARNING', 'CRITICAL'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setLogSeverity(sev)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                    logSeverity === sev
                      ? 'bg-[#DC2626] text-white'
                      : 'border border-[#F3DCE5] text-[#6F4C58] hover:bg-[#FFF0F6]'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>
          <div className="divide-y divide-[#F8E9EE] max-h-[520px] overflow-y-auto">
            {filteredLogs.map((log) => (
              <div key={log.id} className="px-6 py-3 flex items-start justify-between gap-4 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-mono font-semibold ${
                        log.severity === 'CRITICAL'
                          ? 'text-[#DC2626]'
                          : log.severity === 'WARNING'
                            ? 'text-[#CA8A04]'
                            : 'text-[#16A34A]'
                      }`}
                    >
                      {log.severity}
                    </span>
                    <span className="text-[#E5C6D2]">·</span>
                    <span className="font-mono text-[#2D161E] font-medium">{log.eventType}</span>
                    {log.userEmail && (
                      <>
                        <span className="text-[#E5C6D2]">·</span>
                        <span className="text-[#6F4C58] truncate">{log.userEmail}</span>
                      </>
                    )}
                  </div>
                  <p className="text-[#6F4C58]">{log.details}</p>
                </div>
                <span className="font-mono text-[#946E7B] tabular-nums whitespace-nowrap shrink-0">
                  {formatIST(log.createdAt, true)}
                </span>
              </div>
            ))}
            {filteredLogs.length === 0 && (
              <div className="p-8 text-center text-xs text-[#6F4C58]">No audit entries match your filter.</div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: 12-CASE AUTOMATED QA SUITE */}
      {activeTab === 'qa' && (
        <div className="bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] text-white flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold">12-Case Indian Banking &amp; ML Validation Suite</h2>
              <p className="text-xs text-rose-50 mt-0.5">
                Verifies scrypt auth, IFSC/UPI/RTGS guardrails, Fraud_Predictions persistence, OTP settlement &amp;
                3-fail lock, idempotency, and fail-closed 503 outage protection.
              </p>
            </div>
            {testReport && (
              <span className="font-mono text-sm font-bold text-[#FEF08A] tabular-nums shrink-0">
                {testReport.passed} / {testReport.total} Passed
              </span>
            )}
          </div>
          {testReport ? (
            <div className="divide-y divide-[#F8E9EE]">
              {testReport.results.map((t) => (
                <div key={t.id} className="px-6 py-3 flex items-start justify-between gap-4 text-xs">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {t.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-[#2D161E]">
                        <span className="font-mono text-[#DB2777] mr-2">{t.id}</span>
                        {t.name}
                      </p>
                      <p className="text-[#6F4C58] mt-0.5">{t.detail}</p>
                    </div>
                  </div>
                  <span className="font-mono text-[#946E7B] tabular-nums shrink-0">{t.durationMs} ms</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-[#6F4C58] space-y-3">
              <p>Click &quot;Run 12-Case QA Suite&quot; above to execute live end-to-end verification tests.</p>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: JAVA / PYTHON / POSTGRES CODEBASE */}
      {activeTab === 'codebase' && <RepositoryExplorerView />}
    </div>
  );
};

export const RepositoryExplorerView: React.FC = () => {
  const [files, setFiles] = useState<ProjectFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [content, setContent] = useState<string>('');
  const [loadingContent, setLoadingContent] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .getProjectFiles()
      .then((res) => {
        setFiles(res.files);
        if (res.files.length > 0) {
          const defaultFile =
            res.files.find((f) => f.path.endsWith('postgres_schema.sql')) ||
            res.files.find((f) => f.path.endsWith('BankingDesktopApp.java')) ||
            res.files[0];
          setSelectedPath(defaultFile.path);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedPath) return;
    setLoadingContent(true);
    api
      .getProjectFileContent(selectedPath)
      .then((res) => setContent(res.content))
      .catch(() => setContent('Unable to read file content.'))
      .finally(() => setLoadingContent(false));
  }, [selectedPath]);

  const handleCopy = () => {
    if (!content) return;
    navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleDownload = () => {
    if (!content || !selectedPath) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedPath.split('/').pop() || 'source.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const grouped = files.reduce<Record<string, ProjectFileEntry[]>>((acc, file) => {
    acc[file.category] = acc[file.category] || [];
    acc[file.category].push(file);
    return acc;
  }, {});

  return (
    <div className="space-y-4 min-w-0">
      <div>
        <h2 className="font-display text-lg font-semibold text-[#2D161E]">
          Java Swing + Python FastAPI + PostgreSQL Production Schema
        </h2>
        <p className="mt-0.5 text-xs text-[#6F4C58]">
          Standalone companion files under{' '}
          <span className="font-mono text-[#DB2777]">/intelligent-fraud-detection</span> including PostgreSQL 15+
          Indian banking DDL, Java 17 Swing client, and Python Scikit-learn FastAPI microservice.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-[#F3DCE5] rounded-2xl p-4 space-y-4 min-w-0">
          {Object.entries(grouped).map(([category, items]) => (
            <div key={category}>
              <p className="px-2 text-xs font-semibold text-[#946E7B] mb-1.5">{category}</p>
              <div className="space-y-0.5">
                {items.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => setSelectedPath(item.path)}
                    className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition-all ${
                      selectedPath === item.path
                        ? 'bg-gradient-to-r from-[#DC2626] to-[#EC4899] text-white font-semibold shadow-xs'
                        : 'text-[#2D161E] hover:bg-[#FFF0F6]'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate min-w-0">
                      <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <span className="truncate font-mono">{item.path.split('/').pop()}</span>
                    </span>
                    <span className="font-mono text-[11px] opacity-75 shrink-0 tabular-nums">
                      {(item.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-8 bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden min-w-0">
          <div className="px-5 py-3.5 border-b border-[#F3DCE5] bg-[#FFF9FB] flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-xs text-[#2D161E] truncate">
              intelligent-fraud-detection/{selectedPath}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="px-3 py-1.5 rounded-lg border border-[#F3DCE5] bg-white hover:bg-[#FFF0F6] text-xs font-medium text-[#2D161E] flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5 text-[#DB2777]" />
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#16A34A] to-[#15803D] hover:opacity-95 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </div>
          </div>
          <pre className="p-5 bg-[#FFFDFD] text-[#2D161E] font-mono text-xs leading-relaxed overflow-x-auto max-h-[600px]">
            {loadingContent ? 'Loading source file...' : content}
          </pre>
        </div>
      </div>
    </div>
  );
};
