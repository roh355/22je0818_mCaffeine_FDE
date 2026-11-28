import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { loginInputSchema } from '@po/contracts';
import { errorMessage } from '../../lib/http.js';
import { useAuth } from './auth-context.js';

export function LoginPage() {
  const auth = useAuth();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const from = (location.state as { from?: string } | null)?.from;
  if (!auth.loading && auth.session && !auth.verificationError)
    return (
      <Navigate
        to={from?.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/'}
        replace
      />
    );

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = loginInputSchema.safeParse({ username, password });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Check your details.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await auth.login(result.data);
      setPassword('');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-main" aria-label="Sign in">
      <form onSubmit={(event) => void submit(event)} className="login-form" aria-label="Sign in">
        <label htmlFor="username">
          Username
          <input
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={80}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            disabled={pending}
          />
        </label>
        <label htmlFor="password">
          Password
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={pending}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" disabled={pending || auth.loading} type="submit">
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
