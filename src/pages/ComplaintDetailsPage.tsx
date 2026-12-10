import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  type AppView,
  type ComplaintTicket,
  type DataSourceMode,
  type DepartmentRecord,
  type StatusHistoryEntry,
  type TicketStatus,
  type UserProfile,
} from '../types';
import { AppShell } from '../components/AppShell';
import { MaterialIcon } from '../components/MaterialIcon';
import {
  AnimatedProgressBar,
  FadeInSection,
  ModalDialog,
} from '../components/MotionPrimitives';
import {
  PossibleDuplicateBadge,
  PriorityBadge,
  StatusBadge,
  UrgentReviewBadge,
} from '../components/StatusBadge';
import {
  subscribeToComplaintHistory,
  subscribeToDepartments,
  toDepartmentIdSlug,
} from '../services/firestoreService';

interface ComplaintDetailsPageProps {
  user: UserProfile;
  dataSource: DataSourceMode;
  ticket: ComplaintTicket | null;
  returnView: AppView;
  studentReportCount: number;
  adminQueueCount: number;
  onNavigate: (view: AppView, ticketId?: string) => void;
  onSignOut: () => void;
  onAddNote: (ticketId: string, content: string) => Promise<void>;
}

const PROGRESS_STAGES: readonly TicketStatus[] = [
  'Submitted',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
];

