import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardList,
  Copy,
  Menu,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { AppView } from '../types';
import { AnimatedNumber, ScrollReveal } from '../components/MotionPrimitives';

interface LandingPageProps {
  onNavigate: (view: AppView, ticketId?: string) => void;
}

const HERO_IMAGE = '/src/assets/images/campus_hero_1796624976343.jpg';

const WORKFLOW_STEPS = [
  {
    step: '01',
    Icon: ClipboardList,
    title: '01. Submit with Context',
    description:
      'Students describe the issue, choose the building and department category, and attach an optional photograph when Storage is enabled.',
  },
  {
    step: '02',
    Icon: Sparkles,
    title: '02. AI Triages & Routes',
    description:
      'Gemini evaluates urgency with transparent reasoning, flags immediate safety hazards for human review, and screens for related reports.',
  },
  {
    step: '03',
    Icon: ShieldCheck,
    title: '03. Track to Resolution',
    description:
      'Students follow real-time status timelines and technician notes while administrators and leadership monitor SLA performance.',
  },
] as const;

export function LandingPage({ onNavigate }: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: shouldReduceMotion ? 'auto' : 'smooth' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-background text-light-on-background overflow-x-clip">
      {/* Top Navigation — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 glass-surface border-b border-slate-200/85">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-navy to-electric text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-[1.03] transition-transform">
              <Building2 className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="font-headline text-title-md lg:text-title-lg text-navy whitespace-nowrap shrink-0 tracking-tight">
              CampusPulse AI
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-7" aria-label="Primary">
            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="font-label text-label-lg text-slate-600 hover:text-navy transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Capabilities
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="font-label text-label-lg text-slate-600 hover:text-navy transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Workflow
            </button>
            <button
              type="button"
              onClick={() => onNavigate('student')}
              className="font-label text-label-lg text-slate-600 hover:text-navy transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Student Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="font-label text-label-lg text-slate-600 hover:text-navy transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin Console
            </button>
            <button
              type="button"
              onClick={() => onNavigate('management')}
              className="font-label text-label-lg text-slate-600 hover:text-navy transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Management
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <motion.button
              type="button"
              whileHover={shouldReduceMotion ? undefined : { y: -1 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
              onClick={() => onNavigate('student')}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-lg bg-gradient-to-r from-navy to-electric text-white font-label text-label-lg hover:brightness-110 transition-all duration-150 shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              Report an Issue
            </motion.button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-navy hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Hamburger Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.nav
              initial={shouldReduceMotion ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={shouldReduceMotion ? undefined : { opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="md:hidden overflow-hidden bg-navy text-on-navy px-4 py-3 flex flex-col gap-1 border-t border-white/10"
              aria-label="Mobile navigation"
            >
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="min-h-[44px] text-left px-3 py-2 rounded-lg text-slate-200 hover:bg-white/10 font-label text-label-lg"
              >
                Capabilities
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('how-it-works')}
                className="min-h-[44px] text-left px-3 py-2 rounded-lg text-slate-200 hover:bg-white/10 font-label text-label-lg"
              >
                Workflow
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('student');
                }}
                className="min-h-[44px] text-left px-3 py-2 rounded-lg text-slate-200 hover:bg-white/10 font-label text-label-lg"
              >
                Student Portal
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('admin');
                }}
                className="min-h-[44px] text-left px-3 py-2 rounded-lg text-slate-200 hover:bg-white/10 font-label text-label-lg"
              >
                Admin Console
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('management');
                }}
                className="min-h-[44px] text-left px-3 py-2 rounded-lg text-slate-200 hover:bg-white/10 font-label text-label-lg"
              >
                Management
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('auth');
                }}
                className="min-h-[44px] mt-1 px-3 py-2.5 rounded-lg bg-electric text-white font-label text-label-lg text-center"
              >
                Sign In to Portal
              </button>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main className="flex-1">
        {/* Hero Section — Deep Navy & Royal Blue Enterprise Canvas */}
        <section className="relative overflow-hidden bg-gradient-to-br from-navy-deep via-navy to-[#102E5C] text-white border-b border-white/10">
          {/* Architectural Grid + Subtle Floating Ambient Light */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.16]"
            style={{
              backgroundImage:
                'radial-gradient(rgba(191, 219, 254, 0.38) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          />
          <motion.div
            aria-hidden="true"
            animate={
              shouldReduceMotion
                ? undefined
                : { x: [0, 16, -8, 0], y: [0, -12, 8, 0], scale: [1, 1.03, 0.99, 1] }
            }
            transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -top-28 -left-20 w-[26rem] h-[26rem] rounded-full bg-electric/22 blur-3xl"
          />
          <motion.div
            aria-hidden="true"
            animate={
              shouldReduceMotion
                ? undefined
                : { x: [0, -18, 10, 0], y: [0, 14, -10, 0], scale: [1, 0.97, 1.04, 1] }
            }
            transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -bottom-28 right-0 w-[28rem] h-[28rem] rounded-full bg-royal/25 blur-3xl"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-22 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 flex flex-col gap-6">
              <motion.p
                initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="font-mono text-mono-sm text-blue-200 tracking-wide"
              >
                University Operations &amp; Facility Intelligence
              </motion.p>

              <div className="flex flex-col gap-4">
                <motion.h1
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="font-display text-display-lg-mobile md:text-[3.25rem] md:leading-[3.65rem] text-white text-balance tracking-tight"
                >
                  Report Smarter.{' '}
                  <span className="bg-gradient-to-r from-[#93C5FD] to-[#DBEAFE] bg-clip-text text-transparent">
                    Resolve Faster.
                  </span>{' '}
                  Build a Better Campus.
                </motion.h1>

                <motion.p
                  initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="font-body text-body-md md:text-body-lg text-slate-200/95 text-pretty max-w-prose leading-relaxed"
                >
                  CampusPulse AI unifies student issue reporting, Gemini-assisted priority triage,
                  duplicate detection, and Cloud Firestore executive analytics in one role-verified
                  workspace.
                </motion.p>
              </div>

              <motion.div
                initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.36, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3"
              >
                <motion.button
                  type="button"
                  whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                  onClick={() => onNavigate('student')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-electric text-white font-label text-label-lg shadow-[0_10px_28px_rgba(37,99,235,0.38)] hover:bg-royal transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PlusCircle className="w-4.5 h-4.5" aria-hidden="true" />
                  <span>Report an Issue</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                  onClick={() => onNavigate('auth')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg glass-navy text-white border border-white/20 font-label text-label-lg hover:bg-white/12 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Sign In to Portal</span>
                  <ArrowRight className="w-4.5 h-4.5" aria-hidden="true" />
                </motion.button>
              </motion.div>

              <motion.div
                initial={shouldReduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, delay: 0.28 }}
                className="grid grid-cols-3 gap-5 pt-6 border-t border-white/15"
              >
                <div>
                  <p className="font-display text-headline-md md:text-headline-lg text-white tabular-nums">
                    <AnimatedNumber value="94%" />
                  </p>
                  <p className="font-body text-body-sm text-slate-300">
                    Triage routing accuracy
                  </p>
                </div>
                <div>
                  <p className="font-display text-headline-md md:text-headline-lg text-white tabular-nums">
                    <AnimatedNumber value="3.2x" />
                  </p>
                  <p className="font-body text-body-sm text-slate-300">
                    Faster SLA assignment
                  </p>
                </div>
                <div>
                  <p className="font-display text-headline-md md:text-headline-lg text-white tabular-nums">
                    <AnimatedNumber value="100%" />
                  </p>
                  <p className="font-body text-body-sm text-slate-300">
                    Human-verified closures
                  </p>
                </div>
              </motion.div>
            </div>

            {/* Product Showcase Frame */}
            <motion.div
              initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.46, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-6 relative"
            >
              <div className="rounded-2xl border border-white/15 bg-white/[0.06] p-3 shadow-[0_24px_60px_rgba(4,12,24,0.48)] backdrop-blur-sm">
                <div className="relative overflow-hidden rounded-xl">
                  {heroImgFailed ? (
                    <div className="w-full h-56 sm:h-96 rounded-xl bg-gradient-to-br from-navy via-royal/60 to-electric/50 flex flex-col items-center justify-center text-white p-6 gap-2">
                      <Building2 className="w-12 h-12" aria-hidden="true" />
                      <p className="font-title text-title-md">Campus Operations Command</p>
                    </div>
                  ) : (
                    <img
                      src={HERO_IMAGE}
                      alt="Modern university campus quad with glass and brick academic buildings"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-52 sm:h-96 object-cover rounded-xl"
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-navy-deep/85 via-navy-deep/20 to-transparent"
                  />

                  {/* Embedded Real-World Workflow Preview Inside Frame */}
                  <div className="absolute bottom-3 left-3 right-3 glass-navy border border-white/15 rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <p className="font-title text-title-sm text-white truncate">
                        Science Hall HVAC · Automatic Department Triage
                      </p>
                      <p className="font-body text-body-sm text-blue-100/90 truncate">
                        Suggested High Priority · Screened for related wing reports
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-emerald-300 font-label text-label-sm shrink-0">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>Human Review Ready</span>
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Asymmetric Enterprise Bento Grid */}
        <section id="features" className="py-16 lg:py-22">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <ScrollReveal className="max-w-2xl mb-10 lg:mb-12 flex flex-col gap-2.5">
              <p className="font-mono text-mono-sm text-electric">Platform Architecture</p>
              <h2 className="font-headline text-headline-md md:text-headline-lg text-navy text-balance">
                Purpose-built for every campus stakeholder
              </h2>
              <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant">
                Every workflow pairs Cloud Firestore persistence with transparent, human-in-the-loop
                Gemini intelligence.
              </p>
            </ScrollReveal>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Bento 1 (Wide): Multimodal AI Priority & Conservative Safety */}
              <ScrollReveal delay={0.04} className="lg:col-span-7 h-full">
                <article className="saas-card-interactive p-6 lg:p-7 flex flex-col justify-between gap-5 h-full">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-mono-sm text-electric">
                        01 · Priority &amp; Safety
                      </span>
                      <Sparkles className="w-5 h-5 text-electric" aria-hidden="true" />
                    </div>
                    <h3 className="font-headline text-headline-sm text-navy">
                      Conservative AI Priority &amp; Hazard Guardrails
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
                      Gemini evaluates description, category, and optional photos to recommend Low,
                      Medium, or High priority with a plain-English rationale. Immediate hazards
                      are escalated for urgent human review—AI never dismisses or rejects tickets.
                    </p>
                  </div>

                  {/* Clean Embedded Preview Surface */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-4 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
                      <span className="font-title text-title-sm text-navy">
                        Sparking outlet near Chemistry Lab 204
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-red-700 font-label text-label-sm">
                        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Urgent Human Review</span>
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-slate-600">
                      Suggested Priority: <strong className="text-navy">High</strong> · Overrideable
                      by assigned operations administrator in Firestore.
                    </p>
                  </div>
                </article>
              </ScrollReveal>

              {/* Bento 2 (Narrow): Non-Destructive Duplicate Screening */}
              <ScrollReveal delay={0.08} className="lg:col-span-5 h-full">
                <article className="saas-card-interactive p-6 lg:p-7 flex flex-col justify-between gap-5 h-full">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-mono-sm text-electric">
                        02 · Cluster Awareness
                      </span>
                      <Copy className="w-5 h-5 text-electric" aria-hidden="true" />
                    </div>
                    <h3 className="font-headline text-headline-sm text-navy">
                      Non-Destructive Duplicate Detection
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
                      Compares category, campus location, and recent submission timing before
                      semantic analysis—flagging related reports while preserving every student
                      submission independently.
                    </p>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-4 flex flex-col gap-2 text-body-sm">
                    <div className="flex items-center justify-between text-navy font-label">
                      <span>CMP-1042 · Science Hall 2F</span>
                      <span className="font-mono text-[11px] text-electric">Matched</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>CMP-1045 · Room 204 HVAC</span>
                      <span className="font-mono text-[11px] text-slate-500">Preserved</span>
                    </div>
                  </div>
                </article>
              </ScrollReveal>

              {/* Bento 3 (Narrow): Real-Time Student Status Timelines */}
              <ScrollReveal delay={0.12} className="lg:col-span-5 h-full">
                <article className="saas-card-interactive p-6 lg:p-7 flex flex-col justify-between gap-5 h-full">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-mono-sm text-electric">
                        03 · Live Tracking
                      </span>
                      <CheckCircle2 className="w-5 h-5 text-electric" aria-hidden="true" />
                    </div>
                    <h3 className="font-headline text-headline-sm text-navy">
                      Transparent Resolution Timelines
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
                      Students track every transition from Submitted through Under Review,
                      Assigned, In Progress, and Resolved with real-time notifications.
                    </p>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-4 flex flex-col gap-2">
                    <div className="flex justify-between text-[11px] font-label text-slate-600">
                      <span>Submitted</span>
                      <span>Review</span>
                      <span className="text-electric font-semibold">In Progress</span>
                      <span>Resolved</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div className="h-full w-3/4 rounded-full bg-gradient-to-r from-navy to-electric" />
                    </div>
                  </div>
                </article>
              </ScrollReveal>

              {/* Bento 4 (Wide): Executive AI Campus Insights */}
              <ScrollReveal delay={0.16} className="lg:col-span-7 h-full">
                <article className="saas-card-interactive p-6 lg:p-7 flex flex-col justify-between gap-5 h-full">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-mono-sm text-electric">
                        04 · Leadership Analytics
                      </span>
                      <BarChart3 className="w-5 h-5 text-electric" aria-hidden="true" />
                    </div>
                    <h3 className="font-headline text-headline-sm text-navy">
                      Verified-Data AI Campus Insights
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
                      Authorized leadership asks natural-language questions about pending
                      departments, monthly resolution trends, and campus hotspots. Exact Cloud
                      Firestore totals are computed first and separated cleanly from AI prose.
                    </p>
                  </div>

                  <div className="rounded-xl bg-navy text-white p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-body text-body-sm text-blue-200">
                        &ldquo;Which department has the most pending complaints?&rdquo;
                      </span>
                      <span className="font-label text-label-sm text-white">
                        Computed directly from Firestore · Zero student PII exposed
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('management')}
                      className="px-3.5 py-1.5 rounded-lg bg-electric text-white font-label text-label-sm hover:bg-royal transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Open Analytics
                    </button>
                  </div>
                </article>
              </ScrollReveal>
            </div>
          </div>
        </section>

        {/* How It Works — Clean Editorial Rail */}
        <section
          id="how-it-works"
          className="bg-slate-100/75 border-y border-slate-200 py-16 lg:py-22"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <ScrollReveal className="max-w-2xl mb-10 lg:mb-12 flex flex-col gap-2.5">
              <p className="font-mono text-mono-sm text-electric">End-to-End Workflow</p>
              <h2 className="font-headline text-headline-md md:text-headline-lg text-navy text-balance">
                How CampusPulse AI works
              </h2>
              <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant">
                From a student&apos;s submission to verified resolution in three transparent stages.
              </p>
            </ScrollReveal>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              {WORKFLOW_STEPS.map((item, idx) => {
                const Icon = item.Icon;
                return (
                  <ScrollReveal key={item.step} delay={idx * 0.08} className="h-full">
                    <div className="saas-card p-6 flex flex-col gap-3.5 h-full">
                      <span className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200/70 text-electric flex items-center justify-center">
                        <Icon className="w-4.5 h-4.5" strokeWidth={1.9} aria-hidden="true" />
                      </span>
                      <h3 className="font-title text-title-lg text-navy">{item.title}</h3>
                      <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </ScrollReveal>
                );
              })}
            </div>
          </div>
        </section>

        {/* Portal Callout */}
        <section className="py-14 lg:py-18">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <ScrollReveal>
              <div className="rounded-2xl bg-gradient-to-r from-navy-deep via-navy to-[#102E5C] text-white p-7 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-md">
                <div className="flex flex-col gap-2 max-w-xl">
                  <h2 className="font-headline text-headline-md text-white text-balance">
                    Ready to launch intelligent campus triage?
                  </h2>
                  <p className="font-body text-body-md text-slate-200">
                    Sign in to access your role-verified Student Portal, Administrator Triage
                    Console, or Executive Management Analytics.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('auth')}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white text-navy font-label text-label-lg hover:bg-blue-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Sign In to Portal</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('management')}
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-lg glass-navy border border-white/20 text-white font-label text-label-lg hover:bg-white/15 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Executive Insights</span>
                  </button>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-navy-deep text-on-navy py-8 lg:py-10 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-blue-300" aria-hidden="true" />
              <span className="font-headline text-title-md text-white">CampusPulse AI</span>
            </div>
            <p className="font-body text-body-sm text-slate-300">
              Report Smarter. Resolve Faster. Build a Better Campus.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 font-label text-label-md text-slate-300">
            <button
              type="button"
              onClick={() => onNavigate('auth')}
              className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('student')}
              className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Student Dashboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Administrator Dashboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate('management')}
              className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Management Dashboard
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
