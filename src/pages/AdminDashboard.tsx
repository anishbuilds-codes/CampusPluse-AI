import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  type AppView,
  type ComplaintTicket,
  type DataSourceMode,
  type DepartmentRecord,
  type TicketPriority,
  type TicketStatus,
  type UserProfile,
  type UserRole,
} from '../types';
import { AppShell } from '../components/AppShell';
import { KpiCard } from '../components/KpiCard';
import { MaterialIcon } from '../components/MaterialIcon';
import {
  AnimatedProgressBar,
  FadeInSection,
  ModalDialog,
  TableSkeletonRows,
} from '../components/MotionPrimitives';
import {
  PossibleDuplicateBadge,
  PriorityBadge,
  StatusBadge,
  UrgentReviewBadge,
} from '../components/StatusBadge';
import { useFirebase } from '../components/FirebaseProvider';
import { detectDuplicateComplaintsWithGemini } from '../services/aiService';
import {
  assignUserRoleInFirestore,
  deleteDepartmentInFirestore,
  fetchAllUsersForAdmin,
  saveComplaintDuplicateCheckInFirestore,
  saveDepartmentInFirestore,
  subscribeToDepartments,
  toDepartmentIdSlug,
  type ManagedUserRecord,
} from '../services/firestoreService';

interface AdminDashboardProps {
  user: UserProfile;
  dataSource: DataSourceMode;
  tickets: ComplaintTicket[];
  loading?: boolean;
  firestoreError?: string | null;
  studentReportCount: number;
  adminQueueCount: number;
  onNavigate: (view: AppView, ticketId?: string) => void;
  onSignOut: () => void;
  onUpdateTicket: (
    ticketId: string,
    updates: {
      assignedDepartment: string;
      confirmedPriority: TicketPriority;
      status: TicketStatus;
      assignedTechnician?: string;
      resolutionNote?: string;
    },
  ) => Promise<void>;
}

const PRIORITY_LEVELS: readonly TicketPriority[] = ['Critical', 'High', 'Medium', 'Low'];
type QueuePreset = 'all' | 'open' | 'urgent' | 'duplicates' | 'resolved';

