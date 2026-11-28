import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  LogOut,
  Monitor,
  Moon,
  ReceiptText,
  RefreshCw,
  UserRound,
  Sun,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../features/auth/auth-context.js';
import { SystemStatus } from './system-status.js';
import { failureToastMessages, useToast } from './toast.js';

type ThemePreference = 'light' | 'dark' | 'system';

const themeOptions: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem('po-workspace-theme');
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch {
    // Keep the default if browser storage is unavailable.
  }
  return 'dark';
}

function ThemePicker() {
  const [preference, setPreference] = useState<ThemePreference>(readThemePreference);
  const menu = useRef<HTMLDetailsElement>(null);

  useLayoutEffect(() => {
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const resolved =
        preference === 'system' ? (systemTheme.matches ? 'dark' : 'light') : preference;
      document.documentElement.dataset.theme = resolved;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', resolved === 'dark' ? '#0d1210' : '#f7f7f2');
    };

    applyTheme();
    if (preference !== 'system') return;
    systemTheme.addEventListener('change', applyTheme);
    return () => systemTheme.removeEventListener('change', applyTheme);
  }, [preference]);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (menu.current && !menu.current.contains(event.target as Node)) {
        menu.current.open = false;
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    };
    document.addEventListener('click', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('click', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  function chooseTheme(next: ThemePreference) {
    setPreference(next);
    try {
      localStorage.setItem('po-workspace-theme', next);
    } catch {
      // The choice still applies for this session if browser storage is unavailable.
    }
    menu.current?.removeAttribute('open');
  }

  const CurrentIcon = preference === 'light' ? Sun : preference === 'dark' ? Moon : Monitor;

  return (
    <details className="theme-picker" ref={menu}>
      <summary aria-label="Choose theme" title="Choose theme">
        <CurrentIcon size={16} aria-hidden="true" />
        <ChevronDown size={12} aria-hidden="true" />
      </summary>
      <div className="theme-dropdown" role="group" aria-label="Theme">
        <span className="theme-dropdown-label">Appearance</span>
        {themeOptions.map(({ value, label, Icon }) => (
          <button
            className="theme-option"
            key={value}
            type="button"
            aria-pressed={preference === value}
            onClick={() => chooseTheme(value)}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
            {preference === value && <Check className="theme-option-check" size={14} />}
          </button>
        ))}
      </div>
    </details>
  );
}

function ProfileMenu({
  username,
  displayName,
  roles,
  pending,
  onLogout,
}: {
  username: string;
  displayName: string;
  roles: readonly string[];
  pending: boolean;
  onLogout: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    };
    document.addEventListener('click', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('click', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  return (
    <details className="profile-menu" ref={menu}>
      <summary className="profile-menu-trigger" aria-label={`Account menu for ${username}`}>
        <UserRound size={16} aria-hidden="true" />
        <span>{username}</span>
        <ChevronDown className="profile-menu-caret" size={13} aria-hidden="true" />
      </summary>
      <div className="profile-dropdown">
        <div className="profile-menu-identity">
          <strong>{displayName}</strong>
          <span>@{username}</span>
        </div>
        <section className="profile-roles" aria-label="Your roles">
          <span className="profile-menu-label">Roles</span>
          {roles.length ? (
            <ul>
              {roles.map((role) => (
                <li key={role}>{role.toLowerCase()}</li>
              ))}
            </ul>
          ) : (
            <p>No roles assigned</p>
          )}
        </section>
        <button className="profile-logout" type="button" disabled={pending} onClick={onLogout}>
          <LogOut size={15} aria-hidden="true" />
          {pending ? 'Signing out…' : 'Log out'}
        </button>
      </div>
    </details>
  );
}

export function WorkspaceLayout() {
  const { session, logout, checking, verificationError, verificationWarning, checkSession } =
    useAuth();
  const toast = useToast();
  const isLogin = useLocation().pathname === '/login';
  const [pending, setPending] = useState(false);
  async function signOut() {
    setPending(true);
    try {
      await logout();
    } catch (failure) {
      toast.showMany(failureToastMessages(failure), 'error');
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
              <ThemePicker />
              {session && (
                <NavLink to="/" end>
                  Purchase orders
                </NavLink>
              )}
              {session?.user.roles.includes('ADMIN') && <NavLink to="/users">Users</NavLink>}
            </nav>
            <div className="account-menu">
              {session ? (
                <ProfileMenu
                  username={session.user.username}
                  displayName={session.user.displayName}
                  roles={session.user.roles}
                  pending={pending}
                  onLogout={() => void signOut()}
                />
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
      <Outlet />
    </>
  );
}
