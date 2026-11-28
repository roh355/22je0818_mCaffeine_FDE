import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  managedUserSchema,
  roleSchema,
  usersListResponseSchema,
  updateUserInputSchema,
  type ManagedUser,
  type Role,
} from '@po/contracts';
import { Check, LockKeyhole, RefreshCw, Save, Search, UsersRound } from 'lucide-react';
import { apiRequest, ApiError, errorMessage } from '../../lib/http.js';
import { useAuth } from '../auth/auth-context.js';
import { WorkspaceTabs } from '../purchase-orders/workspace-tabs.js';

function UserRow({
  user,
  own,
  onSaved,
  onDirty,
}: {
  user: ManagedUser;
  own: boolean;
  onSaved: () => void;
  onDirty: (id: string, dirty: boolean) => void;
}) {
  const [base, setBase] = useState(user);
  const [roles, setRoles] = useState<Role[]>(user.roles);
  const [status, setStatus] = useState(user.status);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty =
    roles.slice().sort().join(',') !== base.roles.slice().sort().join(',') ||
    status !== base.status;
  const conflict = dirty && user.version !== base.version;

  useEffect(() => {
    if (!dirty && user.version > base.version) {
      setBase(user);
      setRoles(user.roles);
      setStatus(user.status);
      setSaved(false);
    }
  }, [user, dirty, base.version]);
  useEffect(() => {
    onDirty(user.id, dirty);
    return () => onDirty(user.id, false);
  }, [dirty, onDirty, user.id]);

  function reload() {
    setBase(user);
    setRoles(user.roles);
    setStatus(user.status);
    setError(null);
    setSaved(false);
  }
  async function save() {
    const input = updateUserInputSchema.parse({ roles, status, expectedVersion: base.version });
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      const updated = managedUserSchema.parse(
        await apiRequest(`/api/users/${user.id}`, { method: 'PATCH', body: JSON.stringify(input) }),
      );
      setBase(updated);
      setRoles(updated.roles);
      setStatus(updated.status);
      setSaved(true);
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
      if (failure instanceof ApiError && failure.status === 409) onSaved();
    } finally {
      setPending(false);
    }
  }
  function toggleRole(role: Role) {
    setSaved(false);
    setRoles((current) =>
      current.includes(role) ? current.filter((item) => item !== role) : [...current, role],
    );
  }

  return (
    <tr className={own ? 'own-row' : undefined}>
      <th scope="row">
        <span className="user-display">{user.displayName}</span>
        <span className="username">
          {user.username}
          {own && <span className="you-label"> / YOU</span>}
        </span>
      </th>
      <td>
        <fieldset className="role-options" disabled={own || pending}>
          <legend className="sr-only">Roles for {user.username}</legend>
          {roleSchema.options.map((role) => (
            <label key={role}>
              <input
                type="checkbox"
                checked={roles.includes(role)}
                onChange={() => toggleRole(role)}
              />
              {role.toLowerCase()}
            </label>
          ))}
        </fieldset>
      </td>
      <td>
        <label className="sr-only" htmlFor={`status-${user.id}`}>
          Status for {user.username}
        </label>
        <select
          id={`status-${user.id}`}
          value={status}
          disabled={own || pending}
          onChange={(event) => {
            setStatus(event.target.value as ManagedUser['status']);
            setSaved(false);
          }}
        >
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>
      </td>
      <td className="row-actions">
        {own ? (
          <span className="locked-note">
            <LockKeyhole size={12} />
            Read-only
          </span>
        ) : (
          <>
            <button
              className="button"
              disabled={!dirty || pending || conflict}
              onClick={() => void save()}
            >
              {saved && !dirty ? <Check size={12} /> : <Save size={12} />}
              {pending ? 'Saving…' : saved && !dirty ? 'Saved' : 'Save'}
            </button>
            {dirty && (
              <button className="text-button" disabled={pending} onClick={reload}>
                {conflict ? 'Reload row' : 'Discard'}
              </button>
            )}
            {(error || conflict) && (
              <p className="row-error" role="alert">
                {error ?? 'This row has changed. Reload before saving.'}
              </p>
            )}
          </>
        )}
      </td>
    </tr>
  );
}

