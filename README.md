# Purchase Order Approvals

**Rohan Sony**

**Admission number: 22je0818**

Internal purchase order review and approval tool for the mCaffeine FDE assessment.

Repository: [roh355/22je0818_mCaffeine_FDE](https://github.com/roh355/22je0818_mCaffeine_FDE).

**Current status:** architecture planning and local infrastructure are ready. The application, public deployment, test accounts, and PDF extraction are not implemented yet. This README will be completed as those milestones are delivered.

## Planned stack

- React and TypeScript frontend built with Vite.
- NestJS API with JWT authentication, bcrypt password hashing, and explicit role/resource policies.
- Shared Zod contracts and framework-independent PO validation.
- Prisma 7 with PostgreSQL; AWS SDK v3 with private S3-compatible object storage.
- PDF.js text extraction and a manual-entry fallback for unreadable documents.
- Vitest for domain, API/integration, and component tests.
- Minimal ledger-style UI with thin borders, IBM Plex fonts, and Lucide icons.

See [the stack plan](docs/STACK_PLAN.md) for exact selected versions, compatibility findings, authorization rules, and the proposed processing workflow.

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

On upload, the browser will send the PDF to the backend. The backend will authenticate the creator, validate the upload, store the original file, extract usable text, and persist an editable DRAFT with extraction diagnostics. Unreadable text will lead to manual entry. Failed draft creation will clean up the associated object where possible. The response will return structured PO data and validation findings for review.

Submission will rerun validation on the server. Approve/reject will check the current actor, ownership, and status, then commit the status change and append-only history together. Original PDF access will require the same permission check as the PO before issuing a signed link. These are planned behaviors, not implemented features.

## Samples and project records

The four supplied PO fixtures live in [`samples/`](samples/). The private assessment brief is excluded from version control. Other PDFs are ignored by default, with only the four sample paths explicitly allowed.

- [Build log](BUILD_LOG.md): significant decisions, problems, fixes, and verification evidence.
- [AI session instructions](ai-session/README.md): location and handling for the later full conversation export.

The conversation export remains pending. Raw exports are ignored until reviewed for publication; the transcript may contain private details from reading the brief. No application starter template has been used yet.

## Verification so far

- Strict peer-dependency resolution succeeded for the proposed library versions in a temporary folder outside this repository.
- PostgreSQL authenticated TCP access and the reported 17.12 version were checked.
- AWS SDK v3 upload/download and a presigned GET succeeded against RustFS; an unsigned object GET was denied. The temporary check object was removed.
- Compose configuration, the names-only environment example, local environment file permissions, and overwrite protection were checked.

Application runtime compatibility and business-rule tests will be verified during implementation. The health endpoint, permission-check code locations, four demo logins, live URL, supported extraction levels, and known application limitations will be documented here as they become available.
