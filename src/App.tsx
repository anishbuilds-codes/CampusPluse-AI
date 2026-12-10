import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ShieldAlert } from 'lucide-react';
import type {
  AiImageStatus,
  AiTriageResult,
  AppView,
  ComplaintTicket,
  DataSourceMode,
  TicketPriority,
  TicketStatus,
  UserProfile,
  UserRole,
} from './types';
import { useFirebase } from './components/FirebaseProvider';
import {
  addResolutionNoteInFirestore,
  authorizePortalOnServer,
  computeLiveAnalyticsFromTickets,
  createComplaintInFirestore,
  subscribeToFirestoreComplaints,
  updateComplaintTriageInFirestore,
} from './services/firestoreService';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { StudentDashboard } from './pages/StudentDashboard';
import { ComplaintHistoryPage } from './pages/ComplaintHistoryPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { ManagementDashboard } from './pages/ManagementDashboard';
import { ComplaintDetailsPage } from './pages/ComplaintDetailsPage';

function parseHashRoute(): { view: AppView; ticketId?: string } {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'auth') return { view: 'auth' };
  if (hash === 'student') return { view: 'student' };
  if (hash === 'history') return { view: 'history' };
  if (hash === 'admin') return { view: 'admin' };
  if (hash === 'management') return { view: 'management' };
  if (hash.startsWith('ticket/')) {
    return { view: 'details', ticketId: hash.slice('ticket/'.length) || undefined };
  }
  return { view: 'landing' };
}

function getDefaultPortalForRole(userRole: UserRole): AppView {
  if (userRole === 'admin') return 'admin';
  if (userRole === 'management') return 'management';
  return 'student';
}

function canRoleAccessView(userRole: UserRole, targetView: AppView): boolean {
  if (targetView === 'landing' || targetView === 'auth' || targetView === 'details') {
    return true;
  }
  if (targetView === 'student' || targetView === 'history') {
    return userRole === 'student' || userRole === 'admin';
  }
  if (targetView === 'admin') {
    return userRole === 'admin';
  }
  if (targetView === 'management') {
    return userRole === 'management' || userRole === 'admin';
  }
  return false;
}

function isProtectedView(targetView: AppView): boolean {
  return (
    targetView === 'student' ||
    targetView === 'history' ||
    targetView === 'admin' ||
    targetView === 'management' ||
    targetView === 'details'
  );
}

