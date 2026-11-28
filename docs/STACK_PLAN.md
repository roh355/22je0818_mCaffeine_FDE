# Architecture and library notes

This document preserves the initial architecture decisions and library rationale. The design has since been implemented and extended; use the root [README](../README.md), [project structure](PROJECT_STRUCTURE.md), and [data model](DATA_MODEL.md) for current capabilities and limitations. The application uses the React/NestJS workspace, shared packages, Prisma/PostgreSQL, private S3-compatible storage, authentication, Admin user management, PO workflow, and PDF.js extraction.

## Structure and responsibilities

Use a pnpm workspace with `apps/web` for React, `apps/api` for NestJS, `packages/contracts` for Zod request/response schemas, and `packages/domain` for browser-safe PO calculations and workflow definitions. Keep Prisma models, credentials, storage clients, and filesystem code inside the API. Map database records to explicit public responses.

Use NestJS with its Express adapter. Organize the API into Auth, Users, PurchaseOrders, Pdf, Storage, Database, and Health modules. Controllers handle HTTP; services coordinate work; a PO policy centralizes authorization. The domain package contains framework-independent business rules that both apps can execute.

## Selected library versions

Checked against public npm registry metadata and primary documentation on 2026-11-28. Workspace, frontend, health, and Prisma dependencies are installed and locked; forms/PDF libraries below are planned pins; the authentication packages are installed. Keep Nest framework packages aligned, Prisma CLI/client/adapter aligned, and related frontend plugins compatible.

| Area                            | Packages and selected versions                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime and workspace           | Node **24.22.3 LTS**, pnpm **10.20.0** (installed version), TypeScript **6.0.3**                                                          |
| Nest framework                  | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/testing` **12.6.3**                                                |
| Nest tools                      | `@nestjs/cli` **12.0.15**, `@nestjs/schematics` **12.0.17**, `reflect-metadata` **0.2.2**, `rxjs` **7.8.2**                               |
| Authentication                  | `@nestjs/jwt` **12.0.5**, `bcrypt` **6.0.0**, `cookie-parser` **1.4.7**                                                                   |
| Configuration and limits        | `@nestjs/config` **12.1.1**, `@nestjs/throttler` **6.8.0**, `helmet` **8.3.0**                                                            |
| Database                        | `prisma`, `@prisma/client`, `@prisma/adapter-pg` **7.10.1**, `pg` **8.23.1**                                                              |
| Object storage                  | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` **3.1179.0**                                                                        |
| Frontend                        | `react`, `react-dom` **19.3.1**, `vite` **8.4.0**, `@vitejs/plugin-react` **6.3.0**                                                       |
| Routing and server state        | `react-router` **8.5.3**, `@tanstack/react-query` **5.108.4**, native `fetch`                                                             |
| Forms and shared contracts      | `react-hook-form` **7.92.0**, `@hookform/resolvers` **7.0.9**, `zod` **4.6.7**                                                            |
| Styling and icons               | `tailwindcss`, `@tailwindcss/vite` **4.3.5**, selected shadcn/ui source components, `lucide-react` **1.83.0**                             |
| Self-hosted fonts               | `@fontsource/ibm-plex-mono`, `@fontsource/ibm-plex-sans` **5.3.0**                                                                        |
| PDFs and exact arithmetic       | `pdfjs-dist` **6.5.438**, `decimal.js` **10.6.0**                                                                                         |
| Logs                            | `nestjs-pino` **5.3.2**, `pino` **10.4.0**, `pino-http` **11.0.0**                                                                        |
| Test runner and Nest transforms | `vitest` **5.1.2**, `@swc/core` **1.16.22**, `unplugin-swc` **2.0.0**                                                                     |
| HTTP test helper                | `supertest` **7.3.2**, driven by Vitest                                                                                                   |
| Component test helpers          | `@testing-library/react` **16.3.3**, `@testing-library/user-event` **14.6.13**, `@testing-library/jest-dom` **8.0.0**, `jsdom` **31.0.1** |
| Static delivery                 | `@nestjs/serve-static` **12.1.1**, if serving built web assets from the API                                                               |
| Static checks                   | `eslint` **10.16.0**, `typescript-eslint` **8.74.0**, `prettier` **3.10.1**                                                               |
| Local services                  | `postgres:17.12-bookworm`, `rustfs/rustfs:1.0.7`                                                                                          |

