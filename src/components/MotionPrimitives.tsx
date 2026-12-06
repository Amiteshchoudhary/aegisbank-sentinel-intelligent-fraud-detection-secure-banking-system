import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Clock, Cpu, MapPin, ShieldAlert, ShieldCheck, Smartphone, X } from 'lucide-react';
import type { TransactionRecord } from '../types';
import { formatINR, formatIST, isCreditTransaction, TX_TYPE_LABELS } from '../utils/formatters';

interface AnimatedCounterProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  durationMs?: number;
  className?: string;
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  durationMs = 620,
  className = '',
}) => {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = Number.isFinite(value) ? value : 0;
    if (startVal === endVal) {
      setDisplay(endVal);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  const formatted = display.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

export const AmbientBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
    <div
      className="animate-orb-slow absolute -top-28 -right-24 h-[400px] w-[400px] rounded-full opacity-[0.14] blur-3xl"
      style={{ background: 'radial-gradient(circle, #EC4899 0%, #F43F5E 55%, transparent 75%)' }}
    />
    <div
      className="animate-orb-alt absolute top-[45%] -left-24 h-[340px] w-[340px] rounded-full opacity-[0.12] blur-3xl"
      style={{ background: 'radial-gradient(circle, #FACC15 0%, #FDE047 55%, transparent 75%)' }}
    />
    <div
      className="animate-orb-slow absolute -bottom-24 right-[18%] h-[320px] w-[320px] rounded-full opacity-[0.1] blur-3xl"
      style={{ background: 'radial-gradient(circle, #22C55E 0%, #86EFAC 55%, transparent 75%)' }}
    />
  </div>
);

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6 animate-pulse">
    <div className="h-32 rounded-2xl bg-gradient-to-r from-[#FFE4EE] via-[#FFF1F5] to-[#FEF9C3]" />
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-28 rounded-xl bg-white border border-[#F3DCE5] p-5 space-y-3">
          <div className="h-3 w-24 rounded bg-[#FCE7F3]" />
          <div className="h-7 w-32 rounded bg-[#FFE4EE]" />
          <div className="h-2.5 w-36 rounded bg-[#FFF0F6]" />
        </div>
      ))}
    </div>
    <div className="h-72 rounded-xl bg-white border border-[#F3DCE5] p-6 space-y-4">
      <div className="h-4 w-48 rounded bg-[#FCE7F3]" />
      <div className="space-y-3">
        {[0, 1, 2, 3].map((r) => (
          <div key={r} className="h-10 rounded-lg bg-[#FFF8FA]" />
        ))}
      </div>
    </div>
  </div>
);

export interface ToastItem {
  id: number;
  type: 'success' | 'warning' | 'error';
  title: string;
  message: string;
}

