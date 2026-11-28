import { authSessionSchema, type AuthSession } from '@po/contracts';

export const API_BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

type RequestOptions = RequestInit & { timeoutMs?: number };

export async function rawRequest(path: string, options: RequestOptions = {}) {
  let response: Response;
  const { timeoutMs = 15_000, ...requestOptions } = options;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...requestOptions,
      credentials: 'include',
      cache: 'no-store',
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
      headers: {
        ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(0, 'The service could not be reached. Please try again.');
  }
  let body: unknown = null;
  if (response.status !== 204) {
    try {
      body = await response.json();
    } catch {
      if (response.ok)
        throw new ApiError(502, 'The service returned an incomplete response. Please try again.');
    }
  }
  if (!response.ok) {
    const value = body as { message?: unknown; fields?: Record<string, string> } | null;
    throw new ApiError(
      response.status,
      typeof value?.message === 'string'
        ? value.message
        : response.status >= 500
          ? 'The service is temporarily unavailable. Please try again.'
          : 'The request could not be completed.',
      value?.fields,
    );
  }
  return body;
}

export async function withSessionLock<T>(operation: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request('po-auth-session', operation);
  return operation();
}

let pendingRefresh: Promise<AuthSession> | undefined;
export function refreshAuthentication() {
  pendingRefresh ??= withSessionLock(async () => {
    // Another tab may have refreshed while this tab waited for the lock.
    try {
      const current = authSessionSchema.parse(await rawRequest('/api/auth/me'));
      if (Date.parse(current.accessExpiresAt) > Date.now() + 60_000) return current;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    try {
      return authSessionSchema.parse(await rawRequest('/api/auth/refresh', { method: 'POST' }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        // Covers browsers without Web Locks if another tab just rotated the cookies.
        try {
          return authSessionSchema.parse(await rawRequest('/api/auth/me'));
        } catch {
          /* Keep the original failure. */
        }
      }
      throw error;
    }
  })
    .then((session) => {
      window.dispatchEvent(new CustomEvent('po:session-updated', { detail: session }));
      return session;
    })
    .finally(() => {
      pendingRefresh = undefined;
    });
  return pendingRefresh;
}

export async function apiRequest(path: string, options: RequestOptions = {}) {
  try {
    return await rawRequest(path, options);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      try {
        await refreshAuthentication();
        return await rawRequest(path, options);
      } catch (retryError) {
        if (retryError instanceof ApiError && retryError.status === 401)
          window.dispatchEvent(new Event('po:session-ended'));
        throw retryError;
      }
    }
    if (error instanceof ApiError && error.status === 403)
      window.dispatchEvent(new Event('po:session-check'));
    throw error;
  }
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';
