# Project structure

The repository is a pnpm workspace. Frontend, API, and shared packages build independently. PostgreSQL, authorization, audit records, and storage credentials stay behind the API boundary.

```text
apps/
  api/
    prisma/             Schema and committed migrations, including SQL constraints/triggers
    src/
      auth/             JWT/cookie sessions, Origin/auth/role guards
      common/           Input parsing and sanitized API exception handling
      users/            Admin user listing and role/status updates
      health/           Anonymous dependency health checks
      purchase-orders/  Scoped routes, policy, workflow, extraction, validation
      storage/          S3-compatible upload/read and private-file handling
      database/         Prisma client, setup and demo seed code
  web/
    src/
      features/         Login/workspace, Users, health, and PO workflow screens
      components/       Shared workspace layout and reusable UI controls
      lib/              API client and response validation
packages/
  contracts/src/        Shared Zod schemas and inferred API types
  domain/src/           Framework-independent money helpers
docs/                   Data model, workflow, setup, and architecture notes
infra/storage/          Local private-bucket configuration
samples/                Four supplied PDF fixtures
scripts/                Local environment and database setup helpers
ai-session/             Guide for the required conversation export
```

## Request and module boundaries

The React app calls the NestJS API using cookie-authenticated requests. API controllers validate inputs and pass the trusted actor to services. Role guards check endpoint capabilities; `PurchaseOrderPolicy` handles per-record visibility, ownership, and state. Mutating services recheck policy under transaction locks and write PO changes, snapshots, and action history atomically.

The API uses Prisma with PostgreSQL. Its S3 storage service keeps original PDFs in a private S3-compatible bucket and issues access only after the PO visibility check. PDF.js extracts text on the server and returns editable candidate fields with warnings. The browser does not receive storage credentials or database models.

`@po/contracts` contains shared request/response schemas and roles/statuses. `@po/domain` contains pure money parsing/formatting helpers. These packages do not import NestJS, React, database drivers, credentials, or filesystem code.

## Development commands

```sh
pnpm install --frozen-lockfile
pnpm db:setup
pnpm dev
```

The frontend is at `http://localhost:5173`; the API listens on `http://localhost:3000`. Vite proxies `/api` and `/health` to the API. PostgreSQL and RustFS are separate Docker services; see [local development](LOCAL_DEVELOPMENT.md).

```sh
pnpm build
pnpm typecheck
pnpm test
```

Vitest covers shared domain logic, API policy/controller/service/error/PDF behavior, and frontend components/session handling. External services are mocked in automated tests. Builds create the ignored Prisma client and frontend `dist` output. Production deployment configuration lives in the hosting provider rather than a committed Render blueprint.

See [authentication](AUTHENTICATION.md), [data model](DATA_MODEL.md), [PO views](PO_VIEWS.md), and [seed data](SEED_DATA.md) for endpoint and policy details.
