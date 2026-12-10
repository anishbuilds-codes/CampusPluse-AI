import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  type AppView,
  type ComplaintTicket,
  type DataSourceMode,
  type TicketStatus,
  type UserProfile,
} from '../types';
import { AppShell } from '../components/AppShell';
import { KpiCard } from '../components/KpiCard';
import { MaterialIcon } from '../components/MaterialIcon';
import { FadeInSection, TableSkeletonRows } from '../components/MotionPrimitives';
import { PriorityBadge, StatusBadge } from '../components/StatusBadge';

interface ComplaintHistoryPageProps {
  user: UserProfile;
  dataSource: DataSourceMode;
  tickets: ComplaintTicket[];
  loading?: boolean;
  firestoreError?: string | null;
  studentReportCount: number;
  adminQueueCount: number;
  onNavigate: (view: AppView, ticketId?: string) => void;
  onSignOut: () => void;
}

type QuickBucket = 'all' | 'active' | 'resolved' | 'rejected';

function getProgressPercent(status: TicketStatus): number {
  switch (status) {
    case 'Submitted':
      return 20;
    case 'Under Review':
      return 40;
    case 'Assigned':
      return 60;
    case 'In Progress':
      return 80;
    case 'Resolved':
    case 'Rejected':
      return 100;
    default:
      return 20;
  }
}

