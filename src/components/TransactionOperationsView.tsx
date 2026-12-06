import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CreditCard,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { BankAccount, TransactionOutcome, TransactionType } from '../types';
import {
  ALL_MONITORED_CITIES,
  formatINR,
  getCurrentISTHour,
  isValidIFSC,
  isValidUpiId,
  TX_TYPE_LABELS,
} from '../utils/formatters';

interface TransactionOperationsViewProps {
  mode: 'TRANSFER' | 'WITHDRAWAL_DEPOSIT';
  accounts: BankAccount[];
  onTransactionComplete: (outcome: TransactionOutcome) => void;
}

const TRANSFER_RAILS: { id: TransactionType; label: string; hint: string }[] = [
  { id: 'UPI', label: 'UPI Transfer', hint: 'Instant VPA · Up to ₹1,00,000' },
  { id: 'IMPS', label: 'IMPS', hint: '24x7 Instant · Account + IFSC' },
  { id: 'NEFT', label: 'NEFT', hint: 'Half-hourly clearing · IFSC' },
  { id: 'RTGS', label: 'RTGS', hint: 'High-value · Min ₹2,00,000' },
];

const CASH_CARD_RAILS: { id: TransactionType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'ATM_WITHDRAWAL', label: 'ATM Withdrawal', icon: ArrowUpRight },
  { id: 'CARD_PAYMENT', label: 'Debit / Credit Card', icon: CreditCard },
  { id: 'BANK_DEPOSIT', label: 'Bank Deposit', icon: ArrowDownLeft },
];

