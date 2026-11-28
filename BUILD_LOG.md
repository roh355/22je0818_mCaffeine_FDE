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

## Entry format for future updates

### YYYY-MM-DD — Short title

- **Decision or issue:** What mattered and why.
- **Resolution:** The chosen approach or fix, including a trade-off when useful.
- **Evidence:** What was actually checked and the result, or what remains unverified.
