# Build log

Keep entries for decisions that affect the design, meaningful milestones, and issues whose diagnosis or fix is worth preserving. Skip routine edits and command-by-command narration. Add evidence when a decision or fix is checked; do not describe planned checks as completed.

## 2026-11-28 — Project setup and assessment review

**Decisions**

- Prioritize a reliable, explainable implementation over the earlier deadline-based shortcuts, following the user's direction.
- Build the server-enforced approval workflow, hosted persistence, private PDF storage, and audit history as the foundation. Plan digital PDF extraction and editable review forms alongside that foundation.
- Proposed stack: Next.js and TypeScript with Supabase Auth, Postgres, and Storage. This is a planning recommendation; implementation and deployment choices are not finalized.
- Store money as integer paise and dates as ISO dates. Enforce unique PO numbers in the database and rerun validation on the server when submitting.
- Recognize unusable PDF text and support manual entry. OCR remains a separate design decision; it is optional in the brief.
- Keep the assessment brief and other PDFs out of Git by default. Explicitly allow only the four supplied sample PO fixtures. Keep secrets, uploaded files, build output, and raw transcript exports ignored.
- Use `ai-session/` for the later conversation export. This log summarizes useful engineering history and does not replace the required transcript.

**Findings and issues**

- The supplied samples cover clean extraction, an arithmetic mismatch, a resent duplicate, and a readable page image with a garbled text layer. The garbled text is an expected input case, not an application bug.
- Reading the brief exposed reviewer contact details in this chat's tool output. The eventual transcript therefore needs a privacy check before public submission; preserve the original export locally and resolve the unedited-export requirement before publishing a changed copy.

**Setup outcome**

- Added this log, a transcript-folder guide, and repository ignore rules. Application implementation has not started.
- Initialized the local repository on `main`. Checked Git's ignore rules: the original brief, an arbitrarily renamed PDF, a title-preserving text extract, local environment files, uploads, and raw transcript exports are excluded. The four supplied samples and documentation remain eligible for version control; `.env.example` is allowed.

## 2026-11-28 — Sample organization and stack proposal

- **Change:** Moved the four supplied PO fixtures into `samples/` and narrowed the PDF allowlist to those exact paths. The assessment brief remains outside version control.
- **Architecture discussion:** The user prefers separate TypeScript frontend/backend applications and shared models/validation. Proposed React/Vite and Fastify in a pnpm workspace, with browser-safe contracts/domain packages. Separation clarifies responsibilities; server-side authorization is required with either this design or Next.js.
- **Design details:** Added `docs/STACK_PLAN.md` with a concrete library shortlist, auth and deployment boundaries, transaction/audit handling, and PDF/manual-entry strategy. It is a proposal; no dependencies or application code have been added.
- **Evidence:** Checked the new sample paths and ignore behavior. Git still excludes the original brief and other PDFs, including files placed in `samples/`. Consulted primary library documentation for the proposed stack.

## 2026-11-28 — NestJS stack, local services, and identity

