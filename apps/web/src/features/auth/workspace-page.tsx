import { Link } from 'react-router';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useAuth } from './auth-context.js';

export function WorkspacePage() {
  const { session } = useAuth();
  return (
    <main>
      <div className="page-kicker">
        <span className="tiny-square" /> WORKSPACE / OVERVIEW
      </div>
      <div className="page-heading">
        <div>
          <h1>Hello, {session?.user.displayName}.</h1>
          <p>Your purchase order workspace.</p>
        </div>
        <span className="status up">
          <ShieldCheck size={12} />
          ACTIVE ACCOUNT
        </span>
      </div>
      <section className="health-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">YOUR ACCESS</span>
            <h2>Workspace permissions</h2>
          </div>
        </div>
        <div className="workspace-content">
          <div className="role-badges">
            {session?.user.roles.length ? (
              session.user.roles.map((role) => (
                <span className="status unknown" key={role}>
                  {role}
                </span>
              ))
            ) : (
              <span className="muted">No workspace roles assigned. Contact an administrator.</span>
            )}
          </div>
          <p className="muted">
            Purchase order uploads and approval workflows are being built next.
          </p>
          {session?.user.roles.includes('ADMIN') && (
            <Link to="/users" className="button fit-content">
              Manage users
              <ArrowUpRight size={14} />
            </Link>
          )}
        </div>
      </section>
      <p className="workspace-note">
        Account access is checked on every protected request and every minute while this page is
        open.
      </p>
    </main>
  );
}
