import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Building2, Check, Copy, PlusCircle, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import { api, ApiError } from '../api';
import type { AccountType, BankAccount } from '../types';
import { formatINR, INDIAN_HOME_CITIES } from '../utils/formatters';
import { AnimatedCounter } from './MotionPrimitives';

interface AccountManagementViewProps {
  accounts: BankAccount[];
  onRefresh: () => void;
  onNotify: (type: 'success' | 'warning' | 'error', title: string, message: string) => void;
}

export const AccountManagementView: React.FC<AccountManagementViewProps> = ({
  accounts,
  onRefresh,
  onNotify,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [accountType, setAccountType] = useState<AccountType>('CURRENT');
  const [homeCity, setHomeCity] = useState<string>('Bengaluru');
  const [initialDeposit, setInitialDeposit] = useState<string>('150000');
  const [dailyLimit, setDailyLimit] = useState<string>('1000000');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editCity, setEditCity] = useState<string>('Mumbai');
  const [editLimit, setEditLimit] = useState<string>('500000');
  const [savingEdit, setSavingEdit] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard?.writeText(val).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    });
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api.createAccount({
        accountType,
        homeCity,
        initialDeposit: Number(initialDeposit),
        dailyLimit: Number(dailyLimit),
      });
      setShowCreateForm(false);
      onRefresh();
      onNotify(
        'success',
        'New Indian Account Opened',
        `${res.account.accountType} #${res.account.accountNumber} (${res.account.ifscCode}) created in ${res.account.homeCity}.`
      );
    } catch (err) {
      onNotify('error', 'Could Not Open Account', err instanceof ApiError ? err.message : 'Creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleFreeze = async (acc: BankAccount) => {
    try {
      const nextStatus = acc.status === 'ACTIVE' ? 'FROZEN' : 'ACTIVE';
      await api.updateAccountStatus(acc.id, nextStatus);
      onRefresh();
      onNotify(
        nextStatus === 'FROZEN' ? 'warning' : 'success',
        `Account ${nextStatus}`,
        `Account ${acc.accountNumber} (${acc.ifscCode}) is now ${nextStatus.toLowerCase()}.`
      );
    } catch (err) {
      onNotify('error', 'Action Failed', err instanceof ApiError ? err.message : 'Unable to update status.');
    }
  };

  const startEdit = (acc: BankAccount) => {
    setEditingId(acc.id);
    setEditCity(acc.homeCity);
    setEditLimit(String(acc.dailyLimit));
  };

  const handleSaveEdit = async (accId: number) => {
    setSavingEdit(true);
    try {
      await api.updateAccountSettings(accId, { homeCity: editCity, dailyLimit: Number(editLimit) });
      setEditingId(null);
      onRefresh();
      onNotify('success', 'Account Settings Updated', `Home branch updated to ${editCity} and daily limit saved.`);
    } catch (err) {
      onNotify('error', 'Update Failed', err instanceof ApiError ? err.message : 'Could not update settings.');
    } finally {
      setSavingEdit(false);
    }
  };

  const cardGradients = [
    'bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899]',
    'bg-gradient-to-r from-[#15803D] via-[#16A34A] to-[#22C55E]',
    'bg-gradient-to-r from-[#CA8A04] via-[#EAB308] to-[#EC4899]',
  ];

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-[#2D161E]">Indian Bank Account Management</h1>
          <p className="mt-1 text-sm text-[#6F4C58]">
            Manage simulated INR Savings, Salary, and Current accounts with 11-character IFSC codes, UPI handles,
            branch baselines, daily limits, and instant freeze controls.
          </p>
        </div>
        <motion.button
          whileHover={{ y: -2, scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="btn-sheen py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] text-white text-xs font-semibold shadow-md hover:shadow-lg flex items-center gap-2 whitespace-nowrap shrink-0 transition-shadow"
        >
          <PlusCircle className="w-4 h-4" />
          <span>{showCreateForm ? 'Close Form' : 'Open New Account'}</span>
        </motion.button>
      </div>

      {showCreateForm && (
        <motion.form
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={handleCreateAccount}
          className="bg-white border border-[#F3DCE5] rounded-2xl p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#F8E9EE] pb-3">
            <h2 className="font-display text-base font-semibold text-[#2D161E]">
              Open Simulated Indian Bank Account
            </h2>
            <span className="text-xs text-[#6F4C58]">Auto-assigns 14-digit A/C, IFSC &amp; UPI VPA</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Account Type</label>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as AccountType)}
                className="w-full px-3 py-2 text-sm border border-[#E9D5DD] rounded-xl bg-white"
              >
                <option value="SAVINGS">Savings Account</option>
                <option value="SALARY">Salary Account</option>
                <option value="CURRENT">Current Business Account</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Home Branch City</label>
              <select
                value={homeCity}
                onChange={(e) => setHomeCity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E9D5DD] rounded-xl bg-white"
              >
                {INDIAN_HOME_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Initial Sandbox Deposit (₹)</label>
              <input
                type="number"
                min={0}
                max={10000000}
                step={1000}
                required
                value={initialDeposit}
                onChange={(e) => setInitialDeposit(e.target.value)}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Daily Transfer Limit (₹)</label>
              <input
                type="number"
                min={25000}
                max={50000000}
                step={25000}
                required
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="w-full px-3 py-2 font-mono text-sm tabular-nums border border-[#E9D5DD] rounded-xl"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="py-2 px-4 rounded-xl border border-[#F3DCE5] text-xs font-medium text-[#6F4C58] hover:bg-[#FFF0F6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="py-2 px-5 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] hover:opacity-95 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {creating ? 'Provisioning Account...' : 'Create Account'}
            </button>
          </div>
        </motion.form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {accounts.map((acc, idx) => (
          <motion.div
            key={acc.id}
            whileHover={{ y: -3 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="card-elevate bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden min-w-0 flex flex-col justify-between"
          >
            <div className={`p-6 text-white ${cardGradients[idx % cardGradients.length]}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs text-[#FEF08A] font-semibold">
                    {acc.accountType} Account · {acc.currency}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <p className="font-mono text-sm font-semibold tracking-wider truncate">{acc.accountNumber}</p>
                    <button
                      type="button"
                      onClick={() => handleCopy(acc.accountNumber, `ac-${acc.id}`)}
                      aria-label="Copy account number"
                      className="text-white/80 hover:text-white"
                    >
                      {copiedKey === `ac-${acc.id}` ? (
                        <Check className="w-3.5 h-3.5 text-[#FEF08A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <span
                  className={`text-xs font-mono font-bold shrink-0 ${
                    acc.status === 'ACTIVE' ? 'text-[#DCFCE7]' : 'text-[#FEF08A]'
                  }`}
                >
                  {acc.status}
                </span>
              </div>

              <div className="mt-5">
                <p className="text-xs text-white/80">Available Balance</p>
                <p className="mt-1 text-3xl font-bold tracking-tight">
                  <AnimatedCounter value={acc.balance} prefix="₹" decimals={2} />
                </p>
              </div>

              <div className="mt-5 pt-4 border-t border-white/20 grid grid-cols-2 gap-3 text-xs">
                <div className="min-w-0">
                  <p className="text-white/80">IFSC Code</p>
                  <button
                    type="button"
                    onClick={() => handleCopy(acc.ifscCode, `ifsc-${acc.id}`)}
                    className="mt-0.5 font-mono font-semibold text-white inline-flex items-center gap-1.5 hover:text-[#FEF08A]"
                  >
                    <span>{acc.ifscCode}</span>
                    {copiedKey === `ifsc-${acc.id}` ? (
                      <Check className="w-3 h-3 text-[#FEF08A]" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-80" />
                    )}
                  </button>
                </div>
                <div className="min-w-0">
                  <p className="text-white/80">Linked UPI Handle</p>
                  <button
                    type="button"
                    onClick={() => handleCopy(acc.upiId, `upi-${acc.id}`)}
                    className="mt-0.5 font-mono font-medium text-[#FEF08A] truncate max-w-full inline-flex items-center gap-1.5"
                  >
                    <span className="truncate">{acc.upiId || 'Not assigned'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[#6F4C58]">
                <span className="inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#DB2777]" />
                  <span>
                    <strong className="text-[#2D161E]">{acc.homeCity}</strong> · {acc.branchName}
                  </span>
                </span>
                <span className="font-mono text-[#2D161E] font-semibold tabular-nums">
                  Daily Limit: {formatINR(acc.dailyLimit, false)}
                </span>
              </div>

              {editingId === acc.id ? (
                <div className="pt-3 border-t border-[#F8E9EE] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#6F4C58] mb-1">Home Branch City</label>
                    <select
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-[#E9D5DD] rounded-lg bg-white text-xs"
                    >
                      {INDIAN_HOME_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#6F4C58] mb-1">Daily Limit (₹)</label>
                    <input
                      type="number"
                      min={25000}
                      max={50000000}
                      step={25000}
                      value={editLimit}
                      onChange={(e) => setEditLimit(e.target.value)}
                      className="w-full px-2.5 py-1.5 font-mono border border-[#E9D5DD] rounded-lg text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 rounded-lg border border-[#F3DCE5] text-[#6F4C58]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => handleSaveEdit(acc.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#16A34A] text-white font-semibold"
                    >
                      {savingEdit ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-3 border-t border-[#F8E9EE] flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(acc)}
                    className="py-2 px-3.5 rounded-xl border border-[#F3DCE5] text-[#2D161E] hover:bg-[#FFF0F6] font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#DB2777]" />
                    <span>Branch &amp; Limit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFreeze(acc)}
                    className={`py-2 px-3.5 rounded-xl border font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                      acc.status === 'ACTIVE'
                        ? 'border-red-200 text-[#DC2626] hover:bg-red-50'
                        : 'border-green-200 text-[#16A34A] hover:bg-green-50'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{acc.status === 'ACTIVE' ? 'Freeze Account' : 'Unfreeze Account'}</span>
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
};
