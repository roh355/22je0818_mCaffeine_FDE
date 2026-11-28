import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './auth-context.js';

export function ProtectedRoute({ admin = false }: { admin?: boolean }) {
  const { session, loading, verificationError, checkSession } = useAuth();
  const location = useLocation();
  if (loading)
    return (
      <main>
        <p className="eyebrow" role="status">
          CHECKING YOUR SESSION…
        </p>
      </main>
    );
  if (verificationError)
    return (
      <main>
        <div className="page-heading">
          <div>
            <h1>Unable to verify access.</h1>
            <p>{verificationError}</p>
          </div>
        </div>
        <div className="inline-actions">
          <button className="button" onClick={() => void checkSession()}>
            Try again
          </button>
          <Link className="button" to="/system-health">
            System health
          </Link>
        </div>
      </main>
    );
  if (!session) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (admin && !session.user.roles.includes('ADMIN'))
    return (
      <main>
        <div className="page-heading">
          <div>
            <h1>Admin access required.</h1>
            <p>Your account does not have permission to manage users.</p>
          </div>
        </div>
        <Link className="button fit-content" to="/">
          Return to workspace
        </Link>
      </main>
    );
  return <Outlet />;
}
