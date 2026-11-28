# Proposed architecture and libraries

Status: recommendation for review, 2026-11-28. No application scaffold or dependencies have been installed.

## Application structure

Use a TypeScript monorepo with pnpm workspaces:

```text
apps/
  web/                  React user interface
  api/                  Fastify API, authorization, database and PDF processing
packages/
  contracts/            Zod request/response schemas and inferred public types
  domain/               Pure PO validation, money/date parsing, workflow definitions
samples/                Four supplied PO fixtures
docs/                   Design decisions
ai-session/             Transcript instructions and later export
```

The API can import contracts and domain; the web app can import both browser-safe packages. Neither shared package imports database drivers, credentials, filesystem code, or backend modules. Database records and public API responses are separate models with explicit mapping.

Separate frontend and backend make this application's boundaries easier to see. Next.js also supports secure role-based access; the separation itself does not grant stronger authorization.

## Proposed dependency choices

| Concern | Libraries | Intended use |
| --- | --- | --- |
| Frontend | `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `typescript` | Browser application with a separate API |
| Routing | `react-router` | Creator workspace, approval inbox, detail pages, and role-aware navigation |
| Server data | `@tanstack/react-query` | Fetching, caching, mutation state, invalidation after decisions; clear user-specific cache on logout |
| HTTP client | Native `fetch` | Small typed client that validates responses against shared schemas |
| Forms | `react-hook-form`, `@hookform/resolvers` | Shared Zod validation, field errors, editable line items via `useFieldArray` |
| UI | `tailwindcss`, `@tailwindcss/vite`, selected shadcn/ui components, `lucide-react` | Accessible form and dialog primitives, clear styling, icons; shadcn components are copied source rather than one runtime package |
| API | `fastify` | Typed REST routes, auth hooks, errors, and request lifecycle |
| Uploads | `@fastify/multipart` | One PDF per upload with enforced file count and 5 MB size limit |
| Cookies and response headers | `@fastify/cookie`, `@fastify/helmet`, `@fastify/rate-limit` | Cookie handling, security headers, limits for login and upload endpoints |
| Static delivery | `@fastify/static` | Serve the built frontend alongside the API under one origin |
| Contracts | `zod` | Runtime input/output schemas and inferred TypeScript types; call shared schemas directly from a small API validation helper |
| Auth and storage | `@supabase/supabase-js`, `@supabase/ssr` | Supabase password auth, cookie session lifecycle, private PDF storage and signed links |
| Database | `drizzle-orm`, `postgres`; development tool `drizzle-kit` | Typed SQL, reviewed migrations, constraints, and database transactions |
| Exact arithmetic | `decimal.js` | Parse decimal strings and calculate fractional quantities without binary floating-point arithmetic |
| PDF extraction and preview | `pdfjs-dist` | Extract positioned text on the server; render a preview in the browser where needed |
| Logs | Fastify's built-in Pino integration; `pino-pretty` for development | Structured timestamped logs and request IDs; redact cookies, passwords, and tokens |
| Automated checks | `vitest`, `@playwright/test` | Focused domain/API checks and critical browser workflows; use Fastify `inject()` for API tests and a real test database for transactional behavior |
| Development tools | `tsx`, `eslint`, `typescript-eslint`, `prettier` | API development, static checks, and formatting |

Choose compatible stable releases and pin the resolved versions in the workspace lockfile during scaffolding. In particular, do not adopt prerelease ORM packages just because a current documentation example uses them.

## Authentication and authorization

The browser calls `/api`; Fastify owns the login/logout/session endpoints and uses Supabase Auth for password verification and session refresh. Keep tokens in backend-managed HttpOnly cookies, Secure in production and SameSite=Lax; use a request-scoped Supabase server client and propagate refreshed cookies. Verify identity on protected requests and load trusted roles from the database. Handle refresh and logout explicitly.

Serve frontend assets and the API under the same production origin. In development, proxy `/api` through Vite. Validate the Origin of state-changing browser requests, including multipart uploads, to protect cookie-authenticated mutations against CSRF. Deploying separate public frontend and API origins later requires a deliberate cookie/CORS or reverse-proxy configuration.

Roles are a set: Creator, Approver, or both. They are not an exclusive single role, and lead1 is not an unrestricted administrator. Route guards tailor navigation. Backend policies check actor roles, PO ownership, and the current PO status on every operation, including PDF access and signed-link creation.

Use 401 for missing/invalid authentication, 404 when a PO is outside the caller's allowed visibility, 403 for a forbidden action on a visible PO, 409 for duplicate numbers or stale/invalid transitions, and field-level 422 errors for invalid PO values. Duplicate messages must not disclose another creator's details.

## Database and workflow boundaries

Use Supabase-hosted Postgres through Drizzle from the API only. Keep application tables in a schema not exposed through Supabase's Data API, and revoke direct access for anonymous/authenticated browser roles. Use a restricted application database role and separate migration credentials. A privileged direct SQL connection does not automatically inherit the end user's Supabase identity or RLS protection; backend authorization remains mandatory.

Database migrations define the unique canonical PO-number key, status constraints, ownership references, and audit timestamps. Normalize PO numbers conservatively by trimming whitespace and ignoring letter case; preserve punctuation and the original display value.

Each decision or submission updates the PO and inserts its history entry in one transaction. Use conditional updates and a revision/version check to prevent duplicate decisions and stale edits. Lock or version-check the document while validating submission so edits cannot race with submit. The runtime database role may insert/read audit events, but cannot update/delete them.

Keep the original uploaded file separate from editable PO data. Store a private object path in the database; create short-lived signed links only after a fresh permission check. Storage and SQL do not share a transaction, so define cleanup for an upload whose draft creation fails. A PDF extraction failure should still permit a manual draft, not lose the uploaded file.

## Shared validation

Share public request/response schemas and pure calculations, not database row types. TypeScript types disappear at runtime; both sides must execute Zod validation.

Use separate schemas for incomplete drafts and submit-ready POs. Allow saving missing or incorrect extracted values for correction. Submit requires the specified headers and valid numbers and reruns all checks against the persisted current revision on the server. The API supplies creator identity, status, decision actor, and audit time; clients cannot assign them.

Store monetary values as integer paise, bound to JavaScript's safe-integer range when transported as JSON numbers. Accept form/extracted decimal amounts as strings, normalize supported currency/grouping formats, and convert using exact arithmetic. Fractional quantities can use decimal strings backed by Postgres numeric. Use `decimal.js` for quantity multiplication and a 100-paise validation tolerance. Preserve the printed total and show the calculated total separately.

Use a small explicit date parser for the brief's day-month-year formats, including named months, with real calendar validation. Store date-only ISO strings without timezone conversion. Use built-in `Intl` APIs for display.

Line items are optional at the L1 level. An empty table must show "Line items not checked"; it must never silently count as a successful arithmetic check.

## PDF approach

1. Authenticate the Creator; enforce file type, size, and count, and confirm the bytes parse as a PDF rather than trusting its name or MIME header.
2. Extract per-page text items and coordinates with PDF.js. Reconstruct rows and columns so wrapped descriptions are retained.
3. Classify extraction quality using recognizable PO labels, meaningful words, and parseable fields/numbers, with per-page awareness. Nonempty text alone is insufficient. Partial extraction needs explicit missing-field warnings; gibberish must not populate the form.
4. Parse supported label variants into candidate fields. Return the extraction method and clear diagnostics, then validate with the same domain functions used by manual entry.
5. Save as DRAFT and let the creator review beside the original PDF. Keep source values and manual corrections distinguishable where useful.

Run parsing in a bounded Node worker thread so CPU-heavy work does not block ordinary API requests. Define page/time limits and cleanup; a malformed document should produce a friendly error or manual-entry result. These limits and template coverage must be documented and checked with more than the supplied examples.

OCR remains an optional extension to evaluate after this path works. A possible local stack is PDF.js page rendering with `@napi-rs/canvas` and `tesseract.js`, processing only pages with unusable text. Tesseract.js does not directly read PDF files. Check memory use, deployment compatibility, and OCR quality before choosing this route. OCR output remains untrusted input to the same parser, validation, and review form.

## Deployment and checks

Keep `web` and `api` separately buildable; initially deploy one Render Node service that serves both API routes and compiled frontend assets. This preserves the module boundaries while keeping cookies and routing straightforward. Use Supabase for durable database/file storage and include a database-backed `/health` endpoint. Free-tier idle behavior must be disclosed.

Verify permission rules through direct API requests, not just hidden buttons. Cover the dual-role user's own-PO restriction, other-creators' visibility, locked records, required rejection reason, atomic audit history, and concurrent decisions. PDF fixtures cover clean extraction, mismatch, duplicate detection, and garbled-text fallback; add independent variants for label/date/currency formats and wrapped rows.

## Primary references

- [Vite](https://vite.dev/guide/), [React Router](https://reactrouter.com/start/declarative/installation), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview)
- [React Hook Form](https://react-hook-form.com/get-started), [shadcn/ui with Vite](https://ui.shadcn.com/docs/installation/vite), [Zod](https://zod.dev/)
- [Fastify TypeScript](https://fastify.dev/docs/latest/Reference/TypeScript/), [multipart uploads](https://github.com/fastify/fastify-multipart), [logging](https://fastify.dev/docs/latest/Reference/Logging/)
- [Supabase server auth](https://supabase.com/docs/guides/auth/server-side/advanced-guide), [Data API security](https://supabase.com/docs/guides/api/securing-your-api)
- [Drizzle with Supabase](https://orm.drizzle.team/docs/connect-supabase), [Drizzle transactions](https://orm.drizzle.team/docs/transactions), [Decimal.js](https://github.com/MikeMcl/decimal.js)
- [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html), [Vitest](https://vitest.dev/guide/), [Playwright](https://playwright.dev/docs/intro)
- [pnpm workspaces](https://pnpm.io/workspaces), [Tesseract.js scope](https://github.com/naptha/tesseract.js)
