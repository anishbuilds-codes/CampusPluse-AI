import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Flame,
  Inbox,
  ShieldAlert,
  UserCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { TicketPriority, TicketStatus } from '../types';

export function StatusBadge({ status }: { status: TicketStatus }) {
  const config =
    status === 'Resolved'
      ? {
          classes: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-600/20',
          Icon: CheckCircle2,
        }
      : status === 'Rejected'
        ? {
            classes: 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-600/20',
            Icon: XCircle,
          }
        : status === 'In Progress'
          ? {
              classes: 'bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-600/25',
              Icon: Wrench,
            }
          : status === 'Assigned'
            ? {
                classes: 'bg-sky-50 text-sky-900 ring-1 ring-inset ring-sky-600/20',
                Icon: UserCheck,
              }
            : status === 'Under Review'
              ? {
                  classes: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/25',
                  Icon: Eye,
                }
              : {
                  classes: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300/80',
                  Icon: Inbox,
                };

  const { classes, Icon } = config;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-label text-label-sm whitespace-nowrap shrink-0 ${classes}`}
    >
      <Icon className="w-3 h-3 shrink-0" strokeWidth={2.1} aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}

export function PriorityBadge({ priority, prefix }: { priority: TicketPriority; prefix?: string }) {
  const config =
    priority === 'Critical'
      ? {
          badge: 'bg-red-600 text-white ring-1 ring-inset ring-red-700 shadow-2xs',
          Icon: Flame,
        }
      : priority === 'High'
        ? {
            badge: 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-600/25',
            Icon: AlertTriangle,
          }
        : priority === 'Medium'
          ? {
              badge: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/25',
              Icon: Clock,
            }
          : {
              badge: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300/80',
              Icon: CheckCircle2,
            };

  const { badge, Icon } = config;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-label text-label-sm whitespace-nowrap shrink-0 ${badge}`}
    >
      <Icon className="w-3 h-3 shrink-0" strokeWidth={2.1} aria-hidden="true" />
      <span>{prefix ? `${prefix}${priority}` : priority}</span>
    </span>
  );
}

export function UrgentReviewBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-red-600 text-white font-label text-label-sm whitespace-nowrap shrink-0 shadow-2xs">
      <ShieldAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
      <span>{compact ? 'Urgent Review' : 'Urgent Human Review'}</span>
    </span>
  );
}

export function PossibleDuplicateBadge({ count }: { count?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 ring-1 ring-inset ring-indigo-600/25 font-label text-label-sm whitespace-nowrap shrink-0">
      <Copy className="w-3 h-3 shrink-0" strokeWidth={2.1} aria-hidden="true" />
      <span>
        Possible Duplicate{typeof count === 'number' && count > 1 ? ` (${count})` : ''}
      </span>
    </span>
  );
}
