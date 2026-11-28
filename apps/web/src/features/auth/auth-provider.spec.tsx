import { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@po/contracts';
import { apiRequest, ApiError, refreshAuthentication } from '../../lib/http.js';
import { AuthProvider } from './auth-provider.js';
import { useAuth } from './auth-context.js';
import { ProtectedRoute } from './protected-route.js';

vi.mock('../../lib/http.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/http.js')>()),
  apiRequest: vi.fn(),
  refreshAuthentication: vi.fn(),
}));

const now = Date.parse('2026-11-28T12:00:00.000Z');
const baseSession: AuthSession = {
  user: {
    id: '10000000-0000-4000-8000-000000000001',
    username: 'creator1',
    displayName: 'Creator',
    roles: ['CREATOR'],
    status: 'ACTIVE',
  },
  accessExpiresAt: new Date(now + 300_000).toISOString(),
  sessionExpiresAt: new Date(now + 28_800_000).toISOString(),
};
let auth: ReturnType<typeof useAuth>;
function Observe() {
  auth = useAuth();
  return null;
}
function Draft() {
  const [note, setNote] = useState('');
  return (
    <input aria-label="Draft note" value={note} onChange={(event) => setNote(event.target.value)} />
  );
}
async function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await act(async () => {
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <Observe />
            <MemoryRouter>
              <Routes>
                <Route element={<ProtectedRoute />}>
                  <Route path="/" element={<Draft />} />
                </Route>
                <Route path="/login" element={<h1>Sign in</h1>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
  });
  return client;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      onmessage = null;
      postMessage() {}
      close() {}
    },
  );
  vi.mocked(apiRequest).mockReset().mockResolvedValue(baseSession);
  vi.mocked(refreshAuthentication).mockReset().mockResolvedValue(baseSession);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('authentication recovery', () => {
  it('keeps unsaved input mounted through a temporary background failure and retries', async () => {
    const client = await mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft note' }), {
      target: { value: 'Unsaved details' },
    });
    vi.mocked(apiRequest).mockRejectedValueOnce(new ApiError(500, 'API restarting'));
    await act(async () => {
      await auth.checkSession();
    });
    expect(auth.verificationError).toBeNull();
    expect(auth.verificationWarning).toBe('API restarting');
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Unsaved details');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(auth.verificationWarning).toBeNull();
    expect(invalidate).toHaveBeenCalledWith({ refetchType: 'active' });
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Unsaved details');
    expect(apiRequest).toHaveBeenCalledTimes(3);
  });

  it('automatically recovers when the initial session check meets an API outage', async () => {
    vi.mocked(apiRequest).mockRejectedValueOnce(new ApiError(0, 'Connection unavailable'));
    await mount();
    expect(screen.getByRole('heading', { name: 'Unable to verify access.' })).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByRole('textbox', { name: 'Draft note' })).toBeDefined();
    expect(auth.verificationError).toBeNull();
  });

  it('blocks at access expiry during an outage and restores the same draft after recovery', async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      ...baseSession,
      accessExpiresAt: new Date(now + 1_500).toISOString(),
    });
    vi.mocked(refreshAuthentication).mockRejectedValue(new ApiError(503, 'Service unavailable'));
    await mount();
    const input = screen.getByRole('textbox', { name: 'Draft note' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Keep this draft' } });
    await act(async () => {
      await auth.checkSession();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    expect(screen.getByRole('heading', { name: 'Unable to verify access.' })).toBeDefined();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(input.isConnected).toBe(true);
    expect(input.value).toBe('Keep this draft');
    vi.mocked(refreshAuthentication).mockResolvedValue(baseSession);
    await act(async () => {
      await auth.checkSession();
    });
    expect(screen.getByRole('textbox')).toBe(input);
    expect(input.value).toBe('Keep this draft');
    expect(auth.verificationError).toBeNull();
  });

  it('ends access immediately for a revoked or inactive session', async () => {
    await mount();
    vi.mocked(apiRequest).mockRejectedValueOnce(new ApiError(401, 'Session revoked'));
    await act(async () => {
      await auth.checkSession();
    });
    expect(auth.session).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeDefined();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shares a pending check across StrictMode, focus, and visibility events', async () => {
    let finish!: (value: AuthSession) => void;
    vi.mocked(apiRequest).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await mount();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(apiRequest).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(baseSession);
    });
    expect(auth.session?.user.id).toBe(baseSession.user.id);
  });

  it('does not let an older failed check replace a newer successful refresh', async () => {
    await mount();
    let fail!: (reason: unknown) => void;
    vi.mocked(apiRequest).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    act(() => {
      void auth.checkSession();
    });
    const refreshed = { ...baseSession, accessExpiresAt: new Date(now + 600_000).toISOString() };
    await act(async () => {
      window.dispatchEvent(new CustomEvent('po:session-updated', { detail: refreshed }));
      fail(new ApiError(500, 'An older request failed'));
    });
    expect(auth.session?.accessExpiresAt).toBe(refreshed.accessExpiresAt);
    expect(auth.verificationWarning).toBeNull();
    expect(auth.verificationError).toBeNull();
  });
});
