import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Cpu,
  FlaskConical,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, ApiError } from '../api';
import type {
  AuthUser,
  DailyRiskTrendPoint,
  FraudAlertRecord,
  FraudStatsResponse,
  ModelInfoResponse,
  PredictionPayload,
  TransactionType,
} from '../types';
import { formatINR, formatIST, TX_TYPE_LABELS } from '../utils/formatters';
import { AnimatedCounter, DashboardSkeleton } from './MotionPrimitives';

interface FraudMlDashboardViewProps {
  user: AuthUser;
  modelInfo: ModelInfoResponse | null;
  fraudStats: FraudStatsResponse | null;
  alerts: FraudAlertRecord[];
  onRefreshModel: (updated: ModelInfoResponse) => void;
}

const RAIL_OPTIONS: TransactionType[] = [
  'UPI',
  'IMPS',
  'NEFT',
  'RTGS',
  'ATM_WITHDRAWAL',
  'CARD_PAYMENT',
  'BANK_DEPOSIT',
];

interface AlertTypeMeta {
  key: string;
  label: string;
  shortLabel: string;
  color: string;
  matchers: string[];
}

const ALERT_TYPE_CATALOG: AlertTypeMeta[] = [
  {
    key: 'location_mismatch',
    label: 'Location Mismatch',
    shortLabel: 'Location',
    color: '#DC2626',
    matchers: ['geo-location deviation', 'location deviation', 'location mismatch'],
  },
  {
    key: 'unusual_frequency',
    label: 'Unusual Frequency',
    shortLabel: 'Velocity 24h',
    color: '#EC4899',
    matchers: ['24h velocity burst', 'velocity', 'frequency'],
  },
  {
    key: 'unusual_amount',
    label: 'Unusual Amount',
    shortLabel: 'Unusual Amt',
    color: '#EAB308',
    matchers: ['unusual amount', 'amount vs history'],
  },
  {
    key: 'balance_drain',
    label: 'High Balance Drain',
    shortLabel: 'Balance Drain',
    color: '#F43F5E',
    matchers: ['balance drain'],
  },
  {
    key: 'new_device',
    label: 'Unrecognized Device',
    shortLabel: 'New Device',
    color: '#DB2777',
    matchers: ['unrecognized device', 'new device'],
  },
  {
    key: 'behavioral_anomaly',
    label: 'Behavioral Anomaly',
    shortLabel: 'Behavioral',
    color: '#CA8A04',
    matchers: ['behavioural anomaly', 'behavioral anomaly'],
  },
  {
    key: 'off_hours',
    label: 'Off-Hours IST Activity',
    shortLabel: 'Off-Hours',
    color: '#16A34A',
    matchers: ['off-hours', 'late-night', 'ist window'],
  },
];

