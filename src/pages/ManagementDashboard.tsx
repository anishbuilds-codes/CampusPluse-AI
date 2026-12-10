import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type {
  AppView,
  CampusAnalytics,
  CampusInsightMetric,
  CampusInsightResponse,
  DataSourceMode,
  UserProfile,
} from '../types';
import { AppShell } from '../components/AppShell';
import { KpiCard } from '../components/KpiCard';
import { MaterialIcon } from '../components/MaterialIcon';
import {
  AiThinkingIndicator,
  AnimatedNumber,
  AnimatedProgressBar,
  FadeInSection,
  SkeletonBlock,
} from '../components/MotionPrimitives';
import { useFirebase } from '../components/FirebaseProvider';
import { AiHttpError, askCampusInsightsWithGemini } from '../services/aiService';

interface ManagementDashboardProps {
  user: UserProfile;
  dataSource: DataSourceMode;
  analytics: CampusAnalytics;
  loading?: boolean;
  firestoreError?: string | null;
  studentReportCount: number;
  adminQueueCount: number;
  onNavigate: (view: AppView, ticketId?: string) => void;
  onSignOut: () => void;
}

interface InsightChatTurn {
  id: string;
  sender: 'user' | 'ai' | 'error';
  text: string;
  insight?: CampusInsightResponse;
}

const SUGGESTED_QUESTIONS: readonly string[] = [
  'Which category has the most complaints?',
  'Which department has the most pending complaints?',
  'What are the most frequently reported campus issues?',
  'How many complaints were resolved this month?',
  'Which locations need attention?',
];

function getMetricAccentClass(tone?: CampusInsightMetric['tone']): string {
  switch (tone) {
    case 'success':
      return 'text-emerald-700';
    case 'warning':
      return 'text-amber-700';
    case 'danger':
      return 'text-red-700';
    case 'primary':
      return 'text-electric';
    default:
      return 'text-navy';
  }
}

