import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  markAllNotificationsReadInFirestore,
  markNotificationReadInFirestore,
  subscribeToUserNotifications,
  syncFirebaseUserProfile,
  verifyServerSession,
} from '../services/firestoreService';
import type { NotificationRecord, UserProfile, UserRole } from '../types';

interface FirebaseContextValue {
  authReady: boolean;
  roleLoading: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  role: UserRole;
  emailVerified: boolean;
  authBusy: boolean;
  authError: string | null;
  clearAuthError: () => void;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  signInWithGoogle: () => Promise<UserProfile | null>;
  signInWithEmail: (email: string, password: string) => Promise<UserProfile | null>;
  signUpWithEmail: (
    name: string,
    email: string,
    password: string,
    department?: string,
  ) => Promise<UserProfile | null>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshVerificationStatus: () => Promise<boolean>;
  notifications: NotificationRecord[];
  unreadNotificationCount: number;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not enabled in Firebase Console yet. Use "Continue with Google Workspace" or enable Email/Password under Authentication > Sign-in method.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in window was closed before completing authentication.';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Invalid email or password. Please verify your credentials.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this university email already exists. Try signing in instead.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters long.';
  }
  return msg;
}

function buildUserProfile(fbUser: User, role: UserRole, department: string): UserProfile {
  const name = fbUser.displayName || fbUser.email?.split('@')[0] || 'Campus User';
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return {
    uid: fbUser.uid,
    name,
    email: fbUser.email || '',
    role,
    department,
    subtitle:
      role === 'admin'
        ? `Operations Lead · ${department}`
        : role === 'management'
          ? `VP Campus Ops · ${department}`
          : department,
    avatarUrl: fbUser.photoURL || undefined,
    initials: initials || 'CP',
    isDemo: false,
  };
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [roleLoading, setRoleLoading] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole>('student');
  const [emailVerified, setEmailVerified] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  const resolveAndSyncUser = async (
    user: User,
    preferredDepartment?: string,
  ): Promise<UserProfile> => {
    const synced = await syncFirebaseUserProfile(
      user.uid,
      user.displayName || user.email?.split('@')[0] || 'Campus Member',
      user.email || '',
      preferredDepartment,
    );

    // Confirm trusted role from server-side token verification + protected staffRoles record
    let trustedRole = synced.role;
    try {
      const idToken = await user.getIdToken();
      const serverRole = await verifyServerSession(idToken);
      if (serverRole) {
        trustedRole = serverRole;
      }
    } catch {
      // Keep synced Firestore role if token verification call is transient
    }

    setRole(trustedRole);
    const nextProfile = buildUserProfile(user, trustedRole, synced.department);
    setProfile(nextProfile);
    return nextProfile;
  };

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setFirebaseUser(user);
      setEmailVerified(Boolean(user?.emailVerified));
      if (user) {
        setRoleLoading(true);
        try {
          await resolveAndSyncUser(user);
        } catch {
          if (active) {
            setRole('student');
            setProfile(buildUserProfile(user, 'student', 'Computer Science'));
          }
        } finally {
          if (active) {
            setRoleLoading(false);
          }
        }
      } else {
        setProfile(null);
        setRole('student');
        setRoleLoading(false);
      }
      if (active) {
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setNotifications([]);
      return;
    }

    const unsubscribe = subscribeToUserNotifications(
      firebaseUser.uid,
      (items) => {
        setNotifications(items);
      },
      () => {
        // Keep current state safely on transient listener error
      },
    );

    return () => unsubscribe();
  }, [authReady, firebaseUser]);

  const getIdToken = async (forceRefresh = false): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  };

  const signInWithGoogle = async (): Promise<UserProfile | null> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setEmailVerified(Boolean(cred.user.emailVerified));
      return await resolveAndSyncUser(cred.user);
    } catch (err) {
      setAuthError(formatAuthError(err));
      return null;
    } finally {
      setAuthBusy(false);
    }
  };

  const signInWithEmail = async (
    email: string,
    password: string,
  ): Promise<UserProfile | null> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      setEmailVerified(Boolean(cred.user.emailVerified));
      return await resolveAndSyncUser(cred.user);
    } catch (err) {
      setAuthError(formatAuthError(err));
      return null;
    } finally {
      setAuthBusy(false);
    }
  };

  const signUpWithEmail = async (
    name: string,
    email: string,
    password: string,
    department = 'Computer Science',
  ): Promise<UserProfile | null> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Non-blocking
      }
      setEmailVerified(Boolean(cred.user.emailVerified));
      return await resolveAndSyncUser(cred.user, department);
    } catch (err) {
      setAuthError(formatAuthError(err));
      return null;
    } finally {
      setAuthBusy(false);
    }
  };

  const sendPasswordReset = async (email: string): Promise<boolean> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return true;
    } catch (err) {
      setAuthError(formatAuthError(err));
      return false;
    } finally {
      setAuthBusy(false);
    }
  };

  const resendVerificationEmail = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    try {
      await sendEmailVerification(auth.currentUser);
      return true;
    } catch (err) {
      setAuthError(formatAuthError(err));
      return false;
    }
  };

  const refreshVerificationStatus = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const verified = Boolean(auth.currentUser.emailVerified);
    setEmailVerified(verified);
    if (verified) {
      await resolveAndSyncUser(auth.currentUser);
    }
    return verified;
  };

  const signOutUser = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
      setProfile(null);
      setRole('student');
      setEmailVerified(false);
    } finally {
      setAuthBusy(false);
    }
  };

  const unreadNotificationCount = notifications.filter((n) => !n.read).length;

  const markNotificationRead = async (notificationId: string): Promise<void> => {
    await markNotificationReadInFirestore(notificationId);
  };

  const markAllNotificationsRead = async (): Promise<void> => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.notificationId);
    if (unreadIds.length === 0) return;
    await markAllNotificationsReadInFirestore(unreadIds);
  };

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        roleLoading,
        firebaseUser,
        profile,
        role,
        emailVerified,
        authBusy,
        authError,
        clearAuthError: () => setAuthError(null),
        getIdToken,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        refreshVerificationStatus,
        notifications,
        unreadNotificationCount,
        markNotificationRead,
        markAllNotificationsRead,
        signOutUser,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside a FirebaseProvider');
  }
  return ctx;
}
