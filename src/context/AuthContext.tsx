import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, getAuthToken, logOut, signInWithGoogle } from '../lib/firebase';
import type { WorkspaceRole } from '../lib/constants';
import type { WorkspaceSettings } from '../db/schema';

export interface AppUserProfile {
  id: string;
  uid: string;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  primaryRole?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
}

export interface WorkspaceSummary {
  workspaceId: string;
  name: string;
  slug: string;
  organizationType: string;
  country: string;
  website: string | null;
  industry: string | null;
  contactEmail: string | null;
  description: string | null;
  teamSize: string | null;
  accentColor: string;
  logoUrl: string | null;
  settings: WorkspaceSettings;
  role: WorkspaceRole;
  status: string;
}

export interface ToastItem {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export type ActivePortal = 'applicant' | 'company' | null;

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  user: AppUserProfile | null;
  activePortal: ActivePortal;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  loading: boolean;
  error: string | null;
  signIn: () => Promise<void>;
  setCustomSession: (params: {
    token: string;
    user: AppUserProfile;
    portal: 'applicant' | 'company';
    workspaceId?: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  switchWorkspace: (workspaceId: string) => void;
  apiFetch: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  getActiveToken: () => Promise<string>;
  toast: (message: string, kind?: ToastItem['kind']) => void;
  toasts: ToastItem[];
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  // Server-verified custom Bearer token held strictly in memory (never localStorage)
  const [customToken, setCustomToken] = useState<string | null>(null);
  const [activePortal, setActivePortal] = useState<ActivePortal>(null);
  const [user, setUser] = useState<AppUserProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem('easyhiring_active_ws') : null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastItem['kind'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
      setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast],
  );

  const loadWorkspaceSession = useCallback(async (token: string, preferredWorkspaceId?: string) => {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    let data: { error?: string; user?: AppUserProfile; workspaces?: WorkspaceSummary[] } = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Session server returned an unexpected response (${res.status}). Check /api/health.`);
    }
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load workspace session.');
    }
    if (!data.user) {
      throw new Error('Failed to load workspace session.');
    }
    setUser(data.user);
    setWorkspaces(data.workspaces || []);
    setActiveWorkspaceId((prev) => {
      const list: WorkspaceSummary[] = data.workspaces || [];
      if (preferredWorkspaceId && list.some((w) => w.workspaceId === preferredWorkspaceId)) return preferredWorkspaceId;
      if (prev && list.some((w) => w.workspaceId === prev)) return prev;
      return list[0]?.workspaceId ?? null;
    });
    setError(null);
  }, []);

  const loadBackendSession = useCallback(
    async (fbUser: FirebaseUser | null) => {
      if (customToken) {
        setLoading(false);
        return;
      }
      if (!fbUser) {
        setUser(null);
        setWorkspaces([]);
        setActivePortal(null);
        setLoading(false);
        setError(null);
        return;
      }

      try {
        const token = await fbUser.getIdToken();
        await loadWorkspaceSession(token);
        setActivePortal((prev) => prev ?? 'company');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to connect to workspace.');
      } finally {
        setLoading(false);
      }
    },
    [customToken, loadWorkspaceSession],
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      void loadBackendSession(fbUser);
    });
    return () => unsubscribe();
  }, [loadBackendSession]);

  const setCustomSession = useCallback(
    async (params: {
      token: string;
      user: AppUserProfile;
      portal: 'applicant' | 'company';
      workspaceId?: string;
    }) => {
      setCustomToken(params.token);
      setActivePortal(params.portal);
      setUser(params.user);
      setError(null);
      if (params.portal === 'company') {
        await loadWorkspaceSession(params.token, params.workspaceId);
      } else {
        setWorkspaces([]);
        setActiveWorkspaceId(null);
      }
      setLoading(false);
    },
    [loadWorkspaceSession],
  );

  const activeWorkspace =
    workspaces.find((w) => w.workspaceId === activeWorkspaceId) ?? workspaces[0] ?? null;

  const switchWorkspace = useCallback((workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('easyhiring_active_ws', workspaceId);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    if (customToken) {
      if (activePortal === 'company') {
        await loadWorkspaceSession(customToken);
      }
      return;
    }
    await loadBackendSession(auth.currentUser);
  }, [activePortal, customToken, loadBackendSession, loadWorkspaceSession]);

  const signIn = useCallback(async () => {
    setError(null);
    await signInWithGoogle();
  }, []);

  const signOut = useCallback(async () => {
    setCustomToken(null);
    setActivePortal(null);
    await logOut().catch(() => undefined);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('easyhiring_active_ws');
    }
  }, []);

  const getActiveToken = useCallback(async (): Promise<string> => {
    return customToken || (await getAuthToken());
  }, [customToken]);

  const apiFetch = useCallback(
    async <T = unknown>(path: string, init: RequestInit = {}): Promise<T> => {
      const token = await getActiveToken();
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      if (activePortal !== 'applicant' && activeWorkspace?.workspaceId && !headers.has('x-workspace-id')) {
        headers.set('x-workspace-id', activeWorkspace.workspaceId);
      }
      if (typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(path, { ...init, headers });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Request failed (${res.status})`);
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        return res.json() as Promise<T>;
      }
      return (await res.text()) as unknown as T;
    },
    [activePortal, activeWorkspace?.workspaceId, getActiveToken],
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user,
        activePortal,
        workspaces,
        activeWorkspace,
        loading,
        error,
        signIn,
        setCustomSession,
        signOut,
        refreshSession,
        switchWorkspace,
        apiFetch,
        getActiveToken,
        toast,
        toasts,
        dismissToast,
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
