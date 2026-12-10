import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  Info,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import type { AppView, UserRole } from '../types';
import { useFirebase } from '../components/FirebaseProvider';

interface AuthPageProps {
  intendedView?: AppView | null;
  onNavigate: (view: AppView) => void;
  onClearIntendedView?: () => void;
}

export function AuthPage({
  intendedView = null,
  onNavigate,
  onClearIntendedView,
}: AuthPageProps) {
  const {
    firebaseUser,
    profile,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signOutUser,
    authBusy,
    authError,
    clearAuthError,
  } = useFirebase();

  const shouldReduceMotion = useReducedMotion();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('Computer Science');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const isSignup = mode === 'signup';

  const routeAfterAuth = (role: UserRole) => {
    const requested =
      intendedView && intendedView !== 'landing' && intendedView !== 'auth'
        ? intendedView
        : null;
    if (onClearIntendedView) {
      onClearIntendedView();
    }
    if (requested) {
      onNavigate(requested);
      return;
    }
    if (role === 'admin') {
      onNavigate('admin');
    } else if (role === 'management') {
      onNavigate('management');
    } else {
      onNavigate('student');
    }
  };

  const handleGoogleSignIn = async () => {
    clearAuthError();
    setResetMessage(null);
    const userProfile = await signInWithGoogle();
    if (userProfile) {
      routeAfterAuth(userProfile.role);
    }
  };

  const handlePasswordReset = async () => {
    clearAuthError();
    if (!email.trim()) {
      setResetMessage('Enter your university email above first, then click Forgot password.');
      return;
    }
    const ok = await sendPasswordReset(email);
    if (ok) {
      setResetMessage(`Password reset email sent to ${email.trim()}.`);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setResetMessage(null);
    clearAuthError();

    const userProfile = isSignup
      ? await signUpWithEmail(fullName, email, password, department)
      : await signInWithEmail(email, password);

    if (userProfile) {
      routeAfterAuth(userProfile.role);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-background text-light-on-background">
      {/* Left Institutional Navy & Blue Panel */}
      <aside className="relative overflow-hidden lg:w-5/12 bg-gradient-to-br from-navy-deep via-navy to-[#102E5C] text-on-navy p-6 sm:p-8 lg:p-12 flex flex-col justify-between gap-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(191, 219, 254, 0.38) 1px, transparent 1px)',
            backgroundSize: '26px 26px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-20 w-72 h-72 rounded-full bg-electric/25 blur-3xl"
        />

        <div className="relative flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-electric to-light-primary text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
              <Building2 className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="font-headline text-title-lg whitespace-nowrap text-white">
              CampusPulse AI
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 font-label text-label-md text-blue-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to home</span>
          </button>
        </div>

        <motion.div
          initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="relative flex flex-col gap-4 max-w-md"
        >
          <h1 className="font-display text-display-md-mobile md:text-display-md text-balance text-white">
            Report Smarter. Resolve Faster. Build a Better Campus.
          </h1>
          <p className="font-body text-body-md md:text-body-lg text-slate-200 leading-relaxed">
            Sign in with your university credentials via Firebase Authentication to submit campus
            issues, track resolution timelines, or manage department queues.
          </p>
        </motion.div>

        <div className="relative glass-navy rounded-xl p-4 border border-white/15 flex items-start gap-3">
          <ShieldCheck
            className="w-5 h-5 text-blue-200 mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1">
            <p className="font-title text-title-sm text-white">Managed Role-Based Access</p>
            <p className="font-body text-body-sm text-slate-200/90 leading-relaxed">
              Student, Administrator, and Management permissions are enforced by Cloud Firestore
              security rules—public accounts cannot self-assign staff roles.
            </p>
          </div>
        </div>
      </aside>

      {/* Right Authentication Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-10 lg:p-12">
        <motion.div
          initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md saas-card p-6 sm:p-8 flex flex-col gap-6"
        >
          {/* Auth Mode Tabs with Spring Pill */}
          <div
            className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
            role="tablist"
          >
            {(['signin', 'signup'] as const).map((tab) => {
              const active = mode === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setMode(tab);
                    clearAuthError();
                    setResetMessage(null);
                  }}
                  className={`relative py-2 rounded-lg font-label text-label-lg transition-colors duration-150 cursor-pointer ${
                    active ? 'text-navy' : 'text-slate-600 hover:text-navy'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="authModePill"
                      transition={
                        shouldReduceMotion
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 450, damping: 34 }
                      }
                      className="absolute inset-0 rounded-lg bg-white shadow-xs border border-slate-200/80"
                    />
                  )}
                  <span className="relative z-10">
                    {tab === 'signin' ? 'Sign In' : 'Create Account'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-headline-md text-navy">
              {isSignup ? 'Create your student account' : 'Sign in to CampusPulse AI'}
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              {isSignup
                ? 'Register with your official .edu email address.'
                : intendedView === 'admin'
                  ? 'Sign in with your administrator account to access the Admin Console.'
                  : intendedView === 'management'
                    ? 'Sign in with an authorized Management or Admin account to open Executive Insights.'
                    : 'Sign in with Google Workspace or university credentials.'}
            </p>
          </div>

          {firebaseUser && profile && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="font-label text-label-md text-navy truncate">
                  Signed in as {profile.email} ({profile.role})
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => routeAfterAuth(profile.role)}
                  className="px-3 py-1.5 rounded-lg bg-light-primary text-white font-label text-label-sm hover:bg-royal transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open Portal
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-label text-label-sm text-navy hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sign Out
                </button>
              </div>
            </div>
          )}

          {/* Google Workspace Sign-In */}
          <motion.button
            type="button"
            whileTap={shouldReduceMotion ? undefined : { scale: 0.99 }}
            disabled={authBusy}
            onClick={handleGoogleSignIn}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white border border-slate-200 text-navy font-label text-label-lg hover:bg-slate-50 hover:border-blue-300 transition-colors duration-150 disabled:opacity-60 cursor-pointer"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>{authBusy ? 'Authenticating...' : 'Continue with Google Workspace'}</span>
          </motion.button>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200" />
            <span className="px-3 font-label text-label-md text-slate-500">
              or with email
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <AnimatePresence initial={false}>
              {isSignup && (
                <motion.div
                  initial={shouldReduceMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={shouldReduceMotion ? undefined : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden flex flex-col gap-4"
                >
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-navy">Full Name</span>
                    <input
                      type="text"
                      required={isSignup}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Maya Lin"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy placeholder:text-slate-400 focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-navy">Academic Department</span>
                    <input
                      type="text"
                      required={isSignup}
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      placeholder="Computer Science"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy placeholder:text-slate-400 focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                    />
                  </label>
                </motion.div>
              )}
            </AnimatePresence>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-navy">University Email</span>
              <div className="relative flex items-center">
                <Mail
                  className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="maya.lin@university.edu"
                  inputMode="email"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2.5 text-body-md text-navy placeholder:text-slate-400 focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md text-navy">Password</span>
                <button
                  type="button"
                  onClick={handlePasswordReset}
                  className="font-label text-label-md text-electric hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative flex items-center">
                <Lock
                  className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  placeholder="••••••••••••"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-10 py-2.5 text-body-md text-navy placeholder:text-slate-400 focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Toggle password visibility"
                  className="absolute right-3 text-slate-400 hover:text-navy cursor-pointer p-1"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </label>

            {resetMessage && (
              <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 flex items-start gap-2">
                <Mail className="w-4 h-4 text-electric mt-0.5 shrink-0" aria-hidden="true" />
                <p className="font-body text-body-sm text-navy">{resetMessage}</p>
              </div>
            )}

            {isSignup && (
              <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 flex items-start gap-2">
                <Info className="w-4 h-4 text-electric mt-0.5 shrink-0" aria-hidden="true" />
                <p className="font-body text-body-sm text-navy">
                  Public registration creates a Student profile. Staff and leadership roles are
                  assigned separately by an administrator.
                </p>
              </div>
            )}

            {authError && (
              <div className="rounded-lg bg-red-50 border border-red-200 text-red-800 px-3.5 py-2.5 font-body text-body-sm">
                {authError}
              </div>
            )}

            <motion.button
              type="submit"
              whileTap={shouldReduceMotion ? undefined : { scale: 0.99 }}
              disabled={authBusy}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-navy to-electric text-white font-label text-label-lg hover:brightness-110 transition-all duration-150 shadow-sm disabled:opacity-60 cursor-pointer"
            >
              <span>
                {authBusy
                  ? 'Signing in...'
                  : isSignup
                    ? 'Create Student Account'
                    : 'Sign In to Portal'}
              </span>
            </motion.button>
          </form>
        </motion.div>
      </main>
    </div>
  );
}
