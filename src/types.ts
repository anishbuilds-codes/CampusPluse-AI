export type UserRole = 'student' | 'admin' | 'management';

export type TicketStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Assigned'
  | 'In Progress'
  | 'Resolved'
  | 'Rejected';

export const COMPLAINT_STATUSES: readonly TicketStatus[] = [
  'Submitted',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
  'Rejected',
] as const;

export type TicketPriority = 'Critical' | 'High' | 'Medium' | 'Low';
export type AiSuggestedPriority = 'Low' | 'Medium' | 'High';
export type AiImageStatus = 'clear' | 'unclear' | 'not_provided';

export const COMPLAINT_CATEGORIES = [
  'Electrical',
  'Plumbing',
  'Classroom Maintenance',
  'Laboratory Equipment',
  'Internet and Wi-Fi',
  'Cleanliness',
  'Security',
  'Other',
] as const;

export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export type DataSourceMode = 'demo' | 'firestore';

export type AppView =
  | 'landing'
  | 'auth'
  | 'student'
  | 'history'
  | 'admin'
  | 'management'
  | 'details';

export interface UserProfile {
  uid?: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
  subtitle: string;
  avatarUrl?: string;
  initials: string;
  createdAt?: string;
  isDemo?: boolean;
}

export interface DepartmentRecord {
  departmentId: string;
  departmentName: string;
  assignedAdminIds: string[];
}

export interface NotificationRecord {
  notificationId: string;
  userId: string;
  message: string;
  read: boolean;
  createdAt: string;
  createdAtMs?: number;
}

export interface StatusHistoryEntry {
  id?: string;
  title: string;
  timestamp: string;
}

export interface ResolutionNote {
  id: string;
  author: string;
  role: string;
  timestamp: string;
  content: string;
}

export interface ComplaintTicket {
  id: string;
  complaintId: string;
  studentId?: string;
  title: string;
  description: string;
  imageUrl?: string;
  imageStoragePath?: string;
  location: string;
  building: string;
  reporterName: string;
  category: string;
  suggestedPriority: TicketPriority;
  confirmedPriority: TicketPriority;
  priority: TicketPriority;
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
  assignedDepartment: string;
  department: string;
  status: TicketStatus;
  duplicatesCount: number;
  linkedDuplicateId?: string;
  aiDuplicateIds?: string[];
  aiDuplicateExplanation?: string;
  photoUrl?: string;
  photoName?: string;
  photoMeta?: string;
  assignedTechnician: string;
  targetSla: string;
  createdAt: string;
  createdAtIso?: string;
  updatedAtIso?: string;
  updatedAtLabel: string;
  resolutionNotes: ResolutionNote[];
  statusHistory: StatusHistoryEntry[];
  dataSource: DataSourceMode;
}

export interface DuplicateMatchSummary {
  complaintId: string;
  title: string;
  location: string;
  category: string;
  status: string;
  createdAt: string;
  reason: string;
}

export interface DuplicateDetectionResult {
  possibleDuplicateIds: string[];
  explanation: string;
  matches: DuplicateMatchSummary[];
  checkedCandidateCount: number;
}

export interface AiTriageResult {
  category: string;
  priority: AiSuggestedPriority;
  locationHint: string;
  summary: string;
  explanation: string;
  confidence: number;
  imageStatus: AiImageStatus;
  needsClarification: boolean;
  clarificationQuestion?: string;
  requiresUrgentHumanReview: boolean;
  hazardNotice?: string;
  department?: string;
  possibleDuplicateId?: string;
  possibleDuplicateTitle?: string;
  suggestedTitle?: string;
}

export interface CampusAnalytics {
  totalIssues: number;
  resolvedCount: number;
  pendingCount: number;
  rejectedCount?: number;
  resolvedThisMonth?: number;
  submittedThisMonth?: number;
  currentMonthLabel?: string;
  resolutionRate: number;
  avgResolutionHours: number;
  satisfactionScore: number;
  ratingCount: number;
  monthlyTrends: Array<{
    month: string;
    reported: number;
    resolved: number;
  }>;
  departmentBreakdown: Array<{
    department: string;
    count: number;
    colorClass: string;
  }>;
  categoryBreakdown?: Array<{
    category: string;
    count: number;
    pending: number;
    resolved: number;
  }>;
  departmentPendingBreakdown?: Array<{
    department: string;
    total: number;
    pending: number;
    resolved: number;
  }>;
  locationHotspots?: Array<{
    location: string;
    total: number;
    pending: number;
    highPriority: number;
  }>;
  topRecurring: Array<{
    title: string;
    location: string;
    count: number;
  }>;
}

export interface CampusInsightMetric {
  label: string;
  value: string;
  detail?: string;
  tone?: 'neutral' | 'primary' | 'warning' | 'success' | 'danger';
}

export interface CampusInsightHighlight {
  name: string;
  total: number;
  pending: number;
  resolved: number;
  note?: string;
}

export interface CampusInsightResponse {
  question: string;
  isEmpty: boolean;
  generatedAt: string;
  periodLabel: string;
  aiInterpretation: string;
  supportingMetrics: CampusInsightMetric[];
  highlightsTitle?: string;
  highlights: CampusInsightHighlight[];
  followUpSuggestions: string[];
  datasetSummary: {
    totalComplaints: number;
    pendingCount: number;
    resolvedCount: number;
    rejectedCount: number;
    resolvedThisMonth: number;
    resolutionRate: number;
  };
}