- **Decision:** Follow the user's choices: NestJS with the Express adapter, JWT and bcrypt authentication, Prisma for PostgreSQL, AWS SDK v3 for S3-compatible storage, and Vitest as the only test runner. Keep shared Zod contracts and domain validation. Use explicit permission guards plus a PO policy for ownership/status checks, repeated inside write transactions.
- **Compatibility issues avoided:** This machine runs EOL Node 25; pin Node 24.22.3 LTS for the project. Nest generators require TypeScript 6, while the latest TypeScript is 7; select 6.0.3. Prisma CLI's latest tag points to an 8.0 release candidate while the stable client is 7.10.1; pin CLI/client/pg adapter to 7.10.1. Nest's Vitest setup needs SWC decorator metadata. Full details and selected versions are in `docs/STACK_PLAN.md`.
- **Storage decision:** Use stable RustFS 1.0.7 locally because the upstream MinIO repository is archived. Pin PostgreSQL 17.12. Both Docker tags support ARM64. Hosted endpoints and credentials will be environment configuration; data migration, TLS, and hosted resource provisioning remain separate deployment tasks.
- **Infrastructure:** Added Compose, a names-only `.env.example`, and a local environment generator using fresh random credentials, mode 0600, and no overwrite. Started Docker Desktop and both services with persistent volumes and localhost-bound ports. A one-shot setup service creates the configured bucket and blocks public access.
- **Verification:** Isolated strict pnpm peer resolution passed (670 packages) without installing/scaffolding the application. Compose validation and health checks passed. An authenticated Postgres TCP query returned 17.12. AWS SDK v3 put/get and signed GET succeeded; unsigned GET returned 403, and the temporary object was deleted. Environment keys/example permissions and overwrite protection were checked. Application runtime and business-rule tests remain pending.
- **Visual direction:** Minimal accounting ledger, thin borders, restrained status colors, IBM Plex Mono for structure/figures, Plex Sans for longer text, and sparse labeled Lucide icons.
- **Identity and publication:** User supplied Rohan Sony, admission number `22je0818`, and authorized creating a public GitHub repository using the logged-in CLI account. Added an honest project-status README with that identity and current setup instructions.
- **Remote:** Created `https://github.com/roh355/22je0818_mCaffeine_FDE` under the active `roh355` account and connected `origin`. Before publishing, checked intended text files and existing history for generated credentials and reviewer contacts, and confirmed historical PDFs are only the four allowed samples. The private brief, local `.env`, and raw transcript remain excluded.
- **Issue and fix:** The first push used a different account from Git's existing HTTPS credential helper and failed with 403. Retried successfully with the active GitHub CLI credentials, then configured this repository's credential helper to use `gh` for future pushes. Global Git authentication settings were left unchanged. `main` now tracks `origin/main`.

## 2026-11-28 — Workspace and public dependency health

- **Structure:** Scaffolded independent `apps/api` (NestJS) and `apps/web` (React/Vite) applications, with `packages/contracts` for browser-safe Zod schemas/types and `packages/domain` for pure currency normalization. Added pinned manifests, a strict pnpm workspace/lockfile, TypeScript builds, and shared-package watching. No starter application template was used.
- **Public endpoint:** Added anonymous `GET /health`, explicitly marked `@Public()` for the future global authentication guard. Each request checks the application's Prisma/pg connection and the configured private S3 bucket in parallel. HTTP 200 requires both; a dependency failure returns 503 with safe per-service states/latency and `Cache-Control: no-store`. Database connections are lazy so the API can report a database outage. Operations have two-second timeouts.
- **Frontend:** Added a live health screen with IBM Plex typography, thin borders, restrained status colors, and Lucide icons. It distinguishes an unreachable API from a reachable API with a failed dependency; unknown dependency states are not shown as healthy. Vite proxies API calls locally. PO screens remain pending.
- **Evidence:** Complete workspace build and TypeScript checks pass on the pinned Node 24 runtime, installed temporarily without changing global Node. Live anonymous requests returned 200 with both dependencies available, 503/database down after stopping only Postgres, 200 after recovery, 503/object storage down after stopping only RustFS, then 200 after recovery. Both containers were restored. The local health screen rendered successfully in the in-app browser. Vitest suites are scaffolded, but no complete passing suite run is recorded; database workflow integration coverage remains pending.

## 2026-11-28 — PO schema, roles, and authorization foundations

- **Decision:** Follow the user's simpler representation: PostgreSQL `Role[]` enum array on `users`, supporting Creator+Approver and optional Admin combinations; original PDF bucket/key and metadata directly on each PO. No role join table or files table. Store object keys, not expiring signed URLs or PDF bytes, in SQL.
- **Tables:** Added users, revocable auth sessions, purchase orders, ordered line items, immutable submission snapshots, and append-only action history. Snapshots preserve the content reviewed before rejection/edits/resubmission. Auth/session fields prepare for JWT+bcrypt; actual login and demo-user seeding remain pending.
- **Workflow:** Kept the brief's DRAFT/SUBMITTED/APPROVED/REJECTED states. Incomplete drafts support manual fallback; submission requires headers, the original PDF, positive/complete item values, and arithmetic within one rupee. Header-only extraction remains possible with an explicit future UI warning. Money uses integer paise, quantities use exact decimals, dates use SQL DATE, and normalized PO numbers have a global database unique constraint.
- **Permissions:** Added typed `@Roles(...)`/`RolesGuard` foundations and a PO resource policy. Admin can view all POs but requires Approver to decide; no role combination can decide its creator's own PO. Creator edits/submissions require ownership and DRAFT/REJECTED state. The future JWT guard must attach a trusted actor; resource rules must be rechecked in write transactions. No authenticated PO endpoints are exposed yet.
- **Database protections:** Prisma migrations include SQL checks/triggers for legal transitions, locked submitted/approved content, immutable creator/original PDF, version increments, actor roles, own-PO decision prohibition, rejection reasons, matching transactional action history, and immutable history/snapshots. Services must still authenticate, scope reads, build truthful snapshots, and pair line-item edits with a parent version/history write. Production restricted database credentials remain a deployment task.
- **Evidence and documentation:** Prisma schema validation/client generation succeeded and both migrations applied to the local database without a reset. Added `docs/DATA_MODEL.md` with relationships, policy matrix, transaction ordering, and implementation boundaries. Updated project/development documentation and the README. Confirmed the private brief, `.env`, generated Prisma client, and raw transcript exports remain ignored.

