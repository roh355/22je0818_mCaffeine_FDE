import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authSessionSchema, type AuthSession, type LoginInput } from '@po/contracts';
import {
  apiRequest,
  ApiError,
  errorMessage,
  rawRequest,
  refreshAuthentication,
  withSessionLock,
} from '../../lib/http.js';
import { AuthContext } from './auth-context.js';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const epoch = useRef(0);
  const identity = useRef<string | undefined>(undefined);
  const channel = useRef<BroadcastChannel | null>(null);
  const queryClient = useQueryClient();

  const acceptSession = useCallback(
    (value: AuthSession | null) => {
      const nextIdentity = value
        ? `${value.user.id}:${value.user.status}:${[...value.user.roles].sort().join(',')}`
        : undefined;
      if (identity.current !== nextIdentity) queryClient.clear();
      identity.current = nextIdentity;
      setSession(value);
      setVerificationError(null);
      setLoading(false);
    },
    [queryClient],
  );

  const checkSession = useCallback(async () => {
    const started = epoch.current;
    try {
      const value = authSessionSchema.parse(await apiRequest('/api/auth/me'));
      if (started === epoch.current) acceptSession(value);
    } catch (error) {
      if (started !== epoch.current) return;
      if (error instanceof ApiError && error.status === 401) acceptSession(null);
      else {
        setVerificationError(errorMessage(error));
        setLoading(false);
      }
    }
  }, [acceptSession]);

  useEffect(() => {
    void checkSession();
    const ended = () => {
      epoch.current++;
      acceptSession(null);
    };
    const updated = (event: Event) => acceptSession((event as CustomEvent<AuthSession>).detail);
    const check = () => {
      if (document.visibilityState === 'visible') void checkSession();
    };
    const interval = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('po:session-ended', ended);
    window.addEventListener('po:session-updated', updated);
    window.addEventListener('po:session-check', check);
    const broadcast =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('po-auth') : null;
    channel.current = broadcast;
    if (broadcast)
      broadcast.onmessage = (event: MessageEvent<unknown>) => {
        epoch.current++;
        if (event.data === 'logout') acceptSession(null);
        else void checkSession();
      };
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('po:session-ended', ended);
      window.removeEventListener('po:session-updated', updated);
      window.removeEventListener('po:session-check', check);
      broadcast?.close();
      channel.current = null;
    };
  }, [acceptSession, checkSession]);

  useEffect(() => {
    if (!session) return;
    const delay = Math.max(1_000, Date.parse(session.accessExpiresAt) - Date.now() - 60_000);
    const timer = window.setTimeout(() => {
      void refreshAuthentication().catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) {
          epoch.current++;
          acceptSession(null);
        } else setVerificationError(errorMessage(error));
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [session, acceptSession]);

  async function login(input: LoginInput) {
    epoch.current++;
    const value = await withSessionLock(async () =>
      authSessionSchema.parse(
        await rawRequest('/api/auth/login', { method: 'POST', body: JSON.stringify(input) }),
      ),
    );
    acceptSession(value);
    channel.current?.postMessage('login');
  }
  async function logout() {
    epoch.current++;
    await withSessionLock(async () => {
      await rawRequest('/api/auth/logout', { method: 'POST' });
    });
    queryClient.clear();
    acceptSession(null);
    channel.current?.postMessage('logout');
  }

  return (
    <AuthContext.Provider
      value={{ session, loading, verificationError, checkSession, login, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}
