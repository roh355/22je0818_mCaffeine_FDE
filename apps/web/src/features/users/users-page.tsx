import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createUserInputSchema,
  managedUserSchema,
  roleSchema,
  usersListResponseSchema,
  updateUserInputSchema,
  type CreateUserInput,
  type ManagedUser,
  type Role,
} from '@po/contracts';
import { Check, LockKeyhole, RefreshCw, Save, Search, UserPlus } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/http.js';
import { useAuth } from '../auth/auth-context.js';
import { backendSuccessMessage, failureToastMessages, useToast } from '../../components/toast.js';

const emptyCreateUser: CreateUserInput = {
  username: '',
  displayName: '',
  initialPassword: '',
  roles: ['CREATOR'],
};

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
  const toast = useToast();
  const [base, setBase] = useState(user);
  const [roles, setRoles] = useState<Role[]>(user.roles);
  const [status, setStatus] = useState(user.status);
  const [pending, setPending] = useState(false);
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
    setSaved(false);
  }
  async function save() {
    const input = updateUserInputSchema.parse({ roles, status, expectedVersion: base.version });
    setPending(true);
    setSaved(false);
    try {
      const response = await apiRequest(`/api/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      const updated = managedUserSchema.parse(response);
      if (
        updated.id !== user.id ||
        updated.status !== input.status ||
        updated.roles.slice().sort().join(',') !== input.roles.slice().sort().join(',')
      )
        throw new Error('The server did not confirm the requested user changes.');
      setBase(updated);
      setRoles(updated.roles);
      setStatus(updated.status);
      setSaved(true);
      toast.show(backendSuccessMessage(response, `Updated ${updated.username}.`), 'success');
      onSaved();
    } catch (failure) {
      toast.showMany(failureToastMessages(failure), 'error');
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
      </th>
      <td className="users-username">
        <span className="username">{user.username}</span>
        {own && <span className="you-label">YOU</span>}
      </td>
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
          </>
        )}
      </td>
    </tr>
  );
}

function CreateUserForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<CreateUserInput>(emptyCreateUser);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = createUserInputSchema.safeParse(draft);
    if (!result.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        nextErrors[String(issue.path[0] ?? 'form')] ??= issue.message;
      }
      setFieldErrors(nextErrors);
      toast.showMany(Object.values(nextErrors), 'error');
      return;
    }
    setFieldErrors({});
    setPending(true);
    try {
      const response = await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify(result.data),
      });
      const created = managedUserSchema.parse(response);
      if (
        created.username !== result.data.username ||
        created.displayName !== result.data.displayName ||
        created.roles.slice().sort().join(',') !== result.data.roles.slice().sort().join(',')
      )
        throw new Error('The server did not confirm that the user was created.');
      toast.show(
        backendSuccessMessage(response, `Created ${created.username}. The account can now sign in.`),
        'success',
      );
      onCreated();
    } catch (failure) {
      if (failure instanceof ApiError && failure.fields) setFieldErrors(failure.fields);
      toast.showMany(failureToastMessages(failure), 'error');
    } finally {
      setPending(false);
    }
  }

  function toggleRole(role: Role) {
    setDraft((current) => ({
      ...current,
      roles: current.roles.includes(role)
        ? current.roles.filter((item) => item !== role)
        : [...current.roles, role],
    }));
    setFieldErrors((current) => ({ ...current, roles: '' }));
  }

  return (
    <form className="user-create-form" onSubmit={(event) => void submit(event)}>
      <label>
        Display name
        <input
          autoComplete="name"
          maxLength={120}
          value={draft.displayName}
          aria-invalid={Boolean(fieldErrors.displayName)}
          aria-describedby={fieldErrors.displayName ? 'new-user-display-error' : undefined}
          onChange={(event) => {
            setDraft((current) => ({ ...current, displayName: event.target.value }));
            setFieldErrors((current) => ({ ...current, displayName: '' }));
          }}
        />
        {fieldErrors.displayName && (
          <span className="user-create-field-error sr-only" id="new-user-display-error">
            {fieldErrors.displayName}
          </span>
        )}
      </label>
      <label>
        Username
        <input
          autoCapitalize="none"
          autoComplete="off"
          maxLength={80}
          value={draft.username}
          aria-invalid={Boolean(fieldErrors.username)}
          aria-describedby={fieldErrors.username ? 'new-user-username-error' : undefined}
          onChange={(event) => {
            setDraft((current) => ({ ...current, username: event.target.value }));
            setFieldErrors((current) => ({ ...current, username: '' }));
          }}
        />
        {fieldErrors.username && (
          <span className="user-create-field-error sr-only" id="new-user-username-error">
            {fieldErrors.username}
          </span>
        )}
      </label>
      <label>
        Initial password
        <input
          type="password"
          autoComplete="new-password"
          maxLength={72}
          value={draft.initialPassword}
          aria-invalid={Boolean(fieldErrors.initialPassword)}
          aria-describedby={fieldErrors.initialPassword ? 'new-user-password-error' : undefined}
          onChange={(event) => {
            setDraft((current) => ({ ...current, initialPassword: event.target.value }));
            setFieldErrors((current) => ({ ...current, initialPassword: '' }));
          }}
        />
        {fieldErrors.initialPassword && (
          <span className="user-create-field-error sr-only" id="new-user-password-error">
            {fieldErrors.initialPassword}
          </span>
        )}
      </label>
      <fieldset
        className="user-create-roles"
        aria-invalid={Boolean(fieldErrors.roles)}
        aria-describedby={fieldErrors.roles ? 'new-user-roles-error' : undefined}
      >
        <legend>Roles</legend>
        <div className="role-options">
          {roleSchema.options.map((role) => (
            <label key={role}>
              <input
                type="checkbox"
                checked={draft.roles.includes(role)}
                onChange={() => toggleRole(role)}
              />
              {role.toLowerCase()}
            </label>
          ))}
        </div>
        {fieldErrors.roles && (
          <span className="user-create-field-error sr-only" id="new-user-roles-error">
            {fieldErrors.roles}
          </span>
        )}
      </fieldset>
      <div className="user-create-actions">
        <button type="submit" className="button primary" disabled={pending}>
          {pending ? 'Creating…' : 'Create user'}
        </button>
        <button type="button" className="text-button" disabled={pending} onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="user-create-hint">Share the initial password with the user securely.</p>
    </form>
  );
}

export function UsersPage() {
  const { session } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [addingUser, setAddingUser] = useState(false);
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
  useEffect(() => {
    if (users.isError) toast.showMany(failureToastMessages(users.error), 'error');
  }, [users.isError, users.error, toast.showMany]);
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
      <div className="page-heading register-heading">
        <h1 id="users-heading">Users</h1>
        <button
          className="button primary users-add-user"
          type="button"
          disabled={hasEdits}
          aria-expanded={addingUser}
          aria-controls="user-create-form"
          onClick={() => setAddingUser((open) => !open)}
        >
          <UserPlus size={14} />
          Add user
        </button>
      </div>
      <section className="health-panel users-register" aria-labelledby="users-heading">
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
          <button
            className="button users-refresh"
            type="button"
            aria-label="Refresh users"
            title="Refresh users"
            onClick={() => void users.refetch()}
            disabled={users.isFetching}
          >
            <RefreshCw size={14} className={users.isFetching ? 'spinning' : ''} />
          </button>
          {hasEdits && (
            <span className="muted small" role="status">
              Save or discard your row edits before searching or changing pages.
            </span>
          )}
        </form>
        {addingUser && (
          <div id="user-create-form">
            <CreateUserForm
              onCancel={() => setAddingUser(false)}
              onCreated={() => {
                setAddingUser(false);
                setSearchInput('');
                setSearch('');
                setPage(1);
                reload();
              }}
            />
          </div>
        )}
        {users.isPending && (
          <p className="panel-message" role="status">
            Loading users…
          </p>
        )}
        {users.data && (
          <>
            <div className="table-scroll">
              <table className="users-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Username</th>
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
    </main>
  );
}
