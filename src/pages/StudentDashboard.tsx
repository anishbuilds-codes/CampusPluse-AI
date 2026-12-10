import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  COMPLAINT_CATEGORIES,
  type AiImageStatus,
  type AiTriageResult,
  type AppView,
  type ComplaintTicket,
  type DataSourceMode,
  type TicketStatus,
  type UserProfile,
} from '../types';
import { AppShell } from '../components/AppShell';
import { KpiCard } from '../components/KpiCard';
import { MaterialIcon } from '../components/MaterialIcon';
import {
  AiThinkingIndicator,
  AnimatedProgressBar,
  ComplaintListSkeleton,
  FadeInSection,
} from '../components/MotionPrimitives';
import { PriorityBadge, StatusBadge, UrgentReviewBadge } from '../components/StatusBadge';
import { useFirebase } from '../components/FirebaseProvider';
import {
  analyzeComplaintWithGemini,
  detectDuplicateComplaintsWithGemini,
} from '../services/aiService';
import {
  checkStorageAvailability,
  validateComplaintImageFile,
} from '../services/firestoreService';

interface StudentDashboardProps {
  user: UserProfile;
  dataSource: DataSourceMode;
  tickets: ComplaintTicket[];
  loading?: boolean;
  firestoreError?: string | null;
  studentReportCount: number;
  adminQueueCount: number;
  onNavigate: (view: AppView, ticketId?: string) => void;
  onSignOut: () => void;
  onCreateTicket: (input: {
    title: string;
    description: string;
    location: string;
    category: string;
    priority: AiTriageResult['priority'];
    aiConfidence: number;
    aiExplanation: string;
    aiSuggestedCategory?: string;
    aiLocationHint?: string;
    aiSummary?: string;
    aiImageStatus?: AiImageStatus;
    aiNeedsClarification?: boolean;
    aiClarificationPrompt?: string;
    aiUrgentReview?: boolean;
    aiHazardNote?: string;
    aiDuplicateIds?: string[];
    aiDuplicateExplanation?: string;
    imageFile?: File | null;
    onUploadProgress?: (percent: number) => void;
  }) => Promise<string>;
}

const MINI_TIMELINE_STAGES: readonly { status: TicketStatus; shortLabel: string }[] = [
  { status: 'Submitted', shortLabel: 'Sent' },
  { status: 'Under Review', shortLabel: 'Review' },
  { status: 'Assigned', shortLabel: 'Assigned' },
  { status: 'In Progress', shortLabel: 'Active' },
  { status: 'Resolved', shortLabel: 'Resolved' },
];

function getTimelineIndex(status: TicketStatus): number {
  const idx = MINI_TIMELINE_STAGES.findIndex((s) => s.status === status);
  return idx >= 0 ? idx : 0;
}