export function UsersPage() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const dirtyRows = useRef(new Set<string>());
  const [hasEdits, setHasEdits] = useState(false);
  const onDirty = useRef((id: string, dirty: boolean) => {
    if (dirty) dirtyRows.current.add(id);
    else dirtyRows.current.delete(id);
    setHasEdits(dirtyRows.current.size > 0);
  }).current;
  const users = useQuery({
    queryKey: ['users', page, search],
    queryFn: async ({ signal }) =>
      usersListResponseSchema.parse(
        await apiRequest(
          `/api/users?page=${page}&perPage=20&search=${encodeURIComponent(search)}`,
          { signal },
        ),
      ),
    refetchInterval: 30_000,
    retry: false,
  });
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };
  useEffect(() => {
    if (!hasEdits) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [hasEdits]);

  return (
    <main className="users-main register-main">
      <div className="page-kicker">
        <span className="tiny-square" /> WORKSPACE / ADMINISTRATION
      </div>
      <div className="page-heading">
        <div>
          <h1>Users</h1>
          <p>Manage workspace roles and account access.</p>
        </div>
        <span className="status unknown">
          <UsersRound size={12} />
          ADMIN ACCESS
        </span>
      </div>
      <section className="health-panel users-register" aria-labelledby="users-heading">
        <WorkspaceTabs selected="USERS" />
        <div className="panel-heading">
          <div>
            <span className="eyebrow">ACCESS REGISTER</span>
            <h2 id="users-heading">Workspace users{users.data ? ` · ${users.data.total}` : ''}</h2>
          </div>
          <button
            className="button"
            onClick={() => void users.refetch()}
            disabled={users.isFetching}
          >
            <RefreshCw size={13} className={users.isFetching ? 'spinning' : ''} />
            Refresh
          </button>
        </div>
        <form
          className="users-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(searchInput.trim());
            setPage(1);
          }}
        >
          <label className="search-field">
            <Search size={14} />
            <span className="sr-only">Search name or username</span>
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              maxLength={80}
              placeholder="Search name or username"
              disabled={hasEdits}
            />
          </label>
          <button type="submit" className="button" disabled={hasEdits}>
            Search
          </button>
          {hasEdits && (
            <span className="muted small" role="status">
              Save or discard your row edits before searching or changing pages.
            </span>
          )}
        </form>
        {users.isPending && (
          <p className="panel-message" role="status">
            Loading users…
          </p>
        )}
        {users.isError && (
          <p className="form-error panel-message" role="alert">
            {errorMessage(users.error)}
          </p>
        )}
        {users.data && (
          <>
            <div className="table-scroll">
              <table className="users-table">
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Roles</th>
                    <th scope="col">Account status</th>
                    <th scope="col">Changes</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((user) => (
                    <UserRow
                      key={user.id}
                      user={user}
                      own={user.id === session?.user.id}
                      onSaved={reload}
                      onDirty={onDirty}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {!users.data.items.length && (
              <p className="panel-message">No users match this search.</p>
            )}
            <div className="panel-footer pagination">
              <span>
                PAGE {page} / {Math.max(1, Math.ceil(users.data.total / 20))}
              </span>
              <div className="inline-actions">
                <button
                  className="button"
                  onClick={() => setPage((value) => value - 1)}
                  disabled={page <= 1 || hasEdits || users.isFetching}
                >
                  Previous
                </button>
                <button
                  className="button"
                  onClick={() => setPage((value) => value + 1)}
                  disabled={page * 20 >= users.data.total || hasEdits || users.isFetching}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      <div className="admin-notes">
        <p>
          <LockKeyhole size={13} />
          Your account is read-only. Another administrator must change your roles or status.
        </p>
        <p>Roles can be combined. Inactive accounts cannot sign in or use existing sessions.</p>
        <p>Changes apply on the next protected request; open pages check access every minute.</p>
      </div>
    </main>
  );
}
