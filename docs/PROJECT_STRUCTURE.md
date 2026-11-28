# Project structure

The repository is a pnpm workspace. API and frontend have independent entry points, dependencies, builds, and development processes. The shared packages are framework-independent libraries, not services.

```text
apps/
  api/
    prisma/             Schema, generated SQL migration, workflow constraint migration
    prisma.config.ts    CLI configuration and local environment loading
    src/
      auth/             JWT/cookie sessions, Origin/auth/role guards, login/logout/refresh
      common/           Shared input parsing and sanitized API exception handling
      users/            Admin list/update with self-edit and concurrency restrictions
      config/           Validated server-only environment settings
      database/         Prisma client/pool, health check, prepared seed script/fixtures
      health/           Anonymous GET /health, orchestration, HTTP tests
      purchase-orders/  Resource policy; workflow services/controllers come next
      storage/          S3 client and dependency check
      app.module.ts     NestJS module composition
      main.ts           API entry point
  web/
    src/
      features/auth/    Auth provider, protected routes, login and workspace screens
      features/users/   Admin users register and role/status editing
      features/health/  Public health screen, presentation component, component tests
      components/       Shared workspace layout/navigation
      lib/              HTTP client boundary and shared response validation
      app.tsx           Routing and query provider
      main.tsx          Browser entry point
      styles.css        Ledger-style visual foundation
packages/
  contracts/src/        Zod schemas and inferred request/response types
  domain/src/           Pure money parsing/formatting; future PO calculations
infra/storage/          Local private-bucket configuration
scripts/                Local setup helpers
samples/                Allowed PO fixtures
docs/                   Architecture and development notes
ai-session/             Transcript guide and later export
```

## Sharing code

`@po/contracts` defines health, auth/session, Admin user management, roles/statuses/actions, and rejection input schemas with inferred types. The API validates its outgoing health result with that schema; the browser validates the response with the same schema. Extend this package with draft/submit/response schemas as those features are implemented.

`@po/domain` currently contains exact currency-string normalization to integer paise and INR formatting. It will hold pure business calculations and validation that both the API and UI can run. It imports no NestJS, React, database driver, credentials, or filesystem code.

API and browser import shared packages by name using `workspace:*`, rather than reaching into one another's source folders. Shared libraries compile to ESM and emit declaration files. pnpm builds dependencies before their consumers; the normal workspace scripts handle this order.

Keep Prisma definitions, stored credentials, authentication decisions, audit writes, and object-storage clients in the backend. Shared validation improves consistency, but the backend still reruns it and owns authorization. Database row types are not public response contracts.

## Development

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` performs an initial build, then watches shared libraries, compiles/restarts the API, and starts Vite. The browser app runs on `http://localhost:5173` and the API on `http://localhost:3000`. Vite proxies `/health` and `/api` to the API so browser calls use one origin during development. PostgreSQL and object storage are separate Docker services; see [local setup](LOCAL_DEVELOPMENT.md).

```sh
pnpm build
pnpm typecheck
pnpm test
```

Vitest remains the only test runner. NestJS HTTP tests use Supertest; frontend component tests use Testing Library and jsdom. The backend remains separately runnable with `pnpm start:api` after a build. The built frontend is in `apps/web/dist`; production hosting/reverse proxy configuration is still pending.

The frontend includes login, authenticated workspace, Admin Users, public service health, manual PO draft/submit screens, PDF extraction preview/source reading, and an approver queue. OCR for image-only files and rejection flows remain future work. See [authentication](AUTHENTICATION.md).

See [the data model](DATA_MODEL.md) for table relationships and policy details. Prisma's generated client is ignored and regenerated during builds; migrations and the schema are committed.

`pnpm db:setup` is the consolidated local initialization command: it builds the API/shared package, applies pending migrations, and seeds [demo users and POs](SEED_DATA.md). It has run successfully locally. Normal builds and API startup do not insert demo data. Internal PO UUIDs remain stable; manual-entry draft and submit behavior is described in [the data model](DATA_MODEL.md).
