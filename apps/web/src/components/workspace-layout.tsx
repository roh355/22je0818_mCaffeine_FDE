import { useState } from 'react';
import { Activity, LogOut, ReceiptText, UsersRound } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../features/auth/auth-context.js';
import { errorMessage } from '../lib/http.js';
import { SystemStatus } from './system-status.js';

export function WorkspaceLayout() {
  const { session, logout } = useAuth();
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
        <Link className="brand" to="/">
          <span className="brand-icon">
            <ReceiptText size={18} strokeWidth={1.5} />
          </span>
          <span>PO WORKSPACE</span>
        </Link>
        {isLogin ? (
          <SystemStatus />
        ) : (
          <>
            <nav className="topnav" aria-label="Main navigation">
              {session && (
                <NavLink to="/" end>
                  Workspace
                </NavLink>
              )}
              {session?.user.roles.includes('ADMIN') && (
                <NavLink to="/users">
                  <UsersRound size={13} />
                  Users
                </NavLink>
              )}
              <NavLink to="/system-health">
                <Activity size={13} />
                System health
              </NavLink>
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
      {error && (
        <div className="global-error" role="alert">
          Could not sign out. {error}
        </div>
      )}
      <Outlet />
      {!isLogin && (
        <footer className="site-footer">
          <span>PO WORKSPACE / INTERNAL OPERATIONS</span>
          <span>Rohan Sony / 22je0818</span>
        </footer>
      )}
    </>
  );
}
