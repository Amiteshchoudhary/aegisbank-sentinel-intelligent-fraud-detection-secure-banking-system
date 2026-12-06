import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  UserCog,
  X,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, setAuthToken } from './api';
import { signOutFirebase, subscribeInitialFirebaseUser } from './firebase';
import { AccountManagementView } from './components/AccountManagementView';
import { AdminMonitoringView } from './components/AdminAndRepoView';
import { AuthScreen } from './components/AuthScreen';
import { FraudMlDashboardView } from './components/FraudMlDashboardView';
import {
  AmbientBackdrop,
  AnimatedCounter,
  AppErrorBoundary,
  DashboardSkeleton,
  ToastNotification,
  TransactionDetailModal,
} from './components/MotionPrimitives';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { SecondaryOtpModal } from './components/SecondaryOtpModal';
import { TransactionMonitorTable } from './components/TransactionMonitorTable';
import { TransactionOperationsView } from './components/TransactionOperationsView';
import { useRealtimeStream } from './hooks/useRealtimeStream';
import type {
  AuthRequestRecord,
  AuthUser,
  BankAccount,
  FraudAlertRecord,
  FraudStatsResponse,
  LiveWsEvent,
  ModelInfoResponse,
  SecurityLogRecord,
  TransactionOutcome,
  TransactionRecord,
} from './types';
import { formatINR, formatIST, formatISTDateBanner, TX_TYPE_SHORT } from './utils/formatters';

type NavSection =
  | 'dashboard'
  | 'accounts'
  | 'transfer'
  | 'withdrawals'
  | 'history'
  | 'fraud_ml'
  | 'alerts'
  | 'auth_requests'
  | 'admin'
  | 'profile';

type NavGroup = 'Banking' | 'Security & ML' | 'Operations';
type NavAccent = 'pink' | 'green' | 'red' | 'yellow';
type AnalyticsPeriod = 'DAILY' | 'WEEKLY' | 'MONTHLY';
type AlertFilter = 'ALL' | 'OPEN' | 'REVIEWED' | 'RESOLVED' | 'FALSE_POSITIVE';

const NAV_ACCENT_STYLES: Record<
  NavAccent,
  {
    activeBg: string;
    activeBar: string;
    activeText: string;
    hoverRow: string;
    iconIdle: string;
    iconTileIdle: string;
    iconTileActive: string;
    iconTileHover: string;
    badge: string;
  }
> = {
  pink: {
    activeBg: 'bg-gradient-to-r from-[#FFF0F6] via-[#FFE4F0] to-[#FFF9FB] border-[#F9A8D4]',
    activeBar: 'bg-gradient-to-b from-[#EC4899] to-[#DB2777]',
    activeText: 'text-[#BE185D]',
    hoverRow: 'hover:bg-[#FFF0F6]/90 hover:text-[#BE185D]',
    iconIdle: 'text-[#DB2777]',
    iconTileIdle: 'bg-[#FFF0F6] text-[#DB2777]',
    iconTileActive: 'bg-gradient-to-br from-[#EC4899] to-[#DB2777] text-white shadow-sm',
    iconTileHover: 'group-hover:bg-[#EC4899] group-hover:text-white',
    badge: 'bg-[#FCE7F3] text-[#BE185D]',
  },
  green: {
    activeBg: 'bg-gradient-to-r from-[#F0FDF4] via-[#DCFCE7]/85 to-[#FFFFFF] border-[#86EFAC]',
    activeBar: 'bg-gradient-to-b from-[#22C55E] to-[#15803D]',
    activeText: 'text-[#15803D]',
    hoverRow: 'hover:bg-[#F0FDF4] hover:text-[#15803D]',
    iconIdle: 'text-[#16A34A]',
    iconTileIdle: 'bg-[#F0FDF4] text-[#16A34A]',
    iconTileActive: 'bg-gradient-to-br from-[#22C55E] to-[#15803D] text-white shadow-sm',
    iconTileHover: 'group-hover:bg-[#16A34A] group-hover:text-white',
    badge: 'bg-[#DCFCE7] text-[#15803D]',
  },
  red: {
    activeBg: 'bg-gradient-to-r from-[#FEF2F2] via-[#FEE2E2]/85 to-[#FFF5F8] border-[#FCA5A5]',
    activeBar: 'bg-gradient-to-b from-[#EF4444] to-[#DC2626]',
    activeText: 'text-[#B91C1C]',
    hoverRow: 'hover:bg-[#FEF2F2] hover:text-[#B91C1C]',
    iconIdle: 'text-[#DC2626]',
    iconTileIdle: 'bg-[#FEF2F2] text-[#DC2626]',
    iconTileActive: 'bg-gradient-to-br from-[#EF4444] to-[#DC2626] text-white shadow-sm',
    iconTileHover: 'group-hover:bg-[#DC2626] group-hover:text-white',
    badge: 'bg-[#FEE2E2] text-[#DC2626]',
  },
  yellow: {
    activeBg: 'bg-gradient-to-r from-[#FEFCE8] via-[#FEF08A]/55 to-[#FFFFFF] border-[#FDE047]',
    activeBar: 'bg-gradient-to-b from-[#EAB308] to-[#CA8A04]',
    activeText: 'text-[#A16207]',
    hoverRow: 'hover:bg-[#FEFCE8] hover:text-[#A16207]',
    iconIdle: 'text-[#CA8A04]',
    iconTileIdle: 'bg-[#FEFCE8] text-[#CA8A04]',
    iconTileActive: 'bg-gradient-to-br from-[#FACC15] to-[#CA8A04] text-white shadow-sm',
    iconTileHover: 'group-hover:bg-[#EAB308] group-hover:text-white',
    badge: 'bg-[#FEF08A] text-[#854D0E]',
  },
};

const NAV_GROUP_DOT: Record<NavGroup, string> = {
  Banking: 'bg-[#EC4899]',
  'Security & ML': 'bg-[#DC2626]',
  Operations: 'bg-[#16A34A]',
};

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: NavGroup;
  accent: NavAccent;
}[] = [
  { id: 'dashboard', label: 'Customer Dashboard', icon: LayoutDashboard, group: 'Banking', accent: 'pink' },
  { id: 'accounts', label: 'Account Management', icon: CreditCard, group: 'Banking', accent: 'green' },
  { id: 'transfer', label: 'UPI & Money Transfer', icon: ArrowLeftRight, group: 'Banking', accent: 'red' },
  { id: 'withdrawals', label: 'Withdrawals & Deposits', icon: Banknote, group: 'Banking', accent: 'yellow' },
  { id: 'history', label: 'Transaction History', icon: History, group: 'Banking', accent: 'pink' },
  { id: 'fraud_ml', label: 'Fraud Detection ML', icon: Activity, group: 'Security & ML', accent: 'pink' },
  { id: 'alerts', label: 'Security Alerts', icon: ShieldAlert, group: 'Security & ML', accent: 'red' },
  { id: 'auth_requests', label: 'OTP Authentication', icon: KeyRound, group: 'Security & ML', accent: 'yellow' },
  { id: 'admin', label: 'Admin & Analytics', icon: TerminalSquare, group: 'Operations', accent: 'green' },
  { id: 'profile', label: 'Profile & Settings', icon: UserCog, group: 'Operations', accent: 'pink' },
];