export const FraudMlDashboardView: React.FC<FraudMlDashboardViewProps> = ({
  user,
  modelInfo,
  fraudStats,
  alerts,
  onRefreshModel,
}) => {
  const isAdmin = user.role === 'ADMIN';
  const [nEstimators, setNEstimators] = useState<number>(modelInfo?.nEstimators ?? 35);
  const [maxDepth, setMaxDepth] = useState<number>(modelInfo?.maxDepth ?? 7);
  const [mediumThr, setMediumThr] = useState<number>(modelInfo?.thresholds.medium ?? 35);
  const [highThr, setHighThr] = useState<number>(modelInfo?.thresholds.high ?? 68);

  useEffect(() => {
    if (!modelInfo) return;
    setNEstimators(modelInfo.nEstimators);
    setMaxDepth(modelInfo.maxDepth);
    setMediumThr(modelInfo.thresholds.medium);
    setHighThr(modelInfo.thresholds.high);
  }, [modelInfo?.nEstimators, modelInfo?.maxDepth, modelInfo?.thresholds.medium, modelInfo?.thresholds.high]);
  const [training, setTraining] = useState(false);
  const [savingThr, setSavingThr] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [simTxType, setSimTxType] = useState<TransactionType>('IMPS');
  const [simAmount, setSimAmount] = useState<number>(185000);
  const [simBalance, setSimBalance] = useState<number>(240000);
  const [simHour, setSimHour] = useState<number>(2);
  const [simFreq, setSimFreq] = useState<number>(7);
  const [simGeoKm, setSimGeoKm] = useState<number>(1950);
  const [simNewDevice, setSimNewDevice] = useState<boolean>(true);
  const [simBehavior, setSimBehavior] = useState<number>(0.78);
  const [scoringSim, setScoringSim] = useState(false);
  const [simResult, setSimResult] = useState<PredictionPayload | null>(null);

  const handleRetrain = async () => {
    setTraining(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.retrainModel(nEstimators, maxDepth);
      onRefreshModel(updated);
      setNotice(
        `Retrained ${updated.nEstimators}-tree Random Forest (${updated.version}). Actual Holdout Recall: ${(
          updated.metrics.recall * 100
        ).toFixed(1)}%, ROC-AUC: ${(updated.metrics.rocAuc * 100).toFixed(1)}%.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Model retraining failed.');
    } finally {
      setTraining(false);
    }
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingThr(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateRiskThresholds(mediumThr, highThr);
      const latest = await api.getModelInfo();
      onRefreshModel(latest);
      setNotice(`Risk classification thresholds updated: MEDIUM >= ${mediumThr}, HIGH >= ${highThr}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update thresholds.');
    } finally {
      setSavingThr(false);
    }
  };

  const handleRunWhatIf = async (e: React.FormEvent) => {
    e.preventDefault();
    setScoringSim(true);
    setError(null);
    try {
      const prediction = await api.predictWhatIf({
        amount: simAmount,
        txType: simTxType,
        accountBalance: simBalance,
        txHour: simHour,
        txFrequency24h: simFreq,
        prevAvgAmount: Math.max(4500, Math.round(simBalance * 0.08)),
        locationDeviationKm: simGeoKm,
        accountAgeDays: 180,
        isNewDevice: simNewDevice,
        behaviorAnomalyScore: simBehavior,
      });
      setSimResult(prediction);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Live ML scoring request failed.');
    } finally {
      setScoringSim(false);
    }
  };

  const alertTypeData = useMemo(() => {
    const counts = new Map<
      string,
      {
        key: string;
        label: string;
        shortLabel: string;
        color: string;
        count: number;
        highCount: number;
        mediumCount: number;
      }
    >();

    for (const meta of ALERT_TYPE_CATALOG) {
      counts.set(meta.key, {
        key: meta.key,
        label: meta.label,
        shortLabel: meta.shortLabel,
        color: meta.color,
        count: 0,
        highCount: 0,
        mediumCount: 0,
      });
    }

    for (const alert of alerts) {
      const tokens = (alert.reasonSummary || '')
        .split('|')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      const matchedKeys = new Set<string>();

      for (const token of tokens) {
        if (token.includes('verified behavioral baseline')) continue;
        const matched = ALERT_TYPE_CATALOG.find((meta) =>
          meta.matchers.some((needle) => token.includes(needle))
        );
        if (matched) {
          matchedKeys.add(matched.key);
        }
      }

      for (const key of matchedKeys) {
        const entry = counts.get(key);
        if (!entry) continue;
        entry.count += 1;
        if (alert.riskCategory === 'HIGH') entry.highCount += 1;
        else entry.mediumCount += 1;
      }
    }

    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [alerts]);

  const totalAlertSignals = useMemo(
    () => alertTypeData.reduce((sum, item) => sum + item.count, 0),
    [alertTypeData]
  );

  if (!modelInfo || !fraudStats) {
    return <DashboardSkeleton />;
  }

  const { metrics } = modelInfo;
  const cm = metrics.confusionMatrix;
  const trendData: DailyRiskTrendPoint[] = fraudStats.dailyRiskTrend ?? [];
  const activeDays = trendData.filter((d) => d.avgRiskScore !== null);
  const peakDay = activeDays.reduce<DailyRiskTrendPoint | null>(
    (best, curr) => (best === null || (curr.avgRiskScore ?? 0) > (best.avgRiskScore ?? 0) ? curr : best),
    null
  );
  const windowAvg =
    activeDays.length > 0
      ? activeDays.reduce((sum, d) => sum + (d.avgRiskScore ?? 0), 0) / activeDays.length
      : 0;

  const probDist = fraudStats.probabilityDistribution ?? [];
  const barColors = ['#16A34A', '#4ADE80', '#EAB308', '#EC4899', '#DC2626'];
  const featureData = modelInfo.featureImportances.slice(0, 8).map((item) => ({
    name: item.label.length > 22 ? `${item.label.slice(0, 21)}…` : item.label,
    fullLabel: item.label,
    pct: Number((item.importance * 100).toFixed(1)),
  }));

  return (
    <div className="space-y-6 min-w-0">
      {/* Crisp Light Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#FFFFFF] via-[#FFF0F6] to-[#FEF9C3]/60 border border-[#F3DCE5] p-6">
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#DB2777] font-semibold">
              <Cpu className="w-4 h-4 shrink-0" />
              <span>Indian Banking Random Forest Engine</span>
              <span className="text-[#E5C6D2]">·</span>
              <span className="font-mono text-[#6F4C58]">{modelInfo.version}</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#2D161E]">
              Real-Time Fraud Detection ML Analytics
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#6F4C58] max-w-2xl">
              12-feature INR transaction scoring pipeline with explainable risk attribution, holdout validation
              metrics, 30-day risk score trends, and interactive What-If testing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 shrink-0 text-xs border-t lg:border-t-0 lg:border-l border-[#F3DCE5] pt-3 lg:pt-0 lg:pl-6">
            <div>
              <p className="text-[#946E7B]">ML Microservice</p>
              <p className="mt-0.5 font-semibold flex items-center gap-1.5">
                {modelInfo.serviceAvailable ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                    <span className="text-[#16A34A]">Online &amp; Scoring</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4 text-[#DC2626]" />
                    <span className="text-[#DC2626]">Simulated Outage (503)</span>
                  </>
                )}
              </p>
            </div>
            <div>
              <p className="text-[#946E7B]">Ensemble Config</p>
              <p className="mt-0.5 font-mono font-semibold text-[#2D161E] tabular-nums">
                {modelInfo.nEstimators} Trees · Depth {modelInfo.maxDepth}
              </p>
            </div>
          </div>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-[#15803D]">{notice}</div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626]">{error}</div>
      )}

      {/* Clean Unified 6-Metric Bar (Zero Cluttered Boxes) */}
      <div className="bg-white border border-[#F3DCE5] rounded-2xl grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[#F8E9EE]">
        {[
          { label: 'Total Monitored', value: fraudStats.totalTransactions, color: 'text-[#2D161E]', bar: '#EC4899' },
          { label: 'Low Risk Normal', value: fraudStats.normalTransactions, color: 'text-[#16A34A]', bar: '#16A34A' },
          { label: 'Suspicious Flagged', value: fraudStats.suspiciousTransactions, color: 'text-[#CA8A04]', bar: '#EAB308' },
          { label: 'High-Risk Outflows', value: fraudStats.highRiskWithdrawals, color: 'text-[#DC2626]', bar: '#DC2626' },
          { label: 'Pending OTP Auth', value: fraudStats.pendingAuthRequests, color: 'text-[#DB2777]', bar: '#EC4899' },
          { label: 'Blocked Funds', value: fraudStats.blockedTransactions, color: 'text-[#DC2626]', bar: '#DC2626' },
        ].map((kpi) => (
          <div key={kpi.label} className="p-4 min-w-0">
            <div className="h-1 w-8 rounded-full" style={{ backgroundColor: kpi.bar }} />
            <p className="mt-2.5 text-xs text-[#6F4C58] truncate">{kpi.label}</p>
            <p className={`mt-1 text-2xl font-bold ${kpi.color}`}>
              <AnimatedCounter value={kpi.value} />
            </p>
          </div>
        ))}
      </div>

      {/* 30-Day Risk Trend Line Chart + Probability Distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#F8E9EE]">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#2D161E]">
                30-Day Daily Average Fraud Risk Score Trend
              </h2>
              <p className="mt-0.5 text-xs text-[#6F4C58]">
                Daily mean risk score (0–100) across Indian payment rails with Medium ({modelInfo.thresholds.medium})
                &amp; High ({modelInfo.thresholds.high}) gates
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[#6F4C58] shrink-0">
              <span>
                30d Avg: <strong className="text-[#2D161E]">{activeDays.length > 0 ? windowAvg.toFixed(1) : '—'}</strong>
              </span>
              <span className="text-[#E5C6D2]">/</span>
              <span>
                Peak:{' '}
                <strong className="text-[#DC2626]">
                  {peakDay && peakDay.avgRiskScore !== null
                    ? `${peakDay.avgRiskScore.toFixed(1)} (${peakDay.label})`
                    : '—'}
                </strong>
              </span>
            </div>
          </div>

          {activeDays.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#6F4C58]">
              No transactions recorded in the last 30 days. Submit a UPI, IMPS, or ATM transaction to populate the
              risk trend.
            </div>
          ) : (
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 12, right: 16, left: -14, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                    tickLine={false}
                    axisLine={{ stroke: '#F3DCE5' }}
                    interval={4}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 20, 40, 60, 80, 100]}
                    tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0].payload as DailyRiskTrendPoint;
                      return (
                        <div className="bg-white text-[#2D161E] px-3.5 py-2.5 rounded-xl border border-[#F3DCE5] shadow-lg text-xs space-y-1">
                          <p className="font-mono font-semibold text-[#DB2777]">{point.date}</p>
                          <p className="font-mono tabular-nums">
                            Avg Risk Score:{' '}
                            <strong className="text-[#DC2626]">
                              {point.avgRiskScore !== null ? `${point.avgRiskScore.toFixed(1)} / 100` : 'No activity'}
                            </strong>
                          </p>
                          <p className="font-mono tabular-nums text-[#6F4C58]">
                            Volume: {formatINR(point.totalVolume ?? 0, false)} · Tx: {point.transactionCount} · High:{' '}
                            {point.highRiskCount}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine
                    y={modelInfo.thresholds.medium}
                    stroke="#EAB308"
                    strokeDasharray="4 4"
                    strokeWidth={1.25}
                    label={{
                      value: `Med (${modelInfo.thresholds.medium})`,
                      position: 'insideTopRight',
                      fill: '#CA8A04',
                      fontSize: 10,
                      fontFamily: 'IBM Plex Mono, monospace',
                    }}
                  />
                  <ReferenceLine
                    y={modelInfo.thresholds.high}
                    stroke="#DC2626"
                    strokeDasharray="4 4"
                    strokeWidth={1.25}
                    label={{
                      value: `High (${modelInfo.thresholds.high})`,
                      position: 'insideTopRight',
                      fill: '#DC2626',
                      fontSize: 10,
                      fontFamily: 'IBM Plex Mono, monospace',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="avgRiskScore"
                    name="Daily Avg Risk Score"
                    stroke="#EC4899"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{ r: 3.5, fill: '#FFFFFF', stroke: '#EC4899', strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#DC2626', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0 flex flex-col justify-between space-y-4">
          <div className="pb-4 border-b border-[#F8E9EE]">
            <h2 className="font-display text-base font-semibold text-[#2D161E]">
              Fraud Probability Distribution
            </h2>
            <p className="mt-0.5 text-xs text-[#6F4C58]">
              Actual ledger transactions bucketed by Random Forest fraud probability
            </p>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={probDist} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" vertical={false} />
                <XAxis
                  dataKey="range"
                  tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: '#F3DCE5' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(236, 72, 153, 0.06)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const bucket = payload[0].payload as { range: string; count: number; riskTier: string };
                    return (
                      <div className="bg-white text-[#2D161E] px-3 py-2 rounded-xl border border-[#F3DCE5] shadow-md text-xs font-mono">
                        <p className="text-[#DB2777] font-semibold">Bucket {bucket.range}</p>
                        <p className="mt-0.5 tabular-nums">Transactions: {bucket.count}</p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={42}>
                  {probDist.map((entry, idx) => (
                    <Cell key={entry.range} fill={barColors[idx % barColors.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-between text-xs text-[#6F4C58] font-mono tabular-nums">
            <span>
              Mean score: <strong className="text-[#2D161E]">{fraudStats.avgRiskScore.toFixed(1)}</strong>
            </span>
            <span>
              Flagged: <strong className="text-[#DC2626]">{formatINR(fraudStats.flaggedVolumeInr ?? 0, false)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Alert Type Frequency Distribution (Recharts Bar Chart) */}
      <div className="bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#F8E9EE]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#2D161E] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#DB2777]" />
              <span>Fraud Alert Type Frequency</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#6F4C58]">
              Live count of ML-triggered fraud signals across recorded MEDIUM &amp; HIGH security alerts
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[#6F4C58] shrink-0">
            <span>
              Alerts Analyzed: <strong className="text-[#2D161E]">{alerts.length}</strong>
            </span>
            <span className="text-[#E5C6D2]">/</span>
            <span>
              Triggered Signals: <strong className="text-[#DB2777]">{totalAlertSignals}</strong>
            </span>
          </div>
        </div>

        {totalAlertSignals === 0 ? (
          <div className="py-10 text-center text-xs text-[#6F4C58] space-y-1.5">
            <ShieldCheck className="w-6 h-6 text-[#16A34A] mx-auto" />
            <p className="font-semibold text-[#2D161E]">No Fraud Alert Signals Triggered Yet</p>
            <p>
              Alert trigger frequencies (such as location mismatch, unusual frequency, or high balance drain) appear
              here automatically as MEDIUM or HIGH risk transactions are flagged.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
            <div className="xl:col-span-8 h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={alertTypeData} margin={{ top: 10, right: 16, left: -16, bottom: 6 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#2D161E', fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                    tickLine={false}
                    axisLine={{ stroke: '#F3DCE5' }}
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(236, 72, 153, 0.06)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const item = payload[0].payload as {
                        label: string;
                        count: number;
                        highCount: number;
                        mediumCount: number;
                      };
                      const share = totalAlertSignals > 0 ? ((item.count / totalAlertSignals) * 100).toFixed(1) : '0.0';
                      return (
                        <div className="bg-white text-[#2D161E] px-3.5 py-2.5 rounded-xl border border-[#F3DCE5] shadow-lg text-xs space-y-1">
                          <p className="font-semibold text-[#2D161E]">{item.label}</p>
                          <p className="font-mono tabular-nums">
                            Total Triggers: <strong className="text-[#DB2777]">{item.count}</strong> ({share}%)
                          </p>
                          <p className="font-mono tabular-nums text-[#6F4C58]">
                            High Risk: <strong className="text-[#DC2626]">{item.highCount}</strong> · Medium:{' '}
                            <strong className="text-[#CA8A04]">{item.mediumCount}</strong>
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="count" name="Triggered Alerts" radius={[6, 6, 0, 0]} maxBarSize={44}>
                    {alertTypeData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="xl:col-span-4 xl:border-l border-[#F3DCE5] xl:pl-6 divide-y divide-[#F8E9EE] text-xs">
              {alertTypeData.map((entry) => (
                <div key={entry.key} className="py-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: entry.color }}
                      aria-hidden="true"
                    />
                    <span className="text-[#2D161E] font-medium truncate">{entry.label}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                    <span className="font-bold text-[#2D161E]">{entry.count}</span>
                    {entry.count > 0 && (
                      <span className="text-[11px] text-[#946E7B]">
                        ({entry.highCount}H/{entry.mediumCount}M)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Explainable ML What-If Scoring Sandbox */}
      <div className="bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#F8E9EE]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#2D161E] flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#DB2777]" />
              <span>Interactive What-If ML Scoring Sandbox (POST /api/ml/predict)</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#6F4C58]">
              Probe the 12-feature Random Forest model in real time without touching ledger balances and inspect
              feature-level explainability.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleRunWhatIf} className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">Payment Rail</label>
              <select
                value={simTxType}
                onChange={(e) => setSimTxType(e.target.value as TransactionType)}
                className="w-full px-3 py-2 border border-[#E9D5DD] rounded-xl bg-white text-sm"
              >
                {RAIL_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {TX_TYPE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">Transaction Amount (₹)</label>
              <input
                type="number"
                min={100}
                max={5000000}
                step={500}
                value={simAmount}
                onChange={(e) => setSimAmount(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">Account Balance (₹)</label>
              <input
                type="number"
                min={1000}
                max={20000000}
                step={5000}
                value={simBalance}
                onChange={(e) => setSimBalance(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">IST Hour (0–23)</label>
              <input
                type="number"
                min={0}
                max={23}
                value={simHour}
                onChange={(e) => setSimHour(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">24h Tx Velocity (Count)</label>
              <input
                type="number"
                min={0}
                max={25}
                value={simFreq}
                onChange={(e) => setSimFreq(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">Geo-Deviation from Branch (km)</label>
              <input
                type="number"
                min={0}
                max={12000}
                step={50}
                value={simGeoKm}
                onChange={(e) => setSimGeoKm(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
            <div>
              <label className="block font-medium text-[#2D161E] mb-1">
                Behavioral Anomaly Index ({simBehavior.toFixed(2)})
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={simBehavior}
                onChange={(e) => setSimBehavior(Number(e.target.value))}
                className="w-full accent-[#EC4899] mt-2"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2.5 cursor-pointer select-none text-[#2D161E] font-medium">
                <input
                  type="checkbox"
                  checked={simNewDevice}
                  onChange={(e) => setSimNewDevice(e.target.checked)}
                  className="w-4 h-4 rounded border-[#E9D5DD] accent-[#EC4899]"
                />
                <span>Unrecognized / New Device Fingerprint</span>
              </label>
            </div>
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3 pt-1">
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={scoringSim}
                className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] hover:opacity-95 disabled:opacity-60 text-white text-xs font-semibold shadow-sm"
              >
                {scoringSim ? 'Scoring Features...' : 'Run Live Random Forest Prediction'}
              </motion.button>
              <button
                type="button"
                onClick={() => {
                  setSimTxType('UPI');
                  setSimAmount(2400);
                  setSimBalance(240000);
                  setSimHour(14);
                  setSimFreq(1);
                  setSimGeoKm(0);
                  setSimNewDevice(false);
                  setSimBehavior(0.08);
                }}
                className="py-2 px-3 rounded-xl border border-green-200 text-[#16A34A] hover:bg-green-50 text-xs font-semibold"
              >
                Load Routine UPI
              </button>
              <button
                type="button"
                onClick={() => {
                  setSimTxType('IMPS');
                  setSimAmount(195000);
                  setSimBalance(220000);
                  setSimHour(2);
                  setSimFreq(8);
                  setSimGeoKm(2100);
                  setSimNewDevice(true);
                  setSimBehavior(0.86);
                }}
                className="py-2 px-3 rounded-xl border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold"
              >
                Load Anomaly Pattern
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 lg:border-l border-[#F3DCE5] lg:pl-6 space-y-4">
            {simResult ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#6F4C58]">Predicted Risk Classification</p>
                    <p
                      className={`mt-0.5 font-mono text-2xl font-bold tabular-nums whitespace-nowrap ${
                        simResult.riskCategory === 'HIGH'
                          ? 'text-[#DC2626]'
                          : simResult.riskCategory === 'MEDIUM'
                            ? 'text-[#CA8A04]'
                            : 'text-[#16A34A]'
                      }`}
                    >
                      {simResult.riskScore.toFixed(1)} / 100 · {simResult.riskCategory}
                    </p>
                  </div>
                  <div className="text-right font-mono text-xs text-[#6F4C58] tabular-nums">
                    <p>{(simResult.fraudProbability * 100).toFixed(1)}% Fraud Prob</p>
                    <p className="text-[#946E7B]">
                      {simResult.treeVotes.fraudTrees}/{simResult.treeVotes.totalTrees} trees · {simResult.latencyMs}ms
                    </p>
                  </div>
                </div>
                <p className="text-xs text-[#6F4C58] leading-relaxed">{simResult.decisionAdvisory}</p>
                <div className="space-y-2 pt-3 border-t border-[#F8E9EE]">
                  <p className="text-[11px] font-semibold text-[#2D161E]">Explainable Feature Attribution</p>
                  {simResult.topRiskFactors.map((factor) => (
                    <div key={factor.feature} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#6F4C58] truncate">{factor.feature}</span>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          factor.impact === 'HIGH'
                            ? 'text-[#DC2626]'
                            : factor.impact === 'MEDIUM'
                              ? 'text-[#CA8A04]'
                              : 'text-[#16A34A]'
                        }`}
                      >
                        {factor.value}
                        {typeof factor.contributionPoints === 'number' && factor.contributionPoints > 0
                          ? ` (+${factor.contributionPoints})`
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-8 text-center text-xs text-[#6F4C58] space-y-2">
                <FlaskConical className="w-6 h-6 text-[#DB2777] mx-auto" />
                <p className="font-semibold text-[#2D161E]">Ready for Live Inference</p>
                <p>Adjust any Indian banking feature on the left and click Run Live Random Forest Prediction.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Holdout Test-Set Metrics */}
      <div className="bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#F8E9EE]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#2D161E] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#DC2626]" />
              <span>Actual Holdout Test-Set Evaluation Metrics</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#6F4C58]">
              {modelInfo.algorithm} · Train: {metrics.trainSamples} rows · Holdout Test: {metrics.testSamples} rows ·
              Fraud Rate: {(metrics.fraudRate * 100).toFixed(1)}%
            </p>
          </div>
          <span className="text-xs font-mono text-[#946E7B] tabular-nums shrink-0">
            Evaluated {formatIST(modelInfo.trainedAt)}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#F8E9EE]">
          {[
            { label: 'Accuracy', val: metrics.accuracy * 100, desc: 'Overall holdout test', color: 'text-[#2D161E]' },
            { label: 'Precision (Fraud)', val: metrics.precision * 100, desc: 'Low false-positive rate', color: 'text-[#DB2777]' },
            { label: 'Recall (Fraud)', val: metrics.recall * 100, desc: 'Fraud capture sensitivity', color: 'text-[#16A34A]' },
            { label: 'F1-Score', val: metrics.f1Score * 100, desc: 'Harmonic mean P & R', color: 'text-[#CA8A04]' },
            { label: 'ROC-AUC', val: metrics.rocAuc * 100, desc: 'Threshold ranking power', color: 'text-[#DC2626]' },
          ].map((m) => (
            <div key={m.label} className="py-2 sm:px-4 first:sm:pl-0 last:sm:pr-0 min-w-0">
              <p className="text-xs text-[#6F4C58] truncate">{m.label}</p>
              <p className={`mt-1.5 text-2xl font-bold ${m.color}`}>
                <AnimatedCounter value={m.val} decimals={2} suffix="%" />
              </p>
              <p className="mt-1 text-[11px] text-[#946E7B] truncate">{m.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Confusion Matrix + ROC Curve + Feature Importances */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0">
          <h3 className="font-display text-sm font-semibold text-[#2D161E]">Confusion Matrix (Holdout Test)</h3>
          <p className="mt-1 text-xs text-[#6F4C58]">Predicted vs. actual fraud labels at 0.50 cutoff</p>

          <div className="mt-5 grid grid-cols-2 gap-3 text-center">
            <div className="p-4 rounded-xl bg-green-50/70 border border-green-200">
              <p className="text-xs text-[#15803D] font-semibold">True Negative</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#16A34A] tabular-nums">{cm.tn}</p>
              <p className="mt-1 text-[11px] text-[#6F4C58]">Legitimate passed</p>
            </div>
            <div className="p-4 rounded-xl bg-yellow-50/80 border border-yellow-200">
              <p className="text-xs text-[#A16207] font-semibold">False Positive</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#CA8A04] tabular-nums">{cm.fp}</p>
              <p className="mt-1 text-[11px] text-[#6F4C58]">Extra step-up OTP</p>
            </div>
            <div className="p-4 rounded-xl bg-red-50/70 border border-red-200">
              <p className="text-xs text-[#B91C1C] font-semibold">False Negative</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#DC2626] tabular-nums">{cm.fn}</p>
              <p className="mt-1 text-[11px] text-[#6F4C58]">Missed fraud cases</p>
            </div>
            <div className="p-4 rounded-xl bg-[#FFF0F6] border border-[#F9A8D4]">
              <p className="text-xs text-[#BE185D] font-semibold">True Positive</p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-[#DB2777] tabular-nums">{cm.tp}</p>
              <p className="mt-1 text-[11px] text-[#6F4C58]">Fraud intercepted</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[#2D161E]">ROC Curve</h3>
            <span className="font-mono text-xs text-[#DB2777] font-semibold tabular-nums">
              AUC {metrics.rocAuc.toFixed(4)}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6F4C58]">True Positive Rate vs. False Positive Rate</p>

          <div className="h-56 w-full mt-4 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.rocCurve} margin={{ top: 8, right: 12, left: -20, bottom: 4 }}>
                <defs>
                  <linearGradient id="rocPinkGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#EC4899" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#FACC15" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" />
                <XAxis
                  dataKey="fpr"
                  type="number"
                  domain={[0, 1]}
                  tickFormatter={(v) => Number(v).toFixed(1)}
                  tick={{ fontSize: 10, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                />
                <YAxis
                  domain={[0, 1]}
                  tickFormatter={(v) => Number(v).toFixed(1)}
                  tick={{ fontSize: 10, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as { fpr: number; tpr: number };
                    return (
                      <div className="bg-white text-[#2D161E] px-3 py-2 rounded-lg border border-[#F3DCE5] shadow-md text-xs font-mono tabular-nums">
                        <p className="text-[#16A34A]">TPR: {(pt.tpr * 100).toFixed(1)}%</p>
                        <p className="text-[#DC2626]">FPR: {(pt.fpr * 100).toFixed(1)}%</p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="tpr"
                  stroke="#EC4899"
                  strokeWidth={2.25}
                  fill="url(#rocPinkGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-[#F3DCE5] rounded-2xl p-6 min-w-0">
          <h3 className="font-display text-sm font-semibold text-[#2D161E]">12-Feature Importance</h3>
          <p className="mt-1 text-xs text-[#6F4C58]">Normalized Gini impurity reduction across trees</p>

          <div className="h-56 w-full mt-4 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={featureData} layout="vertical" margin={{ top: 4, right: 16, left: 6, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F3DCE5" horizontal={false} />
                <XAxis
                  type="number"
                  unit="%"
                  tick={{ fontSize: 10, fill: '#6F4C58', fontFamily: 'IBM Plex Mono, monospace' }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={120}
                  tick={{ fontSize: 10, fill: '#2D161E' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0].payload as { fullLabel: string; pct: number };
                    return (
                      <div className="bg-white text-[#2D161E] px-3 py-2 rounded-lg border border-[#F3DCE5] shadow-md text-xs">
                        <p className="font-semibold">{item.fullLabel}</p>
                        <p className="font-mono text-[#DB2777] tabular-nums">Weight: {item.pct}%</p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="pct" radius={[0, 6, 6, 0]} maxBarSize={15}>
                  {featureData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={
                        idx === 0
                          ? '#DC2626'
                          : idx === 1
                            ? '#EC4899'
                            : idx === 2
                              ? '#EAB308'
                              : idx === 3
                                ? '#16A34A'
                                : '#F472B6'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Model Retraining & Configurable Risk Thresholds (Admin Only) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#DB2777]" />
              <h3 className="font-display text-sm font-semibold text-[#2D161E]">
                Retrain Random Forest Classifier (POST /api/ml/train)
              </h3>
            </div>
            {!isAdmin && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#CA8A04]">
                <Lock className="w-3 h-3" />
                Admin Only
              </span>
            )}
          </div>
          <p className="text-xs text-[#6F4C58] leading-relaxed">
            Re-fit the 12-feature Indian banking CART decision tree ensemble on a stratified INR dataset, recompute
            holdout evaluation metrics, and serialize the artifact to disk.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#6F4C58] mb-1">Estimators (15–60)</label>
              <input
                type="number"
                min={15}
                max={60}
                disabled={!isAdmin}
                value={nEstimators}
                onChange={(e) => setNEstimators(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl disabled:bg-[#FFF9FB] disabled:text-[#946E7B] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#6F4C58] mb-1">Max Tree Depth (4–10)</label>
              <input
                type="number"
                min={4}
                max={10}
                disabled={!isAdmin}
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl disabled:bg-[#FFF9FB] disabled:text-[#946E7B] focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
          </div>
          <motion.button
            whileTap={isAdmin ? { scale: 0.98 } : undefined}
            type="button"
            disabled={training || !isAdmin}
            onClick={handleRetrain}
            className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] hover:opacity-95 disabled:opacity-55 text-white text-xs font-semibold shadow-sm transition-opacity whitespace-nowrap"
          >
            {!isAdmin
              ? 'Security Admin Required to Retrain'
              : training
                ? 'Training Ensemble...'
                : 'Retrain & Evaluate Model'}
          </motion.button>
        </div>

        <form
          onSubmit={handleSaveThresholds}
          className="bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#16A34A]" />
              <h3 className="font-display text-sm font-semibold text-[#2D161E]">
                Configurable Risk Scoring Thresholds
              </h3>
            </div>
            {!isAdmin && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#CA8A04]">
                <Lock className="w-3 h-3" />
                Admin Only
              </span>
            )}
          </div>
          <p className="text-xs text-[#6F4C58] leading-relaxed">
            Adjust the score boundaries that route Indian payment transactions into enhanced monitoring (MEDIUM) or
            secondary OTP verification holds (HIGH).
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#6F4C58] mb-1">MEDIUM RISK Minimum (0–100)</label>
              <input
                type="number"
                min={10}
                max={80}
                disabled={!isAdmin}
                value={mediumThr}
                onChange={(e) => setMediumThr(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl disabled:bg-[#FFF9FB] disabled:text-[#946E7B] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20 focus:border-[#16A34A]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#6F4C58] mb-1">HIGH RISK / OTP Gate (0–100)</label>
              <input
                type="number"
                min={25}
                max={95}
                disabled={!isAdmin}
                value={highThr}
                onChange={(e) => setHighThr(Number(e.target.value))}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl disabled:bg-[#FFF9FB] disabled:text-[#946E7B] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20 focus:border-[#16A34A]"
              />
            </div>
          </div>
          <motion.button
            whileTap={isAdmin ? { scale: 0.98 } : undefined}
            type="submit"
            disabled={savingThr || !isAdmin}
            className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] hover:opacity-95 disabled:opacity-55 text-white text-xs font-semibold shadow-sm transition-opacity whitespace-nowrap"
          >
            {!isAdmin
              ? 'Security Admin Required to Modify'
              : savingThr
                ? 'Saving...'
                : 'Save Risk Thresholds'}
          </motion.button>
        </form>
      </div>
    </div>
  );
};
