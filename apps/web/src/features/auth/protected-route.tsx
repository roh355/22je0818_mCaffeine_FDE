import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './auth-context.js';

export function ProtectedRoute({ admin = false }: { admin?: boolean }) {
  const { session, loading, checking, verificationError, checkSession } = useAuth();
  const location = useLocation();
  if (loading)
    return (
      <main>
        <p className="eyebrow" role="status">
          CHECKING YOUR SESSION…
        </p>
      </main>
    );
  const accessError = verificationError ? (
    <main>
      <div className="page-heading">
        <div>
          <h1>Unable to verify access.</h1>
          <p>{verificationError}</p>
        </div>
      </div>
      <div className="inline-actions">
        <button className="button" disabled={checking} onClick={() => void checkSession()}>
          {checking ? 'Checking access…' : 'Try again'}
        </button>
        <Link className="button" to="/system-health">
          System health
        </Link>
      </div>
    </main>
  ) : null;
  if (!session)
    return accessError ?? <Navigate to="/login" state={{ from: location.pathname }} replace />;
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
  return (
    <>
      {accessError}
      <div
        hidden={!!verificationError}
        inert={!!verificationError}
        style={{ display: verificationError ? 'none' : 'contents' }}
      >
        <Outlet />
      </div>
    </>
  );
}