export function ComplaintDetailsPage({
  user,
  dataSource,
  ticket,
  returnView,
  studentReportCount,
  adminQueueCount,
  onNavigate,
  onSignOut,
  onAddNote,
}: ComplaintDetailsPageProps) {
  const shouldReduceMotion = useReducedMotion();
  const [imgFailed, setImgFailed] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteSuccess, setNoteSuccess] = useState(false);

  const [subHistory, setSubHistory] = useState<StatusHistoryEntry[]>([]);
  const [loadingSub, setLoadingSub] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);

  const backTarget: AppView =
    returnView === 'admin' || returnView === 'management' || returnView === 'history'
      ? returnView
      : 'history';

  const backLabel =
    backTarget === 'history'
      ? 'Back to Complaint History'
      : backTarget === 'admin'
        ? 'Back to Admin Console'
        : 'Back to Management';

  useEffect(() => {
    setImgFailed(false);
    setPhotoModalOpen(false);
    setNoteError(null);
    setNoteSuccess(false);

    if (!ticket || dataSource !== 'firestore') {
      setSubHistory([]);
      setSubError(null);
      setLoadingSub(false);
      return;
    }

    setLoadingSub(true);
    setSubError(null);

    const unsubscribe = subscribeToComplaintHistory(
      ticket.id,
      (entries) => {
        setSubHistory(entries);
        setLoadingSub(false);
        setSubError(null);
      },
      (err) => {
        setLoadingSub(false);
        setSubError(err.message);
      },
    );

    return () => unsubscribe();
  }, [ticket?.id, dataSource]);

  useEffect(() => {
    if (dataSource !== 'firestore' || user.role !== 'admin') {
      setDepartments([]);
      return;
    }
    const unsubscribe = subscribeToDepartments(
      (items) => setDepartments(items),
      () => {},
    );
    return () => unsubscribe();
  }, [dataSource, user.role]);

  const isBootstrappedOwner = user.email.toLowerCase() === 'banerjeeanish015@gmail.com';

  const canManageTicketDepartment = (targetTicket: ComplaintTicket | null): boolean => {
    if (!targetTicket) return false;
    if (user.role !== 'admin') return false;
    if (isBootstrappedOwner) return true;
    const deptSlug = toDepartmentIdSlug(targetTicket.assignedDepartment || targetTicket.category);
    const matchingDept = departments.find(
      (d) =>
        d.departmentId === deptSlug ||
        d.departmentName.toLowerCase() === targetTicket.assignedDepartment.toLowerCase(),
    );
    if (!matchingDept || matchingDept.assignedAdminIds.length === 0) {
      return true;
    }
    return Boolean(user.uid && matchingDept.assignedAdminIds.includes(user.uid));
  };

  const canEditOfficialNotes = canManageTicketDepartment(ticket);

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticket || !newNote.trim() || !canEditOfficialNotes) return;
    setSavingNote(true);
    setNoteError(null);
    setNoteSuccess(false);
    try {
      await onAddNote(ticket.id, newNote.trim());
      setNewNote('');
      setNoteSuccess(true);
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Could not add resolution note.');
    } finally {
      setSavingNote(false);
    }
  };

  if (!ticket) {
    return (
      <AppShell
        activeView="details"
        user={user}
        dataSource={dataSource}
        pageTitle="Ticket Details"
        studentReportCount={studentReportCount}
        adminQueueCount={adminQueueCount}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      >
        <main className="flex-1 p-6 max-w-4xl w-full mx-auto flex items-center justify-center">
          <FadeInSection className="saas-card p-8 text-center flex flex-col items-center gap-3 max-w-md">
            <span className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-electric flex items-center justify-center">
              <MaterialIcon name="receipt_long" className="text-[22px]" />
            </span>
            <h1 className="font-headline text-headline-sm text-navy">No Complaint Selected</h1>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Select a complaint from your history or submit a new report to view full diagnostics
              and live timeline tracking.
            </p>
            <button
              type="button"
              onClick={() => onNavigate(backTarget)}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all cursor-pointer"
            >
              {backLabel}
            </button>
          </FadeInSection>
        </main>
      </AppShell>
    );
  }

  const displayedHistory =
    subHistory.length > 0
      ? subHistory
      : [{ title: `Complaint Submitted (${ticket.status})`, timestamp: ticket.createdAt }];

  const isAdminActor = user.role === 'admin';
  const currentStageIdx = PROGRESS_STAGES.indexOf(ticket.status);
  const progressPct =
    currentStageIdx >= 0 ? Math.round(((currentStageIdx + 1) / PROGRESS_STAGES.length) * 100) : 20;
  const activePhotoSrc = ticket.imageUrl || ticket.photoUrl;

  return (
    <AppShell
      activeView="details"
      user={user}
      dataSource={dataSource}
      pageTitle={`Ticket ${ticket.complaintId}`}
      studentReportCount={studentReportCount}
      adminQueueCount={adminQueueCount}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      headerLeftOverride={
        <button
          type="button"
          onClick={() => onNavigate(backTarget)}
          className="inline-flex items-center gap-1.5 text-blue-200 lg:text-electric font-label text-label-md hover:underline cursor-pointer whitespace-nowrap"
        >
          <MaterialIcon name="arrow_back" className="text-[16px]" />
          <span>{backLabel}</span>
        </button>
      }
      headerRight={
        <span className="font-mono text-mono-sm px-2.5 py-1 rounded-md bg-white/10 lg:bg-slate-100 text-white lg:text-navy tabular-nums whitespace-nowrap">
          {ticket.complaintId}
        </span>
      }
    >
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto flex flex-col gap-6">
        <FadeInSection className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-mono-sm font-medium text-electric tabular-nums">
                {ticket.complaintId}
              </span>
              <StatusBadge status={ticket.status} />
              <PriorityBadge priority={ticket.confirmedPriority} />
              {ticket.aiUrgentReview && <UrgentReviewBadge />}
            </div>
            <h1 className="font-headline text-headline-md md:text-headline-lg text-navy">
              {ticket.title}
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant">
              {ticket.location} · Category: {ticket.category} · Submitted {ticket.createdAt}
            </p>
          </div>
        </FadeInSection>

        {/* Horizontal Resolution Progress Stepper */}
        <FadeInSection delay={0.05} className="saas-card p-5 sm:p-6">
          {ticket.status === 'Rejected' ? (
            <div className="flex items-start gap-3 text-red-900 bg-red-50 border border-red-200 rounded-xl px-4 py-3.5">
              <MaterialIcon name="cancel" className="text-[20px] text-red-600 mt-0.5 shrink-0" />
              <div>
                <p className="font-title text-title-sm">Complaint Status: Rejected</p>
                <p className="font-body text-body-sm text-red-800 mt-0.5">
                  This complaint was closed by campus administrators. Check the resolution notes and
                  status history below for details.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-title text-title-sm text-navy">
                  Live Resolution Progress
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                  Stage {Math.max(1, currentStageIdx + 1)} of {PROGRESS_STAGES.length} ·{' '}
                  <strong className="text-navy">{ticket.status}</strong> ({progressPct}%)
                </span>
              </div>
              <AnimatedProgressBar
                percent={progressPct}
                barClassName={
                  ticket.status === 'Resolved'
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-r from-light-primary to-electric'
                }
                heightClassName="h-1.5"
              />
              <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {PROGRESS_STAGES.map((stage, idx) => {
                  const isReached = currentStageIdx >= idx;
                  const isCurrent = currentStageIdx === idx;
                  return (
                    <li
                      key={stage}
                      className={`rounded-xl border px-3 py-2.5 flex items-center gap-2.5 transition-colors ${
                        isCurrent
                          ? 'bg-blue-50/90 border-electric/45 text-navy shadow-2xs'
                          : isReached
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono font-semibold shrink-0 ${
                          isCurrent
                            ? 'bg-electric text-white'
                            : isReached
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isReached && !isCurrent ? '✓' : idx + 1}
                      </span>
                      <span className="font-label text-label-sm truncate">{stage}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </FadeInSection>

        {subError && (
          <div className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-body text-body-sm">
            {subError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            <FadeInSection delay={0.08} className="saas-card p-5 sm:p-6 flex flex-col gap-4">
              <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                Complaint Description &amp; Evidence
              </h2>
              <p className="font-body text-body-md text-slate-700 text-pretty leading-relaxed">
                {ticket.description}
              </p>

              {activePhotoSrc && (
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                  {imgFailed ? (
                    <div className="w-full h-56 flex flex-col items-center justify-center gap-2 text-slate-400">
                      <MaterialIcon name="photo_camera" className="text-[30px]" />
                      <span className="font-label text-label-md">
                        {ticket.photoName || 'Evidence photo'}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPhotoModalOpen(true)}
                      className="w-full block relative group cursor-zoom-in focus:outline-none"
                    >
                      <img
                        src={activePhotoSrc}
                        alt={ticket.title}
                        referrerPolicy="no-referrer"
                        onError={() => setImgFailed(true)}
                        className="w-full h-64 sm:h-72 object-cover"
                      />
                      <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-md bg-navy-deep/85 text-white font-label text-[11px] opacity-90 group-hover:opacity-100 transition-opacity">
                        Click to enlarge
                      </span>
                    </button>
                  )}
                  <div className="px-4 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-body text-body-sm text-slate-600 truncate">
                      {ticket.photoName || 'evidence_photo.jpg'}
                    </span>
                    <span className="font-mono text-mono-sm text-slate-500 tabular-nums shrink-0">
                      {ticket.photoMeta || ticket.createdAt}
                    </span>
                  </div>
                </div>
              )}
            </FadeInSection>

            {/* Resolution Notes */}
            <FadeInSection delay={0.12} className="saas-card p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                  Resolution Notes
                </h2>
                {!canEditOfficialNotes && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-label text-label-sm text-slate-600">
                    <MaterialIcon name="lock" className="text-[12px]" />
                    <span>{isAdminActor ? 'Scoped to Dept Admins' : 'Admin Read-Only'}</span>
                  </span>
                )}
              </div>

              {ticket.resolutionNotes.length === 0 ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 font-body text-body-sm text-slate-600">
                  No technician or administrator resolution notes logged yet. Official updates appear
                  here automatically as staff review and resolve your complaint.
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  <div className="flex flex-col gap-2.5">
                    {ticket.resolutionNotes.map((note) => (
                      <motion.div
                        key={note.id}
                        initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-col gap-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-title text-title-sm text-navy">
                            {note.author} · {note.role}
                          </span>
                          <span className="font-mono text-mono-sm text-slate-500 tabular-nums">
                            {note.timestamp}
                          </span>
                        </div>
                        <p className="font-body text-body-md text-slate-700">{note.content}</p>
                      </motion.div>
                    ))}
                  </div>
                </AnimatePresence>
              )}

              {canEditOfficialNotes ? (
                <form
                  onSubmit={handleAddNote}
                  className="pt-3 border-t border-slate-100 flex flex-col gap-2.5"
                >
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-label-md text-navy">
                      Add Official Resolution Note
                    </span>
                    <textarea
                      rows={2}
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Log technician dispatch, repair findings, or closure details..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-body-sm text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                    />
                  </label>
                  {noteError && <p className="font-body text-body-sm text-red-700">{noteError}</p>}
                  {noteSuccess && (
                    <p className="font-body text-body-sm text-emerald-700">
                      Resolution note published to Firestore.
                    </p>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingNote || !newNote.trim()}
                      className="px-4 py-2 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-md hover:brightness-110 transition-all disabled:opacity-50 cursor-pointer"
                    >
                      {savingNote ? 'Publishing...' : 'Publish Resolution Note'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="font-body text-body-sm text-slate-500 border-t border-slate-100 pt-3">
                  {isAdminActor
                    ? `Only administrators assigned to "${ticket.assignedDepartment}" (configured in /departments) can publish official resolution notes on this complaint.`
                    : 'Complaint status, department assignment, priority, and resolution notes are protected administrator fields.'}
                </p>
              )}
            </FadeInSection>
          </div>

          {/* Right Column */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <FadeInSection
              delay={0.1}
              className="rounded-xl bg-slate-50/90 border border-blue-200/80 p-5 sm:p-6 flex flex-col gap-3 shadow-2xs"
            >
              <header className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-white border border-blue-200 text-electric flex items-center justify-center shrink-0">
                    <MaterialIcon name="auto_awesome" className="text-[15px]" />
                  </span>
                  <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                    AI Complaint Understanding
                  </h2>
                </div>
                {ticket.aiConfidence > 0 && (
                  <span className="font-mono text-mono-sm text-electric tabular-nums shrink-0">
                    {ticket.aiConfidence}% conf.
                  </span>
                )}
              </header>

              <div className="flex flex-wrap items-center gap-1.5">
                <PriorityBadge
                  priority={ticket.suggestedPriority}
                  prefix="AI Suggested: "
                />
                {ticket.aiUrgentReview && <UrgentReviewBadge />}
                <span className="px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-600/20 font-label text-label-sm">
                  AI Category: {ticket.aiSuggestedCategory || ticket.category}
                </span>
              </div>

              {ticket.aiUrgentReview && (
                <div className="rounded-lg bg-red-50 border border-red-200 text-red-900 px-3 py-2 font-body text-body-sm flex items-start gap-2">
                  <MaterialIcon name="warning" className="text-[16px] text-red-600 mt-0.5 shrink-0" />
                  <span>
                    <strong>Flagged for Urgent Human Review:</strong>{' '}
                    {ticket.aiHazardNote ||
                      'Potential immediate safety hazard indicator detected for prompt staff inspection.'}
                  </span>
                </div>
              )}

              {ticket.aiSummary && (
                <p className="font-body text-body-sm text-navy">
                  <strong>Extracted Summary:</strong> {ticket.aiSummary}
                </p>
              )}

              {ticket.aiLocationHint && (
                <p className="font-body text-body-sm text-navy">
                  <strong>Location Hint:</strong> {ticket.aiLocationHint}
                </p>
              )}

              <p className="font-body text-body-md text-slate-700">
                <strong className="text-navy">Priority Rationale:</strong> {ticket.aiExplanation}
              </p>

              {ticket.aiImageStatus === 'unclear' && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 font-body text-body-sm flex items-start gap-2">
                  <MaterialIcon name="image_search" className="text-[16px] text-amber-700 mt-0.5 shrink-0" />
                  <span>The attached image was flagged as unclear during AI review.</span>
                </div>
              )}

              {ticket.aiNeedsClarification && ticket.aiClarificationPrompt && (
                <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 font-body text-body-sm text-navy flex items-start gap-2">
                  <MaterialIcon
                    name="help_outline"
                    className="text-[16px] text-electric mt-0.5 shrink-0"
                  />
                  <span>
                    <strong>Clarification requested:</strong> {ticket.aiClarificationPrompt}
                  </span>
                </div>
              )}

              <p className="font-body text-[12px] text-slate-500 pt-2 border-t border-slate-200/80">
                Note: AI priority is an advisory suggestion for staff triage—not a final safety
                decision.
              </p>
            </FadeInSection>

            {isAdminActor &&
              (ticket.duplicatesCount > 0 ||
                (ticket.aiDuplicateIds && ticket.aiDuplicateIds.length > 0)) && (
                <FadeInSection delay={0.12} className="saas-card p-5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MaterialIcon name="content_copy" className="text-[17px] text-indigo-accent" />
                      <h2 className="font-headline text-title-lg text-navy">
                        Duplicate Assessment
                      </h2>
                    </div>
                    <PossibleDuplicateBadge
                      count={ticket.aiDuplicateIds?.length || ticket.duplicatesCount}
                    />
                  </div>
                  <p className="font-body text-body-sm text-slate-700">
                    {ticket.aiDuplicateExplanation ||
                      'Potentially related recent reports were flagged in the same campus area and category.'}
                  </p>
                  {ticket.aiDuplicateIds && ticket.aiDuplicateIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-label text-label-sm text-slate-500">
                        Inspect Related:
                      </span>
                      {ticket.aiDuplicateIds.map((dupId) => (
                        <button
                          key={dupId}
                          type="button"
                          onClick={() => onNavigate('details', dupId)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 font-mono text-mono-sm text-electric hover:bg-blue-50 cursor-pointer"
                        >
                          {dupId}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="font-body text-[12px] text-slate-500">
                    Original student submissions are preserved independently—duplicate flags never
                    merge, delete, or reject complaints.
                  </p>
                </FadeInSection>
              )}

            {/* Assignment & SLA */}
            <FadeInSection delay={0.14} className="saas-card p-5 sm:p-6 flex flex-col gap-1">
              <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy mb-2">
                Assignment &amp; SLA
              </h2>
              <div className="divide-y divide-slate-100">
                <div className="flex items-center justify-between py-2.5">
                  <span className="font-body text-body-sm text-slate-500">Assigned Department</span>
                  <span className="font-title text-title-sm text-navy">
                    {ticket.assignedDepartment}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="font-body text-body-sm text-slate-500">
                    AI Suggested Priority
                  </span>
                  <PriorityBadge priority={ticket.suggestedPriority} />
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="font-body text-body-sm text-slate-500">Confirmed Priority</span>
                  <div className="flex items-center gap-2">
                    {ticket.confirmedPriority !== ticket.suggestedPriority && (
                      <span className="font-label text-[11px] text-amber-700">Override</span>
                    )}
                    <PriorityBadge priority={ticket.confirmedPriority} />
                  </div>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="font-body text-body-sm text-slate-500">
                    Assigned Technician
                  </span>
                  <span className="font-title text-title-sm text-navy">
                    {ticket.assignedTechnician}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="font-body text-body-sm text-slate-500">Target SLA</span>
                  <span className="font-mono text-mono-sm text-navy tabular-nums">
                    {ticket.targetSla}
                  </span>
                </div>
              </div>
            </FadeInSection>

            {/* Status Change Timeline */}
            <FadeInSection delay={0.16} className="saas-card p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                  Status Change Timeline
                </h2>
                {dataSource === 'firestore' && (
                  <span className="font-mono text-[11px] text-emerald-700">Real-time</span>
                )}
              </div>
              {loadingSub ? (
                <div className="py-3 flex items-center gap-2 text-slate-500 font-body text-body-sm">
                  <div className="w-4 h-4 rounded-full border-2 border-electric border-t-transparent animate-spin" />
                  <span>Loading timeline from Firestore...</span>
                </div>
              ) : (
                <ol className="relative flex flex-col gap-4 pl-6">
                  <span
                    aria-hidden="true"
                    className="absolute left-2 top-2 bottom-2 w-0.5 bg-slate-200"
                  />
                  {displayedHistory.map((entry, idx) => (
                    <li
                      key={`${entry.id || entry.title}-${idx}`}
                      className="relative flex flex-col gap-0.5"
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full ring-4 ring-white ${
                          idx === 0 ? 'bg-electric' : 'bg-slate-300'
                        }`}
                      />
                      <span className="font-title text-title-sm text-navy">{entry.title}</span>
                      <span className="font-mono text-mono-sm text-slate-500 tabular-nums">
                        {entry.timestamp}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </FadeInSection>
          </div>
        </div>
      </main>

      <ModalDialog
        open={photoModalOpen && Boolean(activePhotoSrc)}
        onClose={() => setPhotoModalOpen(false)}
        title={ticket.photoName || 'Evidence Photograph'}
        subtitle={`${ticket.complaintId} · ${ticket.location}`}
      >
        {activePhotoSrc && (
          <img
            src={activePhotoSrc}
            alt={ticket.title}
            referrerPolicy="no-referrer"
            className="w-full max-h-[70vh] object-contain rounded-xl bg-slate-50"
          />
        )}
      </ModalDialog>
    </AppShell>
  );
}