const NAV_GROUPS: NavGroup[] = ['Banking', 'Security & ML', 'Operations'];

function MainApp() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [alerts, setAlerts] = useState<FraudAlertRecord[]>([]);
  const [authRequests, setAuthRequests] = useState<AuthRequestRecord[]>([]);
  const [logs, setLogs] = useState<SecurityLogRecord[]>([]);
  const [modelInfo, setModelInfo] = useState<ModelInfoResponse | null>(null);
  const [fraudStats, setFraudStats] = useState<FraudStatsResponse | null>(null);
  const [initialLoading, setInitialLoading] = useState(false);
  const [authRestoring, setAuthRestoring] = useState(true);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [analyticsPeriod, setAnalyticsPeriod] = useState<AnalyticsPeriod>('DAILY');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('ALL');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<NavGroup, boolean>>({
    Banking: true,
    'Security & ML': true,
    Operations: true,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [toast, setToast] = useState<{
    id: number;
    type: 'success' | 'warning' | 'error';
    title: string;
    message: string;
  } | null>(null);

  const [activeOtpChallenge, setActiveOtpChallenge] = useState<{
    authRequest: AuthRequestRecord;
    riskFactors?: { feature: string; value: string; impact: 'HIGH' | 'MEDIUM' | 'LOW'; contributionPoints?: number }[];
  } | null>(null);

  const showToast = useCallback(
    (type: 'success' | 'warning' | 'error', title: string, message: string) => {
      const id = Date.now();
      setToast({ id, type, title, message });
      window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 4500);
    },
    []
  );

  const refreshWorkspace = useCallback(async (currentUser: AuthUser | null, isInitial = false) => {
    if (!currentUser) return;
    if (isInitial) setInitialLoading(true);
    const scope = currentUser.role === 'ADMIN' ? 'all' : 'mine';
    try {
      const [accRes, txRes, alertRes, authRes, logRes, mlRes, statsRes] = await Promise.all([
        api.getAccounts(),
        api.getTransactions(scope),
        api.getAlerts(),
        api.getAuthRequests(scope),
        api.getSecurityLogs(),
        api.getModelInfo(),
        api.getFraudStats(),
      ]);
      setAccounts(accRes.accounts);
      setTransactions(txRes.transactions);
      setAlerts(alertRes.alerts);
      setAuthRequests(authRes.authRequests);
      setLogs(logRes.logs);
      setModelInfo(mlRes);
      setFraudStats(statsRes);
    } catch {
      // Background refresh failure handled quietly
    } finally {
      if (isInitial) setInitialLoading(false);
    }
  }, []);

  const handleLiveEvent = useCallback(
    (event: LiveWsEvent) => {
      if (!user) return;
      refreshWorkspace(user, false);
      if (event.type === 'ml:updated') {
        showToast('success', 'ML Model Synchronized', 'Live Random Forest thresholds or weights were updated.');
      }
    },
    [user, refreshWorkspace, showToast]
  );

  const { status: wsStatus } = useRealtimeStream(Boolean(user), handleLiveEvent);

  useEffect(() => {
    if (user) {
      refreshWorkspace(user, true);
    }
  }, [user, refreshWorkspace]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.avatarUrl]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeNav]);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeInitialFirebaseUser(async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        setAuthRestoring(false);
        return;
      }
      try {
        const idToken = await fbUser.getIdToken();
        const res = await api.googleLogin({ idToken });
        if (!active) return;
        setAuthToken(res.token);
        setUser(res.user);
        setAccounts(res.accounts);
      } catch {
        // Stale or revoked Firebase session — fall back cleanly to Sign In screen
        await signOutFirebase();
      } finally {
        if (active) setAuthRestoring(false);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (active) setAuthRestoring(false);
    }, 3500);

    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, []);

  const handleAuthenticated = (
    token: string,
    authedUser: AuthUser,
    initialAccounts: BankAccount[],
    meta?: { provider?: 'GOOGLE' | 'LOCAL' | 'DEMO'; isNewUser?: boolean }
  ) => {
    setAuthToken(token);
    setUser(authedUser);
    setAccounts(initialAccounts);
    setActiveNav('dashboard');
    if (meta?.provider === 'GOOGLE') {
      showToast(
        'success',
        meta.isNewUser ? 'Google Account Ready' : 'Signed In with Google',
        meta.isNewUser
          ? `Namaste, ${authedUser.fullName}. Your INR Savings & Salary accounts are ready.`
          : `Welcome back, ${authedUser.fullName}. Real-time fraud protection is active.`
      );
    } else {
      showToast(
        'success',
        'Authenticated Session Active',
        `Namaste, ${authedUser.fullName}. Real-time Indian fraud protection is active.`
      );
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore logout network error
    }
    await signOutFirebase();
    setAuthToken(null);
    setUser(null);
    setAccounts([]);
    setTransactions([]);
    setAlerts([]);
    setAuthRequests([]);
    setLogs([]);
    setActiveOtpChallenge(null);
    setNotifOpen(false);
  };

  const handleTransactionComplete = (outcome: TransactionOutcome) => {
    refreshWorkspace(user);
    if (outcome.authRequest) {
      showToast(
        'warning',
        'High-Risk Transaction Held for OTP',
        `${TX_TYPE_SHORT[outcome.transaction.txType]} ${formatINR(outcome.transaction.amount)} scored ${outcome.prediction.riskScore.toFixed(1)}/100. Verify OTP to settle.`
      );
      setActiveOtpChallenge({
        authRequest: outcome.authRequest,
        riskFactors: outcome.prediction.topRiskFactors,
      });
    } else {
      showToast(
        'success',
        `${TX_TYPE_SHORT[outcome.transaction.txType]} Completed`,
        `Ref ${outcome.transaction.referenceId} · Risk ${outcome.prediction.riskScore.toFixed(1)}/100 (${outcome.prediction.riskCategory}) · Balance ${formatINR(outcome.updatedBalance)}.`
      );
    }
  };

  const handleResolveAlert = async (alertId: number, status: 'REVIEWED' | 'RESOLVED' | 'FALSE_POSITIVE') => {
    await api.updateAlertStatus(alertId, status);
    refreshWorkspace(user);
    showToast('success', 'Security Alert Updated', `Alert #${alertId} marked as ${status.replace('_', ' ')}.`);
  };

  const handleRejectOtpDirect = async (req: AuthRequestRecord) => {
    await api.cancelAuthRequest(req.id);
    refreshWorkspace(user);
    showToast(
      'warning',
      'Transaction Blocked',
      `${TX_TYPE_SHORT[req.txType || 'IMPS']} ${formatINR(req.amount ?? 0)} declined and permanently blocked.`
    );
  };

  const totalBalance = useMemo(() => accounts.reduce((sum, a) => sum + a.balance, 0), [accounts]);
  const pendingAuthList = useMemo(() => authRequests.filter((r) => r.status === 'PENDING'), [authRequests]);
  const openAlertsList = useMemo(() => alerts.filter((a) => a.alertStatus === 'OPEN'), [alerts]);
  const totalNotifs = pendingAuthList.length + openAlertsList.length;

  const isDemoAccount = useMemo(
    () => Boolean(user && (user.email.endsWith('@aegisbank.sim') || user.fullName.includes('Demo'))),
    [user]
  );

  const formattedTodayIst = useMemo(() => formatISTDateBanner(new Date()), []);

  const userInitials = useMemo(() => {
    if (!user) return 'AB';
    return user.fullName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  }, [user]);

  const activitySeries = useMemo(() => {
    const daily = fraudStats?.dailyRiskTrend ?? [];
    if (analyticsPeriod === 'DAILY') {
      return daily.slice(-14).map((d) => ({
        label: d.label,
        volume: Math.round(d.totalVolume ?? 0),
        txCount: d.transactionCount,
        avgRisk: d.avgRiskScore ?? 0,
      }));
    }
    if (analyticsPeriod === 'WEEKLY') {
      const buckets: { label: string; volume: number; txCount: number; riskSum: number; riskDays: number }[] = [];
      for (let i = 0; i < daily.length; i += 7) {
        const chunk = daily.slice(i, i + 7);
        if (chunk.length === 0) continue;
        const label = `${chunk[0].label}–${chunk[chunk.length - 1].label}`;
        const volume = chunk.reduce((s, x) => s + (x.totalVolume ?? 0), 0);
        const txCount = chunk.reduce((s, x) => s + x.transactionCount, 0);
        const riskChunks = chunk.filter((x) => x.avgRiskScore !== null);
        const riskSum = riskChunks.reduce((s, x) => s + (x.avgRiskScore ?? 0), 0);
        buckets.push({ label, volume: Math.round(volume), txCount, riskSum, riskDays: riskChunks.length });
      }
      return buckets.map((b) => ({
        label: b.label,
        volume: b.volume,
        txCount: b.txCount,
        avgRisk: b.riskDays > 0 ? Number((b.riskSum / b.riskDays).toFixed(1)) : 0,
      }));
    }
    const monthMap = new Map<string, { volume: number; txCount: number; riskSum: number }>();
    for (const tx of transactions) {
      const monthKey = (tx.createdAt || '').slice(0, 7) || 'Current';
      const curr = monthMap.get(monthKey) || { volume: 0, txCount: 0, riskSum: 0 };
      curr.volume += tx.amount;
      curr.txCount += 1;
      curr.riskSum += tx.riskScore;
      monthMap.set(monthKey, curr);
    }
    return Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, val]) => ({
        label: monthKey,
        volume: Math.round(val.volume),
        txCount: val.txCount,
        avgRisk: val.txCount > 0 ? Number((val.riskSum / val.txCount).toFixed(1)) : 0,
      }));
  }, [fraudStats, transactions, analyticsPeriod]);

  const filteredAlerts = useMemo(() => {
    if (alertFilter === 'ALL') return alerts;
    return alerts.filter((a) => a.alertStatus === alertFilter);
  }, [alerts, alertFilter]);

  if (!user) {
    if (authRestoring) {
      return (
        <div className="min-h-screen bg-[#FFF9FB] flex flex-col items-center justify-center p-6 text-[#2D161E]">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#DC2626] to-[#EC4899] flex items-center justify-center shadow-md mb-4">
            <ShieldCheck className="w-6 h-6 text-white animate-pulse" />
          </div>
          <p className="font-display font-bold text-base">AegisBank Sentinel</p>
          <p className="mt-1 text-xs text-[#6F4C58]">Verifying secure banking session...</p>
        </div>
      );
    }
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const currentNavMeta = NAV_ITEMS.find((i) => i.id === activeNav) || NAV_ITEMS[0];

  const toggleGroup = (group: NavGroup) => {
    setExpandedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  return (
    <div className="h-screen overflow-hidden flex bg-[#FFF9FB] text-[#2D161E] relative">
      <AmbientBackdrop />
      <ToastNotification toast={toast} onDismiss={() => setToast(null)} />

      {/* Desktop Full-Height Pinned Sidebar — Zero Scrollbar, Multi-Color Semantic Hover Accents */}
      <aside
        className={`hidden lg:flex lg:flex-col h-full z-20 shrink-0 bg-gradient-to-b from-[#FFFFFF] via-[#FFFFFF] to-[#FFF7FA] border-r border-[#F3DCE5] shadow-[4px_0_24px_-16px_rgba(219,39,119,0.16)] transition-[width] duration-300 ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[258px]'
        }`}
      >
        <div className="h-14 px-4 border-b border-[#F3DCE5] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <motion.div
              whileHover={{ rotate: 6, scale: 1.06 }}
              className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#DC2626] via-[#E11D48] to-[#EC4899] flex items-center justify-center shadow-md shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-white" />
            </motion.div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="font-display font-bold text-sm text-[#2D161E] tracking-tight truncate">
                  AegisBank Sentinel
                </p>
                <p className="text-[10px] text-[#DB2777] font-semibold truncate">Indian Banking · ML Guard</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-[#946E7B] hover:text-[#DB2777] hover:bg-[#FFF0F6] transition-colors shrink-0"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 px-2.5 py-2.5 space-y-2 overflow-y-auto no-scrollbar">
          {NAV_GROUPS.map((group) => {
            const isExpanded = sidebarCollapsed || expandedGroups[group];
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group}>
                {!sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group)}
                    className="w-full px-2 mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#946E7B] hover:text-[#2D161E] transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${NAV_GROUP_DOT[group]}`} />
                      <span>{group}</span>
                    </span>
                    <ChevronDown
                      className={`w-3 h-3 transition-transform duration-200 ${
                        expandedGroups[group] ? 'rotate-0' : '-rotate-90'
                      }`}
                    />
                  </button>
                )}

                {isExpanded && (
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const Icon = item.icon;
                      const active = activeNav === item.id;
                      const style = NAV_ACCENT_STYLES[item.accent];
                      const countVal =
                        item.id === 'auth_requests' && pendingAuthList.length > 0
                          ? pendingAuthList.length
                          : item.id === 'alerts' && openAlertsList.length > 0
                            ? openAlertsList.length
                            : null;

                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          whileHover={sidebarCollapsed ? { scale: 1.04 } : { x: 3 }}
                          whileTap={{ scale: 0.985 }}
                          transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                          title={sidebarCollapsed ? item.label : undefined}
                          onClick={() => setActiveNav(item.id)}
                          className={`relative w-full px-2 py-1.5 rounded-xl text-xs font-medium flex items-center ${
                            sidebarCollapsed ? 'justify-center' : 'justify-between'
                          } gap-2 transition-colors whitespace-nowrap group ${
                            active ? `${style.activeText} font-semibold` : `text-[#5C3A47] ${style.hoverRow}`
                          }`}
                        >
                          {active && (
                            <>
                              <motion.div
                                layoutId="activeNavBg"
                                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                className={`absolute inset-0 rounded-xl border shadow-2xs ${style.activeBg}`}
                              />
                              {!sidebarCollapsed && (
                                <motion.span
                                  layoutId="activeNavBar"
                                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                  className={`absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full ${style.activeBar}`}
                                />
                              )}
                            </>
                          )}
                          <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200 group-hover:scale-105 ${
                                active ? style.iconTileActive : `${style.iconTileIdle} ${style.iconTileHover}`
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </span>
                            {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                          </span>
                          {!sidebarCollapsed && countVal !== null && (
                            <span
                              className={`relative z-10 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${style.badge}`}
                            >
                              {countVal}
                            </span>
                          )}
                        </motion.button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Compact Luminous Sidebar Footer */}
        <div className="px-3.5 py-2.5 border-t border-[#F3DCE5] shrink-0 space-y-2 bg-gradient-to-r from-[#FFFDFD] to-[#FFF5F9]">
          {!sidebarCollapsed && (
            <>
              <div className="pb-2 border-b border-[#F8E9EE] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[#946E7B]">Available INR</p>
                  <p className="font-mono text-xs font-bold text-[#16A34A] tabular-nums truncate">
                    {formatINR(totalBalance)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[#946E7B]">ML Guard</p>
                  <p className="text-[11px] font-bold text-[#DB2777] inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse" />
                    <span>{modelInfo?.serviceAvailable === false ? 'Offline' : 'Active'}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveNav('profile')}
                className="w-full text-left py-0.5 rounded-lg hover:bg-[#FFF0F6]/80 px-1 -mx-1 transition-colors"
              >
                <p className="text-xs font-semibold text-[#2D161E] truncate">{user.fullName}</p>
                <p className="text-[10px] text-[#6F4C58] truncate">
                  {user.role === 'ADMIN' ? 'Security Admin' : user.homeCity} · {user.email}
                </p>
              </button>
            </>
          )}
          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            className="w-full py-1.5 px-3 rounded-xl bg-gradient-to-r from-[#FEF2F2] to-[#FFF0F6] hover:from-[#DC2626] hover:to-[#EC4899] text-[#DC2626] hover:text-white border border-red-200/80 hover:border-transparent text-xs font-semibold flex items-center justify-center gap-2 transition-all duration-200"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </motion.button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer (Crisp White) */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 lg:hidden flex"
          >
            <motion.div
              initial={{ x: -270 }}
              animate={{ x: 0 }}
              exit={{ x: -270 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="w-68 bg-white text-[#2D161E] flex flex-col h-full shadow-2xl border-r border-[#F3DCE5]"
            >
              <div className="px-5 py-4 border-b border-[#F3DCE5] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#DC2626] to-[#EC4899] flex items-center justify-center">
                    <ShieldCheck className="w-4 h-4 text-white" />
                  </div>
                  <span className="font-display font-bold text-sm">AegisBank Sentinel</span>
                </div>
                <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation">
                  <X className="w-5 h-5 text-[#6F4C58]" />
                </button>
              </div>
              <div className="flex-1 p-3 space-y-1 overflow-y-auto no-scrollbar">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  const style = NAV_ACCENT_STYLES[item.accent];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveNav(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2.5 transition-colors border ${
                        active
                          ? `${style.activeBg} ${style.activeText} font-semibold`
                          : `border-transparent text-[#5C3A47] ${style.hoverRow}`
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                          active ? style.iconTileActive : style.iconTileIdle
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="p-4 border-t border-[#F3DCE5]">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#FEF2F2] text-xs font-semibold text-[#DC2626] flex items-center justify-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </motion.div>
            <div className="flex-1 bg-[#881337]/25 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Shell (Pinned Top Bar + Independently Scrollable Workspace) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative z-10">
        {/* Clean Light Top Bar */}
        <header className="h-16 z-30 bg-white/95 backdrop-blur-md border-b border-[#F3DCE5] px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1.5 rounded-lg text-[#6F4C58] hover:bg-[#FFF0F6]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#946E7B] truncate min-w-0">
              <span className="font-semibold text-[#2D161E] whitespace-nowrap">{currentNavMeta.group}</span>
              <span aria-hidden="true">/</span>
              <span className="text-[#6F4C58] truncate">{currentNavMeta.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 text-[11px] font-mono text-[#6F4C58]">
              <Radio
                className={`w-3.5 h-3.5 ${
                  wsStatus === 'connected'
                    ? 'text-[#16A34A]'
                    : wsStatus === 'reconnecting'
                      ? 'text-[#CA8A04]'
                      : 'text-[#946E7B]'
                }`}
              />
              <span>{wsStatus === 'connected' ? 'WS Live' : wsStatus === 'reconnecting' ? 'Reconnecting' : 'Sync'}</span>
            </div>

            {/* Interactive Notifications Popover */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Open security notifications"
                className="relative p-2 rounded-xl text-[#6F4C58] hover:bg-[#FFF0F6] hover:text-[#2D161E] transition-colors"
              >
                <Bell className="w-4 h-4" />
                {totalNotifs > 0 && (
                  <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#DC2626] text-white font-mono text-[10px] font-bold flex items-center justify-center">
                    {totalNotifs}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white border border-[#F3DCE5] rounded-2xl shadow-xl overflow-hidden z-50"
                  >
                    <div className="px-4 py-3 bg-gradient-to-r from-[#DC2626] to-[#EC4899] text-white flex items-center justify-between text-xs">
                      <span className="font-semibold">Security Notifications</span>
                      <span className="font-mono text-[#FEF08A] tabular-nums">{totalNotifs} active</span>
                    </div>
                    <div className="divide-y divide-[#F8E9EE] max-h-72 overflow-y-auto text-xs">
                      {pendingAuthList.map((req) => (
                        <button
                          key={`otp-${req.id}`}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            setActiveOtpChallenge({ authRequest: req });
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-yellow-50/70 transition-colors"
                        >
                          <p className="font-semibold text-[#CA8A04]">Pending OTP Verification</p>
                          <p className="mt-0.5 text-[#6F4C58]">
                            {TX_TYPE_SHORT[req.txType || 'IMPS']} {formatINR(req.amount ?? 0)} held · Click to verify
                          </p>
                        </button>
                      ))}
                      {openAlertsList.slice(0, 5).map((al) => (
                        <button
                          key={`al-${al.id}`}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            setActiveNav('alerts');
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-[#FFF5F8] transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#2D161E]">
                              {al.txType ? TX_TYPE_SHORT[al.txType] : 'TX'} {formatINR(al.amount ?? 0)}
                            </span>
                            <span
                              className={`font-mono font-semibold ${
                                al.riskCategory === 'HIGH' ? 'text-[#DC2626]' : 'text-[#CA8A04]'
                              }`}
                            >
                              {al.riskScore.toFixed(1)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[#6F4C58] line-clamp-1">{al.reasonSummary}</p>
                        </button>
                      ))}
                      {totalNotifs === 0 && (
                        <div className="px-4 py-6 text-center text-[#6F4C58]">
                          All clear — no pending OTP challenges or open fraud alerts.
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Clean Unboxed User Avatar Trigger */}
            <button
              type="button"
              onClick={() => setActiveNav('profile')}
              className="hidden sm:flex items-center gap-2 py-1 px-1.5 rounded-xl hover:bg-[#FFF0F6] transition-colors"
            >
              {user.avatarUrl && user.avatarUrl.startsWith('https://') && !avatarLoadError ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarLoadError(true)}
                  className="w-7 h-7 rounded-full object-cover border border-[#FBCFE8]"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#DC2626] to-[#EC4899] text-white font-display font-bold text-xs flex items-center justify-center">
                  {userInitials}
                </div>
              )}
              <span className="text-xs font-semibold text-[#2D161E] max-w-[120px] truncate">{user.fullName}</span>
            </button>

            <motion.button
              whileHover={{ y: -1, scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={() => setActiveNav('transfer')}
              className="btn-sheen py-2 px-4 rounded-xl bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] text-white text-xs font-semibold shadow-md hover:shadow-lg transition-shadow whitespace-nowrap shrink-0"
            >
              Send UPI / IMPS
            </motion.button>
          </div>
        </header>

        {/* Main Viewport (Independently Scrollable with Sleek Rose Scrollbar) */}
        <main ref={mainScrollRef} className="flex-1 overflow-y-auto overflow-x-hidden min-w-0 rose-scrollbar">
          <div className="p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto min-w-0">
          {initialLoading ? (
            <DashboardSkeleton />
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeNav}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="min-w-0"
              >
                {/* 1. CUSTOMER DASHBOARD */}
                {activeNav === 'dashboard' && (
                  <div className="space-y-6 min-w-0">
                    {/* Bright Editorial Welcome Hero (White · True Pink · Soft Yellow · Green · Red) */}
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#FFFFFF] via-[#FFF0F6] to-[#FEF9C3]/65 border border-[#F3DCE5] p-6 sm:p-7">
                      {/* Crisp Geometric Editorial SVG Accent */}
                      <svg
                        className="pointer-events-none absolute right-0 top-0 h-full w-72 opacity-50"
                        viewBox="0 0 280 180"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle cx="240" cy="30" r="110" stroke="#FBCFE8" strokeWidth="1.5" />
                        <circle cx="240" cy="30" r="76" stroke="#FDE047" strokeWidth="1.5" />
                        <circle cx="240" cy="30" r="42" stroke="#86EFAC" strokeWidth="1.5" />
                      </svg>
                      <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#6F4C58]">
                            <span>{formattedTodayIst}</span>
                            <span className="text-[#E5C6D2]">·</span>
                            <span className="inline-flex items-center gap-1 text-[#16A34A] font-semibold">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>
                                Protection: {pendingAuthList.length > 0 ? 'OTP Verification Pending' : 'Active'}
                              </span>
                            </span>
                            {isDemoAccount && (
                              <>
                                <span className="text-[#E5C6D2]">·</span>
                                <span className="font-mono font-semibold text-[#CA8A04]">DEMO DATA · SANDBOX</span>
                              </>
                            )}
                          </div>
                          <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#2D161E]">
                            Welcome back, {user.fullName}
                          </h1>
                          <p className="mt-1.5 text-xs sm:text-sm text-[#6F4C58] max-w-2xl">
                            Every UPI, IMPS, NEFT, RTGS, ATM, and Card transaction is scored in real time by the
                            12-feature Random Forest model with automatic OTP holds on high-risk activity.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                          <motion.button
                            whileHover={{ y: -2, scale: 1.02 }}
                            whileTap={{ scale: 0.97 }}
                            type="button"
                            onClick={() => setActiveNav('transfer')}
                            className="btn-sheen py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] text-white text-xs font-semibold shadow-md hover:shadow-lg transition-shadow flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            <span>UPI / IMPS / RTGS</span>
                          </motion.button>
                          <motion.button
                            whileHover={{ y: -2, scale: 1.02 }}
                            whileTap={{ scale: 0.97 }}
                            type="button"
                            onClick={() => setActiveNav('withdrawals')}
                            className="py-2.5 px-4 rounded-xl bg-[#F0FDF4] hover:bg-[#16A34A] border border-green-300 hover:border-[#16A34A] text-[#15803D] hover:text-white text-xs font-semibold shadow-xs transition-all duration-200 flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            <span>ATM / Card / Deposit</span>
                          </motion.button>
                        </div>
                      </div>
                    </div>

                    {/* Pending OTP Banner */}
                    {pendingAuthList.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-2xl bg-[#FEFCE8] border border-yellow-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3">
                          <KeyRound className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                          <div className="text-xs">
                            <p className="font-semibold text-[#2D161E]">
                              {pendingAuthList.length} High-Risk Transaction{pendingAuthList.length > 1 ? 's' : ''} Held
                              for Secondary OTP Verification
                            </p>
                            <p className="mt-0.5 text-[#6F4C58]">
                              Held funds have not been debited yet. Verify the sandbox OTP to release funds or reject to
                              permanently block.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveOtpChallenge({ authRequest: pendingAuthList[0] })}
                          className="py-2 px-4 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          Verify Pending OTP
                        </button>
                      </motion.div>
                    )}

                    {/* Luminous Multi-Color Architectural 4-Column Metric Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                      <motion.button
                        whileHover={{
                          scale: 1.025,
                          y: -3,
                          boxShadow:
                            '0 14px 30px -10px rgba(236, 72, 153, 0.22), 0 6px 14px -6px rgba(45, 22, 30, 0.08)',
                        }}
                        whileTap={{ scale: 0.99 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        type="button"
                        onClick={() => setActiveNav('accounts')}
                        className="group text-left p-6 bg-white border border-[#F3DCE5] hover:border-[#F9A8D4] rounded-2xl shadow-xs hover:bg-gradient-to-br hover:from-[#FFF0F6] hover:to-[#FFFFFF] transition-colors duration-200 min-w-0 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EC4899]/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-1.5 w-10 group-hover:w-20 rounded-full bg-gradient-to-r from-[#DC2626] to-[#EC4899] transition-all duration-300" />
                          <span className="w-7 h-7 rounded-lg bg-[#FFF0F6] text-[#DB2777] group-hover:bg-[#EC4899] group-hover:text-white flex items-center justify-center transition-colors duration-200">
                            <CreditCard className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <p className="mt-3 text-xs font-medium text-[#6F4C58]">Total Account Balance</p>
                        <p className="mt-1.5 text-2xl sm:text-[28px] font-bold tracking-tight text-[#2D161E] group-hover:text-[#BE185D] transition-colors truncate">
                          <AnimatedCounter value={totalBalance} prefix="₹" decimals={2} />
                        </p>
                        <p className="mt-1.5 text-xs text-[#DB2777] font-medium truncate">
                          Across {accounts.length} Indian INR account{accounts.length === 1 ? '' : 's'}
                        </p>
                      </motion.button>

                      <motion.button
                        whileHover={{
                          scale: 1.025,
                          y: -3,
                          boxShadow:
                            '0 14px 30px -10px rgba(22, 163, 74, 0.2), 0 6px 14px -6px rgba(45, 22, 30, 0.08)',
                        }}
                        whileTap={{ scale: 0.99 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        type="button"
                        onClick={() => setActiveNav('history')}
                        className="group text-left p-6 bg-white border border-[#F3DCE5] hover:border-green-300 rounded-2xl shadow-xs hover:bg-gradient-to-br hover:from-[#F0FDF4] hover:to-[#FFFFFF] transition-colors duration-200 min-w-0 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-1.5 w-10 group-hover:w-20 rounded-full bg-gradient-to-r from-[#22C55E] to-[#15803D] transition-all duration-300" />
                          <span className="w-7 h-7 rounded-lg bg-[#F0FDF4] text-[#16A34A] group-hover:bg-[#16A34A] group-hover:text-white flex items-center justify-center transition-colors duration-200">
                            <History className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <p className="mt-3 text-xs font-medium text-[#6F4C58]">Total &amp; Settled Transactions</p>
                        <p className="mt-1.5 text-2xl sm:text-[28px] font-bold tracking-tight text-[#16A34A]">
                          <AnimatedCounter value={fraudStats?.totalTransactions ?? transactions.length} />
                        </p>
                        <p className="mt-1.5 text-xs text-[#6F4C58] truncate">
                          {fraudStats?.successfulTransactions ?? 0} settled · Vol{' '}
                          {formatINR(fraudStats?.totalVolumeInr ?? 0, false)}
                        </p>
                      </motion.button>

                      <motion.button
                        whileHover={{
                          scale: 1.025,
                          y: -3,
                          boxShadow:
                            '0 14px 30px -10px rgba(234, 179, 8, 0.24), 0 6px 14px -6px rgba(45, 22, 30, 0.08)',
                        }}
                        whileTap={{ scale: 0.99 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        type="button"
                        onClick={() => setActiveNav('alerts')}
                        className="group text-left p-6 bg-white border border-[#F3DCE5] hover:border-yellow-300 rounded-2xl shadow-xs hover:bg-gradient-to-br hover:from-[#FEFCE8] hover:to-[#FFFFFF] transition-colors duration-200 min-w-0 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-1.5 w-10 group-hover:w-20 rounded-full bg-gradient-to-r from-[#FACC15] to-[#CA8A04] transition-all duration-300" />
                          <span className="w-7 h-7 rounded-lg bg-[#FEFCE8] text-[#CA8A04] group-hover:bg-[#EAB308] group-hover:text-white flex items-center justify-center transition-colors duration-200">
                            <ShieldAlert className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <p className="mt-3 text-xs font-medium text-[#6F4C58]">Suspicious &amp; Blocked</p>
                        <p className="mt-1.5 text-2xl sm:text-[28px] font-bold tracking-tight text-[#CA8A04]">
                          <AnimatedCounter value={fraudStats?.suspiciousTransactions ?? openAlertsList.length} />
                        </p>
                        <p className="mt-1.5 text-xs text-[#6F4C58] truncate">
                          {fraudStats?.openAlerts ?? openAlertsList.length} open alerts ·{' '}
                          {fraudStats?.blockedTransactions ?? 0} blocked
                        </p>
                      </motion.button>

                      <motion.button
                        whileHover={{
                          scale: 1.025,
                          y: -3,
                          boxShadow:
                            '0 14px 30px -10px rgba(220, 38, 38, 0.2), 0 6px 14px -6px rgba(45, 22, 30, 0.08)',
                        }}
                        whileTap={{ scale: 0.99 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                        type="button"
                        onClick={() => setActiveNav('fraud_ml')}
                        className="group text-left p-6 bg-white border border-[#F3DCE5] hover:border-red-300 rounded-2xl shadow-xs hover:bg-gradient-to-br hover:from-[#FEF2F2] hover:to-[#FFFFFF] transition-colors duration-200 min-w-0 relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-1.5 w-10 group-hover:w-20 rounded-full bg-gradient-to-r from-[#EF4444] to-[#DC2626] transition-all duration-300" />
                          <span className="w-7 h-7 rounded-lg bg-[#FEF2F2] text-[#DC2626] group-hover:bg-[#DC2626] group-hover:text-white flex items-center justify-center transition-colors duration-200">
                            <Activity className="w-3.5 h-3.5" />
                          </span>
                        </div>
                        <p className="mt-3 text-xs font-medium text-[#6F4C58]">Live Fraud ML ROC-AUC</p>
                        <p className="mt-1.5 text-2xl sm:text-[28px] font-bold tracking-tight text-[#DC2626]">
                          {modelInfo ? (
                            <AnimatedCounter value={modelInfo.metrics.rocAuc * 100} decimals={1} suffix="%" />
                          ) : (
                            '—'
                          )}
                        </p>
                        <p className="mt-1.5 text-xs text-[#16A34A] font-medium truncate">
                          {modelInfo?.serviceAvailable ? 'Engine Online' : 'Simulated Outage'} · Acc{' '}
                          {modelInfo ? `${(modelInfo.metrics.accuracy * 100).toFixed(1)}%` : '—'}
                        </p>
                      </motion.button>
                    </div>

                    {/* Transaction Activity Graph (Daily / Weekly / Monthly) + Security Notifications */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                      <div className="xl:col-span-8 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0 card-elevate">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#F8E9EE]">
                          <div>
                            <h2 className="font-display text-base font-semibold text-[#2D161E]">
                              Transaction Volume &amp; Risk Activity
                            </h2>
                            <p className="text-xs text-[#6F4C58] mt-0.5">
                              Live Indian Rupee payment volume (₹) overlaid with average Random Forest risk score
                            </p>
                          </div>
                          <div className="inline-flex rounded-xl bg-[#FFF0F6] p-1 text-xs font-semibold shrink-0">
                            {(['DAILY', 'WEEKLY', 'MONTHLY'] as AnalyticsPeriod[]).map((period) => {
                              const active = analyticsPeriod === period;
                              return (
                                <button
                                  key={period}
                                  type="button"
                                  onClick={() => setAnalyticsPeriod(period)}
                                  className={`relative px-3 py-1 rounded-lg transition-colors ${
                                    active ? 'text-[#2D161E]' : 'text-[#6F4C58] hover:text-[#2D161E]'
                                  }`}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="dashPeriodTab"
                                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                      className="absolute inset-0 bg-white rounded-lg shadow-xs"
                                    />
                                  )}
                                  <span className="relative z-10">
                                    {period.charAt(0) + period.slice(1).toLowerCase()}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="h-64 mt-4 w-full min-w-0">
                          {activitySeries.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                              <ComposedChart data={activitySeries} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" vertical={false} />
                                <XAxis
                                  dataKey="label"
                                  tick={{ fontSize: 10, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                                  tickLine={false}
                                />
                                <YAxis
                                  yAxisId="vol"
                                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                                  tick={{ fontSize: 10, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                                  tickLine={false}
                                  axisLine={false}
                                />
                                <YAxis
                                  yAxisId="risk"
                                  orientation="right"
                                  domain={[0, 100]}
                                  tick={{ fontSize: 10, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                                  tickLine={false}
                                  axisLine={false}
                                />
                                <Tooltip
                                  content={({ active, payload }) => {
                                    if (!active || !payload || payload.length === 0) return null;
                                    const pt = payload[0].payload as {
                                      label: string;
                                      volume: number;
                                      txCount: number;
                                      avgRisk: number;
                                    };
                                    return (
                                      <div className="bg-white text-[#2D161E] px-3.5 py-2.5 rounded-xl border border-[#F3DCE5] shadow-lg text-xs font-mono space-y-0.5">
                                        <p className="text-[#DB2777] font-semibold">{pt.label}</p>
                                        <p>Volume: {formatINR(pt.volume, false)}</p>
                                        <p>Transactions: {pt.txCount}</p>
                                        <p className="text-[#CA8A04]">Avg Risk: {pt.avgRisk.toFixed(1)} / 100</p>
                                      </div>
                                    );
                                  }}
                                />
                                <Bar
                                  yAxisId="vol"
                                  dataKey="volume"
                                  fill="#EC4899"
                                  fillOpacity={0.85}
                                  radius={[6, 6, 0, 0]}
                                  maxBarSize={34}
                                />
                                <Line
                                  yAxisId="risk"
                                  type="monotone"
                                  dataKey="avgRisk"
                                  stroke="#EAB308"
                                  strokeWidth={2.5}
                                  dot={{ r: 3.5, fill: '#FFFFFF', stroke: '#CA8A04', strokeWidth: 2 }}
                                />
                              </ComposedChart>
                            </ResponsiveContainer>
                          ) : (
                            <div className="h-full flex items-center justify-center text-xs text-[#6F4C58]">
                              Submit a simulated transaction to populate activity analytics.
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Security Notifications List */}
                      <div className="xl:col-span-4 bg-white border border-[#F3DCE5] rounded-2xl p-6 flex flex-col justify-between min-w-0 card-elevate">
                        <div>
                          <div className="flex items-center justify-between pb-4 border-b border-[#F8E9EE]">
                            <h2 className="font-display text-base font-semibold text-[#2D161E]">
                              Security Notifications
                            </h2>
                            <button
                              type="button"
                              onClick={() => setActiveNav('alerts')}
                              className="text-xs font-semibold text-[#DB2777] hover:text-[#DC2626] transition-colors"
                            >
                              View All →
                            </button>
                          </div>
                          <div className="mt-2 divide-y divide-[#F8E9EE] text-xs">
                            {openAlertsList.slice(0, 4).map((al) => (
                              <motion.button
                                key={al.id}
                                type="button"
                                whileHover={{ x: 3 }}
                                onClick={() => setActiveNav('alerts')}
                                className={`w-full text-left py-3 px-2.5 -mx-2.5 rounded-xl border-l-2 border-transparent transition-all space-y-1 ${
                                  al.riskCategory === 'HIGH'
                                    ? 'hover:bg-[#FEF2F2]/80 hover:border-l-[#DC2626]'
                                    : 'hover:bg-[#FEFCE8]/85 hover:border-l-[#EAB308]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#2D161E]">
                                    {al.txType ? TX_TYPE_SHORT[al.txType] : 'TX'} · {formatINR(al.amount ?? 0)}
                                  </span>
                                  <span
                                    className={`font-mono font-semibold whitespace-nowrap ${
                                      al.riskCategory === 'HIGH' ? 'text-[#DC2626]' : 'text-[#CA8A04]'
                                    }`}
                                  >
                                    {al.riskScore.toFixed(1)} / 100
                                  </span>
                                </div>
                                <p className="text-[#6F4C58] line-clamp-2">{al.reasonSummary}</p>
                                <p className="text-[11px] font-mono text-[#946E7B]">{formatIST(al.createdAt)}</p>
                              </motion.button>
                            ))}
                            {openAlertsList.length === 0 && (
                              <div className="py-8 text-center text-[#6F4C58] space-y-1.5">
                                <ShieldCheck className="w-6 h-6 text-[#16A34A] mx-auto" />
                                <p className="font-semibold text-[#2D161E]">No Open Fraud Alerts</p>
                                <p>All recent Indian banking transactions are within safe risk thresholds.</p>
                              </div>
                            )}
                          </div>
                        </div>

                        <p className="pt-4 border-t border-[#F8E9EE] text-[11px] text-[#946E7B]">
                          Simulated sandbox environment · All INR balances &amp; OTP codes are for evaluation only.
                        </p>
                      </div>
                    </div>

                    {/* Real-Time Transaction Table */}
                    <TransactionMonitorTable
                      title="Real-Time Indian Banking Transaction Monitor"
                      subtitle="Search by reference, UPI ID, or city, filter by rail or risk tier, export CSV, or click any row for explainable ML breakdown"
                      transactions={transactions}
                      pageSize={6}
                      onSelectTransaction={setSelectedTx}
                    />
                  </div>
                )}

                {/* 2. ACCOUNT MANAGEMENT */}
                {activeNav === 'accounts' && (
                  <AccountManagementView
                    accounts={accounts}
                    onRefresh={() => refreshWorkspace(user)}
                    onNotify={showToast}
                  />
                )}

                {/* 3. UPI & MONEY TRANSFER */}
                {activeNav === 'transfer' && (
                  <TransactionOperationsView
                    mode="TRANSFER"
                    accounts={accounts}
                    onTransactionComplete={handleTransactionComplete}
                  />
                )}

                {/* 4. WITHDRAWALS & DEPOSITS */}
                {activeNav === 'withdrawals' && (
                  <TransactionOperationsView
                    mode="WITHDRAWAL_DEPOSIT"
                    accounts={accounts}
                    onTransactionComplete={handleTransactionComplete}
                  />
                )}

                {/* 5. TRANSACTION HISTORY */}
                {activeNav === 'history' && (
                  <div className="space-y-6 min-w-0">
                    <div>
                      <h1 className="font-display text-2xl font-bold text-[#2D161E]">Transaction History</h1>
                      <p className="mt-1 text-sm text-[#6F4C58]">
                        Complete Indian banking ledger in INR &amp; IST with Random Forest risk classifications and CSV
                        export.
                      </p>
                    </div>
                    <TransactionMonitorTable
                      title="Full Indian Transaction Ledger"
                      transactions={transactions}
                      pageSize={10}
                      onSelectTransaction={setSelectedTx}
                    />
                  </div>
                )}

                {/* 6. FRAUD DETECTION ML */}
                {activeNav === 'fraud_ml' && (
                  <FraudMlDashboardView
                    user={user}
                    modelInfo={modelInfo}
                    fraudStats={fraudStats}
                    alerts={alerts}
                    onRefreshModel={(updated) => {
                      setModelInfo(updated);
                      refreshWorkspace(user);
                    }}
                  />
                )}

                {/* 7. SECURITY ALERTS */}
                {activeNav === 'alerts' && (
                  <div className="space-y-6 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div>
                        <h1 className="font-display text-2xl font-bold text-[#2D161E]">Security &amp; Fraud Alerts</h1>
                        <p className="mt-1 text-sm text-[#6F4C58]">
                          Investigate MEDIUM and HIGH risk flags with explainable reasons, mark reviewed, resolve, or
                          dismiss false positives.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['ALL', 'OPEN', 'REVIEWED', 'RESOLVED', 'FALSE_POSITIVE'] as AlertFilter[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setAlertFilter(st)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                              alertFilter === st
                                ? 'bg-gradient-to-r from-[#DC2626] to-[#EC4899] text-white'
                                : 'bg-white border border-[#F3DCE5] text-[#6F4C58] hover:bg-[#FFF0F6]'
                            }`}
                          >
                            {st.replace('_', ' ')}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-white border border-[#F3DCE5] rounded-2xl divide-y divide-[#F8E9EE]">
                      {filteredAlerts.map((alert) => {
                        const matchedTx = transactions.find((t) => t.id === alert.transactionId);
                        return (
                          <div
                            key={alert.id}
                            className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span
                                  className={`font-mono font-bold whitespace-nowrap ${
                                    alert.riskCategory === 'HIGH' ? 'text-[#DC2626]' : 'text-[#CA8A04]'
                                  }`}
                                >
                                  {alert.riskScore.toFixed(1)} / 100 · {alert.riskCategory}
                                </span>
                                <span className="text-[#E5C6D2]">·</span>
                                <span className="font-mono font-semibold text-[#DB2777]">
                                  {alert.referenceId || `TX #${alert.transactionId}`}
                                </span>
                                <span className="text-[#E5C6D2]">·</span>
                                <span className="font-semibold text-[#2D161E]">
                                  {alert.txType ? TX_TYPE_SHORT[alert.txType] : 'TX'} {formatINR(alert.amount ?? 0)}
                                </span>
                                <span className="text-[#E5C6D2]">·</span>
                                <span className="text-[#6F4C58]">{alert.locationCity || 'India'}</span>
                                <span className="text-[#E5C6D2]">·</span>
                                <span className="font-mono text-[#946E7B]">{alert.alertStatus.replace('_', ' ')}</span>
                              </div>
                              <p className="text-xs text-[#6F4C58] leading-relaxed">{alert.reasonSummary}</p>
                              <p className="text-[11px] font-mono text-[#946E7B]">
                                {alert.accountNumber} · {formatIST(alert.createdAt)}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {matchedTx && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedTx(matchedTx)}
                                  className="px-3 py-1.5 rounded-xl border border-[#F3DCE5] text-xs font-medium text-[#2D161E] hover:bg-[#FFF0F6]"
                                >
                                  Inspect Tx
                                </button>
                              )}
                              {alert.alertStatus === 'OPEN' && (
                                <button
                                  type="button"
                                  onClick={() => handleResolveAlert(alert.id, 'REVIEWED')}
                                  className="px-3 py-1.5 rounded-xl border border-yellow-300 text-xs font-semibold text-[#CA8A04] hover:bg-yellow-50"
                                >
                                  Mark Reviewed
                                </button>
                              )}
                              {alert.alertStatus !== 'RESOLVED' && (
                                <button
                                  type="button"
                                  onClick={() => handleResolveAlert(alert.id, 'RESOLVED')}
                                  className="px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-green-700 text-white text-xs font-semibold"
                                >
                                  Resolve
                                </button>
                              )}
                              {alert.alertStatus !== 'FALSE_POSITIVE' && (
                                <button
                                  type="button"
                                  onClick={() => handleResolveAlert(alert.id, 'FALSE_POSITIVE')}
                                  className="px-3 py-1.5 rounded-xl border border-[#F3DCE5] text-xs font-medium text-[#6F4C58] hover:bg-[#FFF0F6]"
                                >
                                  False Positive
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {filteredAlerts.length === 0 && (
                        <div className="p-10 text-center text-xs text-[#6F4C58]">
                          No fraud alerts match the selected status filter.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 8. OTP AUTHENTICATION */}
                {activeNav === 'auth_requests' && (
                  <div className="space-y-6 min-w-0">
                    <div>
                      <h1 className="font-display text-2xl font-bold text-[#2D161E]">
                        Secondary OTP Authentication Queue
                      </h1>
                      <p className="mt-1 text-sm text-[#6F4C58]">
                        High-risk transactions held prior to settlement. Verify the simulated 6-digit OTP to release
                        funds or decline to block permanently.
                      </p>
                    </div>

                    <div className="bg-white border border-[#F3DCE5] rounded-2xl divide-y divide-[#F8E9EE]">
                      {authRequests.map((req) => (
                        <div
                          key={req.id}
                          className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span
                                className={`font-mono font-bold ${
                                  req.status === 'PENDING'
                                    ? 'text-[#CA8A04]'
                                    : req.status === 'VERIFIED'
                                      ? 'text-[#16A34A]'
                                      : 'text-[#DC2626]'
                                }`}
                              >
                                {req.status}
                              </span>
                              <span className="text-[#E5C6D2]">·</span>
                              <span className="font-mono font-semibold text-[#DB2777]">
                                {req.referenceId || `TX #${req.transactionId}`}
                              </span>
                              <span className="text-[#E5C6D2]">·</span>
                              <span className="font-semibold text-[#2D161E]">
                                {req.txType ? TX_TYPE_SHORT[req.txType] : 'Transfer'} {formatINR(req.amount ?? 0)}
                              </span>
                              <span className="text-[#E5C6D2]">·</span>
                              <span className="font-mono text-[#DC2626] whitespace-nowrap">
                                Risk {(req.riskScore ?? 0).toFixed(1)} / 100
                              </span>
                            </div>
                            <p className="text-xs text-[#6F4C58]">
                              A/C {req.accountNumber} · {req.locationCity || 'India'} · Attempts {req.attempts}/
                              {req.maxAttempts}
                              {req.counterpartyAccount ? ` · Beneficiary ${req.counterpartyAccount}` : ''}
                            </p>
                            <p className="text-[11px] font-mono text-[#946E7B]">
                              Created {formatIST(req.createdAt)} · Expires {formatIST(req.expiresAt)}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {req.status === 'PENDING' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleRejectOtpDirect(req)}
                                  className="px-3.5 py-2 rounded-xl border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold"
                                >
                                  Reject &amp; Block
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveOtpChallenge({ authRequest: req })}
                                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] hover:opacity-95 text-white text-xs font-semibold shadow-xs"
                                >
                                  Verify OTP &amp; Approve
                                </button>
                              </>
                            ) : (
                              <span className="text-xs font-mono text-[#946E7B]">
                                {req.verifiedAt ? `Closed ${formatIST(req.verifiedAt)}` : 'Finalized'}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                      {authRequests.length === 0 && (
                        <div className="p-10 text-center text-xs text-[#6F4C58]">
                          No secondary OTP challenges recorded yet. Trigger a high-risk preset in UPI &amp; Money
                          Transfer or Withdrawals to test step-up verification.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 9. ADMIN MONITORING & ANALYTICS */}
                {activeNav === 'admin' && (
                  <AdminMonitoringView
                    user={user}
                    modelInfo={modelInfo}
                    fraudStats={fraudStats}
                    transactions={transactions}
                    logs={logs}
                    wsStatus={wsStatus}
                    onRefreshAll={() => refreshWorkspace(user)}
                    onSelectTransaction={setSelectedTx}
                    onNotify={showToast}
                  />
                )}

                {/* 10. USER PROFILE & SETTINGS */}
                {activeNav === 'profile' && (
                  <ProfileSettingsView
                    user={user}
                    onUserUpdated={(updatedUser) => setUser(updatedUser)}
                    onNotify={showToast}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
          </div>
        </main>
      </div>

      {/* Transaction Audit Modal */}
      <TransactionDetailModal transaction={selectedTx} onClose={() => setSelectedTx(null)} />

      {/* Secondary OTP Verification Modal */}
      {activeOtpChallenge && (
        <SecondaryOtpModal
          authRequest={activeOtpChallenge.authRequest}
          riskFactors={activeOtpChallenge.riskFactors}
          onClose={() => setActiveOtpChallenge(null)}
          onResolved={() => {
            refreshWorkspace(user);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <MainApp />
    </AppErrorBoundary>
  );
}
