import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';

interface AnimatedNumberProps {
  value: string | number;
  className?: string;
}

/**
 * Smoothly animates numeric values (including suffixes like "%", " hrs", "x", "+")
 * while keeping non-numeric strings static and honoring prefers-reduced-motion.
 */
export function AnimatedNumber({ value, className = '' }: AnimatedNumberProps) {
  const shouldReduceMotion = useReducedMotion();
  const raw = String(value);
  const match = raw.match(/^([^0-9.-]*)(-?\d+(?:\.\d+)?)(.*)$/);
  const [display, setDisplay] = useState<string>(raw);

  useEffect(() => {
    if (!match || shouldReduceMotion) {
      setDisplay(raw);
      return;
    }

    const prefix = match[1] ?? '';
    const numStr = match[2] ?? '0';
    const suffix = match[3] ?? '';
    const target = Number.parseFloat(numStr);
    if (!Number.isFinite(target)) {
      setDisplay(raw);
      return;
    }

    const decimals = numStr.includes('.') ? (numStr.split('.')[1]?.length ?? 0) : 0;
    const controls = animate(0, target, {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        const formatted = decimals > 0 ? latest.toFixed(decimals) : Math.round(latest).toString();
        setDisplay(`${prefix}${formatted}${suffix}`);
      },
      onComplete: () => {
        setDisplay(raw);
      },
    });

    return () => controls.stop();
  }, [raw, shouldReduceMotion]);

  return <span className={className}>{display}</span>;
}

export function FadeInSection({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function ScrollReveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={{ duration: 0.32, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedProgressBar({
  percent,
  barClassName = 'bg-gradient-to-r from-electric to-light-primary',
  trackClassName = 'bg-slate-100',
  heightClassName = 'h-2',
  delay = 0,
}: {
  percent: number;
  barClassName?: string;
  trackClassName?: string;
  heightClassName?: string;
  delay?: number;
}) {
  const shouldReduceMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <div className={`w-full ${heightClassName} rounded-full ${trackClassName} overflow-hidden`}>
      <motion.div
        initial={shouldReduceMotion ? false : { scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}
        style={{ width: `${clamped}%`, transformOrigin: 'left center' }}
        className={`h-full rounded-full ${barClassName}`}
      />
    </div>
  );
}

export function AiThinkingIndicator({
  label,
  sublabel,
}: {
  label: string;
  sublabel?: string;
}) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <div className="rounded-xl bg-gradient-to-r from-blue-50/90 via-indigo-50/70 to-slate-50 border border-blue-200/80 p-4 flex items-center gap-3.5 shadow-2xs">
      <div className="flex items-center gap-1 shrink-0 px-2.5 py-2 rounded-lg bg-white border border-blue-200/70 shadow-2xs">
        {[0, 1, 2, 3].map((idx) => (
          <motion.span
            key={idx}
            animate={
              shouldReduceMotion
                ? undefined
                : {
                    scaleY: [0.4, 1.15, 0.4],
                    opacity: [0.4, 1, 0.4],
                  }
            }
            transition={{
              duration: 0.95,
              repeat: Infinity,
              delay: idx * 0.14,
              ease: 'easeInOut',
            }}
            className="w-1 h-4 rounded-full bg-gradient-to-b from-electric to-navy block origin-center"
          />
        ))}
      </div>
      <div className="flex flex-col min-w-0">
        <span className="font-label text-label-md text-navy truncate">{label}</span>
        {sublabel && (
          <span className="font-body text-body-sm text-light-on-surface-variant truncate">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={shouldReduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={shouldReduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 bg-navy-deep/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={shouldReduceMotion ? undefined : { opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-headline text-headline-sm text-navy truncate">{title}</h3>
                {subtitle && (
                  <p className="font-body text-body-sm text-light-on-surface-variant truncate">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="min-w-[36px] min-h-[36px] rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`skeleton-shimmer rounded-md ${className}`} aria-hidden="true" />;
}

export function ComplaintListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-label="Loading complaints">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-4 w-24" />
              <SkeletonBlock className="h-5 w-16 rounded-md" />
            </div>
            <SkeletonBlock className="h-5 w-20 rounded-md" />
          </div>
          <SkeletonBlock className="h-4 w-3/4" />
          <SkeletonBlock className="h-3.5 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-4 flex flex-col gap-3" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="grid grid-cols-12 gap-3 items-center py-2.5 border-b border-slate-100 last:border-b-0"
        >
          <SkeletonBlock className="col-span-3 h-4" />
          <SkeletonBlock className="col-span-3 h-4" />
          <SkeletonBlock className="col-span-2 h-5 rounded-md" />
          <SkeletonBlock className="col-span-2 h-5 rounded-md" />
          <SkeletonBlock className="col-span-2 h-4" />
        </div>
      ))}
    </div>
  );
}