Supporting type packages will match the selected runtime and libraries; specifically use Node 24 types rather than the latest Node 26 types. shadcn component dependencies depend on the components actually selected; pin those during scaffolding.

## Compatibility findings

- This machine has Node 25.1.0. That odd-numbered release is EOL; the repository pins Node 24.22.3 LTS via `.nvmrc`. The global Node installation has not been changed.
- NestJS 12 packages are ESM. Use an ESM application and shared packages consistently. Its generators require a sufficiently recent Node 24 (24.15+), which the selected runtime satisfies.
- TypeScript's latest registry release is 7.0.2, but Nest schematics require TypeScript 6 and typescript-eslint 8.74.0 accepts versions below 6.1. Select TypeScript 6.0.3 deliberately.
- Prisma CLI's `latest` tag currently resolves to **8.0.0-rc.36**, while the stable client and pg adapter are **7.10.1**. Pin all three to 7.10.1 rather than installing each package's latest tag. Prisma 8 documentation describes different packages and must not be mixed with Prisma 7 setup.
- Prisma 7 requires a database driver adapter. Use `@prisma/adapter-pg` with `pg`, an explicit generated-client output, and `prisma.config.ts` for CLI environment/configuration. Configure migration and runtime connection URLs separately if the hosted database requires it.
- Vite 8.4.0 matches plugin-react 6.3.0; Vitest 5.1.2 accepts Vite 8. React Router 8.5.3 requires React 19.2.7 or newer, satisfied by 19.3.1. Resolver 7.0.9 accepts React Hook Form 7.55+ and Zod 4.
- NestJS 12 supports Zod through its built-in `StandardSchemaValidationPipe` and schema-aware parameter decorators. Use shared Zod parsing instead of duplicating schemas as class-validator DTOs. The current auth/users slice uses a small parser to retain field-keyed errors.
- Preserve Nest's legacy decorator metadata for dependency injection: TypeScript decorator settings for builds, and SWC's matching legacy-decorator/metadata transform for API tests. The plain frontend transform is insufficient for this. Avoid using a default `tsx` development setup that drops required metadata.
- Bcrypt 6 supports the chosen Node runtime and publishes ARM64/Linux/macOS native builds. Use its async API, and reject passwords exceeding bcrypt's 72-byte UTF-8 limit instead of silently truncating them.
- PostgreSQL 17 is a maintained release and a conservative hosted-provider target. The selected Docker tags exist for ARM64, matching this Mac. RustFS 1.0.7 is a stable release; MinIO's upstream repository is archived, so it is not the default local store.
- The official Nest authorization/authentication packages were also checked: currently 0.1.4/0.1.8. For this small workflow, use the familiar stable JWT module plus explicit guards and policy methods, keeping the business rules easy to inspect without adopting those new packages.

Initial verification: an isolated pnpm 10.20.0 resolution of the listed dependencies completed successfully with `--lockfile-only --strict-peer-dependencies --ignore-scripts` (670 packages resolved). This checked package and peer compatibility. The health implementation subsequently added the first real workspace manifests and lockfile. Docker manifests also confirmed ARM64 availability for the selected service images.

## Authentication

Use bcrypt for password hashing (initial work factor 12, benchmark when implementing) and `@nestjs/jwt` for signed short-lived access tokens. Validate signature, allowed algorithm, issuer, audience, and expiry. Tokens identify the user and session; load active session/user and current roles from Postgres so logout, account deactivation, and role changes take effect without trusting stale role claims.

Keep browser tokens in HttpOnly cookies, Secure in production, SameSite=Lax, and use the same production origin for UI and API. Validate Origin on state-changing browser requests, including multipart uploads, as part of CSRF protection. Proxy `/api` through Vite locally.

Use a random opaque refresh token with only its cryptographic digest stored in a sessions table; rotate it transactionally and revoke on logout. Bcrypt is for passwords, not long random refresh tokens. Keep passwords and tokens out of request logs. Login failures should be generic; throttle login and upload endpoints.

## Authorization with NestJS

