import { useState } from 'react';
import { LogOut, ReceiptText, RefreshCw } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../features/auth/auth-context.js';
import { errorMessage } from '../lib/http.js';
import { SystemStatus } from './system-status.js';

export function WorkspaceLayout() {
  const { session, logout, checking, verificationError, verificationWarning, checkSession } =
    useAuth();
  const isLogin = useLocation().pathname === '/login';
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function signOut() {
    setPending(true);
    setError(null);
    try {
      await logout();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <header className={`topbar${isLogin ? ' login-topbar' : ''}`}>
        <div className="appbar-brand">
          <Link className="brand" to="/">
            <span className="brand-icon">
              <ReceiptText size={18} strokeWidth={1.5} />
            </span>
            <span>PO WORKSPACE</span>
          </Link>
          <SystemStatus />
        </div>
        {!isLogin && (
          <>
            <nav className="topnav" aria-label="Main navigation">
              {session && (
                <NavLink to="/" end>
                  Purchase orders
                </NavLink>
              )}
            </nav>
            <div className="account-menu">
              {session ? (
                <>
                  <span className="account-name">{session.user.username}</span>
                  <button className="button" disabled={pending} onClick={() => void signOut()}>
                    <LogOut size={13} />
                    {pending ? 'Signing out…' : 'Sign out'}
                  </button>
                </>
              ) : (
                <Link className="button" to="/login">
                  Sign in
                </Link>
              )}
            </div>
          </>
        )}
      </header>
      {!isLogin && session && verificationWarning && !verificationError && (
        <div className="session-warning" role="status" title={verificationWarning}>
          <RefreshCw size={13} aria-hidden="true" />
          <span>Connection interrupted. Rechecking access…</span>
          <button className="text-button" disabled={checking} onClick={() => void checkSession()}>
            {checking ? 'Reconnecting…' : 'Retry now'}
          </button>
        </div>
      )}
      {error && (
        <div className="global-error" role="alert">
          Could not sign out. {error}
        </div>
      )}
      <Outlet />
    </>
  );
}
