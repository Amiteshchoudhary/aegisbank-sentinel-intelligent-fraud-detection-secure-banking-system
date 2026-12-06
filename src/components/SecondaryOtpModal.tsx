import React, { useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { api, ApiError } from '../api';
import type { AuthRequestRecord, RiskFactorSignal } from '../types';
import { formatINR, formatIST, TX_TYPE_LABELS } from '../utils/formatters';

interface SecondaryOtpModalProps {
  authRequest: AuthRequestRecord;
  riskFactors?: RiskFactorSignal[];
  onClose: () => void;
  onResolved: () => void;
}

export const SecondaryOtpModal: React.FC<SecondaryOtpModalProps> = ({
  authRequest,
  riskFactors,
  onClose,
  onResolved,
}) => {
  const [otpInput, setOtpInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [currentReq, setCurrentReq] = useState<AuthRequestRecord>(authRequest);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpInput.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await api.verifyOtp(currentReq.id, otpInput.trim());
      setCurrentReq(res.authRequest);
      if (res.verified) {
        setFeedback({ type: 'success', text: res.message });
        onResolved();
      } else {
        setFeedback({ type: 'error', text: res.message });
        setOtpInput('');
        if (res.blocked) {
          onResolved();
        }
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Verification failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelTransaction = async () => {
    setSubmitting(true);
    try {
      await api.cancelAuthRequest(currentReq.id);
      setFeedback({
        type: 'error',
        text: 'High-risk transaction declined and blocked. Your INR account balance was not deducted.',
      });
      setCurrentReq((prev) => ({ ...prev, status: 'FAILED' }));
      onResolved();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to cancel request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const isClosed = currentReq.status !== 'PENDING';
  const railLabel = currentReq.txType ? TX_TYPE_LABELS[currentReq.txType] : 'High-Risk Transaction';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-[#881337]/30 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="otp-modal-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        className="w-full max-w-lg bg-white border border-[#F3DCE5] rounded-2xl overflow-hidden shadow-2xl"
      >
        <div className="px-6 py-5 bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#FEF08A] shrink-0 mt-0.5" />
            <div>
              <h3 id="otp-modal-title" className="font-display text-base font-semibold">
                Secondary OTP Verification Required
              </h3>
              <p className="mt-1 text-xs text-rose-50">
                {railLabel} {currentReq.referenceId ? `(${currentReq.referenceId})` : ''} held · Balance untouched
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-white/80 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-3 gap-4 pb-4 border-b border-[#F3DCE5] text-xs">
            <div>
              <p className="text-[#6F4C58]">Held Amount (INR)</p>
              <p className="mt-1 font-mono text-base font-semibold text-[#2D161E] tabular-nums">
                {formatINR(currentReq.amount ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-[#6F4C58]">ML Risk Score</p>
              <p className="mt-1 font-mono text-base font-semibold text-[#DC2626] tabular-nums whitespace-nowrap">
                {(currentReq.riskScore ?? 0).toFixed(1)} / 100
              </p>
            </div>
            <div>
              <p className="text-[#6F4C58]">Fraud Probability</p>
              <p className="mt-1 font-mono text-base font-semibold text-[#DB2777] tabular-nums">
                {((currentReq.fraudProbability ?? 0) * 100).toFixed(1)}%
              </p>
            </div>
          </div>

          <div className="text-xs text-[#6F4C58] flex flex-wrap items-center gap-2">
            <span>Account {currentReq.accountNumber || '—'}</span>
            <span className="text-[#E5C6D2]">·</span>
            <span>Location: {currentReq.locationCity || '—'}</span>
            <span className="text-[#E5C6D2]">·</span>
            <span>Expires: {formatIST(currentReq.expiresAt)}</span>
          </div>

          {riskFactors && riskFactors.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#2D161E]">Explainable ML Triggers</p>
              <ul className="space-y-1 text-xs text-[#6F4C58]">
                {riskFactors.map((f, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between py-1 border-b border-[#F8E9EE] last:border-0 gap-2"
                  >
                    <span>{f.feature}</span>
                    <span className="font-mono text-[#2D161E] text-right">{f.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!isClosed && (
            <div className="p-4 rounded-xl bg-[#FEFCE8] border border-yellow-300/80 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#2D161E]">Simulated SMS / Authenticator OTP (SANDBOX)</p>
                <p className="mt-0.5 text-xs text-[#6F4C58]">
                  Valid 5 min · {currentReq.maxAttempts - currentReq.attempts} attempt(s) remaining
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-lg font-bold tracking-widest text-[#DC2626] tabular-nums">
                  {currentReq.otpSimulationCode}
                </span>
                <button
                  type="button"
                  onClick={() => setOtpInput(currentReq.otpSimulationCode)}
                  className="text-xs font-semibold text-[#DB2777] hover:text-[#BE185D] underline whitespace-nowrap"
                >
                  Auto-Fill
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-green-50 border-green-200 text-green-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {!isClosed ? (
            <form onSubmit={handleVerify} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#2D161E] mb-1.5">
                  Enter 6-Digit Verification OTP
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 6 digits (or test wrong OTP to block)"
                  className="w-full px-4 py-2.5 font-mono text-base tracking-widest border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/25 focus:border-[#EC4899]"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCancelTransaction}
                  className="py-2.5 px-4 rounded-xl border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-medium transition-colors whitespace-nowrap"
                >
                  Reject &amp; Block
                </button>
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  disabled={submitting || otpInput.length < 6}
                  className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] hover:opacity-95 disabled:opacity-60 text-white text-xs font-medium shadow-sm transition-opacity whitespace-nowrap"
                >
                  {submitting ? 'Verifying...' : 'Approve & Settle'}
                </motion.button>
              </div>
            </form>
          ) : (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={onClose}
                className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] text-white text-xs font-medium"
              >
                Done
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