export const TransactionOperationsView: React.FC<TransactionOperationsViewProps> = ({
  mode,
  accounts,
  onTransactionComplete,
}) => {
  const [txType, setTxType] = useState<TransactionType>(mode === 'TRANSFER' ? 'UPI' : 'ATM_WITHDRAWAL');
  const [accountId, setAccountId] = useState<number>(accounts[0]?.id ?? 0);
  const [amount, setAmount] = useState<string>(mode === 'TRANSFER' ? '3500' : '10000');
  const [counterparty, setCounterparty] = useState<string>(
    mode === 'TRANSFER' ? 'priya.sharma@okhdfcbank' : ''
  );
  const [counterpartyIfsc, setCounterpartyIfsc] = useState<string>('HDFC0000240');
  const [locationCity, setLocationCity] = useState<string>(accounts[0]?.homeCity || 'Mumbai');
  const [txHour, setTxHour] = useState<number>(() => getCurrentISTHour());
  const [txFrequency, setTxFrequency] = useState<number>(1);
  const [deviceProfile, setDeviceProfile] = useState<'trusted' | 'new_device'>('trusted');
  const [behaviorAnomaly, setBehaviorAnomaly] = useState<number>(8);
  const [description, setDescription] = useState<string>(
    mode === 'TRANSFER' ? 'UPI Payment - Utility & Merchant Settlement' : 'ATM Cash Withdrawal - Home Branch'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastOutcome, setLastOutcome] = useState<TransactionOutcome | null>(null);

  useEffect(() => {
    setError(null);
    if (mode === 'TRANSFER') {
      setTxType('UPI');
      setAmount('3500');
      setCounterparty('priya.sharma@okhdfcbank');
      setCounterpartyIfsc('HDFC0000240');
      setDescription('UPI Payment - Utility & Merchant Settlement');
    } else {
      setTxType('ATM_WITHDRAWAL');
      setAmount('10000');
      setCounterparty('');
      setDescription('ATM Cash Withdrawal - Local Branch');
    }
  }, [mode]);

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((a) => a.id === accountId)) {
      setAccountId(accounts[0].id);
      setLocationCity(accounts[0].homeCity);
    }
  }, [accounts, accountId]);

  const selectedAccount = accounts.find((a) => a.id === accountId) || accounts[0];

  const handleSelectRail = (rail: TransactionType) => {
    setTxType(rail);
    setError(null);
    if (rail === 'UPI') {
      setCounterparty('priya.sharma@okhdfcbank');
      setAmount('3500');
      setDescription('UPI Instant Transfer');
    } else if (rail === 'IMPS') {
      setCounterparty(accounts[1]?.accountNumber || '304411889021');
      setCounterpartyIfsc(accounts[1]?.ifscCode || 'SBIN0004312');
      setAmount('28500');
      setDescription('IMPS Instant Beneficiary Transfer');
    } else if (rail === 'NEFT') {
      setCounterparty('00421050098211');
      setCounterpartyIfsc('ICIC0000104');
      setAmount('55000');
      setDescription('NEFT Electronic Funds Transfer');
    } else if (rail === 'RTGS') {
      setCounterparty('00240500991822');
      setCounterpartyIfsc('HDFC0000060');
      setAmount('225000');
      setDescription('RTGS High-Value Settlement');
    } else if (rail === 'ATM_WITHDRAWAL') {
      setAmount('10000');
      setDescription(`ATM Cash Withdrawal - ${selectedAccount?.homeCity || 'Mumbai'}`);
    } else if (rail === 'CARD_PAYMENT') {
      setCounterparty('RELIANCE-DIGITAL-POS');
      setAmount('14999');
      setDescription('Debit/Credit Card POS Purchase');
    } else if (rail === 'BANK_DEPOSIT') {
      setCounterparty('INWARD-NEFT-CLEARING');
      setAmount('75000');
      setDescription('Bank Branch / NEFT Inward Deposit');
    }
  };

  const applyPreset = (preset: 'normal' | 'medium' | 'high_risk') => {
    const bal = selectedAccount?.balance ?? 300000;
    const home = selectedAccount?.homeCity ?? 'Mumbai';
    setError(null);

    if (preset === 'normal') {
      const targetRail: TransactionType = mode === 'TRANSFER' ? 'UPI' : 'ATM_WITHDRAWAL';
      setTxType(targetRail);
      setAmount(targetRail === 'UPI' ? '2450' : '8000');
      if (targetRail === 'UPI') setCounterparty('swiggy.instamart@icici');
      setLocationCity(home);
      setTxHour(14);
      setTxFrequency(1);
      setDeviceProfile('trusted');
      setBehaviorAnomaly(6);
      setDescription(
        targetRail === 'UPI'
          ? `Routine Daytime UPI Payment (${home})`
          : `Routine Local ATM Withdrawal (${home})`
      );
    } else if (preset === 'medium') {
      const targetRail: TransactionType = mode === 'TRANSFER' ? 'IMPS' : 'CARD_PAYMENT';
      setTxType(targetRail);
      setAmount(String(Math.round(Math.min(bal * 0.28, 72000))));
      if (targetRail === 'IMPS') {
        setCounterparty('91802004411289');
        setCounterpartyIfsc('UTIB0000192');
      } else {
        setCounterparty('CROMA-RETAIL-OUTSTATION');
      }
      setLocationCity(home === 'Delhi' ? 'Chennai' : 'Delhi');
      setTxHour(23);
      setTxFrequency(4);
      setDeviceProfile('new_device');
      setBehaviorAnomaly(42);
      setDescription('Outstation Late-Evening New-Device Transaction');
    } else {
      const targetRail: TransactionType = mode === 'TRANSFER' ? 'IMPS' : 'ATM_WITHDRAWAL';
      setTxType(targetRail);
      setAmount(String(Math.max(25000, Math.round(Math.min(bal * 0.68, 285000)))));
      if (targetRail === 'IMPS') {
        setCounterparty('88440099112233');
        setCounterpartyIfsc('ICIC0000499');
      }
      setLocationCity('Moscow');
      setTxHour(2);
      setTxFrequency(10);
      setDeviceProfile('new_device');
      setBehaviorAnomaly(89);
      setDescription('Cross-Border Late-Night High-Drain Anomaly (Unrecognized Device)');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccount) return;
    setError(null);

    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setError('Please enter a valid INR amount greater than ₹0.');
      return;
    }
    if (txType === 'UPI' && !isValidUpiId(counterparty)) {
      setError('Invalid UPI ID format. Example: priya.sharma@okhdfcbank');
      return;
    }
    if ((txType === 'IMPS' || txType === 'NEFT' || txType === 'RTGS') && !isValidIFSC(counterpartyIfsc)) {
      setError('Invalid 11-character Indian IFSC code. Example: HDFC0000240 or SBIN0004312');
      return;
    }
    if (txType === 'RTGS' && numAmt < 200000) {
      setError('RTGS requires a minimum transfer value of ₹2,00,000.00.');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `in-tx-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const outcome = await api.submitTransaction({
        accountId: selectedAccount.id,
        txType,
        amount: numAmt,
        counterpartyAccount: counterparty.trim() || undefined,
        counterpartyIfsc:
          txType === 'IMPS' || txType === 'NEFT' || txType === 'RTGS'
            ? counterpartyIfsc.trim().toUpperCase()
            : undefined,
        locationCity,
        txHour,
        simulatedFrequencyOverride: txFrequency,
        deviceType:
          deviceProfile === 'trusted'
            ? 'Registered Android Handset (Biometric)'
            : 'Unrecognized External Browser / New Device',
        isNewDevice: deviceProfile === 'new_device',
        behaviorAnomalyScore: behaviorAnomaly / 100,
        description,
        idempotencyKey,
      });
      setLastOutcome(outcome);
      onTransactionComplete(outcome);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Transaction failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const needsIfsc = txType === 'IMPS' || txType === 'NEFT' || txType === 'RTGS';

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-[#2D161E]">
            {mode === 'TRANSFER' ? 'UPI & Indian Money Transfer' : 'ATM Withdrawals, Cards & Deposits'}
          </h1>
          <p className="mt-1 text-sm text-[#6F4C58]">
            Simulated Indian payment rails scored in real time by the 12-feature Random Forest model before ACID
            settlement. High-risk outbound payments trigger 6-digit OTP verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-[#F3DCE5] rounded-xl self-start lg:self-auto">
          <button
            type="button"
            onClick={() => applyPreset('normal')}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg text-[#16A34A] hover:bg-green-50 transition-colors whitespace-nowrap"
          >
            Normal Profile
          </button>
          <button
            type="button"
            onClick={() => applyPreset('medium')}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg text-[#CA8A04] hover:bg-yellow-50 transition-colors whitespace-nowrap"
          >
            Medium Anomaly
          </button>
          <button
            type="button"
            onClick={() => applyPreset('high_risk')}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg text-[#DC2626] hover:bg-red-50 transition-colors whitespace-nowrap"
          >
            High-Risk Fraud Test
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-5 min-w-0"
        >
          {mode === 'TRANSFER' ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {TRANSFER_RAILS.map((rail) => {
                const active = txType === rail.id;
                return (
                  <button
                    key={rail.id}
                    type="button"
                    onClick={() => handleSelectRail(rail.id)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-gradient-to-br from-[#DC2626] to-[#EC4899] text-white border-[#DC2626] shadow-sm'
                        : 'bg-[#FFF9FB] text-[#2D161E] border-[#F3DCE5] hover:border-[#EC4899]/50'
                    }`}
                  >
                    <p className="text-xs font-semibold whitespace-nowrap">{rail.label}</p>
                    <p className={`mt-0.5 text-[11px] truncate ${active ? 'text-[#FEF08A]' : 'text-[#6F4C58]'}`}>
                      {rail.hint}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FFF0F6] rounded-xl w-fit">
              {CASH_CARD_RAILS.map((rail) => {
                const Icon = rail.icon;
                const active = txType === rail.id;
                return (
                  <button
                    key={rail.id}
                    type="button"
                    onClick={() => handleSelectRail(rail.id)}
                    className={`relative px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                      active ? 'text-[#2D161E]' : 'text-[#6F4C58] hover:text-[#2D161E]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="cashRailTab"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 bg-white rounded-lg shadow-xs"
                      />
                    )}
                    <Icon className="w-3.5 h-3.5 relative z-10 text-[#DB2777]" />
                    <span className="relative z-10">{rail.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Source Indian Bank Account</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.accountType} ({acc.accountNumber.slice(-6)}) — {formatINR(acc.balance)}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">
                Amount in Indian Rupees (₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                max="50000000"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
          </div>

          {txType === 'UPI' && (
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Beneficiary UPI ID (VPA)</label>
              <input
                type="text"
                required
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder="e.g. rohan.verma@okaxis or swiggy@icici"
                className="w-full px-3.5 py-2.5 font-mono text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
          )}

          {needsIfsc && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#2D161E] mb-1.5">
                  Beneficiary Account Number
                </label>
                <input
                  type="text"
                  required
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  placeholder="e.g. 304411889021"
                  className="w-full px-3.5 py-2.5 font-mono text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2D161E] mb-1.5">
                  Beneficiary IFSC Code (11 chars)
                </label>
                <input
                  type="text"
                  required
                  maxLength={11}
                  value={counterpartyIfsc}
                  onChange={(e) => setCounterpartyIfsc(e.target.value.toUpperCase())}
                  placeholder="e.g. HDFC0000240"
                  className={`w-full px-3.5 py-2.5 font-mono text-sm uppercase border rounded-xl focus:outline-none focus:ring-2 ${
                    counterpartyIfsc.length === 0 || isValidIFSC(counterpartyIfsc)
                      ? 'border-[#E9D5DD] focus:ring-[#EC4899]/20 focus:border-[#EC4899]'
                      : 'border-red-400 focus:ring-red-200 focus:border-red-500'
                  }`}
                />
              </div>
            </div>
          )}

          {txType === 'CARD_PAYMENT' && (
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Merchant / POS Terminal</label>
              <input
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder="e.g. RELIANCE-DIGITAL-POS or FLIPKART-ONLINE"
                className="w-full px-3.5 py-2.5 font-mono text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
          )}

          <div className="pt-4 border-t border-[#F8E9EE] space-y-4">
            <p className="text-xs font-semibold text-[#2D161E]">
              Geo-Location, Device &amp; Behavioural Context (Evaluated by Random Forest Engine)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-[#6F4C58] mb-1.5">
                  City (Home: {selectedAccount?.homeCity ?? 'Mumbai'})
                </label>
                <select
                  value={locationCity}
                  onChange={(e) => setLocationCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E9D5DD] rounded-xl bg-white"
                >
                  {ALL_MONITORED_CITIES.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#6F4C58] mb-1.5">IST Hour (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={txHour}
                  onChange={(e) => setTxHour(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs text-[#6F4C58] mb-1.5">24h Velocity Count</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={txFrequency}
                  onChange={(e) => setTxFrequency(Number(e.target.value))}
                  className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#6F4C58] mb-1.5">Device Trust Fingerprint</label>
                <select
                  value={deviceProfile}
                  onChange={(e) => setDeviceProfile(e.target.value as 'trusted' | 'new_device')}
                  className="w-full px-3 py-2 text-sm border border-[#E9D5DD] rounded-xl bg-white"
                >
                  <option value="trusted">Trusted Registered Device</option>
                  <option value="new_device">New / Unrecognized Device</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#6F4C58] mb-1.5">
                  Behavioural Anomaly Index ({behaviorAnomaly}/100)
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={behaviorAnomaly}
                  onChange={(e) => setBehaviorAnomaly(Number(e.target.value))}
                  className="w-full accent-[#EC4899] mt-2"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Payment Narration / Remarks</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="text-xs text-[#6F4C58]">
              Available:{' '}
              <span className="font-mono font-semibold text-[#16A34A] tabular-nums">
                {formatINR(selectedAccount?.balance ?? 0)}
              </span>
              {selectedAccount && (
                <span className="ml-2 text-[#946E7B]">· Limit {formatINR(selectedAccount.dailyLimit, false)}</span>
              )}
            </div>
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              type="submit"
              disabled={submitting || !selectedAccount}
              className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] hover:opacity-95 disabled:opacity-60 text-white text-sm font-semibold shadow-md transition-opacity flex items-center gap-2 whitespace-nowrap"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>{submitting ? 'Scoring via Random Forest...' : `Submit ${TX_TYPE_LABELS[txType]}`}</span>
            </motion.button>
          </div>
        </form>

        <div className="lg:col-span-5 bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-5 min-w-0">
          <div className="flex items-center justify-between border-b border-[#F8E9EE] pb-4">
            <h2 className="font-display text-base font-semibold text-[#2D161E]">
              Explainable ML Risk Assessment
            </h2>
            {lastOutcome && (
              <span className="font-mono text-xs text-[#DB2777] font-semibold tabular-nums">
                {lastOutcome.prediction.latencyMs} ms
              </span>
            )}
          </div>

          {!lastOutcome ? (
            <div className="py-10 text-center space-y-2.5">
              <ShieldCheck className="w-8 h-8 text-[#16A34A] mx-auto" />
              <p className="text-sm font-semibold text-[#2D161E]">Ready for Real-Time Scoring</p>
              <p className="text-xs text-[#6F4C58] max-w-xs mx-auto leading-relaxed">
                Submit a simulated Indian payment or pick a scenario preset above to inspect Random Forest tree
                votes, explainable anomaly drivers, and secondary OTP gating.
              </p>
            </div>
          ) : (
            <motion.div
              key={lastOutcome.transaction.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-5"
            >
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs text-[#6F4C58]">
                    Ref <span className="font-mono text-[#DB2777]">{lastOutcome.transaction.referenceId}</span>
                  </p>
                  <p
                    className={`mt-1 font-mono text-3xl font-bold tabular-nums whitespace-nowrap ${
                      lastOutcome.prediction.riskCategory === 'HIGH'
                        ? 'text-[#DC2626]'
                        : lastOutcome.prediction.riskCategory === 'MEDIUM'
                          ? 'text-[#CA8A04]'
                          : 'text-[#16A34A]'
                    }`}
                  >
                    {lastOutcome.prediction.riskScore.toFixed(1)}
                    <span className="text-sm font-normal text-[#946E7B]"> / 100</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-[#6F4C58]">Classification</p>
                  <p
                    className={`mt-1 text-sm font-bold ${
                      lastOutcome.prediction.riskCategory === 'HIGH'
                        ? 'text-[#DC2626]'
                        : lastOutcome.prediction.riskCategory === 'MEDIUM'
                          ? 'text-[#CA8A04]'
                          : 'text-[#16A34A]'
                    }`}
                  >
                    {lastOutcome.prediction.riskCategory} RISK
                  </p>
                </div>
              </div>

              <div>
                <div className="w-full h-2.5 bg-[#FFF0F6] rounded-full overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: Math.min(1, Math.max(0.04, lastOutcome.prediction.riskScore / 100)) }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full w-full rounded-full"
                    style={{
                      transformOrigin: 'left',
                      background:
                        lastOutcome.prediction.riskCategory === 'HIGH'
                          ? 'linear-gradient(90deg, #EAB308 0%, #DC2626 100%)'
                          : lastOutcome.prediction.riskCategory === 'MEDIUM'
                            ? 'linear-gradient(90deg, #FACC15 0%, #EC4899 100%)'
                            : 'linear-gradient(90deg, #16A34A 0%, #4ADE80 100%)',
                    }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[#6F4C58] font-mono tabular-nums">
                  <span>Prob: {(lastOutcome.prediction.fraudProbability * 100).toFixed(2)}%</span>
                  <span>
                    Votes: {lastOutcome.prediction.treeVotes.fraudTrees}/{lastOutcome.prediction.treeVotes.totalTrees}{' '}
                    trees
                  </span>
                </div>
              </div>

              <div className="py-3 border-y border-[#F8E9EE] text-xs text-[#6F4C58] leading-relaxed flex items-start gap-2.5">
                {lastOutcome.prediction.riskCategory === 'HIGH' ? (
                  <ShieldAlert className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold text-[#2D161E]">
                    Decision: {lastOutcome.transaction.status.replace('_', ' ')}
                  </p>
                  <p className="mt-1">{lastOutcome.prediction.decisionAdvisory}</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#2D161E] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#DB2777]" />
                  <span>Why This Score Was Assigned (Explainable ML)</span>
                </p>
                <div className="divide-y divide-[#F8E9EE] border-t border-[#F8E9EE]">
                  {lastOutcome.prediction.topRiskFactors.map((factor, i) => (
                    <div key={i} className="py-2 flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0">
                        <span className="text-[#2D161E] font-medium">{factor.feature}</span>
                        <span className="mx-1.5 text-[#E5C6D2]">·</span>
                        <span className="text-[#6F4C58]">{factor.value}</span>
                      </div>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          factor.impact === 'HIGH'
                            ? 'text-[#DC2626]'
                            : factor.impact === 'MEDIUM'
                              ? 'text-[#CA8A04]'
                              : 'text-[#16A34A]'
                        }`}
                      >
                        {factor.impact}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
};
