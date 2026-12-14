import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase/client';
import { ensureUserProfile, LOCAL_GUEST_UID, updateUserProfile } from '../services/firestoreService';
import type { UserProfile } from '../types/nexus';

const LOCAL_GUEST_USER = {
  uid: LOCAL_GUEST_UID,
  displayName: 'Thinker',
  email: '',
  photoURL: '',
} as unknown as User;

interface AuthContextValue {
  authReady: boolean;
  isGuest: boolean;
  user: User;
  profile: UserProfile | null;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updateProfileSettings: (
    updates: Partial<
      Pick<
        UserProfile,
        | 'displayName'
        | 'preferredCategories'
        | 'pomodoroFocusMins'
        | 'pomodoroShortBreakMins'
        | 'pomodoroLongBreakMins'
        | 'searchEnginePreference'
      >
    >,
  ) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(true);
  const [user, setUser] = useState<User>(LOCAL_GUEST_USER);
  const [isGuest, setIsGuest] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const loadProfile = useCallback(async (u: User) => {
    try {
      const p = await ensureUserProfile(u);
      setProfile(p);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to initialize workspace profile.');
    }
  }, []);

  useEffect(() => {
    void loadProfile(LOCAL_GUEST_USER);
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        setUser(nextUser);
        setIsGuest(false);
        await loadProfile(nextUser);
      } else {
        setUser(LOCAL_GUEST_USER);
        setIsGuest(true);
        await loadProfile(LOCAL_GUEST_USER);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [loadProfile]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    if (auth.currentUser) {
      await signOut(auth);
    }
    setUser(LOCAL_GUEST_USER);
    setIsGuest(true);
    await loadProfile(LOCAL_GUEST_USER);
  }, [loadProfile]);

  const updateProfileSettings = useCallback(
    async (
      updates: Partial<
        Pick<
          UserProfile,
          | 'displayName'
          | 'preferredCategories'
          | 'pomodoroFocusMins'
          | 'pomodoroShortBreakMins'
          | 'pomodoroLongBreakMins'
          | 'searchEnginePreference'
        >
      >,
    ) => {
      await updateUserProfile(user.uid, updates);
      setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
    },
    [user],
  );

  const refreshProfile = useCallback(async () => {
    await loadProfile(user);
  }, [user, loadProfile]);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        isGuest,
        user,
        profile,
        authError,
        signingIn,
        signInWithGoogle,
        signOutUser,
        updateProfileSettings,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
