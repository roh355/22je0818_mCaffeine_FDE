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

const validUntil = (session: AuthSession | null) =>
  session ? Math.min(Date.parse(session.accessExpiresAt), Date.parse(session.sessionExpiresAt)) : 0;
const isTemporary = (error: unknown) =>
  error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [verificationWarning, setVerificationWarning] = useState<string | null>(null);
  const sessionRef = useRef<AuthSession | null>(null);
  const epoch = useRef(0);
  const revision = useRef(0);
  const mounted = useRef(false);
  const mutating = useRef(false);
  const identity = useRef<string | undefined>(undefined);
  const channel = useRef<BroadcastChannel | null>(null);
  const retryTimer = useRef<number | undefined>(undefined);
  const expiryTimer = useRef<number | undefined>(undefined);
  const failures = useRef(0);
  const disconnected = useRef(false);
  const pending = useRef<{ epoch: number; id: symbol; promise: Promise<void> } | null>(null);
  const checkRef = useRef<() => Promise<void>>(async () => {});
  const queryClient = useQueryClient();

  const clearTimers = useCallback(() => {
    window.clearTimeout(retryTimer.current);
    window.clearTimeout(expiryTimer.current);
    retryTimer.current = undefined;
    expiryTimer.current = undefined;
  }, []);

  const acceptSession = useCallback(
    (value: AuthSession | null) => {
      clearTimers();
      failures.current = 0;
      revision.current++;
      const nextIdentity = value
        ? `${value.user.id}:${value.user.status}:${[...value.user.roles].sort().join(',')}`
        : undefined;
      if (identity.current !== nextIdentity) queryClient.clear();
      identity.current = nextIdentity;
      sessionRef.current = value;
      if (value && disconnected.current)
        void queryClient.invalidateQueries({ refetchType: 'active' });
      disconnected.current = false;
      setSession(value);
      setVerificationError(null);
      setVerificationWarning(null);
      setLoading(false);
    },
    [queryClient, clearTimers],
  );

  const checkSession = useCallback((): Promise<void> => {
    if (mutating.current || !mounted.current) return Promise.resolve();
    if (pending.current?.epoch === epoch.current) return pending.current.promise;
    window.clearTimeout(retryTimer.current);
    retryTimer.current = undefined;
    const startedEpoch = epoch.current;
    const startedRevision = revision.current;
    const checkId = Symbol('session-check');
    const current = () =>
      mounted.current &&
      !mutating.current &&
      epoch.current === startedEpoch &&
      revision.current === startedRevision;
    setChecking(true);
    const promise = (async () => {
      try {
        const needsRefresh =
          sessionRef.current &&
          Date.parse(sessionRef.current.accessExpiresAt) <= Date.now() + 60_000;
        const value = needsRefresh
          ? await refreshAuthentication()
          : authSessionSchema.parse(await apiRequest('/api/auth/me'));
        if (current()) acceptSession(value);
      } catch (error) {
        // A newer successful refresh/login must win over an older failed request.
        if (!current()) return;
        if (error instanceof ApiError && error.status === 401) {
          acceptSession(null);
          return;
        }
        const message = errorMessage(error);
        const temporary = isTemporary(error);
        if (temporary) disconnected.current = true;
        const remaining = validUntil(sessionRef.current) - Date.now();
        const block = () => {
          setVerificationError(message);
          setVerificationWarning(null);
        };
        window.clearTimeout(expiryTimer.current);
        if (temporary && remaining > 0) {
          setVerificationError(null);
          setVerificationWarning(message);
          expiryTimer.current = window.setTimeout(() => {
            if (current()) block();
          }, remaining);
        } else block();
        setLoading(false);
        if (temporary) {
          const delay = Math.min(1_000 * 2 ** Math.min(failures.current++, 4), 15_000);
          retryTimer.current = window.setTimeout(() => {
            if (
              mounted.current &&
              epoch.current === startedEpoch &&
              document.visibilityState === 'visible'
            )
              void checkRef.current();
          }, delay);
        }
      } finally {
        if (pending.current?.id === checkId) pending.current = null;
        if (mounted.current && epoch.current === startedEpoch) setChecking(false);
      }
    })();
    pending.current = { epoch: startedEpoch, id: checkId, promise };
    return promise;
  }, [acceptSession]);
  checkRef.current = checkSession;

  useEffect(() => {
    mounted.current = true;
    void checkSession();
    const ended = () => {
      if (!mutating.current) {
        epoch.current++;
        acceptSession(null);
        setChecking(false);
      }
    };
    const updated = (event: Event) => {
      if (!mutating.current) acceptSession((event as CustomEvent<AuthSession>).detail);
    };
    const check = () => {
      if (document.visibilityState === 'visible') void checkSession();
    };
    const interval = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('po:session-ended', ended);
    window.addEventListener('po:session-updated', updated);
    window.addEventListener('po:session-check', check);
    const broadcast =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('po-auth') : null;
    channel.current = broadcast;
    if (broadcast)
      broadcast.onmessage = (event: MessageEvent<unknown>) => {
        if (mutating.current) return;
        epoch.current++;
        clearTimers();
        if (event.data === 'logout') acceptSession(null);
        else void checkSession();
      };
    return () => {
      mounted.current = false;
      clearTimers();
      window.clearInterval(interval);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('po:session-ended', ended);
      window.removeEventListener('po:session-updated', updated);
      window.removeEventListener('po:session-check', check);
      broadcast?.close();
      channel.current = null;
    };
  }, [acceptSession, checkSession, clearTimers]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(
      () => void checkSession(),
      Math.max(1_000, Date.parse(session.accessExpiresAt) - Date.now() - 60_000),
    );
    return () => window.clearTimeout(timer);
  }, [session, checkSession]);

  async function login(input: LoginInput) {
    epoch.current++;
    mutating.current = true;
    clearTimers();
    try {
      const value = await withSessionLock(async () =>
        authSessionSchema.parse(
          await rawRequest('/api/auth/login', { method: 'POST', body: JSON.stringify(input) }),
        ),
      );
      acceptSession(value);
      channel.current?.postMessage('login');
    } finally {
      mutating.current = false;
      setChecking(false);
      void checkSession();
    }
  }
  async function logout() {
    epoch.current++;
    mutating.current = true;
    clearTimers();
    try {
      await withSessionLock(async () => {
        await rawRequest('/api/auth/logout', { method: 'POST' });
      });
      queryClient.clear();
      acceptSession(null);
      channel.current?.postMessage('logout');
    } finally {
      mutating.current = false;
      setChecking(false);
      void checkSession();
    }
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        loading,
        checking,
        verificationError,
        verificationWarning,
        checkSession,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