## 2026-11-28 — Schema review and seed preparation

- **User direction:** Review the current schema before making further database changes. Do not create/apply further migrations or synchronize/reset the database during review. Two initial migrations had already been applied locally; preserve the existing database and history.
- **Seed scope:** Prepare the four required accounts (`creator1`, `creator2`, `approver1`, `lead1`), an additional Admin account, and six realistic multi-line POs covering the workflow. Prepare a repeatable seed script without executing it against the database while the schema is under review.
- **Prepared implementation:** Added TypeScript fixtures and a separate `db:seed` command. Passwords come from `SEED_PASSWORD` and use bcrypt; repeated runs preserve existing records. Seed POs follow legal status/history/snapshot writes, attach private sample PDFs, and include a mismatch and own-PO decision scenario. Synthetic fields are explicitly documented as independent of the attached samples. The command is restricted to local development and does not apply schema changes.
- **Evidence:** The API/shared build compiles the seed implementation successfully. The seed command, database writes, S3 uploads, and automated tests have not been run during review. Updated documentation to show the current review pause and the prepared accounts/data.

## 2026-11-28 — Simplify submission events and review PO identity/snapshots

- **Action change:** Removed `RESUBMITTED` from the source schema/shared contract. Every submission uses `SUBMITTED`; its previous state identifies a first or later submission. Existing applied SQL/history remain unchanged, so the revised source is intentionally not yet synchronized to the local database.
- **PO number:** Removed the duplicate normalized-number column from the proposed Prisma schema and prepared seed code. Keep one unique `poNumber`, with trimming/uppercasing at the API boundary. Normalization meant text cleanup, not support for multiple business formats. Internal UUID identity remains under discussion because drafts may not yet have a reliable number and corrected numbers must not break history/relations.
- **Snapshot clarification:** Documented that the current design snapshots full content on every submission, while approval/rejection actions point to the reviewed snapshot. Draft/rejected edits currently have action history without full content snapshots. Detailed the transition table, JSON contents, revision/version distinction, and the alternative of snapshots per action if complete draft-edit reconstruction is desired.
- **Database pause:** No migration, schema synchronization, seed execution, or database writes were performed. The prepared seed script must wait until the database matches the final reviewed schema.
- **Constraint plan:** Documented distinct draft-save and persisted-submission validation contracts, server-controlled workflow fields, per-field failures, mandatory role/ownership/state checks, conditional database required-field checks, and atomic validation/state/snapshot/history writes. Submission validates saved database content rather than trusting the browser. PO endpoint implementation remains pending review.

## 2026-11-28 — Group original PDF metadata

- **Decision:** Follow the user's request to replace seven storage/file metadata columns with one nullable `originalFile` JSONB object on the PO. It contains bucket/key, filename, size, MIME type, SHA-256, and an ISO upload timestamp; no credentials, provider URLs, or expiring signed links.
- **Implementation:** Added a strict server-only Zod schema for a complete valid PDF metadata object. Updated the prepared seed writer and submission snapshot builder to use it. Missing attachment metadata is SQL NULL; submitted POs must have a valid complete object. Existing column-based indexes are removed from the proposed Prisma model; preserving bucket/key uniqueness will require a JSON expression index in the final database definition.
- **Review boundary:** Historical SQL and the local database remain unchanged. No migrations, database synchronization, seed execution, or database writes are part of this change.
- **Evidence:** Prisma formatting/client generation and the API/shared-package build succeeded. No references to the removed storage columns remain in active API source. Automated tests were not run.

