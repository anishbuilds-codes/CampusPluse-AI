import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import {
  COMPLAINT_CATEGORIES,
  type AiImageStatus,
  type CampusAnalytics,
  type ComplaintTicket,
  type DepartmentRecord,
  type NotificationRecord,
  type ResolutionNote,
  type StatusHistoryEntry,
  type TicketPriority,
  type TicketStatus,
  type UserRole,
} from '../types';

export const MAX_COMPLAINT_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
export const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

export function validateComplaintImageFile(file: File | null | undefined): string | null {
  if (!file) {
    return 'Please upload a photograph (JPG, JPEG, PNG, or WEBP, max 5 MB).';
  }
  const lowerName = file.name.toLowerCase();
  const hasValidExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasValidMime = ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase());
  if (!hasValidExt || (file.type && !hasValidMime)) {
    return 'Unsupported image format. Only JPG, JPEG, PNG, and WEBP files are allowed.';
  }
  if (file.size <= 0) {
    return 'The selected image file is empty. Please choose a valid image.';
  }
  if (file.size > MAX_COMPLAINT_IMAGE_BYTES) {
    return `Image size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 5 MB limit.`;
  }
  return null;
}

export function generateUniqueComplaintId(): string {
  const timePart = Date.now().toString(36).toUpperCase().slice(-6);
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()
      : Math.random().toString(36).slice(2, 8).toUpperCase();
  return `CP-${timePart}-${randomPart}`;
}

const BOOTSTRAP_ADMIN_EMAIL = 'banerjeeanish015@gmail.com';

export interface ManagedUserRecord {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
}

function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
    const date = (ts as Timestamp).toDate();
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return String(ts);
}

function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function sanitizeStorageFileName(fileName: string): string {
  const parts = fileName.trim().split('.');
  const rawExt = (parts.length > 1 ? parts.pop() : 'jpg')?.toLowerCase() || 'jpg';
  const ext = ['jpg', 'jpeg', 'png', 'webp'].includes(rawExt) ? rawExt : 'jpg';
  const baseName = parts
    .join('_')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 60) || 'evidence';
  return `${Date.now()}_${baseName}.${ext}`;
}

export interface StorageAvailabilityStatus {
  available: boolean;
  reason?: string;
}

let cachedStorageAvailability: StorageAvailabilityStatus | null = null;
let inflightStorageCheck: Promise<StorageAvailabilityStatus> | null = null;

export async function checkStorageAvailability(): Promise<StorageAvailabilityStatus> {
  if (cachedStorageAvailability) {
    return cachedStorageAvailability;
  }
  if (!storage) {
    cachedStorageAvailability = {
      available: false,
      reason:
        'Firebase Storage is unavailable in this project. Photo uploads are disabled; complaints save directly to Cloud Firestore.',
    };
    return cachedStorageAvailability;
  }
  if (inflightStorageCheck) {
    return inflightStorageCheck;
  }

  inflightStorageCheck = (async () => {
    try {
      const resp = await fetch('/api/storage/status');
      if (!resp.ok) {
        return {
          available: false,
          reason:
            'Firebase Storage is unavailable right now. Photo uploads are disabled; complaints save directly to Cloud Firestore.',
        };
      }
      const data = (await resp.json()) as { available?: unknown; reason?: unknown };
      const status: StorageAvailabilityStatus = {
        available: Boolean(data.available),
        reason: typeof data.reason === 'string' ? data.reason : undefined,
      };
      cachedStorageAvailability = status;
      return status;
    } catch {
      return {
        available: false,
        reason:
          'Firebase Storage could not be verified. Photo uploads are disabled; complaints save directly to Cloud Firestore.',
      };
    } finally {
      inflightStorageCheck = null;
    }
  })();

  return inflightStorageCheck;
}

export async function uploadComplaintImageToStorage(
  studentId: string,
  complaintId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ imageUrl: string; imageStoragePath: string }> {
  if (!storage) {
    throw new Error(
      'Firebase Storage is unavailable in this project. Remove the photograph and submit your complaint using text, category, and location.',
    );
  }

  const validationError = validateComplaintImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const safeName = sanitizeStorageFileName(file.name);
  const imageStoragePath = `complaints/${studentId}/${complaintId}/${safeName}`;
  const storageRef = ref(storage, imageStoragePath);
  const contentType = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type || 'image/jpeg';

  return new Promise((resolve, reject) => {
    const uploadTask = uploadBytesResumable(storageRef, file, { contentType });

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0) {
          const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress?.(pct);
        }
      },
      (error) => {
        const code = (error as { code?: string })?.code || '';
        if (code === 'storage/unauthorized') {
          reject(
            new Error(
              'Firebase Storage denied the image upload. Verify you are signed in with a verified email and that Storage security rules allow uploads to /complaints/{uid}.',
            ),
          );
          return;
        }
        if (code === 'storage/canceled') {
          reject(new Error('Image upload was canceled before completion.'));
          return;
        }
        reject(
          new Error(
            error instanceof Error
              ? `Image upload to Firebase Storage failed: ${error.message}`
              : 'Image upload to Firebase Storage failed.',
          ),
        );
      },
      async () => {
        try {
          const imageUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve({ imageUrl, imageStoragePath });
        } catch (err) {
          reject(
            new Error(
              err instanceof Error
                ? `Uploaded image could not generate download URL: ${err.message}`
                : 'Failed to retrieve Firebase Storage download URL.',
            ),
          );
        }
      },
    );
  });
}