Register the JWT authentication guard globally via `APP_GUARD`; use an explicit public decorator for login and health. It attaches a trusted actor to the request after checking current account/session state. Routes then use the implemented `@Roles('CREATOR')` or `@Roles('APPROVER')` decorator and `RolesGuard`. Business routes must declare a role; global authentication must protect routes by default.

`PurchaseOrderPolicy` evaluates ownership and current state. Store roles as a PostgreSQL enum array on `users` so Creator+Approver grants both workspaces. Admin grants read access to non-draft POs; it does not grant approval or bypass the own-PO restriction. Keep workflow-state failures distinguishable from permission failures. Authentication, Admin Users, and PO routes are implemented. See [authentication](AUTHENTICATION.md) for session, status, and self-edit behavior.

| Operation                        | Required conditions                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| Create                           | Creator capability; creator ID always comes from authenticated actor                  |
| Read own PO                      | Creator capability and matching creator ID                                            |
| Read all non-draft POs           | Admin role                                                                            |
| Approval inbox/read for decision | Approver capability and SUBMITTED status                                              |
| Reviewed PO                      | Approver capability, currently APPROVED/REJECTED, with a decision event by this actor |
| Edit                             | Creator capability, own PO, DRAFT or REJECTED                                         |
| Submit/resubmit                  | Creator capability, own PO, DRAFT or REJECTED, valid server-side checks               |
| Approve/reject                   | Approver capability, different creator, SUBMITTED; rejection reason required          |
| View original PDF/history        | Same visibility policy as its PO                                                      |

Use All (Admin), Mine (Creator), Pending review and Reviewed (Approver) tabs, combined for multiple roles. Mine groups Draft/Rejected first, Submitted next, Approved last. Reviewed requires a persisted decision by that actor and a current Approved/Rejected state. Scope list queries by trusted actor permissions. Recheck resource policies inside the Prisma transaction against the current document/revision. Update status conditionally and insert its audit event in that same transaction. A route guard alone cannot prevent a state change between authorization and write. Use revision checks for stale edits and racing submissions too.

Return 401 for missing/invalid auth, 404 for inaccessible PO IDs, 403 for forbidden actions on visible records, 409 for duplicate numbers or stale/invalid transitions, and structured field validation errors. Audit events use server timestamps and actor IDs. Use a restricted runtime database role, with audit SELECT/INSERT but no UPDATE/DELETE, separately from migration credentials.

## Database, shared validation, and storage

The schema defines users (with enum-array roles), auth sessions, POs (including original PDF references), line items, submission snapshots, and append-only action history. There is no roles or files join table. Keep the confirmed internal UUID plus one unique `poNumber`, cleaned by trimming/uppercasing before persistence, with no separate normalized column. Use `SUBMITTED` for both first and later submissions; `fromStatus` distinguishes them. The third migration reconciles the reviewed changes, and the local database matches the source. `pnpm db:setup` builds, migrates, and seeds through one entry point. See [the data model](DATA_MODEL.md) for constraints, transaction ordering, and authorization boundaries.

Share Zod request/response contracts and pure domain calculations. Keep incomplete draft and submit schemas separate. On submit, validate the persisted current revision again on the server. The API owns creator IDs, statuses, decision actors, and audit times.

Keep monetary values as integer paise, with explicit safe-integer bounds when transporting JSON numbers; preserve printed totals separately from calculated totals. Parse decimal strings with `decimal.js`, support decimal quantities with a Postgres numeric field, and use the required 100-paise tolerance. Map Prisma Decimal/BigInt/date fields to the public schema explicitly. Use an explicit day-month-year parser and ISO date-only strings; avoid timezone shifts and ambiguous Date parsing.

Use an S3StorageService around AWS SDK v3 for upload/get/delete and presigned links. Configuration includes endpoint, browser-accessible endpoint, region, bucket, access key, secret, and path-style addressing. Group each PO's storage reference and file metadata into its `originalFile` JSONB field, validated with the server-only `storedPdfSchema`. Store bucket/key/metadata rather than provider URLs or credentials. Keep the bucket private and check PO access before issuing short-lived signed links. Clean up orphaned objects when SQL draft creation fails; extraction failure should preserve a manual-entry draft.