export default function App() {
  const { authReady, roleLoading, firebaseUser, profile, role, getIdToken, signOutUser } =
    useFirebase();

  const initialRoute = parseHashRoute();
  const [view, setView] = useState<AppView>(initialRoute.view);
  const [intendedView, setIntendedView] = useState<AppView | null>(
    isProtectedView(initialRoute.view) ? initialRoute.view : null,
  );
  const [returnView, setReturnView] = useState<AppView>('student');
  const [selectedTicketId, setSelectedTicketId] = useState<string>(
    initialRoute.ticketId || '',
  );

  // Live Cloud Firestore State (only populated when authenticated via Firebase Auth)
  const [firestoreTickets, setFirestoreTickets] = useState<ComplaintTicket[]>([]);
  const [firestoreLoading, setFirestoreLoading] = useState<boolean>(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  // Server-side route authorization verification state
  const [portalAuth, setPortalAuth] = useState<{
    portal: string;
    status: 'checking' | 'authorized' | 'denied';
    message?: string;
  } | null>(null);

  const dataSource: DataSourceMode = 'firestore';
  const activeTickets = firestoreTickets;

  // Redirect unauthenticated users hitting a protected route directly to #auth
  useEffect(() => {
    if (!authReady || roleLoading) return;
    if (!firebaseUser && isProtectedView(view)) {
      setIntendedView(view);
      window.location.hash = '#auth';
      setView('auth');
    }
  }, [authReady, roleLoading, firebaseUser, view]);

  // Real-time Firestore complaint listener gated on authReady, !roleLoading & firebaseUser
  useEffect(() => {
    if (!authReady || roleLoading) return;
    if (!firebaseUser) {
      setFirestoreTickets([]);
      setFirestoreLoading(false);
      setFirestoreError(null);
      return;
    }

    setFirestoreLoading(true);
    setFirestoreError(null);

    const unsubscribe = subscribeToFirestoreComplaints(
      firebaseUser.uid,
      role,
      (mappedTickets) => {
        setFirestoreTickets(mappedTickets);
        setFirestoreLoading(false);
        setFirestoreError(null);
      },
      (err) => {
        setFirestoreLoading(false);
        setFirestoreError(err.message);
      },
    );

    return () => unsubscribe();
  }, [authReady, roleLoading, firebaseUser, role]);

  // Server-side route authorization check (/api/dashboard/:portal)
  useEffect(() => {
    if (
      !authReady ||
      roleLoading ||
      !firebaseUser ||
      (view !== 'student' && view !== 'history' && view !== 'admin' && view !== 'management')
    ) {
      setPortalAuth(null);
      return;
    }

    let cancelled = false;
    setPortalAuth({ portal: view, status: 'checking' });

    (async () => {
      const idToken = await getIdToken();
      if (cancelled) return;
      if (!idToken) {
        setPortalAuth({
          portal: view,
          status: 'denied',
          message: 'Valid Firebase authentication token required to open this portal.',
        });
        return;
      }

      const result = await authorizePortalOnServer(idToken, view);
      if (cancelled) return;
      if (result.authorized) {
        setPortalAuth({ portal: view, status: 'authorized' });
      } else {
        setPortalAuth({
          portal: view,
          status: 'denied',
          message: result.error || 'Access denied by server role verification.',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, roleLoading, firebaseUser, role, view, getIdToken]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashRoute();
      setView(next.view);
      if (next.ticketId) {
        setSelectedTicketId(next.ticketId);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (nextView: AppView, ticketId?: string) => {
    if (isProtectedView(nextView) && !firebaseUser) {
      setIntendedView(nextView);
      if (ticketId) {
        setSelectedTicketId(ticketId);
      }
      window.location.hash = '#auth';
      setView('auth');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      return;
    }

    if (nextView === 'details') {
      const targetId = ticketId || selectedTicketId || activeTickets[0]?.id || '';
      if (view !== 'details') {
        setReturnView(view);
      }
      setSelectedTicketId(targetId);
      window.location.hash = targetId ? `#ticket/${targetId}` : '#ticket/';
    } else {
      window.location.hash = nextView === 'landing' ? '#landing' : `#${nextView}`;
    }
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleSignOut = async () => {
    if (firebaseUser) {
      await signOutUser();
    }
    setIntendedView(null);
    setPortalAuth(null);
    window.location.hash = '#auth';
    setView('auth');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const effectiveRole: UserRole = role;

  const fallbackName =
    firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || 'Campus User';
  const activeUser: UserProfile = profile || {
    uid: firebaseUser?.uid,
    name: fallbackName,
    email: firebaseUser?.email || '',
    role: effectiveRole,
    department: effectiveRole === 'admin' ? 'Campus Operations' : 'Computer Science',
    subtitle:
      effectiveRole === 'admin'
        ? 'Operations Lead · Campus Operations'
        : effectiveRole === 'management'
          ? 'VP Campus Ops'
          : 'Computer Science',
    avatarUrl: firebaseUser?.photoURL || undefined,
    initials: fallbackName.slice(0, 2).toUpperCase() || 'CP',
    isDemo: false,
  };

  const handleCreateTicket = async (input: {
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
  }): Promise<string> => {
    if (!firebaseUser) {
      throw new Error(
        'Sign in with a verified Firebase account to save complaint reports to Cloud Firestore.',
      );
    }

    const result = await createComplaintInFirestore(firebaseUser.uid, activeUser.name, {
      title: input.title,
      description: input.description,
      location: input.location,
      category: input.category,
      assignedDepartment: input.category,
      suggestedPriority: input.priority,
      aiExplanation: input.aiExplanation,
      aiConfidence: input.aiConfidence,
      aiSuggestedCategory: input.aiSuggestedCategory,
      aiLocationHint: input.aiLocationHint,
      aiSummary: input.aiSummary,
      aiImageStatus: input.aiImageStatus,
      aiNeedsClarification: input.aiNeedsClarification,
      aiClarificationPrompt: input.aiClarificationPrompt,
      aiUrgentReview: input.aiUrgentReview,
      aiHazardNote: input.aiHazardNote,
      aiDuplicateIds: input.aiDuplicateIds,
      aiDuplicateExplanation: input.aiDuplicateExplanation,
      imageFile: input.imageFile,
      onUploadProgress: input.onUploadProgress,
    });
    setSelectedTicketId(result.complaintId);
    return result.complaintId;
  };

  const handleUpdateTicket = async (
    ticketId: string,
    updates: {
      assignedDepartment: string;
      confirmedPriority: TicketPriority;
      status: TicketStatus;
      assignedTechnician?: string;
      resolutionNote?: string;
    },
  ): Promise<void> => {
    if (!firebaseUser) {
      throw new Error('Authentication required to update complaint triage.');
    }
    const existingTicket = activeTickets.find((t) => t.id === ticketId);
    await updateComplaintTriageInFirestore(
      ticketId,
      firebaseUser.uid,
      activeUser.name,
      activeUser.subtitle,
      {
        ...updates,
        suggestedPriority: existingTicket?.suggestedPriority,
        studentId: existingTicket?.studentId,
      },
    );
  };

  const handleAddNote = async (ticketId: string, content: string): Promise<void> => {
    if (!firebaseUser || activeUser.role !== 'admin') {
      throw new Error('Only Administrators can add official resolution notes.');
    }

    await addResolutionNoteInFirestore(
      ticketId,
      activeUser.name,
      activeUser.subtitle,
      content,
    );
  };

  const analytics = computeLiveAnalyticsFromTickets(firestoreTickets);

  const studentReportCount = firestoreTickets.length;
  const adminQueueCount = firestoreTickets.filter(
    (t) => t.status !== 'Resolved' && t.status !== 'Rejected',
  ).length;

  const renderContent = () => {
    if (view === 'landing') {
      return <LandingPage onNavigate={navigate} />;
    }

    if (view === 'auth') {
      return (
        <AuthPage
          intendedView={intendedView}
          onNavigate={navigate}
          onClearIntendedView={() => setIntendedView(null)}
        />
      );
    }

    if (!authReady || roleLoading) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-light-background text-navy p-6">
          <div className="flex flex-col items-center gap-3.5 bg-light-surface-container-lowest border border-light-outline-variant rounded-xl px-8 py-6 shadow-sm">
            <div className="w-8 h-8 rounded-full border-2 border-indigo-accent border-t-transparent animate-spin" />
            <p className="font-label text-label-lg text-navy">
              {roleLoading
                ? 'Verifying account role with server...'
                : 'Connecting to CampusPulse AI...'}
            </p>
          </div>
        </div>
      );
    }

    // Unauthenticated access to protected portals is redirected strictly to Sign In
    if (!firebaseUser) {
      return (
        <AuthPage
          intendedView={intendedView || (isProtectedView(view) ? view : null)}
          onNavigate={navigate}
          onClearIntendedView={() => setIntendedView(null)}
        />
      );
    }

    const clientAllowed = canRoleAccessView(effectiveRole, view);
    const serverDenied =
      (view === 'student' || view === 'history' || view === 'admin' || view === 'management') &&
      portalAuth?.portal === view &&
      portalAuth.status === 'denied';

    if (
      (view === 'student' || view === 'history' || view === 'admin' || view === 'management') &&
      (portalAuth?.portal !== view || portalAuth?.status === 'checking')
    ) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-light-background text-navy p-6">
          <div className="flex flex-col items-center gap-3.5 bg-light-surface-container-lowest border border-light-outline-variant rounded-xl px-8 py-6 shadow-sm">
            <div className="w-8 h-8 rounded-full border-2 border-indigo-accent border-t-transparent animate-spin" />
            <p className="font-label text-label-lg text-navy">
              Verifying {view} portal access with server...
            </p>
          </div>
        </div>
      );
    }

    if (!clientAllowed || serverDenied) {
      const homePortal = getDefaultPortalForRole(effectiveRole);
      return (
        <div className="min-h-screen bg-light-background text-navy flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-light-surface-container-lowest border border-light-outline-variant rounded-xl p-6 sm:p-8 shadow-sm flex flex-col items-center text-center gap-4">
            <span className="w-12 h-12 rounded-full bg-light-error-container text-light-error flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-mono-sm text-light-error">403 · ACCESS RESTRICTED</span>
              <h1 className="font-headline text-headline-sm text-navy">
                You do not have permission to open this dashboard
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {serverDenied && portalAuth?.message
                  ? portalAuth.message
                  : `Your current role (${effectiveRole}) cannot access the ${view} dashboard.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate(homePortal)}
                className="px-4 py-2 rounded-lg bg-light-primary text-light-on-primary font-label text-label-md hover:bg-royal transition-colors cursor-pointer whitespace-nowrap"
              >
                Return to My Portal
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 py-2 rounded-lg border border-light-outline-variant font-label text-label-md text-navy hover:bg-ice transition-colors cursor-pointer whitespace-nowrap"
              >
                Switch Account
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (view === 'history') {
      return (
        <ComplaintHistoryPage
          user={activeUser}
          dataSource={dataSource}
          tickets={activeTickets}
          loading={firestoreLoading}
          firestoreError={firestoreError}
          studentReportCount={studentReportCount}
          adminQueueCount={adminQueueCount}
          onNavigate={navigate}
          onSignOut={handleSignOut}
        />
      );
    }

    if (view === 'admin') {
      return (
        <AdminDashboard
          user={activeUser}
          dataSource={dataSource}
          tickets={activeTickets}
          loading={firestoreLoading}
          firestoreError={firestoreError}
          studentReportCount={studentReportCount}
          adminQueueCount={adminQueueCount}
          onNavigate={navigate}
          onSignOut={handleSignOut}
          onUpdateTicket={handleUpdateTicket}
        />
      );
    }

    if (view === 'management') {
      return (
        <ManagementDashboard
          user={activeUser}
          dataSource={dataSource}
          analytics={analytics}
          loading={firestoreLoading}
          firestoreError={firestoreError}
          studentReportCount={studentReportCount}
          adminQueueCount={adminQueueCount}
          onNavigate={navigate}
          onSignOut={handleSignOut}
        />
      );
    }

    if (view === 'details') {
      const activeTicket = selectedTicketId
        ? activeTickets.find((t) => t.id === selectedTicketId) || null
        : activeTickets[0] || null;
      return (
        <ComplaintDetailsPage
          user={activeUser}
          dataSource={dataSource}
          ticket={activeTicket}
          returnView={
            canRoleAccessView(effectiveRole, returnView)
              ? returnView
              : getDefaultPortalForRole(effectiveRole)
          }
          studentReportCount={studentReportCount}
          adminQueueCount={adminQueueCount}
          onNavigate={navigate}
          onSignOut={handleSignOut}
          onAddNote={handleAddNote}
        />
      );
    }

    return (
      <StudentDashboard
        user={activeUser}
        dataSource={dataSource}
        tickets={activeTickets}
        loading={firestoreLoading}
        firestoreError={firestoreError}
        studentReportCount={studentReportCount}
        adminQueueCount={adminQueueCount}
        onNavigate={navigate}
        onSignOut={handleSignOut}
        onCreateTicket={handleCreateTicket}
      />
    );
  };

  const transitionKey = view === 'details' ? `details-${selectedTicketId}` : view;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        <motion.div
          key={transitionKey}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
          {renderContent()}
        </motion.div>
      </AnimatePresence>
    </MotionConfig>
  );
}
