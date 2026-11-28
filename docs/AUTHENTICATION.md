# Authentication and user administration

## Local use

Start the local services, apply migrations (`pnpm db:migrate` for an existing setup), and run `pnpm dev` with Node 24. Open [the login screen](http://localhost:5173/login). Use a [seeded username](SEED_DATA.md) and the existing `SEED_PASSWORD` value in your private root `.env`. `admin1` has the Admin role and can open [Users](http://localhost:5173/users). Passwords are never sent to the browser as configuration or prefilled in forms.

The health screen is `/system-health`; anonymous JSON health remains `/health`. The workspace at `/` requires authentication. Admins can create accounts in Users; self-service password changes and recovery are not implemented.

## Sessions

- Login validates shared Zod input and uses async bcrypt comparison. Invalid credentials and inactive accounts have the same public failure response; an unknown username still performs bcrypt work. Passwords over 72 UTF-8 bytes are rejected rather than truncated.
- The API issues a five-minute HS256 access JWT containing user/session identifiers. Verification restricts algorithm, issuer, audience, and expiry. Roles are never accepted from token claims or request bodies as the actor's permissions.
- A database session lasts eight hours from login. Its random 256-bit opaque refresh token is stored only as a SHA-256 digest, and rotates transactionally using a conditional update. Refresh does not extend the absolute session lifetime. An old refresh token cannot rotate the session again.
- Tokens use HttpOnly, SameSite=Lax, host-only cookies at `/`; production additionally requires Secure cookies. Tokens are not returned in JSON or stored in localStorage. Authenticated API responses use `Cache-Control: no-store`.
- Every protected request verifies the access JWT, then checks the current database session, user status, and roles. A revoked/expired session or INACTIVE user receives 401. Missing endpoint permissions receive 403.
- The frontend checks `/api/auth/me` every minute while visible and on focus/visibility/online events. It refreshes shortly before token expiry, or retries once after a 401. Overlapping checks share one request. Suspended/background tabs check on return; the server continues enforcing access on every request.
- Temporary session-check failures retry after 1, 2, 4, 8, then at most every 15 seconds while visible. An already verified session keeps the current form mounted and shows a reconnecting notice until its access token/session expiry. After that deadline, the protected area is hidden and inert while its local form state stays mounted for recovery. Initial verification failures block access. A definitive 401 still clears the session immediately. Successful recovery refetches active data; an older failed check cannot replace a newer successful refresh. Login/logout mutations are not automatically replayed.
- Logout revokes the current database session and clears its cookies. Other devices keep their separate sessions. Deactivating a user through Users revokes **all** that user's sessions in the same transaction. Reactivation requires a new login; revoked sessions remain revoked.
- Client refresh calls share one in-flight promise; Web Locks coordinate cookie changes between tabs where supported. BroadcastChannel propagates login/logout. Browsers without Web Locks have a fallback current-session read for overlapping refreshes. Session state and query caches clear when the authenticated identity changes.

The global authentication guard protects endpoints by default. Only health, login, refresh, and logout explicitly opt out; refresh/logout still validate their credentials and Origin. `@Roles(...)` checks endpoint capabilities. PO services also apply their resource policy and recheck permissions inside write transactions.

## Admin users register

`users.status` is a PostgreSQL enum, ACTIVE or INACTIVE. Roles remain a `Role[]` enum array; combinations and an empty set are allowed. An active user without roles can sign in but receives no role permissions.

Only an active Admin can list or update users. The list is paginated, searchable, and returns safe profile fields: never password hashes, refresh hashes, or session details. Each row has editable role checkboxes and a status selector. Your own row is visibly read-only, and **the API rejects every self-update**, including forged requests and no-op edits.

Updates require `expectedVersion`. The service locks the acting Admin and target rows in a consistent order, rechecks the acting user's current status/Admin role, checks the target version, and increments it when a change is made. A stale edit receives 409; the UI keeps unsaved values and offers Reload row. Background polling does not overwrite dirty rows. Search/pagination are disabled while edits are unsaved.

Locking both accounts also serializes administrators editing each other. Together with the self-update prohibition, application-managed changes retain an acting active administrator. This is an API invariant; direct privileged database writes can bypass user-management rules. PO audit constraints continue checking ACTIVE actor roles using the new status column.

## Endpoints

| Method | Path                                   | Access / result                                                       |
| ------ | -------------------------------------- | --------------------------------------------------------------------- |
| POST   | `/api/auth/login`                      | Username/password; safe session profile and cookies.                  |
| GET    | `/api/auth/me`                         | Protected; current profile and access/session expiry times.           |
| POST   | `/api/auth/refresh`                    | Valid refresh cookie; rotates it and returns current session profile. |
| POST   | `/api/auth/logout`                     | Idempotent current-session revocation; 204 and cleared cookies.       |
| GET    | `/api/users?page=1&perPage=20&search=` | Admin; maximum 50 rows per page.                                      |
| POST   | `/api/users`                           | Admin; create a user with an initial password and assigned roles.     |
| PATCH  | `/api/users/:id`                       | Admin, other user; `{roles, status, expectedVersion}`.                |
| GET    | `/health`                              | Anonymous; unchanged dependency checks and HTTP 200/503 semantics.    |

## Configuration and request protections

`APP_ORIGIN` must equal the browser origin exactly, with no trailing slash (locally `http://localhost:5173`). Every state-changing request must carry that Origin, including login/logout. Keep frontend and API under the same origin through Vite locally and an HTTPS reverse proxy in production. CLI mutations must explicitly supply the same Origin header; a bearer header is not an alternative authentication mechanism in this implementation.

On Render, the static site uses `VITE_API_URL=/` and rewrites `/api/*` to the API service before the SPA fallback. Cookies are therefore scoped to the frontend host. The exact rules and build settings are in [Render deployment](RENDER_DEPLOYMENT.md).

`JWT_ACCESS_SECRET` must contain at least 32 characters; the environment generator supplies a random 48-byte hex secret. `JWT_ISSUER` and `JWT_AUDIENCE` are required. Production must set `NODE_ENV=production` and serve HTTPS so Secure cookies work. Secret rotation invalidates access JWTs; existing database refresh sessions remain usable unless explicitly revoked.

Helmet supplies HTTP security headers. The global guard applies a default in-memory limit of 120 requests/minute per IP per route, with login limited to 5/minute per IP; health is exempt. Configure a shared rate-limit store and a deliberate trusted-proxy policy before running multiple API instances behind a production proxy. Error responses omit raw database errors and logs redact cookies, authorization headers, and passwords. No raw body logging is enabled.

## Implementation evidence

The current frontend provides username/password login and role-aware workspaces. Vitest covers session recovery, draft preservation, expiry blocking, revoked sessions, concurrent checks, and stale failures after successful refresh. User and PO policy/controller/service tests cover server-side role and ownership enforcement; tests use mocked external services. A complete manual role/deactivation exercise against the hosted deployment remains a useful final review step.

Primary references: [Nest JWT authentication](https://docs.nestjs.com/security/authentication), [Nest guards and roles](https://docs.nestjs.com/security/authorization), [Nest throttling](https://docs.nestjs.com/security/rate-limiting).
