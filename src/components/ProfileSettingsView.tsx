import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { KeyRound, Laptop, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import type { ActiveSessionRecord, AuthUser } from '../types';
import { formatIST, INDIAN_HOME_CITIES, isValidUpiId } from '../utils/formatters';

interface ProfileSettingsViewProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onNotify: (type: 'success' | 'warning' | 'error', title: string, message: string) => void;
}

export const ProfileSettingsView: React.FC<ProfileSettingsViewProps> = ({
  user,
  onUserUpdated,
  onNotify,
}) => {
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone || '+91 98200 11223');
  const [homeCity, setHomeCity] = useState(user.homeCity || 'Mumbai');
  const [defaultUpiId, setDefaultUpiId] = useState(user.defaultUpiId || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const [sessions, setSessions] = useState<ActiveSessionRecord[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const res = await api.getSessions();
      setSessions(res.sessions);
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    setFullName(user.fullName);
    setPhone(user.phone || '');
    setHomeCity(user.homeCity || 'Mumbai');
    setDefaultUpiId(user.defaultUpiId || '');
  }, [user]);

  useEffect(() => {
    loadSessions();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (defaultUpiId.trim() && !isValidUpiId(defaultUpiId)) {
      onNotify('error', 'Invalid UPI Handle', 'Enter a valid UPI ID such as yourname@aegisbank.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({
        fullName: fullName.trim(),
        phone: phone.trim(),
        homeCity,
        defaultUpiId: defaultUpiId.trim(),
      });
      onUserUpdated(res.user);
      onNotify('success', 'Profile Saved', 'Your Indian banking profile, branch baseline, and UPI VPA are updated.');
    } catch (err) {
      onNotify('error', 'Profile Update Failed', err instanceof ApiError ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      onNotify('error', 'Weak Password', 'New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('error', 'Password Mismatch', 'New password and confirmation do not match.');
      return;
    }
    setChangingPass(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (res.user) {
        onUserUpdated(res.user);
      }
      onNotify(
        'success',
        user.authProvider === 'GOOGLE' ? 'Backup Password Set' : 'Password Updated',
        user.authProvider === 'GOOGLE'
          ? 'You can now sign in with either Google or your email & password.'
          : 'Your scrypt-hashed password was updated successfully.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Password Change Failed',
        err instanceof ApiError ? err.message : 'Could not change password.'
      );
    } finally {
      setChangingPass(false);
    }
  };

  const handleRevokeOthers = async () => {
    setRevoking(true);
    try {
      const res = await api.revokeOtherSessions();
      await loadSessions();
      onNotify(
        'success',
        'Other Sessions Revoked',
        `${res.revokedCount} other active session${res.revokedCount === 1 ? '' : 's'} terminated.`
      );
    } catch (err) {
      onNotify('error', 'Action Failed', err instanceof ApiError ? err.message : 'Unable to revoke sessions.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#2D161E]">User Profile &amp; Security Settings</h1>
        <p className="mt-1 text-sm text-[#6F4C58]">
          Manage your Indian banking profile, default UPI handle, home city fraud baseline, password credentials, and
          active sessions.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#F8E9EE]">
            <div className="flex items-center gap-2.5">
              {user.avatarUrl && user.avatarUrl.startsWith('https://') ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-[#FBCFE8]"
                />
              ) : (
                <UserCheck className="w-4 h-4 text-[#DB2777]" />
              )}
              <div>
                <h2 className="font-display text-base font-semibold text-[#2D161E]">Customer Identity &amp; UPI Handle</h2>
                <p className="text-[11px] text-[#16A34A] font-medium">
                  {user.authProvider === 'GOOGLE'
                    ? 'Authenticated via Google Sign-In'
                    : user.authProvider === 'HYBRID'
                      ? 'Google Sign-In + Local Password linked'
                      : 'Email & Salted Password Authentication'}
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-[#DB2777] font-semibold">{user.role}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Registered Email (Read-Only)</label>
              <input
                type="email"
                disabled
                value={user.email}
                className="w-full px-3.5 py-2.5 text-sm border border-[#F3DCE5] rounded-xl bg-[#FFF9FB] text-[#946E7B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Mobile Number (+91)</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98200 11223"
                className="w-full px-3.5 py-2.5 font-mono text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Home City (Geo-Fraud Baseline)</label>
              <select
                value={homeCity}
                onChange={(e) => setHomeCity(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              >
                {INDIAN_HOME_CITIES.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">
                Default UPI Virtual Payment Address
              </label>
              <input
                type="text"
                value={defaultUpiId}
                onChange={(e) => setDefaultUpiId(e.target.value)}
                placeholder="aarav.sharma@aegisbank"
                className="w-full px-3.5 py-2.5 font-mono text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
              <p className="mt-1 text-[11px] text-[#6F4C58]">
                Simulated sandbox handle used for peer-to-peer UPI routing inside AegisBank Sentinel.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-[#946E7B]">Member since {formatIST(user.createdAt)}</span>
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="submit"
              disabled={savingProfile}
              className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] hover:opacity-95 disabled:opacity-60 text-white text-xs font-semibold shadow-sm"
            >
              {savingProfile ? 'Saving...' : 'Save Profile Changes'}
            </motion.button>
          </div>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="lg:col-span-5 bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2 pb-4 border-b border-[#F8E9EE]">
            <KeyRound className="w-4 h-4 text-[#DC2626]" />
            <h2 className="font-display text-base font-semibold text-[#2D161E]">
              {user.authProvider === 'GOOGLE' ? 'Set Backup Local Password' : 'Change Password'}
            </h2>
          </div>

          {user.authProvider === 'GOOGLE' ? (
            <p className="text-xs text-[#6F4C58] leading-relaxed">
              Your account currently signs in through Google. Optionally add a backup password below if you also want
              to sign in with email &amp; password.
            </p>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#2D161E] mb-1.5">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Confirm New Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
            />
          </div>
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={changingPass}
            className="w-full py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] hover:opacity-95 disabled:opacity-60 text-white text-xs font-semibold shadow-sm"
          >
            {changingPass
              ? 'Updating Credentials...'
              : user.authProvider === 'GOOGLE'
                ? 'Save Backup Password'
                : 'Update Password'}
          </motion.button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#F3DCE5] rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F8E9EE]">
            <div className="flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[#16A34A]" />
              <h2 className="font-display text-base font-semibold text-[#2D161E]">Active Authenticated Sessions</h2>
            </div>
            <button
              type="button"
              disabled={revoking || sessions.length <= 1}
              onClick={handleRevokeOthers}
              className="px-3 py-1.5 rounded-xl border border-red-200 text-[#DC2626] hover:bg-red-50 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{revoking ? 'Revoking...' : 'Revoke Other Sessions'}</span>
            </button>
          </div>

          {loadingSessions ? (
            <p className="text-xs text-[#6F4C58] py-4">Loading active sessions...</p>
          ) : (
            <div className="divide-y divide-[#F8E9EE] text-xs">
              {sessions.map((s) => (
                <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#2D161E]">
                      Session #{s.id}{' '}
                      {s.isCurrent && <span className="font-mono text-[#16A34A] ml-1.5">· Current Browser</span>}
                    </p>
                    <p className="text-[#6F4C58] mt-0.5 font-mono tabular-nums">
                      Started {formatIST(s.createdAt)}
                    </p>
                  </div>
                  <span className="font-mono text-[#946E7B] tabular-nums">Expires {formatIST(s.expiresAt)}</span>
                </div>
              ))}
              {sessions.length === 0 && (
                <p className="text-[#6F4C58] py-4">No active sessions found.</p>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-gradient-to-br from-[#FFF0F6] via-[#FFFFFF] to-[#FEFCE8] border border-[#F3DCE5] rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-[#16A34A] text-xs font-semibold">
            <ShieldCheck className="w-4 h-4" />
            <span>AegisBank Sentinel Security Posture</span>
          </div>
          <h3 className="font-display text-base font-bold text-[#2D161E]">Sandbox Indian Banking Compliance</h3>
          <ul className="space-y-2 text-xs text-[#6F4C58] leading-relaxed">
            <li>• Passwords use per-user salted scrypt hashing with constant-time verification.</li>
            <li>• Bearer tokens remain strictly in browser memory and authenticate WebSocket frames after handshake.</li>
            <li>• High-risk UPI, IMPS, NEFT, RTGS, ATM, and Card debits require secondary OTP verification before funds settle.</li>
            <li>• Simulated banking sandbox only — not linked to RBI, NPCI, or real commercial bank accounts.</li>
          </ul>
        </div>
      </div>
    </div>
  );
};