## 2026-11-28 — Confirm identity, enable migrations, and initialize demo data

- **User clarification:** Keep the internal PO UUID. Use migrations during development; provide a consolidated initialization entry point that brings a fresh database to the final schema and seed data. This supersedes the earlier migration pause. Added `scripts/setup-database.mjs` / `pnpm db:setup` to build the API/shared contracts, apply pending migrations, and seed in order. It validates local/non-production settings before mutation, stops after a failure, and does not reset data. Keep this entry point current through final handoff; database/bucket provisioning is a prerequisite.
- **Migration:** Added a third migration instead of editing the two already applied files. It preserves PO identities, consolidates storage metadata into validated JSONB, retains bucket/key uniqueness and hash lookup through expression indexes, moves canonical uniqueness onto `po_number`, and collapses the old resubmission label into `SUBMITTED`. Existing database workflow/audit protections remain active after the transactional schema conversion.
- **Seed execution:** Added a private random seed password to the existing ignored local environment without changing service credentials, then ran `pnpm db:setup`. It created five bcrypt-hashed demo accounts, six POs, 18 items, four submission snapshots, 12 history events, and six private PDF objects. Counts cover two DRAFT, two SUBMITTED, one REJECTED, and one APPROVED PO. Working authentication/UI remains pending; no passwords or hashes are published.
- **Duplicate review behavior:** Defined the future upload flow as an editable extraction preview before persistence. An existing PO number leaves all read values visible with persistent inline help and blocks saving/submitting until corrected. Shared schemas define canonical number/availability/duplicate issues without exposing the existing PO's owner, ID, status, or content. Database uniqueness remains authoritative for races; UI form state must be retained on HTTP 409. Upload/PO endpoints and form UI remain to be implemented.
- **Direct Submit:** The future form supports Save draft or Submit without a prior draft save. Direct Submit creates and submits within one transaction, reusing the same validation/state helpers. Its CREATED and SUBMITTED history commit together, and only a final SUBMITTED row becomes visible. Seeded submitted POs already use this pattern; no new state or permissive initial-state exception is needed.
- **Evidence:** The setup command completed successfully; readback confirmed the counts/states above. Prisma's live-database-to-schema comparison reported no differences. Public health returned HTTP 200 with database and storage up after setup. Automated tests and a separate fresh-database replay have not been run.

## 2026-11-28 — Login, account status, and Admin Users

- **Sessions:** Implemented bcrypt login, five-minute JWT access cookies, eight-hour absolute database sessions, rotating opaque refresh tokens stored only as SHA-256 digests, and current-session logout/revocation. Signature verification restricts algorithm/issuer/audience/expiry. The global guard loads current status/roles/session validity on every protected request. The UI checks each minute/on focus and refreshes before access expiry; tokens never enter localStorage or response JSON.
- **Status and user management:** Replaced the user active boolean with ACTIVE/INACTIVE enum status and added an edit version in a fourth migration, preserving existing records. Updated the PO action trigger to use the new status. Admin-only Users supports combined roles, status changes, search, pagination, and per-row saving. Own-row edits are read-only in the UI and rejected by the API. Services lock actor/target in a consistent order, recheck the acting Admin, and reject stale versions. Deactivation revokes all target sessions atomically; reactivation requires login again.
- **Request protections:** Added Origin checks for cookie-authenticated mutations, HttpOnly/SameSite cookies (Secure in production), login/default request throttling, no-store API responses, redacted credentials, shared strict input schemas, and sanitized unexpected errors. Health stays anonymous and is exempt from throttling. The browser clears cached data on identity/role changes and coordinates session changes across tabs where supported.
- **UI direction:** Following user feedback, reduced Sign in to the title bar, username/password, and one button. A small live system-health indicator sits at the end of the title bar and links to the public health screen. Kept thin borders, mono labels, and sparse icons. The full health screen is now `/system-health`; `/health` remains the public JSON endpoint.
- **Issue and fix:** Adding the auth context/provider during Vite hot updates briefly left existing consumers with a different context identity, rendering a blank page. Separated the context/hook from the provider component and restarted the development server to clear stale module resolution after the file move; the simplified form then rendered with healthy system status. Also retained newer saved row versions while background list refetches catch up, preventing an old list response from undoing the local save state.
- **Evidence:** The fourth migration applied successfully without a reset. Workspace TypeScript checks, production builds, and formatting checks passed. Reviewed the simplified login screen with operational system status in the local browser. Candidate publication files were scanned against local credentials and the brief's email addresses; no matches were found, and the private brief/environment remain untracked. No automated tests were added/run, and a full manual authentication/role/deactivation exercise remains pending. Details and remaining deployment setup are in `docs/AUTHENTICATION.md`.

