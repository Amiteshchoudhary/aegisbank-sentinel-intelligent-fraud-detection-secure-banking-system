import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpDown,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { RiskCategory, TransactionRecord, TransactionStatus, TransactionType } from '../types';
import {
  formatINR,
  formatIST,
  isCreditTransaction,
  TX_TYPE_LABELS,
  TX_TYPE_SHORT,
} from '../utils/formatters';

export const RiskAlertIndicator: React.FC<{ category: RiskCategory }> = ({ category }) => {
  const prefersReducedMotion = useReducedMotion();

  if (category === 'HIGH') {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#DC2626] whitespace-nowrap">
        <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              animate={{ scale: [1, 2.1], opacity: [0.65, 0] }}
              transition={{ duration: 1.9, repeat: Infinity, ease: 'easeOut' }}
              className="absolute inline-flex h-full w-full rounded-full bg-[#DC2626]"
            />
          )}
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#DC2626]" />
        </span>
        <span>HIGH RISK</span>
      </span>
    );
  }

  if (category === 'MEDIUM') {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#CA8A04] whitespace-nowrap">
        <motion.span
          aria-hidden="true"
          animate={prefersReducedMotion ? undefined : { opacity: [0.45, 1, 0.45], scale: [0.9, 1.15, 0.9] }}
          transition={{ duration: 2.3, repeat: Infinity, ease: 'easeInOut' }}
          className="inline-flex h-1.5 w-1.5 rounded-full bg-[#EAB308] shrink-0"
        />
        <span>MEDIUM RISK</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#16A34A] whitespace-nowrap">
      <span className="inline-flex h-1.5 w-1.5 rounded-full bg-[#16A34A] shrink-0" />
      <span>LOW RISK</span>
    </span>
  );
};