export function StudentDashboard({
  user,
  dataSource,
  tickets,
  loading = false,
  firestoreError = null,
  studentReportCount,
  adminQueueCount,
  onNavigate,
  onSignOut,
  onCreateTicket,
}: StudentDashboardProps) {
  const { getIdToken } = useFirebase();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const shouldReduceMotion = useReducedMotion();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<{
    checked: boolean;
    available: boolean;
    reason?: string;
  }>({ checked: false, available: false });

  const [aiPreview, setAiPreview] = useState<AiTriageResult | null>(null);
  const [aiSignature, setAiSignature] = useState<string>('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [allowSubmitWithoutAi, setAllowSubmitWithoutAi] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [submissionStage, setSubmissionStage] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = useState<{
    id: string;
    category: string;
    title: string;
    suggestedPriority?: string;
  } | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);

  const currentInputSignature = `${description.trim()}|${category.trim()}|${selectedFile ? `${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}` : 'no-photo'}`;

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    let cancelled = false;
    checkStorageAvailability().then((status) => {
      if (cancelled) return;
      setStorageStatus({
        checked: true,
        available: status.available,
        reason: status.reason,
      });
      if (!status.available) {
        setSelectedFile(null);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setImageError(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const listToShow = tickets;

  const pendingCount = listToShow.filter(
    (t) => t.status !== 'Resolved' && t.status !== 'Rejected',
  ).length;
  const resolvedCount = listToShow.filter((t) => t.status === 'Resolved').length;
  const displayTotal = listToShow.length;

  const latestTicket = listToShow[0];
  const firstName = user.name.split(' ')[0] || 'Student';
  const displayedHistory = showAllHistory ? listToShow : listToShow.slice(0, 5);

  const clearSelectedPhoto = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setPreviewUrl(null);
    setAllowSubmitWithoutAi(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePhotoSelect = (e: ChangeEvent<HTMLInputElement>) => {
    if (!storageStatus.available) {
      setImageError(
        storageStatus.reason ||
          'Photo uploads are disabled because Firebase Storage is unavailable.',
      );
      clearSelectedPhoto();
      return;
    }
    const file = e.target.files?.[0];
    setSubmitError(null);
    setAllowSubmitWithoutAi(false);
    if (!file) return;

    const validationMsg = validateComplaintImageFile(file);
    if (validationMsg) {
      setImageError(validationMsg);
      clearSelectedPhoto();
      return;
    }

    setImageError(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const applyAiSuggestionsToForm = (result: AiTriageResult) => {
    if (
      !category &&
      COMPLAINT_CATEGORIES.includes(
        result.category as (typeof COMPLAINT_CATEGORIES)[number],
      )
    ) {
      setCategory(result.category);
    }
    if (!location.trim() && result.locationHint.trim()) {
      setLocation(result.locationHint.trim());
    }
    if (!title.trim() && result.suggestedTitle?.trim()) {
      setTitle(result.suggestedTitle.trim());
    }
  };

  const runAiAnalysis = async (): Promise<AiTriageResult | null> => {
    if (description.trim().length < 5) {
      setAiError('Enter a detailed description (at least 5 characters) first to run AI analysis.');
      return null;
    }
    if (dataSource !== 'firestore') {
      setAiError('Sign in with a verified Firebase account to invoke server-side Gemini AI.');
      return null;
    }

    setAiLoading(true);
    setAiError(null);
    setAllowSubmitWithoutAi(false);
    try {
      const idToken = await getIdToken();
      if (!idToken) {
        setAiError('Sign in with Firebase to run authenticated Gemini AI analysis.');
        return null;
      }

      const result = await analyzeComplaintWithGemini(idToken, {
        title,
        description,
        location,
        category,
        imageFile: selectedFile,
      });

      setAiPreview(result);
      setAiSignature(currentInputSignature);
      applyAiSuggestionsToForm(result);
      return result;
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not complete Gemini AI analysis.');
      return null;
    } finally {
      setAiLoading(false);
    }
  };

  const submitComplaint = async (bypassAiOnError: boolean) => {
    setSubmitError(null);
    setSubmittedInfo(null);

    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    const cleanLocation = location.trim();
    const cleanCategory = category.trim();

    if (cleanTitle.length < 3) {
      setSubmitError('Please enter a complaint title (at least 3 characters).');
      return;
    }
    if (cleanDescription.length < 5) {
      setSubmitError('Please provide a detailed description (at least 5 characters).');
      return;
    }
    if (cleanLocation.length < 2) {
      setSubmitError('Please specify the campus building, floor, or room location.');
      return;
    }
    if (!COMPLAINT_CATEGORIES.includes(cleanCategory as (typeof COMPLAINT_CATEGORIES)[number])) {
      setSubmitError('Please select a campus department / category.');
      return;
    }

    if (selectedFile) {
      const fileValidationError = validateComplaintImageFile(selectedFile);
      if (fileValidationError) {
        setImageError(fileValidationError);
        setSubmitError(fileValidationError);
        return;
      }
    }

    if (dataSource !== 'firestore') {
      setSubmitError(
        'Demo preview mode cannot persist reports to Firebase. Sign in with Firebase to submit a real complaint.',
      );
      return;
    }

    setSubmitting(true);
    setUploadProgress(0);

    try {
      let analysisToSave: AiTriageResult | null =
        aiPreview && aiSignature === currentInputSignature ? aiPreview : null;

      const idToken = await getIdToken();
      if (!idToken) {
        throw new Error('Authentication token expired. Please sign in again.');
      }

      const activePhotoFile = storageStatus.available ? selectedFile : null;

      if (!analysisToSave && !bypassAiOnError) {
        setSubmissionStage(
          activePhotoFile
            ? 'Analyzing complaint text and photo with Gemini AI...'
            : 'Analyzing complaint text, category, and location with Gemini AI...',
        );
        try {
          analysisToSave = await analyzeComplaintWithGemini(idToken, {
            title: cleanTitle,
            description: cleanDescription,
            location: cleanLocation,
            category: cleanCategory,
            imageFile: activePhotoFile,
          });
          setAiPreview(analysisToSave);
          setAiSignature(currentInputSignature);
          setAiError(null);
        } catch (aiErr) {
          const message =
            aiErr instanceof Error
              ? aiErr.message
              : 'Gemini AI analysis failed or timed out.';
          setAiError(message);
          setAllowSubmitWithoutAi(true);
          setSubmitError(
            `AI analysis unavailable (${message}). You can retry submission or choose "Submit Without AI Analysis".`,
          );
          return;
        }
      }

      let duplicateIds: string[] = [];
      let duplicateExplanation: string | undefined;
      if (!bypassAiOnError) {
        setSubmissionStage('Checking recent campus reports for related complaints...');
        try {
          const dupResult = await detectDuplicateComplaintsWithGemini(idToken, {
            title: cleanTitle,
            description: cleanDescription,
            location: cleanLocation,
            category: analysisToSave?.category || cleanCategory,
          });
          duplicateIds = dupResult.possibleDuplicateIds;
          duplicateExplanation = dupResult.explanation;
        } catch {
          // Always preserve and submit the student's report even if duplicate check fails
        }
      }

      if (activePhotoFile) {
        setSubmissionStage('Uploading photograph to Firebase Storage...');
      } else {
        setSubmissionStage('Saving complaint and AI analysis to Cloud Firestore...');
      }

      const priority: AiTriageResult['priority'] = analysisToSave?.priority || 'Medium';
      const confidence = analysisToSave ? Math.round(analysisToSave.confidence * 100) : 0;
      const explanation =
        analysisToSave?.explanation ||
        'AI complaint analysis was unavailable at submission time; queued for manual administrator review.';

      const newId = await onCreateTicket({
        title: cleanTitle,
        description: cleanDescription,
        location: cleanLocation,
        category: cleanCategory,
        priority,
        aiConfidence: confidence,
        aiExplanation: explanation,
        aiSuggestedCategory: analysisToSave?.category,
        aiLocationHint: analysisToSave?.locationHint,
        aiSummary: analysisToSave?.summary,
        aiImageStatus: analysisToSave?.imageStatus,
        aiNeedsClarification: analysisToSave?.needsClarification,
        aiClarificationPrompt: analysisToSave?.clarificationQuestion,
        aiUrgentReview: analysisToSave?.requiresUrgentHumanReview,
        aiHazardNote: analysisToSave?.hazardNotice,
        aiDuplicateIds: duplicateIds,
        aiDuplicateExplanation: duplicateExplanation,
        imageFile: activePhotoFile,
        onUploadProgress: (pct) => {
          setUploadProgress(pct);
          if (pct >= 100) {
            setSubmissionStage('Saving complaint and AI analysis to Cloud Firestore...');
          } else {
            setSubmissionStage(`Uploading photograph to Firebase Storage (${pct}%)...`);
          }
        },
      });

      setSubmittedInfo({
        id: newId,
        category: cleanCategory,
        title: cleanTitle,
        suggestedPriority: analysisToSave?.priority,
      });
      setTitle('');
      setDescription('');
      setLocation('');
      setCategory('');
      setAiPreview(null);
      setAiSignature('');
      setAiError(null);
      setAllowSubmitWithoutAi(false);
      setImageError(null);
      clearSelectedPhoto();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Failed to save complaint to Firestore. Please try again.',
      );
    } finally {
      setSubmitting(false);
      setSubmissionStage('');
      setUploadProgress(0);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitComplaint(false);
  };

  const scrollToForm = () => {
    const el = document.getElementById('report-form');
    if (el) {
      el.scrollIntoView({ behavior: shouldReduceMotion ? 'auto' : 'smooth' });
    }
  };

  return (
    <AppShell
      activeView="student"
      user={user}
      dataSource={dataSource}
      pageTitle="Student Dashboard"
      studentReportCount={studentReportCount}
      adminQueueCount={adminQueueCount}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      headerRight={
        <motion.button
          type="button"
          whileHover={shouldReduceMotion ? undefined : { y: -1 }}
          whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
          onClick={scrollToForm}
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
              Welcome back, {firstName}
            </h1>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant">
              Submit campus issues with clear details and track every stage from review to
              completion.
            </p>
          </div>
          {latestTicket && (
            <button
              type="button"
              onClick={() => onNavigate('details', latestTicket.id)}
              className="self-start sm:self-auto px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:border-electric/45 hover:bg-slate-50 font-label text-label-md text-navy inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-2xs"
            >
              <span className="font-mono text-mono-sm text-electric">{latestTicket.complaintId}</span>
              <span>Inspect Latest Ticket</span>
              <MaterialIcon name="arrow_forward" className="text-[15px] text-slate-500" />
            </button>
          )}
        </FadeInSection>

        {firestoreError && (
          <div className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-body text-body-sm flex items-center gap-2.5">
            <MaterialIcon name="error_outline" className="text-[18px] text-red-600 shrink-0" />
            <span>{firestoreError}</span>
          </div>
        )}

        <div className="sm:hidden">
          <button
            type="button"
            onClick={scrollToForm}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-lg hover:brightness-110 transition-all shadow-xs"
          >
            <MaterialIcon name="add_circle" className="text-[18px]" />
            <span>Submit a Campus Complaint</span>
          </button>
        </div>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
          <KpiCard
            label="Total Submitted"
            value={displayTotal}
            subtitle="Reports linked to your account"
            icon="assignment"
            iconColorClass="text-electric"
            delay={0}
          />
          <KpiCard
            label="Active Tracking"
            value={pendingCount}
            subtitle={
              pendingCount === 0
                ? 'All submitted issues resolved'
                : `${pendingCount} awaiting action or in progress`
            }
            icon="schedule"
            iconColorClass="text-warning"
            delay={0.05}
          />
          <KpiCard
            label="Resolved"
            value={resolvedCount}
            subtitle={resolvedCount > 0 ? 'Completed by campus operations' : 'None resolved yet'}
            icon="check_circle"
            iconColorClass="text-success"
            delay={0.1}
          />
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Submission Form */}
          <FadeInSection delay={0.06} className="lg:col-span-7 saas-card p-5 sm:p-6">
            <section id="report-form" className="flex flex-col gap-5">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                    Submit a Campus Complaint
                  </h2>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Your report is stored securely in Cloud Firestore and routed to campus staff.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-label text-label-sm shrink-0">
                  <MaterialIcon name="verified_user" className="text-[14px] text-electric" />
                  <span>Account Linked</span>
                </span>
              </header>

              <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
                {/* Step 01: Issue Summary */}
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-electric bg-blue-50 px-2 py-0.5 rounded">
                      01
                    </span>
                    <span className="font-title text-title-sm text-navy">Issue Summary</span>
                  </div>

                  <label className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-navy">
                        Complaint Title <span className="text-red-600">*</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {title.length}/160
                      </span>
                    </div>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., Flickering overhead lights in Chemistry Lab 204"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none transition-shadow"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-md text-navy">
                        Detailed Description <span className="text-red-600">*</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {description.length}/2000
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      required
                      maxLength={2000}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe what happened, severity, affected equipment, and any immediate safety concerns..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none transition-shadow"
                    />
                  </label>
                </div>

                {/* Step 02: Location & Category */}
                <div className="pt-4 border-t border-slate-100 flex flex-col gap-4">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-electric bg-blue-50 px-2 py-0.5 rounded">
                      02
                    </span>
                    <span className="font-title text-title-sm text-navy">
                      Location &amp; Department
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="flex flex-col gap-1.5">
                      <span className="font-label text-label-md text-navy">
                        Campus Location <span className="text-red-600">*</span>
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="e.g., Science Block · Room 204"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="font-label text-label-md text-navy">
                        Department / Category <span className="text-red-600">*</span>
                      </span>
                      <select
                        required
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-body-md text-navy focus:border-electric focus:ring-2 focus:ring-blue-100 focus:outline-none"
                      >
                        <option value="">Select department / category...</option>
                        {COMPLAINT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* Step 03: Evidence & AI Triage */}
                <div className="pt-4 border-t border-slate-100 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-electric bg-blue-50 px-2 py-0.5 rounded">
                        03
                      </span>
                      <span className="font-title text-title-sm text-navy">
                        Evidence &amp; AI Triage Preview
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      {!storageStatus.checked
                        ? 'Checking Storage...'
                        : !storageStatus.available
                          ? 'Text-only mode'
                          : 'JPG, PNG, WEBP · Max 5 MB'}
                    </span>
                  </div>

                  {!storageStatus.checked || !storageStatus.available ? (
                    <div
                      aria-disabled="true"
                      className="border border-dashed border-slate-200 rounded-xl p-4 bg-slate-50/80 flex items-center gap-3.5"
                    >
                      <span className="w-10 h-10 rounded-lg bg-white border border-slate-200 text-slate-400 flex items-center justify-center shrink-0">
                        <MaterialIcon name="hide_image" className="text-[19px]" />
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="font-title text-title-sm text-navy">
                          {!storageStatus.checked
                            ? 'Checking optional photo upload availability...'
                            : 'Photo attachments unavailable on current tier'}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant">
                          {!storageStatus.checked
                            ? 'Verifying Firebase Storage configuration.'
                            : storageStatus.reason ||
                              'Submit your report using title, description, category, and location—it saves directly in Cloud Firestore.'}
                        </span>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        disabled
                        aria-label="Photograph upload disabled"
                        className="hidden"
                      />
                    </div>
                  ) : selectedFile && previewUrl ? (
                    <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50 flex flex-col sm:flex-row items-center gap-4">
                      <img
                        src={previewUrl}
                        alt="Selected complaint evidence preview"
                        className="w-28 h-20 object-cover rounded-lg border border-slate-200 shrink-0 bg-white"
                      />
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5 text-center sm:text-left">
                        <p className="font-title text-title-sm text-navy truncate">
                          {selectedFile.name}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                          {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Analyzed with text
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-navy font-label text-label-sm hover:bg-slate-100 whitespace-nowrap">
                          <span>Replace</span>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                            onChange={handlePhotoSelect}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            clearSelectedPhoto();
                            setImageError(null);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-red-700 font-label text-label-sm hover:bg-red-50 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="cursor-pointer border border-dashed border-slate-300 hover:border-electric/60 rounded-xl p-4 bg-slate-50/70 hover:bg-blue-50/40 transition-colors flex items-center gap-3.5">
                      <span className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200/70 text-electric flex items-center justify-center shrink-0">
                        <MaterialIcon name="add_a_photo" className="text-[19px]" />
                      </span>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-title text-title-sm text-navy">
                          Attach an optional photograph
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant">
                          Gemini evaluates your description and photo together · JPG, PNG, WEBP up
                          to 5 MB
                        </span>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        onChange={handlePhotoSelect}
                        className="hidden"
                      />
                    </label>
                  )}

                  {imageError && (
                    <p className="font-body text-body-sm text-red-700 flex items-center gap-1.5">
                      <MaterialIcon name="error_outline" className="text-[16px] shrink-0" />
                      <span>{imageError}</span>
                    </p>
                  )}

                  {/* Gemini AI Triage Preview Box */}
                  <div className="rounded-xl bg-slate-50/90 border border-blue-200/75 p-4 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-white border border-blue-200/80 text-electric flex items-center justify-center shrink-0 shadow-2xs">
                          <MaterialIcon name="psychology" className="text-[15px]" />
                        </span>
                        <span className="font-title text-title-sm text-navy">
                          Gemini AI Complaint Understanding
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void runAiAnalysis()}
                        disabled={aiLoading || submitting}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-label text-label-sm text-navy hover:bg-blue-50 hover:border-blue-300 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                      >
                        {aiLoading
                          ? 'Analyzing...'
                          : storageStatus.available
                            ? 'Preview AI Analysis'
                            : 'Preview AI Analysis'}
                      </button>
                    </div>

                    <AnimatePresence mode="wait">
                      {aiLoading ? (
                        <motion.div
                          key="ai-loading"
                          initial={shouldReduceMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                        >
                          <AiThinkingIndicator
                            label="Evaluating priority, category, and safety indicators..."
                            sublabel="Advisory triage powered by Gemini"
                          />
                        </motion.div>
                      ) : aiPreview ? (
                        <motion.div
                          key="ai-preview"
                          initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="flex flex-col gap-2.5 bg-white rounded-lg p-3.5 border border-slate-200"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-600/20 font-label text-label-sm">
                              Category: {aiPreview.category}
                            </span>
                            <PriorityBadge
                              priority={aiPreview.priority}
                              prefix="Suggested Priority: "
                            />
                            {aiPreview.requiresUrgentHumanReview && <UrgentReviewBadge />}
                            <span className="font-mono text-mono-sm text-slate-600 tabular-nums ml-auto">
                              {Math.round(aiPreview.confidence * 100)}% conf.
                            </span>
                          </div>

                          {aiPreview.requiresUrgentHumanReview && (
                            <div className="rounded-lg bg-red-50 border border-red-200 text-red-900 px-3 py-2 font-body text-body-sm flex items-start gap-2">
                              <MaterialIcon
                                name="warning"
                                className="text-[16px] text-red-600 mt-0.5 shrink-0"
                              />
                              <span>
                                <strong>Flagged for Urgent Human Review:</strong>{' '}
                                {aiPreview.hazardNotice ||
                                  'Potential safety hazard detected. Staff will review promptly.'}
                              </span>
                            </div>
                          )}

                          {aiPreview.locationHint && (
                            <p className="font-body text-body-sm text-navy">
                              <strong>Location Hint:</strong> {aiPreview.locationHint}
                            </p>
                          )}

                          <p className="font-body text-body-sm text-navy">
                            <strong>Summary:</strong> {aiPreview.summary}
                          </p>
                          <p className="font-body text-body-sm text-slate-700">
                            <strong>Priority Rationale:</strong> {aiPreview.explanation}
                          </p>

                          {aiPreview.imageStatus === 'unclear' && (
                            <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 font-body text-body-sm flex items-start gap-2">
                              <MaterialIcon
                                name="image_search"
                                className="text-[16px] text-amber-700 mt-0.5 shrink-0"
                              />
                              <span>
                                The uploaded photograph appears unclear. Consider attaching a
                                clearer close-up if available.
                              </span>
                            </div>
                          )}

                          {aiPreview.needsClarification && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 font-body text-body-sm text-navy flex items-start gap-2">
                              <MaterialIcon
                                name="help_outline"
                                className="text-[16px] text-electric mt-0.5 shrink-0"
                              />
                              <span>
                                <strong>Clarification helpful:</strong>{' '}
                                {aiPreview.clarificationQuestion ||
                                  'Please add specific room details or symptoms if available.'}
                              </span>
                            </div>
                          )}

                          <p className="font-body text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                            Advisory triage only — campus administrators confirm final priority and
                            assignment.
                          </p>
                        </motion.div>
                      ) : (
                        <p className="font-body text-body-sm text-light-on-surface-variant">
                          Gemini AI runs automatically when you submit, or click{' '}
                          <strong className="text-navy">Preview AI Analysis</strong> to inspect
                          suggested category, priority, and location hints beforehand.
                        </p>
                      )}
                    </AnimatePresence>

                    {aiError && (
                      <p className="font-body text-body-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {aiError}
                      </p>
                    )}
                  </div>
                </div>

                <AnimatePresence>
                  {submitting && submissionStage && (
                    <motion.div
                      initial={shouldReduceMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                      className="flex flex-col gap-2"
                    >
                      <AiThinkingIndicator
                        label={submissionStage}
                        sublabel={
                          selectedFile ? `Upload progress: ${uploadProgress}%` : undefined
                        }
                      />
                      {selectedFile && (
                        <AnimatedProgressBar percent={uploadProgress} heightClassName="h-1.5" />
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                {submitError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 text-red-900 px-4 py-3 font-label text-label-md flex flex-col gap-2">
                    <div className="flex items-start gap-2">
                      <MaterialIcon
                        name="error_outline"
                        className="text-[18px] text-red-600 mt-0.5 shrink-0"
                      />
                      <span>{submitError}</span>
                    </div>
                    {allowSubmitWithoutAi && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void submitComplaint(true)}
                          className="px-3 py-1.5 rounded-lg bg-navy text-white font-label text-label-sm hover:opacity-90 cursor-pointer"
                        >
                          Submit Without AI Analysis
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <AnimatePresence>
                  {submittedInfo && (
                    <motion.div
                      initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={shouldReduceMotion ? undefined : { opacity: 0 }}
                      className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 px-4 py-3.5 font-body text-body-sm flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <MaterialIcon
                          name="check_circle"
                          className="text-[18px] text-emerald-600 mt-0.5 shrink-0"
                        />
                        <span>
                          Complaint <strong className="font-mono">{submittedInfo.id}</strong> (
                          &ldquo;{submittedInfo.title}&rdquo;) saved under{' '}
                          <strong>{submittedInfo.category}</strong>
                          {submittedInfo.suggestedPriority
                            ? ` · Suggested priority: ${submittedInfo.suggestedPriority}`
                            : ''}
                          .
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('details', submittedInfo.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-label text-label-sm hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Inspect Ticket
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                  <motion.button
                    type="submit"
                    whileHover={shouldReduceMotion ? undefined : { y: -1 }}
                    whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                    disabled={submitting || aiLoading}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-light-primary to-electric text-white font-label text-label-lg hover:brightness-110 transition-all duration-150 shadow-xs disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <MaterialIcon name="send" className="text-[17px]" />
                    <span>{submitting ? 'Submitting Complaint...' : 'Submit Complaint'}</span>
                  </motion.button>
                </div>
              </form>
            </section>
          </FadeInSection>

          {/* Recent Submissions with Status Timelines */}
          <FadeInSection delay={0.1} className="lg:col-span-5 saas-card p-5 sm:p-6 flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-headline text-title-lg sm:text-headline-sm text-navy">
                  Recent Submissions
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  Live resolution stage for each report
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="font-label text-label-md text-electric hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>All ({listToShow.length})</span>
                <MaterialIcon name="arrow_forward" className="text-[15px]" />
              </button>
            </header>

            {loading ? (
              <ComplaintListSkeleton count={3} />
            ) : listToShow.length === 0 ? (
              <div className="py-12 px-5 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center flex flex-col items-center gap-3">
                <span className="w-12 h-12 rounded-xl bg-white border border-slate-200 text-electric flex items-center justify-center shadow-2xs">
                  <MaterialIcon name="inbox" className="text-[22px]" />
                </span>
                <div className="flex flex-col gap-1 max-w-xs">
                  <p className="font-title text-title-sm text-navy">No complaints submitted yet</p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Complete the form on the left to submit your first campus report and track live
                    progress here.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {displayedHistory.map((ticket, idx) => {
                  const stageIdx = getTimelineIndex(ticket.status);
                  const isRejected = ticket.status === 'Rejected';

                  return (
                    <motion.button
                      key={ticket.id}
                      type="button"
                      initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.22,
                        delay: Math.min(idx * 0.04, 0.2),
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      whileHover={shouldReduceMotion ? undefined : { y: -2 }}
                      onClick={() => onNavigate('details', ticket.id)}
                      className="w-full text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-electric/45 hover:shadow-sm transition-all duration-150 flex flex-col gap-3 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-mono text-[11px] font-medium text-electric tabular-nums">
                              {ticket.complaintId}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-body text-[12px] text-slate-500 tabular-nums truncate">
                              {ticket.createdAt}
                            </span>
                          </div>
                          <p className="font-title text-title-sm text-navy truncate">
                            {ticket.title}
                          </p>
                          <p className="font-body text-body-sm text-light-on-surface-variant truncate mt-0.5">
                            {ticket.category} · {ticket.location}
                          </p>
                        </div>
                        {ticket.imageUrl && (
                          <img
                            src={ticket.imageUrl}
                            alt={ticket.title}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-50"
                          />
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={ticket.status} />
                        <PriorityBadge priority={ticket.confirmedPriority} />
                        {ticket.aiUrgentReview && <UrgentReviewBadge compact />}
                      </div>

                      {/* Mini 5-Stage Status Timeline */}
                      {isRejected ? (
                        <div className="rounded-lg bg-red-50/70 border border-red-200/70 px-2.5 py-1.5 font-body text-[12px] text-red-800 flex items-center justify-between gap-2">
                          <span>Closed by administrator review</span>
                          <span className="font-label text-[11px] text-red-700">Inspect notes →</span>
                        </div>
                      ) : (
                        <div className="pt-1">
                          <div className="grid grid-cols-5 gap-1">
                            {MINI_TIMELINE_STAGES.map((stage, sIdx) => {
                              const reached = sIdx <= stageIdx;
                              const isResolved = ticket.status === 'Resolved';
                              return (
                                <div key={stage.status} className="flex flex-col gap-1">
                                  <div
                                    className={`h-1.5 rounded-full transition-colors ${
                                      reached
                                        ? isResolved
                                          ? 'bg-emerald-500'
                                          : 'bg-electric'
                                        : 'bg-slate-100'
                                    }`}
                                  />
                                  <span
                                    className={`font-label text-[10px] truncate ${
                                      sIdx === stageIdx
                                        ? isResolved
                                          ? 'text-emerald-700 font-semibold'
                                          : 'text-electric font-semibold'
                                        : reached
                                          ? 'text-slate-600'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {stage.shortLabel}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </motion.button>
                  );
                })}

                {listToShow.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllHistory((prev) => !prev)}
                    className="mt-1 py-2.5 rounded-lg border border-slate-200 font-label text-label-md text-navy hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    {showAllHistory
                      ? 'Show fewer complaints'
                      : `Show all ${listToShow.length} complaints`}
                  </button>
                )}
              </div>
            )}
          </FadeInSection>
        </div>
      </main>
    </AppShell>
  );
}