## 2026-11-28 — Clarify PO visibility and list tabs

- **User direction:** All is Admin-only; Mine is Creator-only and includes all owned states; Approvers see submitted POs plus approved/rejected POs they have actioned. Combined roles expose all applicable tabs. Added a dedicated Pending review tab so submitted POs remain reachable alongside Reviewed.
- **Policy foundations:** Updated the read policy and added typed Prisma union/tab scopes. Reviewed requires a current APPROVED/REJECTED state plus an actual persisted APPROVED/REJECTED event by this actor. Historical viewing alone does not qualify. A resubmitted PO moves out of Reviewed into Pending review until decided again. Role loss removes the corresponding visibility. The own-PO decision prohibition is unchanged.
- **Ordering:** Mine groups Draft/Rejected first, Submitted next, Approved last; newest update first within each group, then stable UUID order. Shared tab/priority contracts and the data-model notes record this. Future list queries must scope and sort in SQL before pagination. PO tab screens and list/detail endpoints remain pending; no PO UI completion is claimed.

## 2026-11-28 — Set the requested local demo password

- **User direction:** Simplify the local dummy password. Updated all five local demo accounts in one transaction with separately salted bcrypt cost-12 hashes, incremented their user versions, and revoked prior sessions. No plaintext password is stored in the users table.
- **Setup consistency:** Updated the ignored local seed setting and allowed nonempty passwords of at most 72 UTF-8 bytes in the localhost/non-production seed commands. Repeated ordinary seeds continue preserving existing accounts; the explicit reset was performed only for this request.
- **Publication:** Automatic approval review rejected publishing the literal demo credential to the public repository. Removed that value from candidate source/documentation; it stays in the ignored local environment and database hashes. Service credentials, the private brief, and raw transcript remain excluded from Git.

## 2026-11-28 — Role-based PO register and shared Users tab

- **User request:** Design the PO tabs for each role and the Admin-only Users tab. Added a shared horizontal navigation bar for All, Mine, Pending review, Reviewed, and Users, showing every tab granted by the current role combination. URLs preserve the selected view, search/status filters, and page. Unsupported views fail closed; a roleless account does not fetch PO data.
- **Register design:** Added compact ledger rows with linked PO numbers, item counts, vendor/date/creator, exact INR totals, status badges, and permitted actions. Included search, status filtering, refresh, pagination, and distinct loading/error/empty states. Users uses the same bar and retains Admin enforcement, combined-role editing, inactive status management, and own-row read-only behavior. The sign-in screen stays minimal.
- **API support:** Extended the in-progress PO list with shared Zod query/response contracts, scoped search, summary-only payloads, and server pagination. Mine groups Draft/Rejected, then Submitted, then Approved, using SQL counts/order/skip/take for each group in a repeatable-read transaction. This preserves the requested order across page boundaries. Other views use newest-update/UUID order.
- **Evidence:** TypeScript checks and production builds passed. Visually reviewed the Creator Mine register with the existing seeded POs in a separate browser tab. No automated tests were added/run. Details are in `docs/PO_VIEWS.md`.

## 2026-11-28 — Recover from intermittent access verification failures