export function ManagementDashboard({
  user,
  dataSource,
  analytics,
  loading = false,
  firestoreError = null,
  studentReportCount,
  adminQueueCount,
  onNavigate,
  onSignOut,
}: ManagementDashboardProps) {
  const { getIdToken } = useFirebase();
  const shouldReduceMotion = useReducedMotion();
  const [turns, setTurns] = useState<InsightChatTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const autoTriggeredRef = useRef(false);
  const submitQuestionRef = useRef<(qText: string) => Promise<void>>(async () => {});

  const isAuthorizedManagement =
    dataSource === 'firestore' && (user.role === 'management' || user.role === 'admin');
  const hasComplaintData = analytics.totalIssues > 0;

  useEffect(() => {
    if (turns.length > 0 || asking) {
      threadEndRef.current?.scrollIntoView({
        behavior: shouldReduceMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }
  }, [turns.length, asking, shouldReduceMotion]);

  useEffect(() => {
    if (
      isAuthorizedManagement &&
      !loading &&
      hasComplaintData &&
      turns.length === 0 &&
      !asking &&
      !autoTriggeredRef.current
    ) {
      autoTriggeredRef.current = true;
      void submitQuestionRef.current(
        'Provide an executive overview of current campus complaints, top categories, pending departments, and locations needing attention.',
      );
    }
  }, [isAuthorizedManagement, loading, hasComplaintData, turns.length, asking]);

  const maxDeptCount = Math.max(
    1,
    ...analytics.departmentBreakdown.map((d) => d.count),
  );
  const maxRecurringCount = Math.max(
    1,
    ...(analytics.topRecurring?.map((r) => r.count) ?? [1]),
  );
  const maxLocationPending = Math.max(
    1,
    ...(analytics.locationHotspots?.map((l) => l.pending) ?? [1]),
  );

  const xCoords = [70, 170, 270, 370, 470, 570];
  const maxTrendVal = Math.max(
    5,
    ...analytics.monthlyTrends.flatMap((m) => [m.reported, m.resolved]),
  );
  const yCeiling =
    maxTrendVal <= 5
      ? 5
      : maxTrendVal <= 15
        ? 15
        : maxTrendVal <= 50
          ? 50
          : maxTrendVal <= 150
            ? 150
            : 300;
  const mapY = (val: number) => {
    const clamped = Math.max(0, Math.min(yCeiling, val));
    return Math.round(180 - (clamped / yCeiling) * 150);
  };

  const reportedPoints = analytics.monthlyTrends
    .map((m, idx) => `${xCoords[idx] ?? 70},${mapY(m.reported)}`)
    .join(' ');
  const resolvedPoints = analytics.monthlyTrends
    .map((m, idx) => `${xCoords[idx] ?? 70},${mapY(m.resolved)}`)
    .join(' ');

  const reportedAreaPath =
    analytics.monthlyTrends.length > 0
      ? `M ${xCoords[0] ?? 70},180 L ${analytics.monthlyTrends
          .map((m, idx) => `${xCoords[idx] ?? 70},${mapY(m.reported)}`)
          .join(' L ')} L ${xCoords[analytics.monthlyTrends.length - 1] ?? 570},180 Z`
      : '';

  const circumference = 339.29;
  const targetOffset = circumference * (1 - analytics.resolutionRate / 100);

  const topCategoryLive = analytics.categoryBreakdown?.[0];
  const topPendingDeptLive = analytics.departmentPendingBreakdown
    ?.slice()
    .sort((a, b) => b.pending - a.pending)[0];

  const submitQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || asking || loading || !hasComplaintData) return;

    const userTurn: InsightChatTurn = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
    };

    const conversationHistory = turns
      .filter((t) => t.sender === 'user' || t.sender === 'ai')
      .slice(-6)
      .map((t) => ({
        role: (t.sender === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        text: t.text,
      }));

    setTurns((prev) => [...prev, userTurn]);
    setQuestion('');
    setAsking(true);

    try {
      const idToken = await getIdToken();
      if (!idToken) {
        setTurns((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            sender: 'error',
            text: 'Sign in with an authorized Management or Administrator Firebase account to query live AI Campus Insights.',
          },
        ]);
        return;
      }

      let insightResult: CampusInsightResponse;
      try {
        insightResult = await askCampusInsightsWithGemini(idToken, {
          question: trimmed,
          history: conversationHistory,
        });
      } catch (firstErr) {
        if (firstErr instanceof AiHttpError && firstErr.status === 401) {
          const refreshedToken = await getIdToken(true);
          if (!refreshedToken) {
            throw firstErr;
          }
          insightResult = await askCampusInsightsWithGemini(refreshedToken, {
            question: trimmed,
            history: conversationHistory,
          });
        } else {
          throw firstErr;
        }
      }

      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'ai',
          text: insightResult.aiInterpretation,
          insight: insightResult,
        },
      ]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Unable to query AI Campus Insights right now.',
        },
      ]);
    } finally {
      setAsking(false);
    }
  };
  submitQuestionRef.current = submitQuestion;

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const rangeYear =
    analytics.currentMonthLabel?.match(/\d{4}/)?.[0] || String(new Date().getFullYear());
  const monthRangeLabel =
    analytics.monthlyTrends.length > 0
      ? `${analytics.monthlyTrends[0].month} – ${analytics.monthlyTrends[analytics.monthlyTrends.length - 1].month} ${rangeYear}`
      : 'Recent 6 Months';

  return (
    <AppShell
      activeView="management"
      user={user}
      dataSource={dataSource}
      pageTitle="Executive Management Analytics"
      studentReportCount={studentReportCount}
      adminQueueCount={adminQueueCount}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      headerRight={
        <span className="font-mono text-mono-sm px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-navy whitespace-nowrap shrink-0">
          {analytics.currentMonthLabel || '2026'}
        </span>
      }
    >
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
        {firestoreError && (
          <div className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-body text-body-sm flex items-center gap-2">
            <MaterialIcon name="error_outline" className="text-[18px] text-red-600 shrink-0" />
            <span>{firestoreError}</span>
          </div>
        )}

        {loading && (
          <div className="saas-card p-4 flex flex-col gap-3">
            <div className="flex items-center gap-3 text-navy">
              <div className="w-4 h-4 rounded-full border-2 border-electric border-t-transparent animate-spin shrink-0" />
              <span className="font-label text-label-md">
                Calculating live analytics from Cloud Firestore...
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <SkeletonBlock className="h-20 rounded-xl" />
              <SkeletonBlock className="h-20 rounded-xl" />
              <SkeletonBlock className="h-20 rounded-xl" />
              <SkeletonBlock className="h-20 rounded-xl" />
            </div>
          </div>
        )}

        {/* Executive KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
          <KpiCard
            label="Total Campus Issues"
            value={analytics.totalIssues.toLocaleString()}
            subtitle={`${analytics.pendingCount} pending · ${analytics.resolvedCount} resolved`}
            icon="layers"
            iconColorClass="text-electric"
            delay={0}
          />
          <KpiCard
            label="Resolution Rate"
            value={`${analytics.resolutionRate}%`}
            subtitle={`${analytics.resolvedCount.toLocaleString()} resolved`}
            icon="check_circle"
            iconColorClass="text-success"
            subtitleColorClass="text-emerald-700"
            delay={0.05}
          />
          <KpiCard
            label="Avg. Resolution Time"
            value={`${analytics.avgResolutionHours} hrs`}
            subtitle={
              analytics.resolvedCount > 0
                ? 'Measured across resolved tickets'
                : 'Awaiting first resolution'
            }
            icon="schedule"
            iconColorClass="text-electric"
            delay={0.1}
          />
          <KpiCard
            label="Resolved This Month"
            value={(analytics.resolvedThisMonth ?? 0).toLocaleString()}
            subtitle={`${analytics.currentMonthLabel || 'Current month'} · ${analytics.submittedThisMonth ?? 0} submitted`}
            icon="insights"
            iconColorClass="text-success"
            subtitleColorClass="text-emerald-700"
            delay={0.15}
          />
        </section>

        {/* Primary Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <FadeInSection
            delay={0.08}
            className="lg:col-span-8 saas-card p-5 sm:p-6 flex flex-col gap-4 h-full"
          >
            <header className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                  Monthly Complaint Trends
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Reported vs. resolved issues across {monthRangeLabel}
                </p>
              </div>
              <div className="flex items-center gap-4 font-label text-label-md">
                <span className="flex items-center gap-1.5 text-navy">
                  <span className="w-2.5 h-2.5 rounded-full bg-electric inline-block" />
                  Reported
                </span>
                <span className="flex items-center gap-1.5 text-navy">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
                  Resolved
                </span>
              </div>
            </header>

            <div className="min-h-[30px] flex items-center">
              {hoveredMonthIdx !== null && analytics.monthlyTrends[hoveredMonthIdx] ? (
                <div className="text-body-sm font-label text-navy bg-blue-50 border border-blue-200 rounded-lg px-3 py-1 tabular-nums">
                  {analytics.monthlyTrends[hoveredMonthIdx].month}: Reported{' '}
                  <strong>{analytics.monthlyTrends[hoveredMonthIdx].reported}</strong> · Resolved{' '}
                  <strong>{analytics.monthlyTrends[hoveredMonthIdx].resolved}</strong>
                </div>
              ) : (
                <span className="font-body text-body-sm text-slate-500">
                  Hover any month node to inspect exact monthly volume
                </span>
              )}
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 640 220"
                className="w-full h-56"
                role="img"
                aria-label="Monthly complaint trends chart"
              >
                <defs>
                  <linearGradient id="reportedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                <line x1="40" y1="30" x2="620" y2="30" stroke="#E2E8F0" strokeDasharray="4 4" />
                <line x1="40" y1="80" x2="620" y2="80" stroke="#E2E8F0" strokeDasharray="4 4" />
                <line x1="40" y1="130" x2="620" y2="130" stroke="#E2E8F0" strokeDasharray="4 4" />
                <line x1="40" y1="180" x2="620" y2="180" stroke="#CBD5E1" />

                <text x="10" y="34" fill="#64748B" fontSize="11">
                  {yCeiling}
                </text>
                <text x="10" y="84" fill="#64748B" fontSize="11">
                  {Math.round((yCeiling * 2) / 3)}
                </text>
                <text x="10" y="134" fill="#64748B" fontSize="11">
                  {Math.round(yCeiling / 3)}
                </text>
                <text x="20" y="184" fill="#64748B" fontSize="11">
                  0
                </text>

                {reportedAreaPath && (
                  <motion.path
                    d={reportedAreaPath}
                    fill="url(#reportedFill)"
                    initial={shouldReduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.6 }}
                  />
                )}

                <motion.polyline
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={reportedPoints}
                  initial={shouldReduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                />
                <motion.polyline
                  fill="none"
                  stroke="#059669"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={resolvedPoints}
                  initial={shouldReduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.85, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                />

                {analytics.monthlyTrends.map((m, idx) => {
                  const x = xCoords[idx] ?? 70;
                  const yRep = mapY(m.reported);
                  const yRes = mapY(m.resolved);
                  const isHovered = hoveredMonthIdx === idx;
                  return (
                    <g
                      key={m.month}
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      className="cursor-pointer"
                    >
                      {isHovered && (
                        <line
                          x1={x}
                          y1="26"
                          x2={x}
                          y2="180"
                          stroke="#1D4ED8"
                          strokeOpacity="0.25"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                        />
                      )}
                      <circle
                        cx={x}
                        cy={yRep}
                        r={isHovered ? 6 : 4}
                        fill="#2563EB"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                      <circle
                        cx={x}
                        cy={yRes}
                        r={isHovered ? 6 : 4}
                        fill="#059669"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                      <text x={x - 12} y="202" fill={isHovered ? '#0B1F3A' : '#64748B'} fontSize="12">
                        {m.month}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </FadeInSection>

          {/* Resolution Velocity Donut */}
          <FadeInSection
            delay={0.12}
            className="lg:col-span-4 saas-card p-5 sm:p-6 flex flex-col justify-between gap-4 h-full"
          >
            <div>
              <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                Resolution Velocity
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Campus-wide completion ratio
              </p>
            </div>
            <div className="flex items-center justify-center py-2">
              <svg
                viewBox="0 0 140 140"
                className="w-40 h-40"
                role="img"
                aria-label={`${analytics.resolutionRate}% resolved`}
              >
                <defs>
                  <linearGradient id="resolvedArcGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#0B1F3A" />
                    <stop offset="100%" stopColor="#2563EB" />
                  </linearGradient>
                </defs>
                <circle cx="70" cy="70" r="54" fill="none" stroke="#EEF2F6" strokeWidth="15" />
                <motion.circle
                  cx="70"
                  cy="70"
                  r="54"
                  fill="none"
                  stroke="url(#resolvedArcGrad)"
                  strokeWidth="15"
                  strokeDasharray={circumference}
                  initial={
                    shouldReduceMotion
                      ? { strokeDashoffset: targetOffset }
                      : { strokeDashoffset: circumference }
                  }
                  animate={{ strokeDashoffset: targetOffset }}
                  transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                  strokeLinecap="round"
                  transform="rotate(-90 70 70)"
                />
                <text
                  x="70"
                  y="68"
                  textAnchor="middle"
                  fill="#0B1F3A"
                  fontSize="22"
                  fontWeight="700"
                >
                  {analytics.resolutionRate}%
                </text>
                <text x="70" y="86" textAnchor="middle" fill="#64748B" fontSize="11">
                  Resolved
                </text>
              </svg>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200/70 p-2.5">
                <p className="font-label text-label-sm text-emerald-800">Resolved</p>
                <p className="font-title text-title-lg text-navy tabular-nums">
                  <AnimatedNumber value={analytics.resolvedCount} />
                </p>
              </div>
              <div className="rounded-lg bg-amber-50 border border-amber-200/70 p-2.5">
                <p className="font-label text-label-sm text-amber-800">Pending</p>
                <p className="font-title text-title-lg text-amber-800 tabular-nums">
                  <AnimatedNumber value={analytics.pendingCount} />
                </p>
              </div>
            </div>
          </FadeInSection>
        </div>

        {/* Supporting Breakdowns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Upgraded Department Performance Visualization */}
          <FadeInSection
            delay={0.14}
            className="lg:col-span-5 saas-card p-5 sm:p-6 flex flex-col gap-4 h-full"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                  Department Performance
                </h2>
                <p className="font-body text-[12px] text-slate-500">
                  Resolved vs. open workload share
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-label text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Resolved
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-electric" />
                  Open
                </span>
              </div>
            </div>

            {analytics.departmentBreakdown.length === 0 ? (
              <div className="py-8 text-center font-body text-body-sm text-slate-500">
                No departmental records logged in Firestore yet.
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {analytics.departmentBreakdown.slice(0, 6).map((dept, idx) => {
                  const pendingMeta = analytics.departmentPendingBreakdown?.find(
                    (d) => d.department === dept.department,
                  );
                  const pendingCount = pendingMeta?.pending ?? 0;
                  const resolvedDeptCount = Math.max(0, dept.count - pendingCount);
                  const totalSharePct = Math.max(10, Math.round((dept.count / maxDeptCount) * 100));
                  const resolvedPctOfDept =
                    dept.count > 0 ? Math.round((resolvedDeptCount / dept.count) * 100) : 0;

                  return (
                    <div key={dept.department} className="flex flex-col gap-1.5">
                      <div className="flex justify-between items-baseline gap-2">
                        <span className="font-title text-title-sm text-navy truncate">
                          {dept.department}
                        </span>
                        <span className="tabular-nums shrink-0 text-[12px] font-mono text-slate-600">
                          <strong className="text-navy">{resolvedPctOfDept}%</strong> resolved ·{' '}
                          {dept.count} total ({pendingCount} open)
                        </span>
                      </div>
                      <div
                        className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex"
                        style={{ width: `${totalSharePct}%`, minWidth: '28%' }}
                      >
                        <motion.div
                          initial={shouldReduceMotion ? false : { scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{
                            duration: 0.48,
                            delay: idx * 0.05,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          style={{
                            width: `${resolvedPctOfDept}%`,
                            transformOrigin: 'left center',
                          }}
                          className="h-full bg-emerald-500"
                        />
                        <motion.div
                          initial={shouldReduceMotion ? false : { scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{
                            duration: 0.48,
                            delay: idx * 0.05 + 0.06,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          style={{
                            width: `${100 - resolvedPctOfDept}%`,
                            transformOrigin: 'left center',
                          }}
                          className="h-full bg-electric"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </FadeInSection>

          {/* Top Recurring Issues */}
          <FadeInSection
            delay={0.18}
            className="lg:col-span-3 saas-card p-5 sm:p-6 flex flex-col gap-4 h-full"
          >
            <div>
              <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                Recurring Issues
              </h2>
              <p className="font-body text-[12px] text-slate-500">Most frequent report clusters</p>
            </div>
            {analytics.topRecurring.length === 0 ? (
              <div className="py-8 text-center font-body text-body-sm text-slate-500">
                Recurring clusters appear once issues are logged.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {analytics.topRecurring.map((item, idx) => {
                  const pct = Math.max(12, Math.round((item.count / maxRecurringCount) * 100));
                  return (
                    <li
                      key={`${item.title}-${item.location}`}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col gap-1.5"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="font-mono text-[11px] font-semibold text-slate-400 mt-0.5 tabular-nums">
                            0{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="font-title text-title-sm text-navy truncate">
                              {item.title}
                            </p>
                            <p className="font-body text-[12px] text-slate-500 truncate">
                              {item.location}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-electric font-mono text-mono-sm tabular-nums shrink-0">
                          {item.count}
                        </span>
                      </div>
                      <AnimatedProgressBar
                        percent={pct}
                        heightClassName="h-1"
                        barClassName="bg-electric"
                        delay={idx * 0.04}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </FadeInSection>

          {/* Locations Needing Attention */}
          <FadeInSection
            delay={0.22}
            className="lg:col-span-4 saas-card p-5 sm:p-6 flex flex-col gap-4 h-full"
          >
            <div>
              <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                Locations Needing Attention
              </h2>
              <p className="font-body text-[12px] text-slate-500">
                Campus areas ranked by pending backlog
              </p>
            </div>
            {!analytics.locationHotspots || analytics.locationHotspots.length === 0 ? (
              <div className="py-8 text-center font-body text-body-sm text-slate-500">
                Campus locations with open reports will rank here automatically.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {analytics.locationHotspots.slice(0, 5).map((loc, idx) => {
                  const pct = Math.max(12, Math.round((loc.pending / maxLocationPending) * 100));
                  return (
                    <li key={loc.location} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="font-mono text-[11px] font-semibold text-slate-400 mt-0.5 tabular-nums">
                            0{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="font-title text-title-sm text-navy truncate">
                              {loc.location}
                            </p>
                            <p className="font-body text-[12px] text-slate-500 tabular-nums">
                              {loc.pending} pending · {loc.total} total
                              {loc.highPriority > 0 ? ` · ${loc.highPriority} high priority` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 font-mono text-mono-sm tabular-nums shrink-0">
                          {loc.pending} open
                        </span>
                      </div>
                      <AnimatedProgressBar
                        percent={pct}
                        heightClassName="h-1"
                        barClassName={loc.highPriority > 0 ? 'bg-red-500' : 'bg-amber-500'}
                        delay={idx * 0.04}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </FadeInSection>
        </div>

        {/* Executive AI Campus Insights Workspace */}
        <FadeInSection delay={0.16} className="saas-card overflow-hidden">
          <section aria-label="AI Campus Insights" className="flex flex-col">
            {/* Deep Navy Executive Banner Header */}
            <header className="bg-gradient-to-r from-navy-deep via-navy to-[#102E5C] text-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <span className="w-11 h-11 rounded-xl bg-electric/25 border border-white/20 text-sky-200 flex items-center justify-center shrink-0">
                  <MaterialIcon name="psychology" className="text-[22px]" />
                </span>
                <div className="flex flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-headline text-title-lg sm:text-headline-sm text-white">
                      AI Campus Insights
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-white/10 border border-white/15 text-sky-200 font-mono text-[11px]">
                      Gemini Analytics
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-slate-300">
                    Ask natural-language questions backed strictly by verified Cloud Firestore
                    metrics—never invented figures.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-200 tabular-nums">
                <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                  Records: <strong className="text-white">{analytics.totalIssues}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                  Pending: <strong className="text-white">{analytics.pendingCount}</strong>
                </span>
                {topCategoryLive && (
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                    Top:{' '}
                    <strong className="text-white">
                      {topCategoryLive.category} ({topCategoryLive.count})
                    </strong>
                  </span>
                )}
                {topPendingDeptLive && (
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15">
                    Backlog:{' '}
                    <strong className="text-white">
                      {topPendingDeptLive.department} ({topPendingDeptLive.pending})
                    </strong>
                  </span>
                )}
                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTurns([])}
                    className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/20 font-label text-label-sm text-white hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Clear Thread
                  </button>
                )}
              </div>
            </header>

            <div className="p-5 sm:p-6 flex flex-col gap-5 bg-slate-50/45">
              {!isAuthorizedManagement ? (
                <div className="rounded-xl bg-white border border-slate-200 p-5 flex items-start gap-3">
                  <MaterialIcon
                    name="lock"
                    className="text-[20px] text-electric mt-0.5 shrink-0"
                  />
                  <div className="flex flex-col gap-1">
                    <p className="font-title text-title-sm text-navy">
                      Authorized Management Sign-In Required
                    </p>
                    <p className="font-body text-body-sm text-slate-600">
                      Your current account role ({user.role}) cannot access executive campus-wide AI
                      insights.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* Suggested Executive Questions */}
                  <div className="flex flex-col gap-2">
                    <span className="font-label text-label-sm text-slate-500">
                      Suggested Executive Questions
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {SUGGESTED_QUESTIONS.map((q) => (
                        <motion.button
                          key={q}
                          type="button"
                          whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                          disabled={asking || loading || !hasComplaintData}
                          onClick={() => void submitQuestion(q)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-label text-label-sm text-navy hover:bg-blue-50 hover:border-electric/45 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shadow-2xs"
                        >
                          {q}
                        </motion.button>
                      ))}
                    </div>
                  </div>

                  {/* Conversation Feed */}
                  <div className="flex flex-col gap-4 max-h-[580px] overflow-y-auto pr-1">
                    {turns.length === 0 ? (
                      loading ? (
                        <AiThinkingIndicator
                          label="Loading complaint records from Cloud Firestore..."
                          sublabel="Preparing verified statistics for Gemini executive analysis"
                        />
                      ) : !hasComplaintData ? (
                        <div className="rounded-xl bg-white border border-dashed border-slate-300 p-8 text-center flex flex-col items-center gap-2.5">
                          <span className="w-11 h-11 rounded-xl bg-slate-100 text-electric flex items-center justify-center">
                            <MaterialIcon name="query_stats" className="text-[22px]" />
                          </span>
                          <p className="font-title text-title-sm text-navy">
                            More complaint data is required to generate AI Campus Insights
                          </p>
                          <p className="font-body text-body-sm text-slate-600 max-w-lg">
                            There are currently 0 complaint records in Cloud Firestore. Once campus
                            complaints are submitted, AI Campus Insights computes verified totals
                            and generates executive insights.
                          </p>
                        </div>
                      ) : asking ? null : (
                        <div className="rounded-xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex flex-col gap-1">
                            <p className="font-title text-title-sm text-navy">
                              Ready to analyze {analytics.totalIssues} verified campus{' '}
                              {analytics.totalIssues === 1 ? 'complaint' : 'complaints'}
                            </p>
                            <p className="font-body text-body-sm text-slate-600">
                              Every answer separates verified statistics computed directly from
                              Firestore from Gemini&rsquo;s executive interpretation—no student PII
                              is exposed.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={asking}
                            onClick={() => void submitQuestion(SUGGESTED_QUESTIONS[0])}
                            className="px-4 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Run First Insight
                          </button>
                        </div>
                      )
                    ) : (
                      <AnimatePresence initial={false}>
                        {turns.map((turn, idx) => {
                          const isLatestAi = turn.sender === 'ai' && idx === turns.length - 1;

                          if (turn.sender === 'user') {
                            return (
                              <motion.div
                                key={turn.id}
                                initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="flex justify-end"
                              >
                                <div className="rounded-xl bg-navy text-white px-4 py-2.5 max-w-[85%] sm:max-w-xl font-body text-body-md shadow-xs">
                                  {turn.text}
                                </div>
                              </motion.div>
                            );
                          }

                          if (turn.sender === 'error') {
                            return (
                              <motion.div
                                key={turn.id}
                                initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-body text-body-sm flex items-start gap-2"
                              >
                                <MaterialIcon
                                  name="error_outline"
                                  className="text-[18px] text-red-600 mt-0.5 shrink-0"
                                />
                                <span>{turn.text}</span>
                              </motion.div>
                            );
                          }

                          const insight = turn.insight;
                          if (insight?.isEmpty) {
                            return (
                              <motion.div
                                key={turn.id}
                                initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="rounded-xl bg-white border border-slate-200 p-5 flex items-start gap-3"
                              >
                                <MaterialIcon
                                  name="query_stats"
                                  className="text-[22px] text-slate-400 shrink-0 mt-0.5"
                                />
                                <div className="flex flex-col gap-1">
                                  <p className="font-title text-title-sm text-navy">
                                    More complaint data is required
                                  </p>
                                  <p className="font-body text-body-sm text-slate-600">
                                    {turn.text}
                                  </p>
                                </div>
                              </motion.div>
                            );
                          }

                          const maxHighlightTotal = insight?.highlights.length
                            ? Math.max(1, ...insight.highlights.map((h) => h.total))
                            : 1;

                          return (
                            <motion.article
                              key={turn.id}
                              initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                              className="saas-card p-4 sm:p-5 flex flex-col gap-4"
                            >
                              {insight && (
                                <div className="flex flex-col gap-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-label text-label-md text-navy flex items-center gap-1.5">
                                      <MaterialIcon
                                        name="verified"
                                        className="text-[16px] text-electric"
                                      />
                                      <span>Verified Firestore Statistics</span>
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                      {insight.datasetSummary.totalComplaints} records ·{' '}
                                      {insight.periodLabel}
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {insight.supportingMetrics.map((metric) => (
                                      <div
                                        key={metric.label}
                                        className="rounded-lg border border-slate-200 bg-slate-50/75 p-3 flex flex-col gap-1"
                                      >
                                        <span className="font-label text-label-sm text-slate-500">
                                          {metric.label}
                                        </span>
                                        <span
                                          className={`font-headline text-title-lg tabular-nums truncate ${getMetricAccentClass(metric.tone)}`}
                                          title={metric.value}
                                        >
                                          {metric.value}
                                        </span>
                                        {metric.detail && (
                                          <span className="font-body text-[12px] text-slate-500 tabular-nums">
                                            {metric.detail}
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>

                                  {insight.highlights.length > 0 && (
                                    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 flex flex-col gap-2.5">
                                      <span className="font-label text-label-sm text-navy">
                                        {insight.highlightsTitle || 'Supporting Breakdown'}
                                      </span>
                                      <div className="flex flex-col gap-2.5">
                                        {insight.highlights.map((item, itemIdx) => {
                                          const barPct = Math.max(
                                            6,
                                            Math.round((item.total / maxHighlightTotal) * 100),
                                          );
                                          return (
                                            <div
                                              key={`${item.name}-${item.note || ''}`}
                                              className="flex flex-col gap-1"
                                            >
                                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                                <span className="font-title text-title-sm text-navy">
                                                  {item.name}
                                                  {item.note ? (
                                                    <span className="font-body text-[12px] text-slate-500 ml-2">
                                                      · {item.note}
                                                    </span>
                                                  ) : null}
                                                </span>
                                                <span className="font-mono text-[12px] text-slate-600 tabular-nums shrink-0">
                                                  {item.total} total · {item.pending} pending ·{' '}
                                                  {item.resolved} resolved
                                                </span>
                                              </div>
                                              <AnimatedProgressBar
                                                percent={barPct}
                                                heightClassName="h-2"
                                                delay={itemIdx * 0.05}
                                              />
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="rounded-xl bg-blue-50/75 border border-blue-200/80 p-4 flex flex-col gap-1.5">
                                <div className="flex items-center gap-1.5 font-label text-label-md text-electric">
                                  <MaterialIcon name="auto_awesome" className="text-[15px]" />
                                  <span>
                                    AI Interpretation (Grounded in Verified Statistics Above)
                                  </span>
                                </div>
                                <p className="font-body text-body-md text-navy text-pretty leading-relaxed">
                                  {turn.text}
                                </p>
                              </div>

                              {isLatestAi && insight && insight.followUpSuggestions.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <span className="font-label text-[11px] text-slate-500">
                                    Follow up:
                                  </span>
                                  {insight.followUpSuggestions.map((followUp) => (
                                    <button
                                      key={followUp}
                                      type="button"
                                      disabled={asking}
                                      onClick={() => void submitQuestion(followUp)}
                                      className="px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 font-label text-[12px] text-electric hover:bg-blue-50 disabled:opacity-60 cursor-pointer"
                                    >
                                      {followUp}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </motion.article>
                          );
                        })}
                      </AnimatePresence>
                    )}

                    {asking && (
                      <AiThinkingIndicator
                        label="Querying authorized Firestore records and interpreting results with Gemini..."
                        sublabel="Computing verified statistics before generating executive insights"
                      />
                    )}
                    <div ref={threadEndRef} />
                  </div>

                  {/* Natural-Language Query Bar */}
                  <form
                    onSubmit={handleFormSubmit}
                    className="flex flex-col sm:flex-row gap-2.5 pt-3 border-t border-slate-200"
                  >
                    <input
                      type="text"
                      maxLength={500}
                      disabled={loading || !hasComplaintData}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder={
                        hasComplaintData
                          ? 'Ask about categories, pending departments, recurring issues, monthly resolutions, or locations...'
                          : 'Complaint records are required in Cloud Firestore before querying AI Insights...'
                      }
                      className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none disabled:opacity-60"
                    />
                    <motion.button
                      type="submit"
                      whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                      disabled={
                        asking || loading || !hasComplaintData || question.trim().length < 2
                      }
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                    >
                      <MaterialIcon name="send" className="text-[16px]" />
                      <span>{asking ? 'Analyzing...' : 'Ask Insights'}</span>
                    </motion.button>
                  </form>
                </>
              )}
            </div>
          </section>
        </FadeInSection>
      </main>
    </AppShell>
  );
}