export const ToastNotification: React.FC<{
  toast: ToastItem | null;
  onDismiss: () => void;
}> = ({ toast, onDismiss }) => (
  <AnimatePresence>
    {toast && (
      <motion.div
        key={toast.id}
        initial={{ opacity: 0, y: -16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -12, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className={`fixed top-5 right-5 z-50 max-w-sm w-[calc(100vw-2.5rem)] rounded-xl border bg-white p-4 shadow-xl flex items-start gap-3 ${
          toast.type === 'success'
            ? 'border-green-200'
            : toast.type === 'warning'
              ? 'border-yellow-300'
              : 'border-red-200'
        }`}
        role="status"
      >
        {toast.type === 'success' ? (
          <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
        ) : toast.type === 'warning' ? (
          <ShieldAlert className="w-5 h-5 text-[#CA8A04] shrink-0 mt-0.5" />
        ) : (
          <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1 text-xs">
          <p className="font-semibold text-[#2D161E]">{toast.title}</p>
          <p className="mt-0.5 text-[#6F4C58] leading-relaxed">{toast.message}</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-[#946E7B] hover:text-[#2D161E] p-0.5 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </motion.div>
    )}
  </AnimatePresence>
);

interface TransactionDetailModalProps {
  transaction: TransactionRecord | null;
  onClose: () => void;
}

export const TransactionDetailModal: React.FC<TransactionDetailModalProps> = ({
  transaction,
  onClose,
}) => (
  <AnimatePresence>
    {transaction && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-50 bg-[#881337]/30 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tx-detail-title"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 14 }}
          transition={{ type: 'spring', stiffness: 380, damping: 28 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#F3DCE5] shadow-2xl"
        >
          <div className="px-6 py-5 bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] text-white flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-[#FEF08A] font-mono">
                Ref {transaction.referenceId} · {TX_TYPE_LABELS[transaction.txType]}
              </p>
              <h3 id="tx-detail-title" className="mt-1 font-display text-lg font-semibold truncate">
                {transaction.description || TX_TYPE_LABELS[transaction.txType]}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close transaction details"
              className="text-white/80 hover:text-white p-1 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-[#F3DCE5]">
              <div>
                <p className="text-[#6F4C58]">Transaction Amount</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#2D161E] tabular-nums">
                  {isCreditTransaction(transaction.txType) ? '+' : '-'}
                  {formatINR(transaction.amount)}
                </p>
              </div>
              <div>
                <p className="text-[#6F4C58]">Random Forest Risk Score</p>
                <p
                  className={`mt-1 font-mono text-xl font-semibold tabular-nums whitespace-nowrap ${
                    transaction.riskCategory === 'HIGH'
                      ? 'text-[#DC2626]'
                      : transaction.riskCategory === 'MEDIUM'
                        ? 'text-[#CA8A04]'
                        : 'text-[#16A34A]'
                  }`}
                >
                  {transaction.riskScore.toFixed(1)} / 100
                </p>
              </div>
              <div>
                <p className="text-[#6F4C58]">Fraud Probability</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#DB2777] tabular-nums">
                  {(transaction.fraudProbability * 100).toFixed(2)}%
                </p>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="font-medium text-[#2D161E] flex items-center gap-1.5">
                  {transaction.riskCategory === 'HIGH' ? (
                    <ShieldAlert className="w-4 h-4 text-[#DC2626]" />
                  ) : transaction.riskCategory === 'MEDIUM' ? (
                    <ShieldAlert className="w-4 h-4 text-[#CA8A04]" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                  )}
                  <span>Classification: {transaction.riskCategory} RISK</span>
                  {transaction.treeVotes && (
                    <span className="text-[#946E7B] font-mono">
                      · {transaction.treeVotes.fraudTrees}/{transaction.treeVotes.totalTrees} trees voted fraud
                    </span>
                  )}
                </span>
                <span className="font-mono font-semibold text-[#2D161E]">
                  Status: {transaction.status.replace('_', ' ')}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#FFF0F6] overflow-hidden">
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.min(1, Math.max(0.04, transaction.riskScore / 100)) }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  style={{
                    transformOrigin: 'left',
                    background:
                      transaction.riskCategory === 'HIGH'
                        ? 'linear-gradient(90deg, #EAB308 0%, #DC2626 100%)'
                        : transaction.riskCategory === 'MEDIUM'
                          ? 'linear-gradient(90deg, #FACC15 0%, #EC4899 100%)'
                          : 'linear-gradient(90deg, #16A34A 0%, #4ADE80 100%)',
                  }}
                  className="h-full w-full rounded-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-y border-[#F3DCE5]">
              <div>
                <p className="text-[#6F4C58]">Source Account &amp; IFSC</p>
                <p className="mt-0.5 font-mono font-medium text-[#2D161E]">
                  {transaction.accountNumber || `#${transaction.accountId}`}
                  {transaction.ifscCode ? ` · ${transaction.ifscCode}` : ''}
                </p>
              </div>
              <div>
                <p className="text-[#6F4C58]">Beneficiary / UPI / Counterparty</p>
                <p className="mt-0.5 font-mono font-medium text-[#2D161E] break-all">
                  {transaction.counterpartyAccount || 'Direct ATM / Branch Terminal'}
                  {transaction.counterpartyIfsc ? ` (${transaction.counterpartyIfsc})` : ''}
                </p>
              </div>
              <div>
                <p className="text-[#6F4C58]">Balance Before → After (INR)</p>
                <p className="mt-0.5 font-mono font-medium text-[#2D161E] tabular-nums">
                  {formatINR(transaction.balanceBefore)} → {formatINR(transaction.balanceAfter)}
                </p>
              </div>
              <div>
                <p className="text-[#6F4C58]">24h Velocity &amp; IST Hour</p>
                <p className="mt-0.5 font-mono font-medium text-[#2D161E] tabular-nums">
                  {transaction.txFrequency24h} tx(s) in 24h · {String(transaction.txHour).padStart(2, '0')}:00 IST
                </p>
              </div>
              <div className="flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#DB2777] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[#6F4C58]">Location &amp; Geo Deviation</p>
                  <p className="mt-0.5 font-medium text-[#2D161E]">
                    {transaction.locationCity} ({transaction.locationDeviationKm.toLocaleString('en-IN')} km from home branch)
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[#6F4C58]">Device &amp; Behavioural Anomaly</p>
                  <p className="mt-0.5 font-medium text-[#2D161E]">
                    {transaction.deviceType} · {transaction.isNewDevice ? 'New Device' : 'Trusted'} · Index{' '}
                    {(transaction.behaviorAnomalyScore * 100).toFixed(0)}/100
                  </p>
                </div>
              </div>
              <div className="sm:col-span-2 flex items-start gap-1.5 pt-2 border-t border-[#F8E9EE]">
                <Clock className="w-3.5 h-3.5 text-[#DC2626] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[#6F4C58]">Recorded Timestamp (Indian Standard Time)</p>
                  <p className="mt-0.5 font-mono font-medium text-[#2D161E] tabular-nums">
                    {formatIST(transaction.createdAt, true)}
                  </p>
                </div>
              </div>
            </div>

            {transaction.explainability && transaction.explainability.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold text-[#2D161E] flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#DB2777]" />
                  <span>Explainable Random Forest Signals</span>
                </p>
                <div className="divide-y divide-[#F8E9EE]">
                  {transaction.explainability.map((sig, idx) => (
                    <div key={idx} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-medium text-[#2D161E]">{sig.feature}</span>
                        <span className="mx-1.5 text-[#E5C6D2]">·</span>
                        <span className="text-[#6F4C58]">{sig.value}</span>
                      </div>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          sig.impact === 'HIGH'
                            ? 'text-[#DC2626]'
                            : sig.impact === 'MEDIUM'
                              ? 'text-[#CA8A04]'
                              : 'text-[#16A34A]'
                        }`}
                      >
                        {sig.impact}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <motion.button
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={onClose}
                className="py-2 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] hover:opacity-95 text-white text-xs font-medium transition-opacity"
              >
                Close Audit Details
              </motion.button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected interface error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FFF9FB] p-6">
          <div className="max-w-md w-full bg-white border border-[#F3DCE5] rounded-2xl p-8 text-center space-y-4 shadow-lg">
            <ShieldAlert className="w-10 h-10 text-[#DC2626] mx-auto" />
            <h2 className="font-display text-lg font-semibold text-[#2D161E]">Interface Recovery Mode</h2>
            <p className="text-xs text-[#6F4C58]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] text-white text-xs font-medium"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