export async function verifyServerSession(idToken: string): Promise<UserRole | null> {
  try {
    const res = await fetch('/api/auth/session', {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { role?: UserRole };
    if (data.role === 'admin' || data.role === 'management' || data.role === 'student') {
      return data.role;
    }
    return null;
  } catch {
    return null;
  }
}

export async function authorizePortalOnServer(
  idToken: string,
  portal: 'student' | 'history' | 'admin' | 'management',
): Promise<{ authorized: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/dashboard/${portal}`, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (res.ok) {
      return { authorized: true };
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return {
      authorized: false,
      error: data.error || `Server denied access to ${portal} portal (HTTP ${res.status}).`,
    };
  } catch {
    return {
      authorized: false,
      error: 'Unable to verify dashboard authorization with the server.',
    };
  }
}

export async function syncFirebaseUserProfile(
  uid: string,
  name: string,
  email: string,
  preferredDepartment?: string,
): Promise<{ role: UserRole; department: string }> {
  const userPath = `users/${uid}`;
  const staffRolePath = `staffRoles/${uid}`;

  let resolvedRole: UserRole = 'student';
  let resolvedDepartment = preferredDepartment?.trim() || 'Computer Science';

  try {
    const staffSnap = await getDoc(doc(db, 'staffRoles', uid));
    if (staffSnap.exists()) {
      const staffData = staffSnap.data();
      if (staffData.role === 'admin' || staffData.role === 'management') {
        resolvedRole = staffData.role;
      }
    }
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.GET, staffRolePath);
    }
  }

  const isOwnerAdmin =
    auth.currentUser?.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL &&
    Boolean(auth.currentUser?.emailVerified);

  if (isOwnerAdmin) {
    resolvedRole = 'admin';
    resolvedDepartment = preferredDepartment?.trim() || 'Campus Operations';
  }

  if (!auth.currentUser?.emailVerified) {
    return { role: resolvedRole, department: resolvedDepartment };
  }

  try {
    const userRef = doc(db, 'users', uid);
    const existingSnap = await getDoc(userRef);

    if (!existingSnap.exists()) {
      // Public accounts always create role: 'student'; only bootstrapped/verified admin creates 'admin'.
      await setDoc(userRef, {
        uid,
        name: clampStr(name || 'Campus Member', 100),
        email: clampStr(email || 'member@university.edu', 200),
        role: isOwnerAdmin ? 'admin' : 'student',
        department: clampStr(resolvedDepartment, 100),
        createdAt: serverTimestamp(),
      });
    } else {
      const existingData = existingSnap.data();
      resolvedDepartment =
        typeof existingData.department === 'string' && existingData.department.trim()
          ? existingData.department
          : resolvedDepartment;

      const cleanName = clampStr(name || String(existingData.name || 'Campus Member'), 100);
      const shouldSyncAdminRole = resolvedRole === 'admin' && existingData.role !== 'admin';
      if (cleanName !== existingData.name || shouldSyncAdminRole) {
        await updateDoc(userRef, {
          name: cleanName,
          department: clampStr(resolvedDepartment, 100),
          ...(shouldSyncAdminRole ? { role: 'admin' } : {}),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  return { role: resolvedRole, department: resolvedDepartment };
}

export async function fetchAllUsersForAdmin(): Promise<ManagedUserRecord[]> {
  const usersPath = 'users';
  try {
    const snap = await getDocs(query(collection(db, usersPath), limit(50)));
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const roleVal = d.role;
      const safeRole: UserRole =
        roleVal === 'admin' || roleVal === 'management' ? roleVal : 'student';
      return {
        uid: String(d.uid || docSnap.id),
        name: String(d.name || 'Campus User'),
        email: String(d.email || ''),
        role: safeRole,
        department: String(d.department || 'General'),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, usersPath);
  }
}

export function toDepartmentIdSlug(departmentName: string): string {
  return departmentName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

export async function assignUserRoleInFirestore(
  idToken: string,
  targetUid: string,
  newRole: UserRole,
  department?: string,
): Promise<void> {
  const cleanTargetUid = clampStr(targetUid, 128);
  if (!cleanTargetUid || !/^[a-zA-Z0-9_-]+$/.test(cleanTargetUid)) {
    throw new Error('Invalid target user UID.');
  }
  if (!idToken) {
    throw new Error('Administrator authentication token is required to assign roles.');
  }

  const resp = await fetch('/api/admin/assign-role', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      targetUid: cleanTargetUid,
      role: newRole,
      department: department?.trim() || undefined,
    }),
  });

  if (!resp.ok) {
    const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || `Server rejected role update (HTTP ${resp.status}).`,
    );
  }
}

export function subscribeToDepartments(
  onDepartments: (departments: DepartmentRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const colPath = 'departments';
  const q = query(collection(db, colPath), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const items: DepartmentRecord[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const assignedAdminIds = Array.isArray(d.assignedAdminIds)
          ? d.assignedAdminIds.filter(
              (id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id),
            )
          : [];
        return {
          departmentId: String(d.departmentId || docSnap.id),
          departmentName: String(d.departmentName || docSnap.id),
          assignedAdminIds,
        };
      });
      items.sort((a, b) => a.departmentName.localeCompare(b.departmentName));
      onDepartments(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function saveDepartmentInFirestore(
  departmentName: string,
  assignedAdminIds: string[],
  existingDepartmentId?: string,
): Promise<DepartmentRecord> {
  const cleanName = clampStr(departmentName, 80);
  if (cleanName.length < 2) {
    throw new Error('Department name must be at least 2 characters.');
  }
  const departmentId = existingDepartmentId
    ? clampStr(existingDepartmentId, 128)
    : toDepartmentIdSlug(cleanName);
  if (!departmentId || !/^[a-zA-Z0-9_-]+$/.test(departmentId)) {
    throw new Error('Department ID must contain alphanumeric characters.');
  }

  const cleanAdmins = Array.from(
    new Set(
      assignedAdminIds
        .map((id) => clampStr(id, 128))
        .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id)),
    ),
  ).slice(0, 30);

  const deptPath = `departments/${departmentId}`;
  const record: DepartmentRecord = {
    departmentId,
    departmentName: cleanName,
    assignedAdminIds: cleanAdmins,
  };

  try {
    await setDoc(doc(db, 'departments', departmentId), record);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, deptPath);
  }
  return record;
}

export async function deleteDepartmentInFirestore(departmentId: string): Promise<void> {
  const cleanId = clampStr(departmentId, 128);
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    throw new Error('Invalid department ID.');
  }
  const deptPath = `departments/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'departments', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, deptPath);
  }
}