export function AdminDashboard({
  user,
  dataSource,
  tickets,
  loading = false,
  firestoreError = null,
  studentReportCount,
  adminQueueCount,
  onNavigate,
  onSignOut,
  onUpdateTicket,
}: AdminDashboardProps) {
  const { getIdToken } = useFirebase();
  const shouldReduceMotion = useReducedMotion();

  const [queuePreset, setQueuePreset] = useState<QueuePreset>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(tickets[0]?.id || '');

  const selectedTicket = tickets.find((t) => t.id === selectedId) || tickets[0];

  const [editDepartment, setEditDepartment] = useState(
    selectedTicket?.assignedDepartment || 'AV & IT Support',
  );
  const [editPriority, setEditPriority] = useState<TicketPriority>(
    selectedTicket?.confirmedPriority || 'Medium',
  );
  const [editStatus, setEditStatus] = useState<TicketStatus>(
    selectedTicket?.status || 'Under Review',
  );
  const [editTechnician, setEditTechnician] = useState(
    selectedTicket?.assignedTechnician || 'Pending Assignment',
  );
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [dupCheckMessage, setDupCheckMessage] = useState<string | null>(null);

  const [managedUsers, setManagedUsers] = useState<ManagedUserRecord[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [roleSelections, setRoleSelections] = useState<Record<string, UserRole>>({});
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [roleToast, setRoleToast] = useState<string | null>(null);

  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [deptLoading, setDeptLoading] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);
  const [deptNameInput, setDeptNameInput] = useState<string>(COMPLAINT_CATEGORIES[0]);
  const [deptAdminIds, setDeptAdminIds] = useState<string[]>([]);
  const [editingDeptId, setEditingDeptId] = useState<string | undefined>(undefined);
  const [deptSaving, setDeptSaving] = useState(false);
  const [deptToast, setDeptToast] = useState<string | null>(null);
  const [pendingDeleteDept, setPendingDeleteDept] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deletingDept, setDeletingDept] = useState(false);

  const loadManagedUsers = useCallback(async () => {
    if (dataSource !== 'firestore' || user.role !== 'admin') {
      setManagedUsers([]);
      return;
    }
    setUsersLoading(true);
    setUsersError(null);
    try {
      const records = await fetchAllUsersForAdmin();
      setManagedUsers(records);
      const initialSelections: Record<string, UserRole> = {};
      for (const rec of records) {
        initialSelections[rec.uid] = rec.role;
      }
      setRoleSelections(initialSelections);
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Unable to load registered campus users.',
      );
    } finally {
      setUsersLoading(false);
    }
  }, [dataSource, user.role]);

  useEffect(() => {
    void loadManagedUsers();
  }, [loadManagedUsers]);

  useEffect(() => {
    if (dataSource !== 'firestore' || user.role !== 'admin') {
      setDepartments([]);
      setDeptLoading(false);
      return;
    }
    setDeptLoading(true);
    const unsub = subscribeToDepartments(
      (items) => {
        setDepartments(items);
        setDeptLoading(false);
        setDeptError(null);
      },
      (err) => {
        setDeptLoading(false);
        setDeptError(err.message);
      },
    );
    return () => unsub();
  }, [dataSource, user.role]);

  useEffect(() => {
    if (selectedTicket) {
      setSelectedId(selectedTicket.id);
      setEditDepartment(selectedTicket.assignedDepartment);
      setEditPriority(selectedTicket.confirmedPriority);
      setEditStatus(selectedTicket.status);
      setEditTechnician(selectedTicket.assignedTechnician || 'Pending Assignment');
      setEditNote('');
      setSaveToast(null);
      setSaveError(null);
      setDupCheckMessage(null);
    }
  }, [
    selectedTicket?.id,
    selectedTicket?.assignedDepartment,
    selectedTicket?.confirmedPriority,
    selectedTicket?.status,
    selectedTicket?.assignedTechnician,
  ]);

  const isTicketPossibleDuplicate = (t: ComplaintTicket): boolean =>
    t.duplicatesCount > 0 || Boolean(t.aiDuplicateIds && t.aiDuplicateIds.length > 0);

  const openCount = tickets.filter((t) => t.status !== 'Resolved' && t.status !== 'Rejected').length;
  const resolvedCount = tickets.filter((t) => t.status === 'Resolved').length;
  const highPriCount = tickets.filter(
    (t) => t.confirmedPriority === 'High' || t.confirmedPriority === 'Critical',
  ).length;
  const urgentFlagCount = tickets.filter((t) => Boolean(t.aiUrgentReview)).length;
  const clusterCount = tickets.filter((t) => isTicketPossibleDuplicate(t)).length;
  const linkedCount = tickets.reduce((acc, t) => acc + t.duplicatesCount, 0);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((t) => {
      const matchPreset =
        queuePreset === 'all'
          ? true
          : queuePreset === 'open'
            ? t.status !== 'Resolved' && t.status !== 'Rejected'
            : queuePreset === 'urgent'
              ? Boolean(t.aiUrgentReview)
              : queuePreset === 'duplicates'
                ? isTicketPossibleDuplicate(t)
                : t.status === 'Resolved';
      const matchStatus = statusFilter === 'all' || t.status === statusFilter;
      const matchCat =
        categoryFilter === 'all' ||
        t.assignedDepartment === categoryFilter ||
        t.category === categoryFilter;
      const matchPri =
        priorityFilter === 'all'
          ? true
          : priorityFilter === 'urgent'
            ? Boolean(t.aiUrgentReview)
            : priorityFilter === 'duplicates'
              ? isTicketPossibleDuplicate(t)
              : t.confirmedPriority === priorityFilter;
      const matchSearch =
        !q ||
        t.complaintId.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.building.toLowerCase().includes(q) ||
        t.location.toLowerCase().includes(q);
      return matchPreset && matchStatus && matchCat && matchPri && matchSearch;
    });
  }, [tickets, queuePreset, statusFilter, categoryFilter, priorityFilter, searchQuery]);

  const statusCounts = useMemo(() => {
    const map = new Map<TicketStatus, number>();
    for (const st of COMPLAINT_STATUSES) map.set(st, 0);
    for (const t of tickets) {
      map.set(t.status, (map.get(t.status) ?? 0) + 1);
    }
    return COMPLAINT_STATUSES.map((st) => ({
      status: st,
      count: map.get(st) ?? 0,
      pct: tickets.length > 0 ? Math.round(((map.get(st) ?? 0) / tickets.length) * 100) : 0,
    }));
  }, [tickets]);

  const priorityCounts = useMemo(() => {
    const map = new Map<TicketPriority, number>();
    for (const pr of PRIORITY_LEVELS) map.set(pr, 0);
    for (const t of tickets) {
      map.set(t.confirmedPriority, (map.get(t.confirmedPriority) ?? 0) + 1);
    }
    return PRIORITY_LEVELS.map((pr) => ({
      priority: pr,
      count: map.get(pr) ?? 0,
      pct: tickets.length > 0 ? Math.round(((map.get(pr) ?? 0) / tickets.length) * 100) : 0,
    }));
  }, [tickets]);

  const isBootstrappedOwner =
    user.email.toLowerCase() === 'banerjeeanish015@gmail.com';

  const canManageTicketDepartment = (ticket?: ComplaintTicket): boolean => {
    if (user.role !== 'admin') return false;
    if (isBootstrappedOwner) return true;
    if (!ticket) return true;
    const deptSlug = toDepartmentIdSlug(ticket.assignedDepartment || ticket.category);
    const matchingDept = departments.find(
      (d) =>
        d.departmentId === deptSlug ||
        d.departmentName.toLowerCase() === ticket.assignedDepartment.toLowerCase(),
    );
    if (!matchingDept || matchingDept.assignedAdminIds.length === 0) {
      return true;
    }
    return Boolean(user.uid && matchingDept.assignedAdminIds.includes(user.uid));
  };

  const canMutateInCurrentMode =
    user.role === 'admin' && canManageTicketDepartment(selectedTicket);

  const handleSaveTriage = async () => {
    if (!selectedTicket) return;
    setSaving(true);
    setSaveToast(null);
    setSaveError(null);

    try {
      await onUpdateTicket(selectedTicket.id, {
        assignedDepartment: editDepartment,
        confirmedPriority: editPriority,
        status: editStatus,
        assignedTechnician: editTechnician.trim() || 'Pending Assignment',
        resolutionNote: editNote.trim() || undefined,
      });
      setEditNote('');
      setSaveToast('Department, confirmed priority, and status updated.');
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Failed to save triage update.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecheckDuplicates = async () => {
    if (!selectedTicket || dataSource !== 'firestore' || !canMutateInCurrentMode) return;
    setCheckingDuplicates(true);
    setDupCheckMessage(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) {
        throw new Error('Authentication token expired. Please sign in again.');
      }
      const result = await detectDuplicateComplaintsWithGemini(idToken, {
        title: selectedTicket.title,
        description: selectedTicket.description,
        location: selectedTicket.location,
        category: selectedTicket.category,
        excludeComplaintId: selectedTicket.complaintId,
      });
      await saveComplaintDuplicateCheckInFirestore(
        selectedTicket.complaintId,
        result.possibleDuplicateIds,
        result.explanation,
      );
      setDupCheckMessage(
        result.possibleDuplicateIds.length > 0
          ? `Found ${result.possibleDuplicateIds.length} possible matching report(s). All original reports remain preserved.`
          : 'No related recent complaints detected in this category or campus area.',
      );
    } catch (err) {
      setDupCheckMessage(
        err instanceof Error ? err.message : 'Unable to re-check duplicates right now.',
      );
    } finally {
      setCheckingDuplicates(false);
    }
  };

  const handleAssignRole = async (target: ManagedUserRecord) => {
    const nextRole = roleSelections[target.uid] || target.role;
    setUpdatingUid(target.uid);
    setUsersError(null);
    setRoleToast(null);
    try {
      const idToken = await getIdToken();
      if (!idToken) {
        throw new Error('Authentication token expired. Please sign in again.');
      }
      await assignUserRoleInFirestore(idToken, target.uid, nextRole, target.department);
      setManagedUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, role: nextRole } : u)),
      );
      setRoleToast(
        `Server updated ${target.name} (${target.email}) to ${nextRole} and logged a notification.`,
      );
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Failed to update role assignment.',
      );
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleToggleDeptAdmin = (uid: string) => {
    setDeptAdminIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleSaveDepartment = async () => {
    setDeptSaving(true);
    setDeptError(null);
    setDeptToast(null);
    try {
      const saved = await saveDepartmentInFirestore(deptNameInput, deptAdminIds, editingDeptId);
      setDeptToast(
        `Saved department "${saved.departmentName}" (${saved.departmentId}) with ${saved.assignedAdminIds.length} assigned admin(s).`,
      );
      setEditingDeptId(undefined);
      setDeptAdminIds([]);
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Failed to save department record.');
    } finally {
      setDeptSaving(false);
    }
  };

  const handleConfirmDeleteDepartment = async () => {
    if (!pendingDeleteDept) return;
    setDeletingDept(true);
    setDeptError(null);
    setDeptToast(null);
    try {
      await deleteDepartmentInFirestore(pendingDeleteDept.id);
      if (editingDeptId === pendingDeleteDept.id) {
        setEditingDeptId(undefined);
        setDeptAdminIds([]);
      }
      setDeptToast(`Removed department rule for "${pendingDeleteDept.name}".`);
      setPendingDeleteDept(null);
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : 'Failed to delete department.');
    } finally {
      setDeletingDept(false);
    }
  };

  const hasFilters =
    queuePreset !== 'all' ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    priorityFilter !== 'all' ||
    searchQuery.trim() !== '';

  const resetAllFilters = () => {
    setQueuePreset('all');
    setStatusFilter('all');
    setCategoryFilter('all');
    setPriorityFilter('all');
    setSearchQuery('');
  };

  return (
    <AppShell
      activeView="admin"
      user={user}
      dataSource={dataSource}
      pageTitle="Administrator Triage Console"
      studentReportCount={studentReportCount}
      adminQueueCount={adminQueueCount}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      headerRight={
        <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-blue-50 text-electric ring-1 ring-inset ring-blue-600/20 font-label text-label-sm whitespace-nowrap shrink-0">
          <MaterialIcon name="auto_awesome" className="text-[14px]" />
          <span>AI Triage Enabled</span>
        </span>
      }
    >
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto flex flex-col gap-6">
        {dataSource === 'firestore' && user.role !== 'admin' && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-950 px-4 py-3 font-body text-body-sm flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <MaterialIcon name="admin_panel_settings" className="text-[18px] text-amber-700 shrink-0" />
              <span>
                Signed in as <strong>{user.role}</strong>. Live Cloud Firestore triage edits require
                Administrator privileges—only your own complaints are visible here.
              </span>
            </span>
          </div>
        )}

        {firestoreError && (
          <div className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-body text-body-sm flex items-center gap-2">
            <MaterialIcon name="error_outline" className="text-[18px] text-red-600 shrink-0" />
            <span>{firestoreError}</span>
          </div>
        )}

        {/* Urgent Review Attention Strip */}
        {urgentFlagCount > 0 && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-red-950">
              <span className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
                <MaterialIcon name="shield_alert" className="text-[16px]" />
              </span>
              <div>
                <p className="font-title text-title-sm text-red-950">
                  {urgentFlagCount}{' '}
                  {urgentFlagCount === 1 ? 'complaint requires' : 'complaints require'} urgent human
                  safety review
                </p>
                <p className="font-body text-[12px] text-red-800">
                  Potential hazard indicators detected. Prioritize verification and technician dispatch.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setQueuePreset((prev) => (prev === 'urgent' ? 'all' : 'urgent'));
                const firstUrgent = tickets.find((t) => Boolean(t.aiUrgentReview));
                if (firstUrgent) setSelectedId(firstUrgent.id);
              }}
              className={`px-3.5 py-1.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                queuePreset === 'urgent'
                  ? 'bg-white text-red-700 border border-red-300'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              {queuePreset === 'urgent' ? 'Show All Complaints' : 'Focus Urgent Tickets'}
            </button>
          </div>
        )}

        {/* Overview Statistics */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
          <KpiCard
            label="Open Queue"
            value={openCount}
            subtitle="Active unresolved tickets"
            icon="inbox"
            iconColorClass="text-electric"
            delay={0}
          />
          <KpiCard
            label="High / Critical"
            value={highPriCount}
            subtitle={
              urgentFlagCount > 0
                ? `${urgentFlagCount} flagged for urgent review`
                : 'SLA target < 4 hrs'
            }
            icon="warning"
            iconColorClass="text-light-error"
            valueColorClass="text-light-error"
            delay={0.05}
          />
          <KpiCard
            label="Total Complaints"
            value={tickets.length}
            subtitle="Live Firestore records"
            icon="assignment"
            iconColorClass="text-indigo-accent"
            delay={0.1}
          />
          <KpiCard
            label="Possible Duplicates"
            value={clusterCount}
            subtitle={`${linkedCount} linked flags · 0 auto-merged`}
            icon="content_copy"
            iconColorClass="text-indigo-accent"
            delay={0.15}
          />
        </section>

        {/* Operations Distribution Summary */}
        {tickets.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <FadeInSection delay={0.08} className="saas-card p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-title-md text-navy">Queue Status Mix</h2>
                <span className="font-mono text-[11px] text-slate-500">Click to filter</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {statusCounts.map((item) => {
                  const active = statusFilter === item.status;
                  const barClass =
                    item.status === 'Resolved'
                      ? 'bg-emerald-500'
                      : item.status === 'Rejected'
                        ? 'bg-red-500'
                        : item.status === 'In Progress'
                          ? 'bg-electric'
                          : 'bg-navy';
                  return (
                    <button
                      key={item.status}
                      type="button"
                      onClick={() =>
                        setStatusFilter((prev) => (prev === item.status ? 'all' : item.status))
                      }
                      className={`text-left rounded-lg p-2.5 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 border-electric/50'
                          : 'bg-slate-50/75 border-slate-200/80 hover:bg-slate-100/75'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-1 mb-1.5">
                        <span className="font-label text-label-sm text-navy truncate">
                          {item.status}
                        </span>
                        <span className="font-mono text-mono-sm text-navy tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <AnimatedProgressBar
                        percent={item.count > 0 ? Math.max(8, item.pct) : 0}
                        barClassName={barClass}
                        heightClassName="h-1.5"
                      />
                    </button>
                  );
                })}
              </div>
            </FadeInSection>

            <FadeInSection delay={0.12} className="saas-card p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-title-md text-navy">Confirmed Priority Mix</h2>
                {urgentFlagCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPriorityFilter((prev) => (prev === 'urgent' ? 'all' : 'urgent'))
                    }
                    className={`px-2.5 py-0.5 rounded-md font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap ${
                      priorityFilter === 'urgent'
                        ? 'bg-red-600 text-white'
                        : 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-600/20 hover:bg-red-100'
                    }`}
                  >
                    {urgentFlagCount} Urgent Review
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {priorityCounts.map((item) => {
                  const active = priorityFilter === item.priority;
                  const barClass =
                    item.priority === 'Critical' || item.priority === 'High'
                      ? 'bg-red-500'
                      : item.priority === 'Medium'
                        ? 'bg-amber-500'
                        : 'bg-electric';
                  return (
                    <button
                      key={item.priority}
                      type="button"
                      onClick={() =>
                        setPriorityFilter((prev) =>
                          prev === item.priority ? 'all' : item.priority,
                        )
                      }
                      className={`text-left rounded-lg p-2.5 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 border-electric/50'
                          : 'bg-slate-50/75 border-slate-200/80 hover:bg-slate-100/75'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-1 mb-1.5">
                        <span className="font-label text-label-sm text-navy">
                          {item.priority}
                        </span>
                        <span className="font-mono text-mono-sm text-navy tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <AnimatedProgressBar
                        percent={item.count > 0 ? Math.max(8, item.pct) : 0}
                        barClassName={barClass}
                        heightClassName="h-1.5"
                      />
                    </button>
                  );
                })}
              </div>
            </FadeInSection>
          </div>
        )}

        {/* Table + Sticky Inspector Panel */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-8 saas-card flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200/80">
                  {(
                    [
                      { key: 'all', label: 'All', count: tickets.length },
                      { key: 'open', label: 'Open', count: openCount },
                      { key: 'urgent', label: 'Urgent', count: urgentFlagCount },
                      { key: 'duplicates', label: 'Duplicates', count: clusterCount },
                      { key: 'resolved', label: 'Resolved', count: resolvedCount },
                    ] as const
                  ).map((tab) => {
                    const active = queuePreset === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setQueuePreset(tab.key)}
                        className={`px-2.5 py-1.5 rounded-md font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                          active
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

                <div className="flex items-center gap-2">
                  <span className="font-mono text-mono-sm text-slate-500 tabular-nums">
                    {filteredTickets.length} shown
                  </span>
                  {hasFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="px-2.5 py-1 rounded-md border border-slate-200 font-label text-label-sm text-navy hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex items-center flex-1 min-w-[190px]">
                  <MaterialIcon
                    name="search"
                    className="text-[16px] text-slate-400 absolute left-3 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ID, title, or building..."
                    aria-label="Search admin queue"
                    className="w-full rounded-lg border border-slate-200 bg-white pl-8.5 pr-3 py-1.5 font-body text-body-sm text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by status"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-label text-label-md text-navy focus:border-electric focus:outline-none"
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
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-label text-label-md text-navy focus:border-electric focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  {COMPLAINT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="AV & IT Support">AV &amp; IT Support</option>
                  <option value="Facilities & HVAC">Facilities &amp; HVAC</option>
                  <option value="Campus Safety">Campus Safety</option>
                  <option value="Custodial Services">Custodial Services</option>
                  <option value="Dining & Housing">Dining &amp; Housing</option>
                </select>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  aria-label="Filter by priority"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-label text-label-md text-navy focus:border-electric focus:outline-none"
                >
                  <option value="all">All Priorities &amp; Flags</option>
                  <option value="urgent">Urgent Human Review Flagged</option>
                  <option value="duplicates">Possible Duplicates Flagged</option>
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            </div>

            {loading ? (
              <TableSkeletonRows rows={6} />
            ) : tickets.length === 0 ? (
              <div className="p-10 text-center flex flex-col items-center gap-3">
                <span className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-electric flex items-center justify-center">
                  <MaterialIcon name="inbox" className="text-[22px]" />
                </span>
                <p className="font-title text-title-sm text-navy">
                  No complaints stored in Cloud Firestore yet
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant max-w-sm">
                  Submit an issue from the Student Portal to populate the administrator triage
                  queue.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('student')}
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 cursor-pointer"
                >
                  Go to Student Portal
                </button>
              </div>
            ) : filteredTickets.length === 0 ? (
              <div className="p-8 text-center flex flex-col items-center gap-3">
                <MaterialIcon name="filter_list_off" className="text-[30px] text-slate-400" />
                <p className="font-title text-title-sm text-navy">
                  No complaints match the selected filters
                </p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-4 py-2 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-slate-50 cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50/90 border-b border-slate-200">
                      <tr>
                        <th
                          scope="col"
                          className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500"
                        >
                          Ticket
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500"
                        >
                          Issue &amp; Location
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500"
                        >
                          Department
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500"
                        >
                          Priority
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500"
                        >
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTickets.map((ticket) => {
                        const isSelected = selectedTicket?.id === ticket.id;
                        return (
                          <tr
                            key={ticket.id}
                            onClick={() => setSelectedId(ticket.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-blue-50/80'
                                : ticket.aiUrgentReview
                                  ? 'bg-red-50/55 hover:bg-red-50/85'
                                  : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="px-4 py-3.5 font-mono text-mono-sm font-medium text-navy tabular-nums whitespace-nowrap">
                              {ticket.complaintId}
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-title text-title-sm text-navy">{ticket.title}</p>
                                {ticket.aiUrgentReview && <UrgentReviewBadge compact />}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                <span className="font-body text-body-sm text-slate-500">
                                  {ticket.building}
                                </span>
                                {isTicketPossibleDuplicate(ticket) && (
                                  <PossibleDuplicateBadge
                                    count={
                                      ticket.aiDuplicateIds?.length || ticket.duplicatesCount
                                    }
                                  />
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 font-body text-body-sm text-navy whitespace-nowrap">
                              {ticket.assignedDepartment}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="flex flex-col items-start gap-1">
                                <PriorityBadge priority={ticket.confirmedPriority} />
                                {ticket.suggestedPriority !== ticket.confirmedPriority && (
                                  <span className="font-mono text-[11px] text-amber-700">
                                    AI: {ticket.suggestedPriority} · Overridden
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <StatusBadge status={ticket.status} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-slate-100">
                  {filteredTickets.map((ticket) => {
                    const isSelected = selectedTicket?.id === ticket.id;
                    return (
                      <button
                        key={ticket.id}
                        type="button"
                        onClick={() => setSelectedId(ticket.id)}
                        className={`w-full text-left p-4 flex flex-col gap-2 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/80'
                            : ticket.aiUrgentReview
                              ? 'bg-red-50/55'
                              : 'hover:bg-slate-50'
                        }`}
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
                        <div className="flex flex-wrap items-center gap-2 text-body-sm text-slate-500">
                          <span>{ticket.assignedDepartment}</span>
                          <span>·</span>
                          <span>{ticket.building}</span>
                          {ticket.aiUrgentReview && <UrgentReviewBadge compact />}
                          {isTicketPossibleDuplicate(ticket) && (
                            <PossibleDuplicateBadge
                              count={ticket.aiDuplicateIds?.length || ticket.duplicatesCount}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* Sticky Triage Inspector Panel */}
          <AnimatePresence mode="wait">
            {selectedTicket ? (
              <motion.aside
                key={selectedTicket.id}
                initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="xl:col-span-4 xl:sticky xl:top-20 saas-card p-5 sm:p-6 flex flex-col gap-4"
              >
                <header className="flex items-start justify-between gap-2 border-b border-slate-200 pb-4">
                  <div className="min-w-0">
                    <span className="font-mono text-mono-sm font-medium text-electric tabular-nums">
                      {selectedTicket.complaintId}
                    </span>
                    <h3 className="font-headline text-headline-sm text-navy mt-1">
                      {selectedTicket.title}
                    </h3>
                    <p className="font-body text-body-sm text-slate-500 mt-1">
                      Reported by {selectedTicket.reporterName} · {selectedTicket.building}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('details', selectedTicket.id)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 font-label text-label-sm text-navy hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Full View
                  </button>
                </header>

                {/* AI Complaint Understanding */}
                <div className="rounded-xl bg-slate-50/90 border border-blue-200/80 p-3.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-title text-title-sm text-navy">
                      <MaterialIcon name="auto_awesome" className="text-[15px] text-electric" />
                      <span>Gemini AI Triage Summary</span>
                    </span>
                    {selectedTicket.aiConfidence > 0 && (
                      <span className="font-mono text-mono-sm text-electric tabular-nums">
                        {selectedTicket.aiConfidence}% conf.
                      </span>
                    )}
                  </div>

                  {selectedTicket.aiUrgentReview && (
                    <div className="rounded-lg bg-red-50 border border-red-200 text-red-900 px-2.5 py-2 flex flex-col gap-1">
                      <div className="flex items-center gap-1.5">
                        <UrgentReviewBadge />
                      </div>
                      <p className="font-body text-[12px]">
                        {selectedTicket.aiHazardNote ||
                          'Potential immediate hazard indicators flagged for urgent human inspection.'}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <PriorityBadge
                      priority={selectedTicket.suggestedPriority}
                      prefix="AI Suggested: "
                    />
                    <PriorityBadge
                      priority={selectedTicket.confirmedPriority}
                      prefix="Confirmed: "
                    />
                  </div>

                  {selectedTicket.aiSummary && (
                    <p className="font-body text-body-sm text-navy">
                      <strong>Summary:</strong> {selectedTicket.aiSummary}
                    </p>
                  )}

                  {selectedTicket.aiLocationHint && (
                    <p className="font-body text-body-sm text-navy">
                      <strong>Location Hint:</strong> {selectedTicket.aiLocationHint}
                    </p>
                  )}

                  <p className="font-body text-body-sm text-slate-700">
                    <strong className="text-navy">Rationale:</strong> {selectedTicket.aiExplanation}
                  </p>

                  <p className="font-body text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                    Advisory AI suggestion only — AI never closes or rejects reports automatically.
                  </p>
                </div>

                {/* Duplicate Detection Panel */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <MaterialIcon name="content_copy" className="text-[15px] text-indigo-accent" />
                      <span className="font-title text-title-sm text-navy">
                        Duplicate Assessment
                      </span>
                    </div>
                    {isTicketPossibleDuplicate(selectedTicket) ? (
                      <PossibleDuplicateBadge
                        count={
                          selectedTicket.aiDuplicateIds?.length || selectedTicket.duplicatesCount
                        }
                      />
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-label text-[11px] text-slate-500">
                        None Flagged
                      </span>
                    )}
                  </div>

                  {selectedTicket.aiDuplicateExplanation ? (
                    <p className="font-body text-body-sm text-slate-700">
                      {selectedTicket.aiDuplicateExplanation}
                    </p>
                  ) : (
                    <p className="font-body text-[12px] text-slate-500">
                      {isTicketPossibleDuplicate(selectedTicket)
                        ? 'Related reports were detected in the same campus area and category.'
                        : 'No related recent complaints matched during initial screening.'}
                    </p>
                  )}

                  {selectedTicket.aiDuplicateIds && selectedTicket.aiDuplicateIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="font-label text-[11px] text-slate-500">Related IDs:</span>
                      {selectedTicket.aiDuplicateIds.map((dupId) => {
                        const inQueue = tickets.some((t) => t.id === dupId);
                        return (
                          <button
                            key={dupId}
                            type="button"
                            onClick={() =>
                              inQueue ? setSelectedId(dupId) : onNavigate('details', dupId)
                            }
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] text-electric hover:bg-blue-50 cursor-pointer"
                          >
                            {dupId}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {dataSource === 'firestore' && user.role === 'admin' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80">
                      <button
                        type="button"
                        disabled={checkingDuplicates || !canMutateInCurrentMode}
                        onClick={() => void handleRecheckDuplicates()}
                        className="px-2.5 py-1 rounded-md border border-slate-200 bg-white font-label text-[11px] text-navy hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                      >
                        {checkingDuplicates ? 'Checking Recent...' : 'Re-check Duplicates'}
                      </button>
                      <span className="font-body text-[11px] text-slate-500">
                        Originals preserved
                      </span>
                    </div>
                  )}

                  {dupCheckMessage && (
                    <p className="font-body text-[11px] text-navy bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                      {dupCheckMessage}
                    </p>
                  )}
                </div>

                {/* Department Assignment */}
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-md text-navy">Assigned Department</span>
                  <select
                    value={editDepartment}
                    disabled={!canMutateInCurrentMode}
                    onChange={(e) => setEditDepartment(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none disabled:opacity-60"
                  >
                    {COMPLAINT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="AV & IT Support">AV &amp; IT Support</option>
                    <option value="Facilities & HVAC">Facilities &amp; HVAC</option>
                    <option value="Campus Safety">Campus Safety</option>
                    <option value="Custodial Services">Custodial Services</option>
                    <option value="Dining & Housing">Dining &amp; Housing</option>
                  </select>
                </label>

                {/* Confirmed Priority Override */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-navy">
                      Confirmed Priority (Override AI)
                    </span>
                    {editPriority !== selectedTicket.suggestedPriority && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20 font-label text-[11px]">
                        Overriding {selectedTicket.suggestedPriority}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['Low', 'Medium', 'High', 'Critical'] as TicketPriority[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        disabled={!canMutateInCurrentMode}
                        onClick={() => setEditPriority(lvl)}
                        className={`py-2 px-2 rounded-lg border font-label text-[11px] transition-colors cursor-pointer disabled:opacity-60 ${
                          editPriority === lvl
                            ? lvl === 'Critical'
                              ? 'bg-red-600 text-white border-red-600 shadow-2xs'
                              : 'bg-navy text-white border-navy shadow-2xs'
                            : 'bg-white text-navy border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Status Update */}
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-md text-navy">Update Status</span>
                  <select
                    value={editStatus}
                    disabled={!canMutateInCurrentMode}
                    onChange={(e) => setEditStatus(e.target.value as TicketStatus)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none disabled:opacity-60"
                  >
                    {COMPLAINT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Assigned Technician */}
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-md text-navy">Assigned Technician</span>
                  <input
                    type="text"
                    maxLength={100}
                    disabled={!canMutateInCurrentMode}
                    value={editTechnician}
                    onChange={(e) => setEditTechnician(e.target.value)}
                    placeholder="Pending Assignment"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none disabled:opacity-60"
                  />
                </label>

                {/* Optional Note */}
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-label-md text-navy">
                    Dispatch / Resolution Note (Optional)
                  </span>
                  <textarea
                    rows={2}
                    disabled={!canMutateInCurrentMode}
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="Add technician dispatch note or resolution update..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-body-sm text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none disabled:opacity-60"
                  />
                </label>

                <AnimatePresence>
                  {saveToast && (
                    <motion.div
                      initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                      className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 py-2 font-label text-label-sm flex items-center gap-2"
                    >
                      <MaterialIcon
                        name="check_circle"
                        className="text-[16px] text-emerald-600 shrink-0"
                      />
                      <span>{saveToast}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                {saveError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 text-red-900 px-3 py-2 font-label text-label-sm">
                    {saveError}
                  </div>
                )}

                {dataSource === 'firestore' &&
                  user.role === 'admin' &&
                  !canManageTicketDepartment(selectedTicket) && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-950 px-3 py-2 font-body text-[12px]">
                      Permission scoped: &ldquo;{selectedTicket.assignedDepartment}&rdquo; is
                      assigned to specific department admins in{' '}
                      <span className="font-mono">/departments</span>.
                    </div>
                  )}

                <motion.button
                  type="button"
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.99 }}
                  disabled={saving || !canMutateInCurrentMode}
                  onClick={handleSaveTriage}
                  className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-lg hover:brightness-110 transition-all shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  <span>
                    {saving
                      ? 'Saving...'
                      : canMutateInCurrentMode
                        ? 'Save Triage Update'
                        : user.role !== 'admin'
                          ? 'Admin Role Required'
                          : 'Restricted to Assigned Dept Admins'}
                  </span>
                </motion.button>
              </motion.aside>
            ) : (
              <aside className="xl:col-span-4 saas-card p-6 flex flex-col items-center text-center gap-2 text-slate-500">
                <MaterialIcon name="touch_app" className="text-[28px] text-slate-400" />
                <p className="font-title text-title-sm text-navy">No Ticket Selected</p>
                <p className="font-body text-body-sm">
                  Select a complaint from the queue to inspect AI triage and update assignment.
                </p>
              </aside>
            )}
          </AnimatePresence>
        </div>

        {/* Staff & Role Management */}
        <section className="saas-card overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <MaterialIcon name="manage_accounts" className="text-[19px] text-electric" />
                <h2 className="font-headline text-headline-sm text-navy">
                  Staff &amp; Role Management
                </h2>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Public signups always default to Student. Only verified Administrators can assign or
                revoke Administrator and Management roles in{' '}
                <span className="font-mono text-mono-sm">/staffRoles</span>.
              </p>
            </div>
            {dataSource === 'firestore' && user.role === 'admin' && (
              <button
                type="button"
                onClick={() => void loadManagedUsers()}
                disabled={usersLoading}
                className="px-3 py-1.5 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <MaterialIcon name="refresh" className="text-[15px]" />
                <span>{usersLoading ? 'Refreshing...' : 'Refresh Directory'}</span>
              </button>
            )}
          </div>

          {user.role !== 'admin' ? (
            <div className="p-6 bg-amber-50/70 flex items-start gap-3">
              <MaterialIcon name="gpp_bad" className="text-[20px] text-amber-700 mt-0.5 shrink-0" />
              <p className="font-body text-body-sm text-navy">
                Administrator privileges are required to view or modify campus staff roles.
              </p>
            </div>
          ) : (
            <div className="flex flex-col">
              {roleToast && (
                <div className="mx-4 mt-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-2.5 font-label text-label-md flex items-center gap-2">
                  <MaterialIcon
                    name="check_circle"
                    className="text-[18px] text-emerald-600 shrink-0"
                  />
                  <span>{roleToast}</span>
                </div>
              )}
              {usersError && (
                <div className="mx-4 mt-4 rounded-lg bg-red-50 border border-red-200 text-red-900 px-4 py-2.5 font-label text-label-md flex items-center gap-2">
                  <MaterialIcon name="error_outline" className="text-[18px] text-red-600 shrink-0" />
                  <span>{usersError}</span>
                </div>
              )}

              {usersLoading ? (
                <TableSkeletonRows rows={4} />
              ) : managedUsers.length === 0 ? (
                <div className="p-8 text-center flex flex-col items-center gap-2">
                  <MaterialIcon name="group" className="text-[28px] text-slate-400" />
                  <p className="font-title text-title-sm text-navy">
                    No registered user profiles found yet
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
                    Once students or staff sign in with Google or verified email/password, their
                    profiles appear here for role assignment.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50/90 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          User
                        </th>
                        <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          Department
                        </th>
                        <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          Current Role
                        </th>
                        <th className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          Assign Role
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {managedUsers.map((member) => {
                        const isBootstrapOwner =
                          member.email.toLowerCase() === 'banerjeeanish015@gmail.com';
                        const selectedRole = roleSelections[member.uid] || member.role;
                        const isDirty = selectedRole !== member.role;
                        return (
                          <tr key={member.uid} className="hover:bg-slate-50/75">
                            <td className="px-4 py-3">
                              <p className="font-title text-title-sm text-navy">{member.name}</p>
                              <p className="font-body text-body-sm text-slate-500">
                                {member.email}
                              </p>
                              <p className="font-mono text-[11px] text-slate-400">{member.uid}</p>
                            </td>
                            <td className="px-4 py-3 font-body text-body-sm text-navy whitespace-nowrap">
                              {member.department}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md font-label text-label-sm capitalize ${
                                  member.role === 'admin'
                                    ? 'bg-navy text-white'
                                    : member.role === 'management'
                                      ? 'bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-600/20'
                                      : 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300/70'
                                }`}
                              >
                                {member.role}
                              </span>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {isBootstrapOwner ? (
                                <span className="font-label text-label-sm text-slate-500">
                                  Project Owner (Permanent Admin)
                                </span>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <select
                                    aria-label={`Select role for ${member.email}`}
                                    value={selectedRole}
                                    onChange={(e) =>
                                      setRoleSelections((prev) => ({
                                        ...prev,
                                        [member.uid]: e.target.value as UserRole,
                                      }))
                                    }
                                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-label text-label-md text-navy focus:border-electric focus:outline-none"
                                  >
                                    <option value="student">student</option>
                                    <option value="management">management</option>
                                    <option value="admin">admin</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={!isDirty || updatingUid === member.uid}
                                    onClick={() => void handleAssignRole(member)}
                                    className="px-3 py-1.5 rounded-lg bg-electric text-white font-label text-label-md hover:bg-light-primary transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    {updatingUid === member.uid ? 'Updating...' : 'Update Role'}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Department Permissions & Routing */}
        <section className="saas-card overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <MaterialIcon name="account_tree" className="text-[19px] text-electric" />
                <h2 className="font-headline text-headline-sm text-navy">
                  Department Permissions &amp; Routing
                </h2>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Configure <span className="font-mono text-mono-sm">/departments</span> records to
                scope complaint triage permissions by campus department.
              </p>
            </div>
          </div>

          {user.role !== 'admin' ? (
            <div className="p-6 bg-amber-50/70 flex items-start gap-3">
              <MaterialIcon name="gpp_bad" className="text-[20px] text-amber-700 mt-0.5 shrink-0" />
              <p className="font-body text-body-sm text-navy">
                Administrator privileges are required to modify department routing permissions.
              </p>
            </div>
          ) : (
            <div className="p-4 sm:p-5 flex flex-col gap-5">
              {deptToast && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-2.5 font-label text-label-md flex items-center gap-2">
                  <MaterialIcon
                    name="check_circle"
                    className="text-[18px] text-emerald-600 shrink-0"
                  />
                  <span>{deptToast}</span>
                </div>
              )}
              {deptError && (
                <div className="rounded-lg bg-red-50 border border-red-200 text-red-900 px-4 py-2.5 font-label text-label-md flex items-center gap-2">
                  <MaterialIcon name="error_outline" className="text-[18px] text-red-600 shrink-0" />
                  <span>{deptError}</span>
                </div>
              )}

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col gap-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md text-navy">Department Name</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={deptNameInput}
                      disabled={Boolean(editingDeptId)}
                      onChange={(e) => setDeptNameInput(e.target.value)}
                      list="campus-department-suggestions"
                      placeholder="e.g., Electrical"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-body-md text-navy focus:border-electric focus:outline-none disabled:opacity-60"
                    />
                    <datalist id="campus-department-suggestions">
                      {COMPLAINT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                      <option value="AV & IT Support" />
                      <option value="Facilities & HVAC" />
                      <option value="Campus Safety" />
                      <option value="Custodial Services" />
                      <option value="Dining & Housing" />
                    </datalist>
                    <span className="font-mono text-[11px] text-slate-500">
                      Document ID:{' '}
                      {editingDeptId || toDepartmentIdSlug(deptNameInput) || '(enter name)'}
                    </span>
                  </label>

                  <div className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-navy">
                      Assigned Admin UIDs (leave empty to allow all admins)
                    </span>
                    <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5 flex flex-col gap-1.5">
                      {managedUsers.filter((u) => u.role === 'admin').length === 0 ? (
                        <span className="font-body text-body-sm text-slate-500">
                          No admin accounts loaded yet.
                        </span>
                      ) : (
                        managedUsers
                          .filter((u) => u.role === 'admin')
                          .map((adm) => (
                            <label
                              key={adm.uid}
                              className="flex items-center gap-2 text-body-sm text-navy cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={deptAdminIds.includes(adm.uid)}
                                onChange={() => handleToggleDeptAdmin(adm.uid)}
                                className="rounded border-slate-300"
                              />
                              <span className="truncate">
                                {adm.name} ({adm.email})
                              </span>
                            </label>
                          ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {editingDeptId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDeptId(undefined);
                        setDeptAdminIds([]);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-white cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deptSaving || deptNameInput.trim().length < 2}
                    onClick={() => void handleSaveDepartment()}
                    className="px-4 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {deptSaving
                      ? 'Saving...'
                      : editingDeptId
                        ? 'Update Department Permissions'
                        : 'Save Department Record'}
                  </button>
                </div>
              </div>

              {deptLoading ? (
                <TableSkeletonRows rows={3} />
              ) : departments.length === 0 ? (
                <p className="font-body text-body-sm text-slate-500">
                  No custom <span className="font-mono">/departments</span> permission rules saved
                  yet—all verified administrators currently have campus-wide triage access.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50/90 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          Department ID
                        </th>
                        <th className="px-4 py-2.5 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          Department Name
                        </th>
                        <th className="px-4 py-2.5 font-label text-label-sm uppercase tracking-wider text-slate-500">
                          Assigned Admins
                        </th>
                        <th className="px-4 py-2.5 font-label text-label-sm uppercase tracking-wider text-slate-500 text-right">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {departments.map((dept) => (
                        <tr key={dept.departmentId} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono text-mono-sm text-navy">
                            {dept.departmentId}
                          </td>
                          <td className="px-4 py-2.5 font-title text-title-sm text-navy">
                            {dept.departmentName}
                          </td>
                          <td className="px-4 py-2.5 font-body text-body-sm text-navy">
                            {dept.assignedAdminIds.length === 0 ? (
                              <span className="text-slate-500">All verified admins</span>
                            ) : (
                              dept.assignedAdminIds
                                .map((aid) => {
                                  const match = managedUsers.find((u) => u.uid === aid);
                                  return match ? match.name : aid;
                                })
                                .join(', ')
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDeptId(dept.departmentId);
                                  setDeptNameInput(dept.departmentName);
                                  setDeptAdminIds(dept.assignedAdminIds);
                                }}
                                className="px-2.5 py-1 rounded-md border border-slate-200 font-label text-label-sm text-navy hover:bg-slate-100 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDeleteDept({
                                    id: dept.departmentId,
                                    name: dept.departmentName,
                                  })
                                }
                                className="px-2.5 py-1 rounded-md border border-slate-200 font-label text-label-sm text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      <ModalDialog
        open={Boolean(pendingDeleteDept)}
        onClose={() => {
          if (!deletingDept) setPendingDeleteDept(null);
        }}
        title="Remove Department Routing Rule?"
        subtitle={
          pendingDeleteDept
            ? `${pendingDeleteDept.name} (${pendingDeleteDept.id})`
            : undefined
        }
      >
        <div className="flex flex-col gap-5">
          <p className="font-body text-body-md text-slate-700">
            Removing this rule restores campus-wide administrator triage access for{' '}
            <strong className="text-navy">{pendingDeleteDept?.name}</strong>. Existing complaints
            and historical logs are unaffected.
          </p>
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={deletingDept}
              onClick={() => setPendingDeleteDept(null)}
              className="px-4 py-2 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingDept}
              onClick={() => void handleConfirmDeleteDepartment()}
              className="px-4 py-2 rounded-lg bg-red-600 text-white font-label text-label-md hover:bg-red-700 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {deletingDept ? 'Removing...' : 'Remove Rule'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </AppShell>
  );
}
