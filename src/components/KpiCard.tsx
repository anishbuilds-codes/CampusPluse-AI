import { motion, useReducedMotion } from 'motion/react';
import { MaterialIcon } from './MaterialIcon';
import { AnimatedNumber } from './MotionPrimitives';

interface KpiCardProps {
  label: string;
  value: string | number;
  subtitle: string;
  icon?: string;
  iconColorClass?: string;
  valueColorClass?: string;
  subtitleColorClass?: string;
  delay?: number;
}

export function KpiCard({
  label,
  value,
  subtitle,
  icon,
  iconColorClass = 'text-light-primary',
  valueColorClass = 'text-navy',
  subtitleColorClass = 'text-light-on-surface-variant',
  delay = 0,
}: KpiCardProps) {
  const shouldReduceMotion = useReducedMotion();

  const iconBgClass = iconColorClass.includes('error')
    ? 'bg-red-50 border border-red-200/70'
    : iconColorClass.includes('success')
      ? 'bg-emerald-50 border border-emerald-200/70'
      : iconColorClass.includes('warning')
        ? 'bg-amber-50 border border-amber-200/70'
        : 'bg-blue-50 border border-blue-200/70';

  return (
    <motion.article
      initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={shouldReduceMotion ? undefined : { y: -2 }}
      className="saas-card-interactive p-4 sm:p-5 flex flex-col justify-between gap-3 h-full"
    >
      <header className="flex items-center justify-between gap-2.5">
        <span className="font-label text-label-md text-light-on-surface-variant">
          {label}
        </span>
        {icon && (
          <span
            className={`w-8 h-8 rounded-lg ${iconBgClass} flex items-center justify-center shrink-0`}
          >
            <MaterialIcon name={icon} className={`text-[16px] ${iconColorClass}`} />
          </span>
        )}
      </header>
      <div className="flex flex-col gap-1">
        <p
          className={`font-display text-2xl sm:text-[1.85rem] leading-tight font-bold tabular-nums tracking-tight ${valueColorClass}`}
        >
          <AnimatedNumber value={value} />
        </p>
        <p className={`font-body text-body-sm leading-snug ${subtitleColorClass}`}>
          {subtitle}
        </p>
      </div>
    </motion.article>
  );
}
