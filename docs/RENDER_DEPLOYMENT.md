# Render deployment and login routing

The existing frontend is a Render static site; the NestJS API is a separate Render web service. Browser requests use the **frontend origin** so HttpOnly, Secure, SameSite=Lax session cookies work without third-party cookie access.

## Frontend configuration

Set the static site's build environment variable **`VITE_API_URL=/`**, then save and deploy. The HTTP client removes the trailing slash, making requests relative to the frontend origin. Do not point this setting directly at the separate API hostname when using the current cookie policy.

In **Redirects/Rewrites**, configure these rules in this order:

| Source    | Destination                                    | Action  |
| --------- | ---------------------------------------------- | ------- |
| `/api/*`  | `https://po-approvals-api.onrender.com/api/*`  | Rewrite |
| `/health` | `https://po-approvals-api.onrender.com/health` | Rewrite |
| `/*`      | `/index.html`                                  | Rewrite |

Use **Rewrite**, which forwards the request while preserving the browser's origin. A redirect exposes the API hostname again. Keep the SPA fallback last. See [Render's routing documentation](https://render.com/docs/redirects-rewrites).

Frontend build command: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @po/web... build`. Publish directory: `apps/web/dist`.

## API configuration

- `NODE_ENV=production`.
- `APP_ORIGIN=https://po-approvals-web.onrender.com` exactly, without a trailing slash. State-changing requests retain this Origin through the rewrite and are checked by `OriginGuard`.
- Keep existing private PostgreSQL, S3, and JWT configuration in Render environment variables.
- Build command: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @po/api... build`.
- Start command: `pnpm --filter @po/api db:migrate && pnpm --filter @po/api start:prod`.
- Health check: `/health`.
- Both services follow GitHub `main` with Auto-Deploy **On Commit**. Verify each service's deployed revision; settings alone do not prove both are current.

The API remains directly addressable for health checks. The application browser uses its frontend-origin proxy for authentication, protected JSON requests, and PDF streams.

## Login incident: 28 November 2026

The frontend had been built with the separate API hostname. The current SameSite=Lax cookies could not support cross-site fetch authentication. The frontend routing and build setting above were applied to the existing service. A diagnostic request through the frontend origin returned 200 for login and 200 for `/api/auth/me`; both cookies were Secure, HttpOnly, SameSite=Lax, and scoped to the frontend host. The API was also deployed at revision `3a80338`, matching the frontend at the time of the fix.

After a frontend environment change, wait for its build to finish and reload the browser so it loads the new JavaScript. A health success alone is insufficient evidence of a working authenticated session.
