import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { api, ApiError } from '../api';
import { GooglePopupError, signInWithGooglePopup } from '../firebase';
import type { AuthUser, BankAccount } from '../types';
import { INDIAN_HOME_CITIES } from '../utils/formatters';

interface AuthScreenProps {
  onAuthenticated: (
    token: string,
    user: AuthUser,
    accounts: BankAccount[],
    meta?: { provider?: 'GOOGLE' | 'LOCAL' | 'DEMO'; isNewUser?: boolean }
  ) => void;
}

const GoogleLogoIcon: React.FC = () => (
  <svg viewBox="0 0 48 48" className="w-[18px] h-[18px] shrink-0" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'admin'>('login');
  const [setupStatus, setSetupStatus] = useState<{
    adminClaimed: boolean;
    envAdminConfigured: boolean;
    googleAuthEnabled: boolean;
  }>({
    adminClaimed: false,
    envAdminConfigured: false,
    googleAuthEnabled: true,
  });

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+91-98201-44100');
  const [homeCity, setHomeCity] = useState<string>('Mumbai');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    api
      .getSetupStatus()
      .then(setSetupStatus)
      .catch(() => {});
  }, []);

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const popupResult = await signInWithGooglePopup();
      const res = await api.googleLogin({
        idToken: popupResult.idToken,
        homeCity,
        claimAdmin: mode === 'admin' && !setupStatus.adminClaimed && !setupStatus.envAdminConfigured,
      });
      onAuthenticated(res.token, res.user, res.accounts, {
        provider: 'GOOGLE',
        isNewUser: res.isNewUser,
      });
    } catch (err) {
      if (err instanceof GooglePopupError) {
        if (!err.cancelled) {
          setError(err.message);
        }
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to complete Google sign-in right now. Please try again.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        onAuthenticated(res.token, res.user, res.accounts, { provider: 'LOCAL' });
      } else if (mode === 'register') {
        const res = await api.register({ fullName, email, password, phone, homeCity });
        onAuthenticated(res.token, res.user, res.accounts, { provider: 'LOCAL', isNewUser: true });
      } else {
        const res = await api.claimAdmin({ fullName, email, password, homeCity, adminPasscode });
        onAuthenticated(res.token, res.user, res.accounts, { provider: 'LOCAL', isNewUser: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete authentication.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoSession = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.startDemoSession();
      onAuthenticated(res.token, res.user, res.accounts, { provider: 'DEMO', isNewUser: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to launch simulated Indian banking session.');
    } finally {
      setLoading(false);
    }
  };

  const isBusy = loading || googleLoading;
  const showGoogleButton =
    setupStatus.googleAuthEnabled &&
    (mode !== 'admin' || (!setupStatus.adminClaimed && !setupStatus.envAdminConfigured));

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#FFF9FB] relative overflow-hidden">
      {/* Left: Crisp Editorial White & True Pink / Crimson / Yellow / Green Showcase */}
      <div className="lg:col-span-6 relative overflow-hidden bg-gradient-to-br from-[#FFFFFF] via-[#FFF1F6] to-[#FEF9C3]/45 text-[#2D161E] p-8 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#F3DCE5]">
        <div
          className="animate-orb-slow pointer-events-none absolute -top-20 -right-20 h-72 w-72 rounded-full opacity-30 blur-3xl"
          style={{ background: 'radial-gradient(circle, #EC4899 0%, #F43F5E 60%, transparent 100%)' }}
        />
        <div
          className="animate-orb-alt pointer-events-none absolute -bottom-24 -left-16 h-72 w-72 rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, #22C55E 0%, #FACC15 65%, transparent 100%)' }}
        />

        <div className="relative z-10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#DC2626] to-[#EC4899] flex items-center justify-center shadow-md">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <span className="font-display font-bold text-lg tracking-tight text-[#2D161E]">
              AegisBank Sentinel
            </span>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="mt-10 max-w-xl"
          >
            <p className="text-xs font-semibold text-[#DB2777]">
              Indian Digital Banking Sandbox · Random Forest Fraud Engine · IST Telemetry
            </p>
            <h1 className="mt-3 font-display text-3xl lg:text-4xl font-bold tracking-tight leading-tight text-[#2D161E]">
              Intelligent Fraud Detection &amp; Secure Banking Platform
            </h1>
            <p className="mt-4 text-sm lg:text-base text-[#6F4C58] leading-relaxed">
              Simulate UPI, IMPS, NEFT, RTGS, ATM, and Card payments in Indian Rupees (₹) with real-time 12-feature
              Random Forest scoring, explainable risk breakdowns, secondary 6-digit OTP protection, and WebSocket
              updates.
            </p>
          </motion.div>

          {/* Editorial Light Pipeline SVG (Red, True Pink, Yellow, Green on White) */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08 }}
            className="mt-9 border border-[#F3DCE5] rounded-2xl bg-white/90 p-5 shadow-xs"
          >
            <p className="text-xs font-semibold text-[#2D161E] mb-3.5">Real-Time Indian Payment Risk Pipeline</p>
            <svg
              viewBox="0 0 600 124"
              className="w-full h-auto"
              role="img"
              aria-label="End to end Indian banking fraud detection pipeline"
            >
              <defs>
                <marker
                  id="arrowPink"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#EC4899" />
                </marker>
              </defs>
              <rect x="4" y="16" width="124" height="68" rx="12" fill="#FFF0F6" stroke="#EC4899" strokeWidth="1.5" />
              <text x="66" y="45" textAnchor="middle" fill="#2D161E" fontSize="11" fontWeight="700">
                Payment Rails
              </text>
              <text x="66" y="63" textAnchor="middle" fill="#DB2777" fontSize="9.5" fontWeight="500">
                UPI · IMPS · NEFT · RTGS
              </text>

              <line x1="128" y1="50" x2="156" y2="50" stroke="#EC4899" strokeWidth="1.75" markerEnd="url(#arrowPink)" />

              <rect x="160" y="16" width="132" height="68" rx="12" fill="#FEF2F2" stroke="#DC2626" strokeWidth="1.5" />
              <text x="226" y="45" textAnchor="middle" fill="#2D161E" fontSize="11" fontWeight="700">
                Random Forest ML
              </text>
              <text x="226" y="63" textAnchor="middle" fill="#DC2626" fontSize="9.5" fontWeight="500">
                12 Features + XAI
              </text>

              <line x1="292" y1="50" x2="322" y2="50" stroke="#EC4899" strokeWidth="1.75" markerEnd="url(#arrowPink)" />

              <rect x="326" y="16" width="124" height="68" rx="12" fill="#FEFCE8" stroke="#EAB308" strokeWidth="1.5" />
              <text x="388" y="45" textAnchor="middle" fill="#2D161E" fontSize="11" fontWeight="700">
                OTP Step-Up Gate
              </text>
              <text x="388" y="63" textAnchor="middle" fill="#A16207" fontSize="9.5" fontWeight="500">
                Hold High-Risk ₹
              </text>

              <line x1="450" y1="50" x2="480" y2="50" stroke="#EC4899" strokeWidth="1.75" markerEnd="url(#arrowPink)" />

              <rect x="484" y="16" width="112" height="68" rx="12" fill="#F0FDF4" stroke="#16A34A" strokeWidth="1.5" />
              <text x="540" y="45" textAnchor="middle" fill="#2D161E" fontSize="11" fontWeight="700">
                ACID Ledger
              </text>
              <text x="540" y="63" textAnchor="middle" fill="#15803D" fontSize="9.5" fontWeight="500">
                SQLite + WS Live
              </text>

              <text x="300" y="110" textAnchor="middle" fill="#6F4C58" fontSize="10">
                Sandbox simulation only — no real RBI/NPCI network or live bank accounts connected
              </text>
            </svg>
          </motion.div>
        </div>

        <div className="relative z-10 mt-10 pt-6 border-t border-[#F3DCE5] grid grid-cols-3 gap-4 text-xs">
          <div>
            <p className="text-[#946E7B]">Currency &amp; Zone</p>
            <p className="mt-1 font-semibold text-[#2D161E]">INR (₹) · IST (UTC+5:30)</p>
          </div>
          <div>
            <p className="text-[#946E7B]">Live Telemetry</p>
            <p className="mt-1 font-semibold text-[#16A34A]">WebSocket + SQLite ACID</p>
          </div>
          <div>
            <p className="text-[#946E7B]">Fraud Engine</p>
            <p className="mt-1 font-semibold text-[#DC2626]">Random Forest + 6-Digit OTP</p>
          </div>
        </div>
      </div>

      {/* Right: Clean White Authentication Form */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 lg:p-14 fintech-grid-bg">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="w-full max-w-md bg-white border border-[#F3DCE5] rounded-2xl shadow-lg p-7 sm:p-8"
        >
          <div className="pb-4 border-b border-[#F8E9EE]">
            <h2 className="font-display text-xl font-bold text-[#2D161E]">
              {mode === 'login'
                ? 'Sign In to Sentinel Portal'
                : mode === 'register'
                  ? 'Open Indian Sandbox Account'
                  : 'Initialize Security Admin'}
            </h2>
            <p className="mt-1 text-xs text-[#6F4C58]">
              Simulated FinTech environment · Never enter real bank or UPI PINs
            </p>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-1 p-1 bg-[#FFF0F6] rounded-xl">
            {(['login', 'register', 'admin'] as const).map((tab) => {
              const active = mode === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setMode(tab);
                    setError(null);
                  }}
                  className={`relative py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    active ? 'text-[#2D161E]' : 'text-[#6F4C58] hover:text-[#2D161E]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="authModeTab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 bg-white rounded-lg shadow-xs"
                    />
                  )}
                  <span className="relative z-10">
                    {tab === 'login' ? 'Sign In' : tab === 'register' ? 'Register' : 'Admin Setup'}
                  </span>
                </button>
              );
            })}
          </div>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium space-y-1.5"
            >
              <p>{error}</p>
              {mode === 'login' && (
                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                    }}
                    className="font-semibold text-[#DB2777] hover:underline"
                  >
                    Create a new account →
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {/* Primary Google Sign-In CTA */}
          {showGoogleButton && (
            <div className="mt-5">
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                type="button"
                disabled={isBusy}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-[#FFF9FB] active:bg-[#FFF0F6] border border-[#E9D5DD] hover:border-[#EC4899]/60 disabled:opacity-60 text-[#2D161E] text-sm font-semibold shadow-xs transition-all flex items-center justify-center gap-2.5"
              >
                {googleLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#DB2777]" />
                    <span>Verifying Google Account...</span>
                  </>
                ) : (
                  <>
                    <GoogleLogoIcon />
                    <span>
                      {mode === 'admin'
                        ? 'Claim Admin with Google'
                        : mode === 'register'
                          ? 'Sign up with Google'
                          : 'Sign in with Google'}
                    </span>
                  </>
                )}
              </motion.button>

              <div className="relative my-5 flex items-center">
                <div className="flex-1 border-t border-[#F3DCE5]" />
                <span className="px-3 text-[11px] font-medium text-[#946E7B]">or continue with email</span>
                <div className="flex-1 border-t border-[#F3DCE5]" />
              </div>
            </div>
          )}

          {mode === 'admin' && setupStatus.adminClaimed && !setupStatus.envAdminConfigured ? (
            <div className="mt-6 space-y-4">
              <p className="text-sm text-[#6F4C58] leading-relaxed">
                An administrator account has already been claimed for this workspace. Use the{' '}
                <span className="font-semibold text-[#2D161E]">Sign In</span> tab with your administrator email and
                password or Google Sign-In.
              </p>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#DC2626] to-[#EC4899] text-white text-sm font-medium shadow-sm"
              >
                Return to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className={`${showGoogleButton ? '' : 'mt-5'} space-y-4`}>
              {(mode === 'register' || mode === 'admin') && (
                <div>
                  <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={mode === 'admin' ? 'e.g. Priya Nair (Chief Risk Officer)' : 'e.g. Rohan Mehta'}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Email Address</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
                />
              </div>

              {(mode === 'register' || mode === 'admin') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {mode === 'register' && (
                    <div>
                      <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Mobile (Simulated)</label>
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
                      />
                    </div>
                  )}
                  <div className={mode === 'admin' ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Home Branch City</label>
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
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#946E7B] hover:text-[#2D161E] transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'admin' && setupStatus.envAdminConfigured && (
                <div>
                  <label className="block text-xs font-medium text-[#2D161E] mb-1.5">Server Admin Passcode</label>
                  <input
                    type="password"
                    required
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    placeholder="Configured ADMIN_PASSCODE secret"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E9D5DD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#EC4899]/20 focus:border-[#EC4899]"
                  />
                </div>
              )}

              {mode === 'admin' && !setupStatus.envAdminConfigured && (
                <p className="text-xs text-[#6F4C58] leading-relaxed">
                  First-run setup: claim the Security Administrator account once to access live global monitoring,
                  user management, ML outage testing, and audit logs.
                </p>
              )}

              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={isBusy}
                className="w-full py-2.5 px-5 rounded-xl bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#EC4899] hover:opacity-95 disabled:opacity-60 text-white text-sm font-semibold shadow-md transition-opacity flex items-center justify-center gap-2"
              >
                {mode === 'login' ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>{loading ? 'Authenticating...' : 'Sign In Securely'}</span>
                  </>
                ) : mode === 'register' ? (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>{loading ? 'Opening Accounts...' : 'Open Savings & Salary Accounts'}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>{loading ? 'Initializing Admin...' : 'Claim Security Admin Role'}</span>
                  </>
                )}
              </motion.button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-[#F8E9EE]">
            <motion.button
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.985 }}
              type="button"
              disabled={isBusy}
              onClick={handleDemoSession}
              className="w-full py-2.5 px-4 rounded-xl border border-green-300 bg-[#F0FDF4] hover:bg-green-100/70 disabled:opacity-60 text-[#15803D] text-sm font-semibold transition-colors flex items-center justify-center gap-2"
            >
              <span>Launch Instant Indian Banking Demo</span>
              <ArrowRight className="w-4 h-4 text-[#16A34A]" />
            </motion.button>
            <p className="mt-2.5 text-center text-xs text-[#6F4C58]">
              DEMO DATA · Seeds INR Savings &amp; Salary accounts in Mumbai with 30-day UPI/IMPS/NEFT/RTGS history.
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