Local Docker credentials are development-only bootstrap credentials. Hosted deployment uses restricted database and bucket credentials, TLS, migrations, and provider bucket setup. Switching configuration does not transfer local data or create hosted services automatically.

## PDF approach

Use Nest's Express `FileInterceptor` with its Multer integration and memory storage for the bounded 5 MB input; validate actual PDF bytes, file count, and size. Never trust filename or MIME alone. Extract positioned text with PDF.js in a bounded worker thread, reconstruct rows/columns and wrapped descriptions, and classify usability per page before parsing fields.

Recognize label/date/currency variants. Partial extraction needs missing-field warnings; gibberish must not populate the form. The manual-entry path goes through the same shared validation and approval workflow. Empty line items must display "Line items not checked". Preserve the original PDF for side-by-side review.

Upload returns a populated review preview before persistence. A duplicate PO number leaves all extracted values visible, with persistent field help and saving/submission blocked until corrected. An availability response exposes no existing record details; the database's unique constraint still handles races. The future form offers Save draft or Submit: direct Submit creates and submits in one atomic transaction, with no separate draft-save click. The preview/PO endpoints and UI remain planned; shared duplicate contracts and seed transactions provide their foundations.

OCR fallback now uses PDF.js page rendering, `@napi-rs/canvas`, and Tesseract.js with a bundled English model. It runs after unusable embedded text, keeps word positions for field/table parsing, and returns editable results with review warnings. Rendering, concurrency, and OCR execution time are bounded; the same PO validation applies before submission. See local development for limits and regression coverage.

## Visual direction

Aim for an accounting ledger: warm off-white background, dark neutral text, restrained green/amber/red for statuses, generous whitespace, and thin 1 px neutral borders. Use IBM Plex Mono for navigation, headings, PO numbers, dates, and tabular figures; IBM Plex Sans for longer descriptions and help text. Keep currency amounts right-aligned with stable numeric widths.

Use a few consistent Lucide outline icons (upload, document, check, reject, history), paired with labels on important actions. Prefer simple tables, modest corner radii, clear focus states, and a side-by-side PDF/review layout. Avoid decorative dashboard charts and icon-only decision buttons. Self-host fonts with Fontsource.

## Tests and deployment

Vitest is the only test runner. Use separate Vitest projects/configurations for shared domain tests, Nest unit/API/integration tests, and React component tests. Supertest is only an HTTP helper; Testing Library and jsdom support component interactions. No Playwright/browser automation package is planned.

Cover arithmetic, parsing and garbled fallback, direct API authorization, dual roles, own-PO decisions, locked records, rejection reasons, transaction/audit consistency, and concurrent decisions. Use a separate test database with explicit environment settings; never reset the development or production database from the test suite. Include AWS-SDK round-trip checks against the local S3 service. Browser-specific PDF rendering still needs manual review because jsdom is not a real browser.

Deploy the separately built UI and API under one origin where practical, with provider connections passed through environment variables and a database-backed `/health`. Recheck the eventual hosting provider's free tier and limits before selecting it.

## Sources

- [Nest migration/versions](https://docs.nestjs.com/migration-guide), [authorization](https://docs.nestjs.com/security/authorization), [JWT authentication](https://docs.nestjs.com/security/authentication), [Zod validation](https://docs.nestjs.com/techniques/validation), [Vitest/SWC](https://docs.nestjs.com/recipes/swc), [uploads](https://docs.nestjs.com/techniques/file-upload)
- [Prisma 7 client setup](https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/introduction), [Prisma releases](https://www.prisma.io/changelog), [bcrypt](https://github.com/kelektiv/node.bcrypt.js)
- [Node releases](https://nodejs.org/en/about/previous-releases), [Postgres support](https://www.postgresql.org/support/versioning/), [RustFS release](https://github.com/rustfs/rustfs/releases/tag/1.0.7), [RustFS Docker](https://docs.rustfs.com/en/installation/container/docker), [MinIO repository status](https://github.com/minio/minio)
- [AWS S3 SDK](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/javascript_s3_code_examples.html), [PDF.js](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html)
- Exact package versions, engines, and peer constraints checked at `https://registry.npmjs.org/<package>/<version>`; container tags/platforms checked at Docker Hub's public tag API. Registry data was also checked for TypeScript 7 and Prisma 8 release-candidate conflicts above.