export function subscribeToUserNotifications(
  uid: string,
  onNotifications: (notifications: NotificationRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const colPath = 'notifications';
  const q = query(collection(db, colPath), where('userId', '==', uid), limit(30));

  return onSnapshot(
    q,
    (snap) => {
      const items: NotificationRecord[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdTs = d.createdAt as Timestamp | undefined;
        const createdAtMs =
          createdTs && typeof createdTs === 'object' && 'toMillis' in createdTs
            ? createdTs.toMillis()
            : Date.now();
        return {
          notificationId: String(d.notificationId || docSnap.id),
          userId: String(d.userId || uid),
          message: String(d.message || ''),
          read: Boolean(d.read),
          createdAt: formatTimestamp(d.createdAt),
          createdAtMs,
        };
      });
      items.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onNotifications(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function createNotificationInFirestore(
  userId: string,
  message: string,
): Promise<string> {
  const cleanUid = clampStr(userId, 128);
  const cleanMessage = clampStr(message, 500);
  if (!cleanUid || !/^[a-zA-Z0-9_-]+$/.test(cleanUid)) {
    throw new Error('Invalid notification userId.');
  }
  if (cleanMessage.length < 2) {
    throw new Error('Notification message cannot be empty.');
  }

  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  const notificationId = `notif-${Date.now().toString(36)}-${randomPart}`;
  const notifPath = `notifications/${notificationId}`;

  try {
    await setDoc(doc(db, 'notifications', notificationId), {
      notificationId,
      userId: cleanUid,
      message: cleanMessage,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, notifPath);
  }
  return notificationId;
}

export async function markNotificationReadInFirestore(
  notificationId: string,
): Promise<void> {
  const cleanId = clampStr(notificationId, 128);
  if (!cleanId) return;
  const notifPath = `notifications/${cleanId}`;
  try {
    await updateDoc(doc(db, 'notifications', cleanId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, notifPath);
  }
}

export async function markAllNotificationsReadInFirestore(
  notificationIds: string[],
): Promise<void> {
  const uniqueIds = Array.from(new Set(notificationIds.filter(Boolean))).slice(0, 30);
  await Promise.all(uniqueIds.map((id) => markNotificationReadInFirestore(id)));
}

export function subscribeToFirestoreComplaints(
  uid: string,
  role: UserRole,
  onTickets: (tickets: ComplaintTicket[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const collectionPath = 'complaints';
  const colRef = collection(db, collectionPath);

  // Students query only their own reports (studentId == uid); staff query campus-wide.
  const q =
    role === 'admin' || role === 'management'
      ? query(colRef, orderBy('createdAt', 'desc'), limit(50))
      : query(colRef, where('studentId', '==', uid), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const mappedWithSortKey = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const suggestedPriority = (d.suggestedPriority as TicketPriority) || 'Medium';
        const confirmedPriority = (d.confirmedPriority as TicketPriority) || suggestedPriority;
        const rawStatus = String(d.status || 'Submitted');
        const status: TicketStatus =
          rawStatus === 'Pending Review'
            ? 'Under Review'
            : (rawStatus as TicketStatus);
        const assignedDepartment = String(
          d.assignedDepartment || d.category || 'Classroom Maintenance',
        );
        const location = String(d.location || '');
        const building = location.split('·')[0]?.trim() || location;
        const imageUrl =
          typeof d.imageUrl === 'string' && d.imageUrl.trim() ? d.imageUrl : undefined;
        const imageStoragePath =
          typeof d.imageStoragePath === 'string' && d.imageStoragePath.trim()
            ? d.imageStoragePath
            : undefined;

        const rawNotes = Array.isArray(d.resolutionNotes) ? d.resolutionNotes : [];
        const resolutionNotes: ResolutionNote[] = rawNotes
          .filter(
            (item): item is Record<string, unknown> => typeof item === 'object' && item !== null,
          )
          .map((n, idx) => ({
            id: String(n.id || `note-${idx}`),
            author: String(n.author || 'Operations Staff'),
            role: String(n.role || 'Staff'),
            timestamp: String(n.timestamp || 'Just now'),
            content: String(n.content || ''),
          }));

        const createdTs = d.createdAt as Timestamp | undefined;
        const updatedTs = d.updatedAt as Timestamp | undefined;
        const createdAtIso =
          createdTs && typeof createdTs === 'object' && 'toDate' in createdTs
            ? createdTs.toDate().toISOString()
            : undefined;
        const updatedAtIso =
          updatedTs && typeof updatedTs === 'object' && 'toDate' in updatedTs
            ? updatedTs.toDate().toISOString()
            : undefined;
        // Pending serverTimestamp() snapshots have null createdAt locally; keep them at the top immediately
        const sortMs =
          createdTs && typeof createdTs === 'object' && 'toMillis' in createdTs
            ? createdTs.toMillis()
            : Date.now();

        const complaintId = String(d.complaintId || docSnap.id);
        const extractedFileName = imageStoragePath
          ? imageStoragePath.split('/').pop()
          : imageUrl
            ? decodeURIComponent(imageUrl.split('?')[0].split('/').pop() || 'evidence.jpg')
                .split('/')
                .pop()
            : undefined;

        const aiImageStatus: AiImageStatus | undefined =
          d.aiImageStatus === 'clear' ||
          d.aiImageStatus === 'unclear' ||
          d.aiImageStatus === 'not_provided'
            ? d.aiImageStatus
            : undefined;

        const aiDuplicateIds = Array.isArray(d.aiDuplicateIds)
          ? d.aiDuplicateIds
              .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
              .slice(0, 10)
          : undefined;
        const aiDuplicateExplanation =
          typeof d.aiDuplicateExplanation === 'string' && d.aiDuplicateExplanation.trim()
            ? d.aiDuplicateExplanation
            : undefined;
        const derivedDupCount = Math.max(
          Number(d.duplicatesCount || 0),
          aiDuplicateIds?.length || 0,
        );

        const ticket: ComplaintTicket = {
          id: complaintId,
          complaintId,
          studentId: String(d.studentId || ''),
          title: String(d.title || 'Campus Issue'),
          description: String(d.description || ''),
          imageUrl,
          imageStoragePath,
          location,
          building,
          reporterName: String(d.reporterName || 'Campus Student'),
          category: String(d.category || assignedDepartment),
          suggestedPriority,
          confirmedPriority,
          priority: confirmedPriority,
          aiConfidence: typeof d.aiConfidence === 'number' ? d.aiConfidence : 0,
          aiExplanation: String(
            d.aiExplanation ||
              `Assigned to ${assignedDepartment} (${confirmedPriority} priority).`,
          ),
          aiSuggestedCategory:
            typeof d.aiSuggestedCategory === 'string' && d.aiSuggestedCategory.trim()
              ? d.aiSuggestedCategory
              : undefined,
          aiLocationHint:
            typeof d.aiLocationHint === 'string' ? d.aiLocationHint : undefined,
          aiSummary:
            typeof d.aiSummary === 'string' && d.aiSummary.trim()
              ? d.aiSummary
              : undefined,
          aiImageStatus,
          aiNeedsClarification:
            typeof d.aiNeedsClarification === 'boolean'
              ? d.aiNeedsClarification
              : undefined,
          aiClarificationPrompt:
            typeof d.aiClarificationPrompt === 'string' && d.aiClarificationPrompt.trim()
              ? d.aiClarificationPrompt
              : undefined,
          aiUrgentReview:
            typeof d.aiUrgentReview === 'boolean' ? d.aiUrgentReview : undefined,
          aiHazardNote:
            typeof d.aiHazardNote === 'string' && d.aiHazardNote.trim()
              ? d.aiHazardNote
              : undefined,
          assignedDepartment,
          department: assignedDepartment,
          status,
          duplicatesCount: derivedDupCount,
          aiDuplicateIds,
          aiDuplicateExplanation,
          photoUrl: imageUrl,
          photoName: extractedFileName || 'evidence.jpg',
          photoMeta: imageUrl ? formatTimestamp(d.createdAt) : undefined,
          assignedTechnician: String(d.assignedTechnician || 'Pending Assignment'),
          targetSla: String(d.targetSla || '12.0 Hours'),
          createdAt: formatTimestamp(d.createdAt),
          createdAtIso,
          updatedAtIso,
          updatedAtLabel: formatTimestamp(d.updatedAt),
          resolutionNotes: [...resolutionNotes].reverse(),
          statusHistory: [],
          dataSource: 'firestore',
        };
        return { ticket, sortMs };
      });

      mappedWithSortKey.sort((a, b) => b.sortMs - a.sortMs);
      onTickets(mappedWithSortKey.map((item) => item.ticket));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeToComplaintHistory(
  complaintId: string,
  onHistory: (entries: StatusHistoryEntry[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const historyPath = `complaints/${complaintId}/history`;
  const q = query(collection(db, historyPath), orderBy('createdAt', 'desc'), limit(50));

  return onSnapshot(
    q,
    (histSnap) => {
      const entries = histSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          title: String(d.title || 'Status updated'),
          timestamp: formatTimestamp(d.createdAt),
        };
      });
      onHistory(entries);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, historyPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function createComplaintInFirestore(
  studentId: string,
  reporterName: string,
  input: {
    title: string;
    description: string;
    location: string;
    category: string;
    assignedDepartment?: string;
    suggestedPriority: TicketPriority;
    aiExplanation: string;
    aiConfidence: number;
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
  },
): Promise<{ complaintId: string; imageUrl: string; imageStoragePath?: string }> {
  if (!auth.currentUser || auth.currentUser.uid !== studentId) {
    throw new Error('You must be signed in with Firebase to submit a complaint.');
  }
  if (!auth.currentUser.emailVerified) {
    throw new Error(
      'Please verify your email address (or sign in with Google) before submitting to Cloud Firestore.',
    );
  }

  const cleanTitle = clampStr(input.title, 160);
  const cleanDescription = clampStr(input.description, 2000);
  const cleanLocation = clampStr(input.location, 160);
  const cleanCategory = clampStr(input.category, 60);

  if (cleanTitle.length < 3) {
    throw new Error('Complaint title must be at least 3 characters.');
  }
  if (cleanDescription.length < 5) {
    throw new Error('Detailed description must be at least 5 characters.');
  }
  if (cleanLocation.length < 2) {
    throw new Error('Campus location must be at least 2 characters.');
  }
  if (!COMPLAINT_CATEGORIES.includes(cleanCategory as (typeof COMPLAINT_CATEGORIES)[number])) {
    throw new Error('Please choose a valid campus department / category.');
  }

  if (input.imageFile) {
    const imageValidationError = validateComplaintImageFile(input.imageFile);
    if (imageValidationError) {
      throw new Error(imageValidationError);
    }
  }

  const complaintId = generateUniqueComplaintId();
  const complaintPath = `complaints/${complaintId}`;

  // 1. If a photograph is attached, upload it to Firebase Storage first
  let imageUrl = '';
  let imageStoragePath: string | undefined;
  if (input.imageFile) {
    const uploaded = await uploadComplaintImageToStorage(
      studentId,
      complaintId,
      input.imageFile,
      input.onUploadProgress,
    );
    imageUrl = uploaded.imageUrl;
    imageStoragePath = uploaded.imageStoragePath;
  }

  const cleanDepartment = clampStr(input.assignedDepartment || cleanCategory, 60);
  const targetSla =
    input.suggestedPriority === 'Critical'
      ? '2.0 Hours'
      : input.suggestedPriority === 'High'
        ? '4.0 Hours'
        : input.suggestedPriority === 'Low'
          ? '24.0 Hours'
          : '12.0 Hours';

  // Normalize confidence whether passed as 0..1 float (0.91) or 0..100 integer (91)
  const rawConfidence = Number.isFinite(input.aiConfidence) ? input.aiConfidence : 0;
  const normalizedConfidenceInt =
    rawConfidence <= 1 && rawConfidence > 0
      ? Math.round(rawConfidence * 100)
      : Math.max(0, Math.min(100, Math.round(rawConfidence)));

  const duplicateIds = Array.isArray(input.aiDuplicateIds)
    ? input.aiDuplicateIds
        .map((id) => clampStr(id, 32))
        .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id))
        .slice(0, 10)
    : [];

  const payload: Record<string, unknown> = {
    complaintId,
    studentId,
    title: cleanTitle,
    description: cleanDescription,
    imageUrl,
    location: cleanLocation,
    category: cleanCategory,
    suggestedPriority: input.suggestedPriority,
    confirmedPriority: input.suggestedPriority,
    aiExplanation: clampStr(
      input.aiExplanation ||
        `Submitted under ${cleanCategory} with ${input.suggestedPriority} priority.`,
      1000,
    ),
    assignedDepartment: cleanDepartment,
    status: 'Submitted',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    resolutionNotes: [],
    reporterName: clampStr(reporterName || 'Campus Student', 100),
    aiConfidence: normalizedConfidenceInt,
    duplicatesCount: duplicateIds.length,
    assignedTechnician: 'Pending Assignment',
    targetSla,
  };

  if (duplicateIds.length > 0) {
    payload.aiDuplicateIds = duplicateIds;
  }
  if (input.aiDuplicateExplanation?.trim()) {
    payload.aiDuplicateExplanation = clampStr(input.aiDuplicateExplanation, 600);
  }
  if (imageStoragePath) {
    payload.imageStoragePath = imageStoragePath;
  }
  if (input.aiSuggestedCategory?.trim()) {
    payload.aiSuggestedCategory = clampStr(input.aiSuggestedCategory, 60);
  }
  if (input.aiLocationHint !== undefined) {
    payload.aiLocationHint = clampStr(input.aiLocationHint, 160);
  }
  if (input.aiSummary?.trim()) {
    payload.aiSummary = clampStr(input.aiSummary, 500);
  }
  if (input.aiImageStatus) {
    payload.aiImageStatus = input.aiImageStatus;
  }
  if (typeof input.aiNeedsClarification === 'boolean') {
    payload.aiNeedsClarification = input.aiNeedsClarification;
  }
  if (input.aiClarificationPrompt?.trim()) {
    payload.aiClarificationPrompt = clampStr(input.aiClarificationPrompt, 400);
  }
  if (typeof input.aiUrgentReview === 'boolean') {
    payload.aiUrgentReview = input.aiUrgentReview;
  }
  if (input.aiHazardNote?.trim()) {
    payload.aiHazardNote = clampStr(input.aiHazardNote, 400);
  }

  // 2. Persist complaint document in Cloud Firestore; roll back uploaded image if Firestore fails
  try {
    await setDoc(doc(db, 'complaints', complaintId), payload);
  } catch (error) {
    if (imageStoragePath && storage) {
      await deleteObject(ref(storage, imageStoragePath)).catch(() => {});
    }
    handleFirestoreError(error, OperationType.CREATE, complaintPath);
  }

  const historyId = `h-${Date.now()}`;
  const historyPath = `complaints/${complaintId}/history/${historyId}`;
  try {
    await setDoc(doc(db, 'complaints', complaintId, 'history', historyId), {
      actorUid: studentId,
      title: clampStr(`Complaint Submitted by ${reporterName || 'Student'}`, 160),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, historyPath);
  }

  // 3. Write PII-free anonymized summary to /complaintIndex for future duplicate detection
  const building = clampStr(cleanLocation.split('·')[0]?.trim() || cleanLocation, 100) || 'Campus';
  const indexSnippet = clampStr(input.aiSummary?.trim() || cleanDescription, 600);
  try {
    await setDoc(doc(db, 'complaintIndex', complaintId), {
      complaintId,
      title: cleanTitle,
      descriptionSnippet: indexSnippet.length >= 5 ? indexSnippet : cleanDescription,
      category: cleanCategory,
      location: cleanLocation,
      building,
      status: 'Submitted',
      isPublicIndex: true,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking: primary complaint & history are already safely saved
  }

  // 4. Create confirmation notification for the student
  try {
    await createNotificationInFirestore(
      studentId,
      `Complaint ${complaintId} ("${cleanTitle}") submitted under ${cleanCategory}.`,
    );
  } catch {
    // Non-blocking: primary complaint & history are already saved
  }

  return { complaintId, imageUrl, imageStoragePath };
}

export async function updateComplaintTriageInFirestore(
  complaintId: string,
  actorUid: string,
  actorName: string,
  actorRole: string,
  updates: {
    assignedDepartment: string;
    confirmedPriority: TicketPriority;
    suggestedPriority?: TicketPriority;
    studentId?: string;
    status: TicketStatus;
    assignedTechnician?: string;
    resolutionNote?: string;
  },
): Promise<void> {
  const complaintPath = `complaints/${complaintId}`;
  // Note: suggestedPriority is intentionally never modified; only confirmedPriority is updated.
  const updatePayload: Record<string, unknown> = {
    assignedDepartment: clampStr(updates.assignedDepartment, 60),
    confirmedPriority: updates.confirmedPriority,
    status: updates.status,
    updatedAt: serverTimestamp(),
  };

  if (updates.assignedTechnician?.trim()) {
    updatePayload.assignedTechnician = clampStr(updates.assignedTechnician, 100);
  }

  if (updates.resolutionNote?.trim()) {
    updatePayload.resolutionNotes = arrayUnion({
      id: `n-${Date.now()}`,
      author: clampStr(actorName || 'Operations Staff', 100),
      role: clampStr(actorRole || 'Administrator', 80),
      timestamp: new Date().toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      content: clampStr(updates.resolutionNote, 1500),
    });
  }

  try {
    await updateDoc(doc(db, 'complaints', complaintId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, complaintPath);
  }

  const priorityNote =
    updates.suggestedPriority && updates.suggestedPriority !== updates.confirmedPriority
      ? `${updates.confirmedPriority} (Overridden from AI ${updates.suggestedPriority})`
      : updates.confirmedPriority;

  const historyId = `h-${Date.now()}`;
  try {
    await setDoc(doc(db, 'complaints', complaintId, 'history', historyId), {
      actorUid,
      title: clampStr(
        `Updated to ${updates.status} · ${updates.assignedDepartment} (${priorityNote})`,
        160,
      ),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `complaints/${complaintId}/history/${historyId}`,
    );
  }

  // Best-effort sync of status to /complaintIndex so duplicate checks show up-to-date status
  try {
    const idxRef = doc(db, 'complaintIndex', complaintId);
    const idxSnap = await getDoc(idxRef);
    if (idxSnap.exists()) {
      await updateDoc(idxRef, { status: updates.status });
    }
  } catch {
    // Non-blocking for pre-index complaints
  }

  // Notify the reporting student about the status / triage update
  if (updates.studentId?.trim()) {
    try {
      await createNotificationInFirestore(
        updates.studentId.trim(),
        `Complaint ${complaintId} updated to "${updates.status}" (${updates.assignedDepartment} · ${updates.confirmedPriority} priority).`,
      );
    } catch {
      // Non-blocking: complaint & history update already succeeded
    }
  }
}

export async function saveComplaintDuplicateCheckInFirestore(
  complaintId: string,
  duplicateIds: string[],
  explanation: string,
): Promise<void> {
  const complaintPath = `complaints/${complaintId}`;
  const cleanIds = duplicateIds
    .map((id) => clampStr(id, 32))
    .filter((id) => /^[a-zA-Z0-9_-]+$/.test(id) && id !== complaintId)
    .slice(0, 10);

  try {
    await updateDoc(doc(db, 'complaints', complaintId), {
      aiDuplicateIds: cleanIds,
      aiDuplicateExplanation: clampStr(
        explanation ||
          (cleanIds.length > 0
            ? `Flagged ${cleanIds.length} possible duplicate(s) for administrator review.`
            : 'No related recent complaints matched.'),
        600,
      ),
      duplicatesCount: cleanIds.length,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, complaintPath);
  }
}

export async function addResolutionNoteInFirestore(
  complaintId: string,
  authorName: string,
  authorRole: string,
  content: string,
): Promise<void> {
  const complaintPath = `complaints/${complaintId}`;
  const noteEntry: ResolutionNote = {
    id: `n-${Date.now()}`,
    author: clampStr(authorName || 'Campus Member', 100),
    role: clampStr(authorRole || 'Member', 80),
    timestamp: new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    content: clampStr(content, 1500),
  };

  try {
    await updateDoc(doc(db, 'complaints', complaintId), {
      resolutionNotes: arrayUnion(noteEntry),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, complaintPath);
  }
}

export function computeLiveAnalyticsFromTickets(tickets: ComplaintTicket[]): CampusAnalytics {
  const totalIssues = tickets.length;
  const resolvedCount = tickets.filter((t) => t.status === 'Resolved').length;
  const rejectedCount = tickets.filter((t) => t.status === 'Rejected').length;
  const pendingCount = tickets.filter(
    (t) => t.status !== 'Resolved' && t.status !== 'Rejected',
  ).length;
  const resolutionRate =
    totalIssues > 0 ? Number(((resolvedCount / totalIssues) * 100).toFixed(1)) : 0;

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const currentMonthLabel = now.toLocaleString('en-US', { month: 'short', year: 'numeric' });

  let resolvedThisMonth = 0;
  let submittedThisMonth = 0;
  let totalResolutionHours = 0;
  let resolutionSamples = 0;

  // Rolling 6 calendar months ending in currentMonth
  const monthBuckets: Array<{ year: number; monthIdx: number; month: string; reported: number; resolved: number }> = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const d = new Date(currentYear, currentMonth - offset, 1);
    monthBuckets.push({
      year: d.getFullYear(),
      monthIdx: d.getMonth(),
      month: d.toLocaleString('en-US', { month: 'short' }),
      reported: 0,
      resolved: 0,
    });
  }

  const deptStats = new Map<string, { total: number; pending: number; resolved: number }>();
  const categoryStats = new Map<string, { total: number; pending: number; resolved: number }>();
  const locationStats = new Map<
    string,
    { location: string; total: number; pending: number; highPriority: number }
  >();
  const recurringStats = new Map<
    string,
    { title: string; location: string; count: number }
  >();

  for (const t of tickets) {
    const isResolved = t.status === 'Resolved';
    const isPending = t.status !== 'Resolved' && t.status !== 'Rejected';
    const isHigh =
      t.confirmedPriority === 'High' ||
      t.confirmedPriority === 'Critical' ||
      Boolean(t.aiUrgentReview);

    const createdMs = t.createdAtIso ? Date.parse(t.createdAtIso) : NaN;
    const updatedMs = t.updatedAtIso ? Date.parse(t.updatedAtIso) : NaN;

    if (Number.isFinite(createdMs)) {
      const cd = new Date(createdMs);
      if (cd.getFullYear() === currentYear && cd.getMonth() === currentMonth) {
        submittedThisMonth += 1;
      }
      const bucket = monthBuckets.find(
        (b) => b.year === cd.getFullYear() && b.monthIdx === cd.getMonth(),
      );
      if (bucket) {
        bucket.reported += 1;
      }
    }

    if (isResolved) {
      const resolvedMs = Number.isFinite(updatedMs) ? updatedMs : createdMs;
      if (Number.isFinite(resolvedMs)) {
        const rd = new Date(resolvedMs);
        if (rd.getFullYear() === currentYear && rd.getMonth() === currentMonth) {
          resolvedThisMonth += 1;
        }
        const bucket = monthBuckets.find(
          (b) => b.year === rd.getFullYear() && b.monthIdx === rd.getMonth(),
        );
        if (bucket) {
          bucket.resolved += 1;
        }
      }
      if (Number.isFinite(createdMs) && Number.isFinite(updatedMs) && updatedMs >= createdMs) {
        totalResolutionHours += (updatedMs - createdMs) / (1000 * 60 * 60);
        resolutionSamples += 1;
      }
    }

    const deptKey = t.assignedDepartment || t.category || 'Other';
    const prevDept = deptStats.get(deptKey) || { total: 0, pending: 0, resolved: 0 };
    prevDept.total += 1;
    if (isPending) prevDept.pending += 1;
    if (isResolved) prevDept.resolved += 1;
    deptStats.set(deptKey, prevDept);

    const catKey = t.category || 'Other';
    const prevCat = categoryStats.get(catKey) || { total: 0, pending: 0, resolved: 0 };
    prevCat.total += 1;
    if (isPending) prevCat.pending += 1;
    if (isResolved) prevCat.resolved += 1;
    categoryStats.set(catKey, prevCat);

    const locLabel = (t.building || t.location || 'Unspecified Campus Area').trim();
    const locKey = locLabel.toLowerCase();
    const prevLoc = locationStats.get(locKey) || {
      location: locLabel,
      total: 0,
      pending: 0,
      highPriority: 0,
    };
    prevLoc.total += 1;
    if (isPending) prevLoc.pending += 1;
    if (isHigh) prevLoc.highPriority += 1;
    locationStats.set(locKey, prevLoc);

    const recKey = `${t.title.trim().toLowerCase()}|${locKey}`;
    const prevRec = recurringStats.get(recKey) || {
      title: t.title,
      location: locLabel,
      count: 0,
    };
    prevRec.count += 1;
    recurringStats.set(recKey, prevRec);
  }

  const avgResolutionHours =
    resolutionSamples > 0 ? Number((totalResolutionHours / resolutionSamples).toFixed(1)) : 0;

  const colorPalette = [
    'bg-light-primary',
    'bg-royal',
    'bg-light-secondary',
    'bg-navy',
    'bg-light-outline',
  ];

  const departmentPendingBreakdown = Array.from(deptStats.entries())
    .map(([department, counts]) => ({
      department,
      total: counts.total,
      pending: counts.pending,
      resolved: counts.resolved,
    }))
    .sort((a, b) => b.total - a.total || b.pending - a.pending);

  const departmentBreakdown = departmentPendingBreakdown.map((d, idx) => ({
    department: d.department,
    count: d.total,
    colorClass: colorPalette[idx % colorPalette.length],
  }));

  const categoryBreakdown = Array.from(categoryStats.entries())
    .map(([category, counts]) => ({
      category,
      count: counts.total,
      pending: counts.pending,
      resolved: counts.resolved,
    }))
    .sort((a, b) => b.count - a.count || b.pending - a.pending);

  const locationHotspots = Array.from(locationStats.values()).sort(
    (a, b) => b.pending - a.pending || b.highPriority - a.highPriority || b.total - a.total,
  );

  const topRecurring = Array.from(recurringStats.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  return {
    totalIssues,
    resolvedCount,
    pendingCount,
    rejectedCount,
    resolvedThisMonth,
    submittedThisMonth,
    currentMonthLabel,
    resolutionRate,
    avgResolutionHours,
    satisfactionScore: 0,
    ratingCount: 0,
    monthlyTrends: monthBuckets.map(({ month, reported, resolved }) => ({
      month,
      reported,
      resolved,
    })),
    departmentBreakdown,
    categoryBreakdown,
    departmentPendingBreakdown,
    locationHotspots,
    topRecurring,
  };
}