export function ComplaintHistoryPage({
  user,
  dataSource,
  tickets,
  loading = false,
  firestoreError = null,
  studentReportCount,
  adminQueueCount,
  onNavigate,
  onSignOut,
}: ComplaintHistoryPageProps) {
  const [quickBucket, setQuickBucket] = useState<QuickBucket>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const shouldReduceMotion = useReducedMotion();

  const scopedTickets = tickets;

  const categoryOptions = useMemo(() => {
    const set = new Set<string>([...COMPLAINT_CATEGORIES]);
    for (const t of scopedTickets) {
      if (t.category) set.add(t.category);
    }
    return Array.from(set);
  }, [scopedTickets]);

  const totalCount = scopedTickets.length;
  const activeCount = scopedTickets.filter(
    (t) => t.status !== 'Resolved' && t.status !== 'Rejected',
  ).length;
  const resolvedCount = scopedTickets.filter((t) => t.status === 'Resolved').length;
  const rejectedCount = scopedTickets.filter((t) => t.status === 'Rejected').length;

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedTickets.filter((ticket) => {
      const matchBucket =
        quickBucket === 'all'
          ? true
          : quickBucket === 'active'
            ? ticket.status !== 'Resolved' && ticket.status !== 'Rejected'
            : quickBucket === 'resolved'
              ? ticket.status === 'Resolved'
              : ticket.status === 'Rejected';
      const matchStatus = statusFilter === 'all' || ticket.status === statusFilter;
      const matchCategory =
        categoryFilter === 'all' ||
        ticket.category === categoryFilter ||
        ticket.assignedDepartment === categoryFilter;
      const matchSearch =
        !q ||
        ticket.complaintId.toLowerCase().includes(q) ||
        ticket.title.toLowerCase().includes(q) ||
        ticket.location.toLowerCase().includes(q);
      return matchBucket && matchStatus && matchCategory && matchSearch;
    });
  }, [scopedTickets, quickBucket, statusFilter, categoryFilter, searchQuery]);

  const hasFilters =
    quickBucket !== 'all' ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    searchQuery.trim() !== '';

  const resetAllFilters = () => {
    setQuickBucket('all');
    setStatusFilter('all');
    setCategoryFilter('all');
    setSearchQuery('');
  };

  return (
    <AppShell
      activeView="history"
      user={user}
      dataSource={dataSource}
      pageTitle="Complaint History"
      studentReportCount={studentReportCount}
      adminQueueCount={adminQueueCount}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      headerRight={
        <motion.button
          type="button"
          whileHover={shouldReduceMotion ? undefined : { y: -1 }}
          whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
          onClick={() => onNavigate('student')}
          className="hidden sm:inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all duration-150 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MaterialIcon name="add_circle" className="text-[16px]" />
          <span>New Complaint</span>
        </motion.button>
      }
    >
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
        <FadeInSection className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-headline text-headline-md md:text-headline-lg text-navy">
              Complaint Tracking &amp; History
            </h1>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant">
              Monitor live status updates, priority assignments, and resolution timelines across your
              campus reports.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('student')}
            className="sm:hidden min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-lg hover:brightness-110 cursor-pointer"
          >
            <MaterialIcon name="add_circle" className="text-[18px]" />
            <span>Submit New Complaint</span>
          </button>
        </FadeInSection>

        {firestoreError && (
          <div className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-body text-body-sm flex items-center gap-2.5">
            <MaterialIcon name="error_outline" className="text-[18px] text-red-600 shrink-0" />
            <span>{firestoreError}</span>
          </div>
        )}

        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
          <KpiCard
            label="Total Submitted"
            value={totalCount}
            subtitle="All tracked complaints"
            icon="assignment"
            iconColorClass="text-electric"
            delay={0}
          />
          <KpiCard
            label="Active Tracking"
            value={activeCount}
            subtitle="Submitted, Review, Assigned, In Progress"
            icon="pending_actions"
            iconColorClass="text-warning"
            delay={0.05}
          />
          <KpiCard
            label="Resolved"
            value={resolvedCount}
            subtitle="Completed by operations"
            icon="check_circle"
            iconColorClass="text-success"
            delay={0.1}
          />
          <KpiCard
            label="Rejected"
            value={rejectedCount}
            subtitle="Closed without action"
            icon="cancel"
            iconColorClass="text-light-error"
            delay={0.15}
          />
        </section>

        <FadeInSection delay={0.1} className="saas-card flex flex-col overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-slate-100 border border-slate-200/80">
                {(
                  [
                    { key: 'all', label: 'All', count: totalCount },
                    { key: 'active', label: 'Active', count: activeCount },
                    { key: 'resolved', label: 'Resolved', count: resolvedCount },
                    { key: 'rejected', label: 'Rejected', count: rejectedCount },
                  ] as const
                ).map((tab) => {
                  const selected = quickBucket === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setQuickBucket(tab.key);
                        setStatusFilter('all');
                      }}
                      className={`px-3 py-1.5 rounded-md font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                        selected
                          ? 'bg-white text-navy shadow-2xs'
                          : 'text-slate-600 hover:text-navy'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span className="font-mono text-mono-sm text-slate-500 tabular-nums">
                Showing {filteredTickets.length} of {totalCount}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex items-center flex-1 sm:flex-initial min-w-[220px]">
                <MaterialIcon
                  name="search"
                  className="text-[16px] text-slate-400 absolute left-3 pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ID, title, or location..."
                  aria-label="Search complaints"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 font-body text-body-sm text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-label text-label-md text-navy focus:border-electric focus:outline-none"
              >
                <option value="all">All Statuses</option>
                {COMPLAINT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-label text-label-md text-navy focus:border-electric focus:outline-none"
              >
                <option value="all">All Categories</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-3 py-2 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <TableSkeletonRows rows={5} />
          ) : scopedTickets.length === 0 ? (
            <div className="p-12 text-center flex flex-col items-center gap-3">
              <span className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-electric flex items-center justify-center">
                <MaterialIcon name="inbox" className="text-[22px]" />
              </span>
              <p className="font-title text-title-sm text-navy">No complaints submitted yet</p>
              <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
                Once you submit a campus issue report, it will appear here with real-time status
                updates and full resolution timelines.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('student')}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all cursor-pointer"
              >
                Submit First Complaint
              </button>
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="p-10 text-center flex flex-col items-center gap-3">
              <span className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
                <MaterialIcon name="filter_list_off" className="text-[20px]" />
              </span>
              <p className="font-title text-title-sm text-navy">
                No complaints match the selected filters
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-4 py-2 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-slate-50 cursor-pointer"
              >
                Clear Filters
              </button>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50/90 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                        Ticket ID
                      </th>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                        Complaint
                      </th>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                        Category
                      </th>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                        Submitted
                      </th>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                        Priority
                      </th>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                        Status &amp; Progress
                      </th>
                      <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500 text-right">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTickets.map((ticket) => {
                      const pct = getProgressPercent(ticket.status);
                      return (
                        <tr
                          key={ticket.id}
                          onClick={() => onNavigate('details', ticket.id)}
                          className="hover:bg-blue-50/35 transition-colors cursor-pointer"
                        >
                          <td className="px-4 py-3.5 font-mono text-mono-sm font-medium text-navy tabular-nums whitespace-nowrap">
                            {ticket.complaintId}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              {ticket.imageUrl ? (
                                <img
                                  src={ticket.imageUrl}
                                  alt={ticket.title}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50"
                                />
                              ) : (
                                <span className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 text-electric">
                                  <MaterialIcon name="description" className="text-[17px]" />
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="font-title text-title-sm text-navy truncate max-w-xs">
                                  {ticket.title}
                                </p>
                                <p className="font-body text-body-sm text-light-on-surface-variant truncate max-w-xs">
                                  {ticket.location}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-body text-body-sm text-navy whitespace-nowrap">
                            {ticket.category}
                          </td>
                          <td className="px-4 py-3.5 font-body text-body-sm text-slate-500 whitespace-nowrap tabular-nums">
                            {ticket.createdAt}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <PriorityBadge priority={ticket.confirmedPriority} />
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex flex-col gap-1.5 min-w-[130px]">
                              <StatusBadge status={ticket.status} />
                              <div className="w-full h-1 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    ticket.status === 'Resolved'
                                      ? 'bg-emerald-500'
                                      : ticket.status === 'Rejected'
                                        ? 'bg-red-500'
                                        : 'bg-electric'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNavigate('details', ticket.id);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 font-label text-label-sm text-navy hover:bg-white hover:border-electric/45 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <span>Timeline</span>
                              <MaterialIcon name="arrow_forward" className="text-[13px]" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-slate-100">
                {filteredTickets.map((ticket) => (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => onNavigate('details', ticket.id)}
                    className="w-full text-left p-4 hover:bg-slate-50 transition-colors flex flex-col gap-2 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-sm text-electric tabular-nums">
                        {ticket.complaintId}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <PriorityBadge priority={ticket.confirmedPriority} />
                        <StatusBadge status={ticket.status} />
                      </div>
                    </div>
                    <p className="font-title text-title-sm text-navy">{ticket.title}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-light-on-surface-variant">
                      <span>
                        {ticket.category} · {ticket.location}
                      </span>
                      <span className="tabular-nums">{ticket.createdAt}</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </FadeInSection>
      </main>
    </AppShell>
  );
}
