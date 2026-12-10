import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  Bell,
  BellOff,
  Building2,
  CheckCheck,
  ChevronRight,
  FileText,
  History,
  LogOut,
  MailWarning,
  Menu,
  PlusCircle,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { AppView, DataSourceMode, UserProfile } from '../types';
import { useFirebase } from './FirebaseProvider';

interface AppShellProps {
  activeView: AppView;
  user: UserProfile;
  dataSource: DataSourceMode;
  pageTitle: string;
  studentReportCount: number;
  adminQueueCount: number;
  onNavigate: (view: AppView, ticketId?: string) => void;
  onSignOut: () => void;
  headerRight?: ReactNode;
  headerLeftOverride?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  activeView,
  user,
  dataSource,
  pageTitle,
  studentReportCount,
  adminQueueCount,
  onNavigate,
  onSignOut,
  headerRight,
  headerLeftOverride,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const {
    emailVerified,
    resendVerificationEmail,
    refreshVerificationStatus,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useFirebase();

  useEffect(() => {
    if (!notifOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [notifOpen]);

  const allNavItems: Array<{
    id: AppView;
    label: string;
    Icon: LucideIcon;
    badge?: number;
    section: 'portal' | 'operations';
    roles: Array<'student' | 'admin' | 'management'>;
  }> = [
    {
      id: 'student',
      label: 'Submit Complaint',
      Icon: PlusCircle,
      section: 'portal',
      roles: ['student', 'admin'],
    },
    {
      id: 'history',
      label: 'Complaint History',
      Icon: History,
      badge: studentReportCount,
      section: 'portal',
      roles: ['student', 'admin'],
    },
    {
      id: 'admin',
      label: 'Admin Console',
      Icon: ShieldCheck,
      badge: adminQueueCount,
      section: 'operations',
      roles: ['admin'],
    },
    {
      id: 'management',
      label: 'Management',
      Icon: BarChart3,
      section: 'operations',
      roles: ['management', 'admin'],
    },
    {
      id: 'details',
      label: 'Ticket Details',
      Icon: FileText,
      section: 'portal',
      roles: ['student', 'admin', 'management'],
    },
  ];

  const navItems = allNavItems.filter((item) => item.roles.includes(user.role));
  const portalItems = navItems.filter((i) => i.section === 'portal');
  const opsItems = navItems.filter((i) => i.section === 'operations');

  const handleNavClick = (view: AppView) => {
    setMobileMenuOpen(false);
    onNavigate(view);
  };

  const renderSidebarButton = (item: (typeof navItems)[number]) => {
    const isActive = activeView === item.id;
    const Icon = item.Icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavClick(item.id)}
        className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg font-label text-label-lg transition-colors duration-150 cursor-pointer whitespace-nowrap ${
          isActive
            ? 'text-white'
            : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
        }`}
      >
        {isActive && (
          <motion.div
            layoutId="sidebarActivePill"
            transition={
              shouldReduceMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 440, damping: 34 }
            }
            className="absolute inset-0 rounded-lg bg-gradient-to-r from-electric to-light-primary shadow-[0_4px_14px_rgba(37,99,235,0.35)] ring-1 ring-inset ring-white/15"
          />
        )}
        <span className="relative z-10 flex items-center gap-2.5">
          <Icon className="w-4 h-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
          <span>{item.label}</span>
        </span>
        {typeof item.badge === 'number' && (
          <span
            className={`relative z-10 px-2 py-0.5 rounded-md font-mono text-[11px] tabular-nums ${
              isActive
                ? 'bg-navy-deep/45 text-white border border-white/15'
                : 'bg-white/10 text-slate-200'
            }`}
          >
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-light-background text-light-on-background">
      {/* Desktop Enterprise Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-gradient-to-b from-navy-deep via-navy to-[#0E2B52] text-on-navy min-h-screen shrink-0 sticky top-0 h-screen border-r border-white/10">
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="h-16 px-5 flex items-center gap-2.5 border-b border-white/10 text-left hover:bg-white/[0.04] transition-colors cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-electric to-light-primary text-white flex items-center justify-center shrink-0 shadow-xs ring-1 ring-white/15">
            <Building2 className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="font-headline text-title-md tracking-tight whitespace-nowrap text-white">
            CampusPulse AI
          </span>
        </button>

        <nav className="flex-1 p-3.5 flex flex-col gap-5 overflow-y-auto" aria-label="Workspace navigation">
          {portalItems.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="px-3 pb-1 font-label text-[11px] text-slate-400">
                Portal
              </span>
              {portalItems.map(renderSidebarButton)}
            </div>
          )}

          {opsItems.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="px-3 pb-1 font-label text-[11px] text-slate-400">
                Operations &amp; Analytics
              </span>
              {opsItems.map(renderSidebarButton)}
            </div>
          )}
        </nav>

        {/* Signed-In Profile Footer */}
        <div className="p-3.5 border-t border-white/10 bg-navy-deep/50 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover shrink-0 ring-1 ring-white/20 bg-dark-surface-container-high"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-electric to-light-primary text-white flex items-center justify-center font-title text-title-sm shrink-0">
                  {user.initials}
                </div>
              )}
              <div className="min-w-0">
                <p className="font-title text-title-sm truncate text-white">{user.name}</p>
                <p className="font-body text-[12px] text-slate-300 truncate capitalize">
                  {user.role} · {user.department}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="text-slate-300 hover:text-white p-2 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Enterprise Top Header */}
        <header className="h-15 lg:h-16 bg-navy lg:bg-white/88 lg:backdrop-blur-md text-on-navy lg:text-navy border-b border-white/10 lg:border-slate-200/90 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          {headerLeftOverride ? (
            headerLeftOverride
          ) : (
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-label="Toggle navigation"
                aria-expanded={mobileMenuOpen}
                className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-on-navy hover:bg-white/10 shrink-0 cursor-pointer"
              >
                {mobileMenuOpen ? (
                  <X className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Menu className="w-5 h-5" aria-hidden="true" />
                )}
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <span className="hidden lg:inline font-label text-label-md text-slate-400 whitespace-nowrap">
                  CampusPulse AI
                </span>
                <ChevronRight
                  className="hidden lg:inline w-3.5 h-3.5 text-slate-300 shrink-0"
                  aria-hidden="true"
                />
                <span className="font-title text-title-md truncate">{pageTitle}</span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 relative">
            {headerRight}

            <button
              type="button"
              onClick={onSignOut}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 lg:border-slate-200 text-light-inverse-primary lg:text-slate-600 hover:bg-white/10 lg:hover:bg-slate-100 lg:hover:text-navy font-label text-label-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Switch Account</span>
            </button>

            {/* Real-Time Notifications Bell */}
            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Toggle notifications"
                aria-expanded={notifOpen}
                className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-white/15 lg:border-slate-200 text-on-navy lg:text-navy hover:bg-white/10 lg:hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
                {dataSource === 'firestore' && unreadNotificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-light-error text-white font-mono text-[10px] font-semibold flex items-center justify-center tabular-nums shadow-xs">
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={shouldReduceMotion ? false : { opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={shouldReduceMotion ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white text-navy border border-slate-200 shadow-[0_20px_48px_rgba(11,31,58,0.16)] z-40 overflow-hidden origin-top-right"
                  >
                    <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/90">
                      <span className="font-title text-title-sm text-navy">
                        Notifications
                        {dataSource === 'firestore' && unreadNotificationCount > 0
                          ? ` · ${unreadNotificationCount} unread`
                          : ''}
                      </span>
                      {dataSource === 'firestore' && unreadNotificationCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary hover:underline cursor-pointer whitespace-nowrap"
                        >
                          <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mark all read</span>
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <div className="p-7 text-center flex flex-col items-center gap-2 text-slate-500">
                        <span className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                          <BellOff className="w-5 h-5" strokeWidth={1.7} aria-hidden="true" />
                        </span>
                        <p className="font-title text-title-sm text-navy">You&apos;re all caught up</p>
                        <p className="font-body text-body-sm text-slate-500">
                          Status changes and role updates appear here in real time.
                        </p>
                      </div>
                    ) : (
                      <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                        {notifications.map((item) => (
                          <li
                            key={item.notificationId}
                            className={`p-3.5 flex items-start justify-between gap-2.5 transition-colors ${
                              item.read ? 'bg-white' : 'bg-blue-50/55'
                            }`}
                          >
                            <div className="flex flex-col gap-1 min-w-0">
                              <p className="font-body text-body-sm text-navy text-pretty">
                                {item.message}
                              </p>
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                {item.createdAt}
                              </span>
                            </div>
                            {!item.read && (
                              <button
                                type="button"
                                onClick={() => void markNotificationRead(item.notificationId)}
                                className="shrink-0 px-2.5 py-1 rounded-md border border-slate-200 bg-white font-label text-[11px] text-light-primary hover:bg-blue-50 cursor-pointer"
                              >
                                Read
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="lg:hidden">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-white/25"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-electric to-light-primary text-white flex items-center justify-center font-title text-label-md shrink-0">
                  {user.initials}
                </div>
              )}
            </div>
          </div>
        </header>

        {emailVerified === false && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2 text-body-sm text-amber-900">
            <span className="flex items-center gap-2">
              <MailWarning className="w-4 h-4 shrink-0 text-amber-700" strokeWidth={2} aria-hidden="true" />
              <span>
                Verify your email address (or sign in with Google) to enable Cloud Firestore
                submissions.
              </span>
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => resendVerificationEmail()}
                className="font-label text-label-md underline cursor-pointer whitespace-nowrap"
              >
                Resend link
              </button>
              <button
                type="button"
                onClick={() => refreshVerificationStatus()}
                className="font-label text-label-md underline cursor-pointer whitespace-nowrap"
              >
                I&apos;ve verified
              </button>
            </div>
          </div>
        )}

        {/* Mobile Nav Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.nav
              initial={shouldReduceMotion ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={shouldReduceMotion ? undefined : { opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="lg:hidden overflow-hidden bg-gradient-to-b from-navy-deep to-navy text-on-navy px-4 py-3 flex flex-col gap-1 border-b border-white/10"
              aria-label="Mobile workspace navigation"
            >
              {navItems.map((item) => {
                const isActive = activeView === item.id;
                const Icon = item.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-lg font-label text-label-lg flex items-center justify-between cursor-pointer ${
                      isActive
                        ? 'bg-gradient-to-r from-electric to-light-primary text-white'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && (
                      <span className="px-2 py-0.5 rounded-md bg-white/15 text-label-sm font-mono tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSignOut();
                }}
                className="w-full min-h-[44px] text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-white/10 font-label text-label-lg border-t border-white/10 mt-1 pt-2.5 flex items-center gap-2.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
                <span>Sign Out ({user.email})</span>
              </button>
            </motion.nav>
          )}
        </AnimatePresence>

        {children}
      </div>
    </div>
  );
}