export const TransactionStatusIndicator: React.FC<{ status: TransactionStatus }> = ({ status }) => {
  const prefersReducedMotion = useReducedMotion();

  if (status === 'COMPLETED') {
    return (
      <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#16A34A] whitespace-nowrap">
        <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              animate={{ opacity: [0.25, 0.6, 0.25], scale: [1, 1.55, 1] }}
              transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute inline-flex h-full w-full rounded-full bg-[#22C55E]"
            />
          )}
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
        </span>
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>COMPLETED</span>
      </span>
    );
  }

  if (status === 'PENDING_AUTH') {
    return (
      <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#CA8A04] whitespace-nowrap">
        <span className="relative flex h-2.5 w-2.5 items-center justify-center shrink-0">
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              animate={{ scale: [1, 2.3], opacity: [0.75, 0] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
              className="absolute inline-flex h-full w-full rounded-full bg-[#EAB308]"
            />
          )}
          <motion.span
            animate={prefersReducedMotion ? undefined : { scale: [0.9, 1.12, 0.9] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="relative inline-flex h-2 w-2 rounded-full bg-[#EAB308]"
          />
        </span>
        <motion.span
          animate={prefersReducedMotion ? undefined : { opacity: [1, 0.65, 1] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
          className="inline-flex items-center gap-1"
        >
          <Clock className="w-3 h-3 shrink-0" />
          <span>PENDING OTP</span>
        </motion.span>
      </span>
    );
  }

  if (status === 'BLOCKED') {
    return (
      <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DC2626] whitespace-nowrap">
        <span className="relative flex h-2.5 w-2.5 items-center justify-center shrink-0">
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              animate={{ scale: [1, 2.0], opacity: [0.6, 0] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
              className="absolute inline-flex h-full w-full rounded-full bg-[#DC2626]"
            />
          )}
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#DC2626]" />
        </span>
        <ShieldAlert className="w-3 h-3 shrink-0" />
        <span>BLOCKED</span>
      </span>
    );
  }

  return (
    <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#BE185D] whitespace-nowrap">
      <motion.span
        animate={prefersReducedMotion ? undefined : { opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        className="inline-flex h-1.5 w-1.5 rounded-full bg-[#DB2777] shrink-0"
      />
      <XCircle className="w-3 h-3 shrink-0" />
      <span>FAILED</span>
    </span>
  );
};

interface TransactionMonitorTableProps {
  title: string;
  subtitle?: string;
  transactions: TransactionRecord[];
  pageSize?: number;
  showExport?: boolean;
  onSelectTransaction: (tx: TransactionRecord) => void;
}

type SortKey = 'newest' | 'oldest' | 'risk_desc' | 'amount_desc';

export const TransactionMonitorTable: React.FC<TransactionMonitorTableProps> = ({
  title,
  subtitle,
  transactions,
  pageSize = 8,
  showExport = true,
  onSelectTransaction,
}) => {
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState<'ALL' | RiskCategory>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | TransactionType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TransactionStatus>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [page, setPage] = useState(1);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = transactions.filter((tx) => {
      if (riskFilter !== 'ALL' && tx.riskCategory !== riskFilter) return false;
      if (typeFilter !== 'ALL' && tx.txType !== typeFilter) return false;
      if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
      if (q) {
        const hay =
          `${tx.id} ${tx.referenceId} ${tx.accountNumber || ''} ${tx.counterpartyAccount || ''} ${tx.txType} ${tx.locationCity} ${tx.description} ${tx.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') return a.id - b.id;
      if (sortBy === 'risk_desc') return b.riskScore - a.riskScore;
      if (sortBy === 'amount_desc') return b.amount - a.amount;
      return b.id - a.id;
    });
  }, [transactions, search, riskFilter, typeFilter, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredAndSorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleFilterChange = (fn: () => void) => {
    fn();
    setPage(1);
  };

  const handleExportCsv = () => {
    if (filteredAndSorted.length === 0) return;
    const csvCell = (raw: string | number | null | undefined): string => {
      const str = String(raw ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = [
      'Reference ID',
      'Payment Rail',
      'Amount (INR)',
      'City',
      'Geo Deviation (km)',
      'Risk Score',
      'Risk Level',
      'Status',
      'Counterparty',
      'Description',
      'Timestamp (IST)',
    ];
    const rows = filteredAndSorted.map((t) => [
      csvCell(t.referenceId),
      csvCell(TX_TYPE_LABELS[t.txType]),
      t.amount.toFixed(2),
      csvCell(t.locationCity),
      String(t.locationDeviationKm),
      t.riskScore.toFixed(1),
      csvCell(t.riskCategory),
      csvCell(t.status),
      csvCell(t.counterpartyAccount || ''),
      csvCell(t.description || ''),
      csvCell(formatIST(t.createdAt)),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegisbank-sentinel-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden min-w-0">
      <div className="px-5 py-4 border-b border-[#F3DCE5] space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#2D161E]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#6F4C58]">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xs text-[#946E7B] tabular-nums">
              {filteredAndSorted.length} record{filteredAndSorted.length === 1 ? '' : 's'}
            </span>
            {showExport && (
              <button
                type="button"
                disabled={filteredAndSorted.length === 0}
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-lg border border-[#F3DCE5] bg-[#FFF9FB] hover:bg-[#FFF0F6] disabled:opacity-45 text-xs font-medium text-[#2D161E] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#DB2777]" />
                <span>Export CSV</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-2.5 items-center">
          <div className="relative xl:col-span-3 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#946E7B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => handleFilterChange(() => setSearch(e.target.value))}
              placeholder="Search ref, UPI ID, city..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#FFF9FB] border border-[#F3DCE5] rounded-xl text-[#2D161E] placeholder:text-[#946E7B] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
            />
          </div>

          <div className="xl:col-span-3 flex items-center gap-1 p-1 bg-[#FFF0F6] rounded-xl">
            {(['ALL', 'LOW', 'MEDIUM', 'HIGH'] as const).map((lvl) => {
              const active = riskFilter === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => handleFilterChange(() => setRiskFilter(lvl))}
                  className={`relative flex-1 px-2 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active ? 'text-[#2D161E]' : 'text-[#6F4C58] hover:text-[#2D161E]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="tableRiskFilterPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{lvl === 'ALL' ? 'All' : lvl}</span>
                </button>
              );
            })}
          </div>

          <div className="xl:col-span-2 min-w-0">
            <select
              aria-label="Filter by Indian payment rail"
              value={typeFilter}
              onChange={(e) => handleFilterChange(() => setTypeFilter(e.target.value as 'ALL' | TransactionType))}
              className="w-full px-3 py-2 text-xs bg-[#FFF9FB] border border-[#F3DCE5] rounded-xl text-[#2D161E] focus:outline-none focus:border-[#EC4899]"
            >
              <option value="ALL">All Payment Rails</option>
              <option value="UPI">UPI Transfers</option>
              <option value="IMPS">IMPS Transfers</option>
              <option value="NEFT">NEFT Transfers</option>
              <option value="RTGS">RTGS Transfers</option>
              <option value="ATM_WITHDRAWAL">ATM Withdrawals</option>
              <option value="CARD_PAYMENT">Debit/Credit Card</option>
              <option value="BANK_DEPOSIT">Bank Deposits</option>
            </select>
          </div>

          <div className="xl:col-span-2 min-w-0">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => handleFilterChange(() => setStatusFilter(e.target.value as 'ALL' | TransactionStatus))}
              className="w-full px-3 py-2 text-xs bg-[#FFF9FB] border border-[#F3DCE5] rounded-xl text-[#2D161E] focus:outline-none focus:border-[#EC4899]"
            >
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PENDING_AUTH">Pending OTP</option>
              <option value="BLOCKED">Blocked</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>

          <div className="xl:col-span-2 min-w-0 relative">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#946E7B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Sort transactions"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="w-full pl-8 pr-2 py-2 text-xs bg-[#FFF9FB] border border-[#F3DCE5] rounded-xl text-[#2D161E] focus:outline-none focus:border-[#EC4899]"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="risk_desc">Highest Risk</option>
              <option value="amount_desc">Highest Amount</option>
            </select>
          </div>
        </div>
      </div>

      {/* Zero forced overflow on desktop; responsive scroll only on narrow viewports */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#F3DCE5] bg-[#FFF9FB] text-[#6F4C58]">
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Transaction &amp; Ref</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Amount (INR)</th>
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Date &amp; Time (IST)</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Risk Score</th>
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Risk &amp; Status</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Audit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F8E9EE]">
            {pageItems.map((tx, idx) => {
              const isCredit = isCreditTransaction(tx.txType);
              const scoreColor =
                tx.riskCategory === 'HIGH'
                  ? 'text-[#DC2626]'
                  : tx.riskCategory === 'MEDIUM'
                    ? 'text-[#CA8A04]'
                    : 'text-[#16A34A]';
              const barColor =
                tx.riskCategory === 'HIGH'
                  ? '#DC2626'
                  : tx.riskCategory === 'MEDIUM'
                    ? '#EAB308'
                    : '#16A34A';

              const rowHover =
                tx.riskCategory === 'HIGH'
                  ? 'hover:bg-[#FEF2F2]/85'
                  : tx.riskCategory === 'MEDIUM'
                    ? 'hover:bg-[#FEFCE8]/85'
                    : 'hover:bg-[#F0FDF4]/70';
              const rowAccentBorder =
                tx.riskCategory === 'HIGH'
                  ? 'border-l-transparent hover:border-l-[#DC2626]'
                  : tx.riskCategory === 'MEDIUM'
                    ? 'border-l-transparent hover:border-l-[#EAB308]'
                    : 'border-l-transparent hover:border-l-[#16A34A]';

              return (
                <motion.tr
                  key={tx.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(idx * 0.025, 0.15) }}
                  onClick={() => onSelectTransaction(tx)}
                  className={`group border-l-[3px] cursor-pointer transition-colors duration-200 ${rowHover} ${rowAccentBorder}`}
                >
                  <td className="py-3 px-4 min-w-[200px] max-w-[280px]">
                    <p className="font-semibold text-[#2D161E] truncate">
                      {TX_TYPE_SHORT[tx.txType]}
                      <span className="font-normal text-[#946E7B]"> · {tx.locationCity}</span>
                    </p>
                    <p className="text-[#6F4C58] truncate">{tx.description || TX_TYPE_LABELS[tx.txType]}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#DB2777] tabular-nums">{tx.referenceId}</p>
                  </td>
                  <td
                    className={`py-3 px-4 font-mono text-right font-semibold tabular-nums whitespace-nowrap ${
                      isCredit ? 'text-[#16A34A]' : 'text-[#2D161E]'
                    }`}
                  >
                    {isCredit ? '+' : '-'}
                    {formatINR(tx.amount)}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#6F4C58] tabular-nums whitespace-nowrap">
                    {formatIST(tx.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex flex-col items-end gap-1">
                      <span className={`font-mono font-semibold tabular-nums whitespace-nowrap ${scoreColor}`}>
                        {tx.riskScore.toFixed(1)}
                        <span className="text-[#946E7B] font-normal"> / 100</span>
                      </span>
                      <div className="w-16 h-1.5 rounded-full bg-[#FCE7F3] overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, Math.max(6, tx.riskScore))}%` }}
                          transition={{ duration: 0.45, ease: 'easeOut' }}
                          className="h-full rounded-full"
                          style={{ backgroundColor: barColor }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex flex-col items-start">
                      <RiskAlertIndicator category={tx.riskCategory} />
                      <TransactionStatusIndicator status={tx.status} />
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTransaction(tx);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[#DB2777] group-hover:bg-[#EC4899] group-hover:text-white font-semibold transition-all duration-200"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Inspect</span>
                    </button>
                  </td>
                </motion.tr>
              );
            })}
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-[#6F4C58]">
                  No transactions match your current filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="px-5 py-3 border-t border-[#F3DCE5] bg-[#FFF9FB] flex items-center justify-between gap-4 text-xs">
          <span className="font-mono text-[#6F4C58] tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-[#F3DCE5] bg-white hover:bg-[#FFF0F6] disabled:opacity-45 text-[#2D161E] font-medium inline-flex items-center gap-1 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-[#F3DCE5] bg-white hover:bg-[#FFF0F6] disabled:opacity-45 text-[#2D161E] font-medium inline-flex items-center gap-1 transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
