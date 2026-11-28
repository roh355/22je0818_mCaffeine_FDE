# Purchase Order Approvals

**Rohan Sony**

**Admission number: 22je0818**

Internal purchase order review and approval tool for the mCaffeine FDE assessment.

Repository: [roh355/22je0818_mCaffeine_FDE](https://github.com/roh355/22je0818_mCaffeine_FDE).

**Current status:** the separate React/NestJS workspace, shared TypeScript packages, local infrastructure, public health API/screen, current Prisma schema/migrations, and one-command setup with demo users/POs are implemented. Login/logout, session refresh, inactive-account enforcement, and Admin user management are also implemented. PO workflow screens/endpoints, public deployment, and PDF extraction are still pending.

## Planned stack

- React and TypeScript frontend built with Vite.
- NestJS API with JWT authentication, bcrypt password hashing, and explicit role/resource policies.
- Shared Zod contracts and framework-independent PO validation.
- Prisma 7 with PostgreSQL; AWS SDK v3 with private S3-compatible object storage.
- PDF.js text extraction and a manual-entry fallback for unreadable documents.
- Vitest for domain, API/integration, and component tests.
- Minimal ledger-style UI with thin borders, IBM Plex fonts, and Lucide icons.

See [the stack plan](docs/STACK_PLAN.md) for exact selected versions, compatibility findings, authorization rules, and the proposed processing workflow.

See [the project structure](docs/PROJECT_STRUCTURE.md) for module boundaries and [the data model](docs/DATA_MODEL.md) for tables, enum-array roles, PDF references, workflow constraints, and authorization.

## Local infrastructure

Prerequisites: Docker Desktop and Node 24.22.3 (pinned in `.nvmrc`). From the repository root:

```sh
node scripts/setup-local-env.mjs
docker compose up -d --wait
docker compose run --rm storage-init
docker compose ps
```

The setup script generates local credentials in an ignored `.env` and refuses to overwrite an existing file. PostgreSQL listens on `localhost:5432`, the RustFS S3 API on `http://localhost:9000`, and its console on `http://localhost:9001`. Ports bind only to the local machine. The setup service creates the private development bucket and blocks public access.

Data persists in Docker named volumes. `docker compose stop` stops the services; `docker compose down` removes containers while retaining those volumes. Adding `--volumes` deletes their data. See [local development](docs/LOCAL_DEVELOPMENT.md) for details and the later deployment configuration.

## Health API

Development migrations are enabled, and the local database matches the current schema: stable internal UUIDs, one submission action, one unique PO-number column, and grouped original-PDF metadata. After preparing the local services/environment, initialize the schema and demo data with `pnpm db:setup`. This builds the API/shared package, applies pending migrations, and seeds without a reset. The configured database and private bucket must already exist. See [seed/setup details](docs/SEED_DATA.md).

With Node 24.22.3 active:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start:api
```

Open `http://localhost:3000/health` without logging in. Each request checks database access with `SELECT 1` and the configured private bucket with an authenticated S3 `HeadBucket`. It returns HTTP 200 only when both succeed, and HTTP 503 if either fails. The JSON reports each dependency's state and latency, with no credentials or stack traces. Results are not cached, and dependency operations time out after 2 seconds. The route is explicitly marked public and exempt from the global authentication guard.

Run `pnpm typecheck` and `pnpm test` for the API's static and Vitest checks. This is a local endpoint; a public internet deployment is still pending.

Run `pnpm dev` to develop both apps and the shared packages. Open `http://localhost:5173` for the authenticated workspace, `/login` to sign in, `/users` for Admin user management, or `/system-health` for the public health screen. The health screen polls the public endpoint and reports each dependency. The frontend and API remain separately buildable/runnable.

## Login and Users

Sign in at `/login` with a seeded username and `SEED_PASSWORD` from your private `.env`. Admins can manage other users' role combinations and ACTIVE/INACTIVE status at `/users`. Your own row is read-only, enforced by the API as well as the UI.

Five-minute JWTs use HttpOnly cookies and rotating refresh sessions with an eight-hour absolute lifetime. The API checks current status/roles/session validity on every protected request. The UI also checks every minute and on focus; deactivation revokes all target sessions. Logout revokes the current session. See [authentication and user administration](docs/AUTHENTICATION.md) for endpoints and configuration.

## Proposed architecture and request journey

```mermaid
flowchart LR
    Browser[React frontend] -->|Authenticated API requests| API[NestJS API]
    API --> Auth[JWT guard and PO policy]
    API --> PDF[PDF.js extraction and validation]
    API -->|AWS SDK| S3[Private S3-compatible storage]
    API --> Prisma[Prisma]
    Prisma --> Postgres[(PostgreSQL)]
    Contracts[Shared Zod contracts and domain rules] -.-> Browser
    Contracts -.-> API
```

On upload, the browser will send the PDF to the backend for an editable extraction preview. The backend will authenticate the creator, validate the upload, extract usable text, and return candidate fields/diagnostics and duplicate findings. Unreadable text will lead to manual entry. A duplicate number keeps extracted values visible with inline help; it reveals no other PO's contents. The browser retains the selected File and form values until Save draft or Submit.

Save draft will store the original in private object storage and persist an owned DRAFT, its items, and history. Submit can create and submit a new PO in one transaction, with no earlier saved draft required; it validates persisted content and commits the submitted PO, snapshot, and events together. Existing drafts/rejected POs use the same submission rules. Unique-number races return a field conflict while preserving the form; failed creation cleans up its stored object where possible. PO lists will provide role-based All, Mine, Pending review, and Reviewed tabs; Mine places approved POs last, and Reviewed includes currently approved/rejected POs with a decision by that approver. Approve/reject will check actor, ownership, current version/state, then commit status/history together. Original PDF access will check PO visibility before signing a link. These HTTP/form behaviors are planned; seed transactions already follow the same database state rules.

## Samples and project records

The four supplied PO fixtures live in [`samples/`](samples/). The private assessment brief is excluded from version control. Other PDFs are ignored by default, with only the four sample paths explicitly allowed.

### Demo seeds

The seed script has created these five local accounts:

| Username    | Roles              |
| ----------- | ------------------ |
| `creator1`  | Creator            |
| `creator2`  | Creator            |
| `approver1` | Approver           |
| `lead1`     | Creator + Approver |
| `admin1`    | Admin              |

Sign in using a seeded username and the private root `.env` value `SEED_PASSWORD`. Passwords are stored as individually salted bcrypt hashes and never published. Six synthetic POs have three items each, split across creator1, creator2, and lead1, covering all four states, a total mismatch, a rejection reason, and an own-PO decision scenario. Their PDF attachments reuse the supplied samples and do not match the synthetic field values; this is demo data, not PDF extraction output. See [seed data and setup](docs/SEED_DATA.md) for details.

- [Build log](BUILD_LOG.md): significant decisions, problems, fixes, and verification evidence.
- [AI session instructions](ai-session/README.md): location and handling for the later full conversation export.

The conversation export remains pending. Raw exports are ignored until reviewed for publication; the transcript may contain private details from reading the brief. The workspace was scaffolded directly without a starter application template.

## Verification so far

- Strict peer-dependency resolution succeeded for the proposed library versions in a temporary folder outside this repository.
- PostgreSQL authenticated TCP access and the reported 17.12 version were checked.
- AWS SDK v3 upload/download and a presigned GET succeeded against RustFS; an unsigned object GET was denied. The temporary check object was removed.
- Compose configuration, the names-only environment example, local environment file permissions, and overwrite protection were checked.
- Prisma validation, client generation, workspace builds, and TypeScript checks pass. All four migrations applied locally without a reset, and Prisma reports no schema difference.
- `pnpm db:setup` created five users, six POs, 18 line items, four submission snapshots, 12 history events, and six private sample-PDF objects.
- Live anonymous health requests returned 200 with dependencies up, 503 with Postgres stopped, 200 after recovery, 503 with object storage stopped, and 200 after recovery. Both services were restored.

Vitest suites are scaffolded; a complete passing run, automated database business-rule coverage, and a separate fresh-database setup replay remain pending. Role-check foundations are in `apps/api/src/auth/roles.guard.ts`; PO ownership/state policy is in `apps/api/src/purchase-orders/purchase-order.policy.ts`. They will be wired into authenticated PO routes during implementation. Local login instructions and session/user-management behavior are in [authentication](docs/AUTHENTICATION.md). The live URL, deployed demo credentials, supported extraction levels, and remaining application limitations will be documented as those features become available.
