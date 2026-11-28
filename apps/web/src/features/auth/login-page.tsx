import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { loginInputSchema } from '@po/contracts';
import { failureToastMessages, useToast } from '../../components/toast.js';
import { useAuth } from './auth-context.js';

export function LoginPage() {
  const auth = useAuth();
  const toast = useToast();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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
      toast.showMany(result.error.issues.map((issue) => issue.message), 'error');
      return;
    }
    setPending(true);
    try {
      await auth.login(result.data);
      setPassword('');
    } catch (failure) {
      toast.showMany(failureToastMessages(failure), 'error');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-main" aria-label="Sign in">
      <form
        onSubmit={(event) => void submit(event)}
        className="login-form"
        aria-label="Sign in"
        noValidate
      >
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
        <button className="button primary" disabled={pending || auth.loading} type="submit">
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