- **Reported issue and evidence:** The user intermittently saw Unable to verify access. Development logs showed Vite proxy connection refusals for `/api/auth/me` during API watch restarts, followed by HTTP 200 checks after recovery. The client treated any failed background check as fatal and unmounted the protected form. Concurrent focus/visibility checks could also let an older failure replace a newer success.
- **Fix:** Deduplicated session checks and routed proactive refresh through the same check. Temporary failures retry with bounded exponential delay and a small reconnecting notice while the last verified access token/session remains valid. The protected area blocks at expiry but stays mounted, hidden/inert, to preserve local edits until recovery. A definitive 401 still clears the session; backend status/session/role guards remain authoritative. Recovery refetches active data, and epoch/revision checks discard stale responses around refresh/login/logout.
- **Verification:** Six focused Vitest regressions pass for background outage/recovery with unsaved input, initial outage recovery, expiry blocking with preserved state, revoked-session logout, concurrent-event deduplication, and stale-error suppression. Frontend TypeScript checks and production build pass. No live services were deliberately stopped during this investigation.

## 2026-11-28 — Keep drafts private and trim implied review copy

- **User direction:** Admin must not see draft POs. Updated the All tab's database scope and the union read scope/resource policy so Admin grants visibility only to non-draft records. Drafts remain visible to their own Creator, including an Admin+Creator through Mine. Direct detail and original-PDF routes reuse these scopes and deny inaccessible drafts with 404. Counts and paginated lists inherit the same filter.
- **UI:** Removed the implied submitted-content lock message and omit the review-actions area when no decision controls are available. Corrected the existing policy expectation to match the revised Admin rule; no new tests were added or run for this change.

## 2026-11-28 — Align register layout and simplify field focus

- **Issue and fix:** Purchase Orders and Users had separate heading typography/heights and zero bottom margins. Both now use the same register heading and page layout, with a 16px top margin, 16px heading gap, and 24px bottom gutter while tables scroll within the available space.
- **Navigation and fields:** Removed PO subtabs from Users; the Admin Users link remains in the app bar. Removed extra focus outlines/glows and accent underlines from text fields, including search and PO entry, while retaining their ordinary boundaries and validation errors. Button, checkbox, and select keyboard focus indicators remain.
- **Evidence:** Frontend TypeScript checks pass. Browser measurements of the PO register at 1280×720 confirm a 48px heading, 16px heading-to-panel gap, and 24px space below the panel; focused search has no outline or shadow. Users shares those same layout selectors. No automated tests were added or run.

## 2026-11-28 — Submission documentation and status refresh

- **Documentation:** Reworked the README around the live deployment, demo accounts and data, supported PDF extraction, local setup, request journey, access-control status codes, design choices, and known limitations. Updated linked setup, authentication, data-model, structure, and architecture notes to remove stale “planned” status claims.
- **Publication hygiene:** Kept deployment passwords and storage credentials out of docs, added the generated pnpm store to `.gitignore`, and documented the required AI transcript as a remaining handoff item because the conversation export needs a credentials review.
- **Verification:** `git diff --check` is clean. No application tests/build were run for this documentation-only pass; the README describes test coverage and the remaining live-integration gap.

## 2026-11-28 — Merge project conversations and review submission gaps

- **Transcript:** Exported the four project conversations with per-session chronology and one merged UTC timeline. Added a messages-only reading copy, complete textual tool activity, a manifest with snapshot hashes/counts/cutoffs, and explicit redaction/concurrency disclosures. Credential rotation is not verified; no rotation claim is made. Raw session records remain outside the repository.
- **Checks:** Node 24.22.3 workspace TypeScript and production builds passed before the concurrent OCR work completed. The recorded tests passed 13 domain, 18 frontend, and 32 API cases; five health HTTP tests hit the sandbox's localhost-port restriction. The permission retry was not executed because automatic approval review reported a quota failure. Final checks must use the stable combined tree.
- **Hosting evidence:** The public health screen reported all dependencies operational. Both Render services were on commit `8596f43` and configured to deploy On Commit; the API starts after migrations and monitors `/health`. The author is handling the database expiry separately.
- **Review:** Added `docs/SUBMISSION_REVIEW.md` with prioritized findings and `docs/TESTING.md` with recorded checks and a hosted acceptance matrix. The review identifies the split-site cookie configuration, published/local commit parity, printed-line-total validation, concurrency, and final transcript/credential handoff as the main remaining concerns.

## Entry format for future updates

### YYYY-MM-DD — Short title

- **Decision or issue:** What mattered and why.
- **Resolution:** The chosen approach or fix, including a trade-off when useful.
- **Evidence:** What was actually checked and the result, or what remains unverified.
