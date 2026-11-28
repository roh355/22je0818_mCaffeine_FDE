# Local infrastructure

The NestJS health API and React health screen form the first application slice. These commands prepare PostgreSQL, S3-compatible storage, and the initial database schema. Login, rotating sessions, and Admin user management are implemented; PO workflows remain pending.

## Start

Use Node 24.22.3 from `.nvmrc` with your preferred version manager and start Docker Desktop. Then, from the repository root:

```sh
node scripts/setup-local-env.mjs
docker compose up -d --wait
docker compose run --rm storage-init
docker compose ps
```

The setup script creates a local `.env` with fresh random credentials and restrictive file permissions. It refuses to overwrite an existing file. The committed `.env.example` contains variable names only. Existing `.env` users can add missing settings manually; avoid printing credentials in logs or pasting them into chat.

| Service             | Address                 | Persistence                  |
| ------------------- | ----------------------- | ---------------------------- |
| PostgreSQL 17.12    | `localhost:5432`        | `postgres-data` named volume |
| RustFS 1.0.7 S3 API | `http://localhost:9000` | `object-data` named volume   |
| RustFS console      | `http://localhost:9001` | Same storage service         |

Ports bind to `127.0.0.1`. The RustFS console uses `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` from your local `.env`. These are development bootstrap credentials. The one-shot `storage-init` setup service creates the bucket named by `S3_BUCKET` idempotently and blocks public access, then exits successfully. It is run explicitly so it is not treated as a continuously running service.

## Check and stop

```sh
docker compose exec postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
curl --fail http://localhost:9000/health
docker compose stop
```

`docker compose down` removes the containers/network and retains named-volume data. Do not add `--volumes` unless you intentionally want to delete the local database and stored PDFs. Container credentials initialize persistent state; changing an environment password does not reset an existing database volume.

## Run the health API

With Node 24.22.3 active and the services started:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start:api
```

Open `http://localhost:3000/health`. This route is public: no login, cookie, or token is required. It is explicitly marked with `@Public()` so the global authentication guard preserves that behavior. Keep `/health` at the root when adding an API prefix later.

Every request runs `SELECT 1` through the application's Prisma client/pg adapter and an authenticated `HeadBucket` through the S3 client, in parallel. Dependency operations have a 2-second timeout and no result caching. The client connects lazily, allowing the API to serve a 503 health response while PostgreSQL is unavailable.

- Both dependencies reachable: HTTP 200, `status: "ok"`.
- Database or bucket unavailable/inaccessible: HTTP 503, `status: "error"`, with each dependency's `up`/`down` state.
- Responses include check time and elapsed milliseconds, with `Cache-Control: no-store`; they omit endpoint addresses, credentials, exceptions, and stack traces.

The development API binds to localhost. Production mode binds to all interfaces for deployment. `pnpm --filter @po/api start:prod` reads the host's environment rather than requiring a local `.env` file. Public internet access will use the eventual deployment URL; there is no internet deployment yet.

```sh
pnpm typecheck
pnpm test
```

Vitest suites are scaffolded for health responses, component states, and currency normalization; a complete passing test run is not yet recorded. Run `pnpm dev` to watch both apps and the shared packages, then open `http://localhost:5173` for the login/workspace, or `/system-health` for public service health. Use a seeded username and your private `.env` value `SEED_PASSWORD`; `admin1` can manage Users.

## Database schema changes

Development migrations are enabled. The local database has all four migrations and the demo seed data. After dependency installation, the single setup entry point is:

```sh
pnpm db:setup
```

It builds the API/shared package, applies pending migrations, and seeds users/POs/PDF objects. PostgreSQL, the configured bucket, and environment credentials must already be available. New environment files get a random `SEED_PASSWORD` from the generator; older files need that setting added. Setup validates local/non-production configuration before running migrations, stops after any failed step, and never resets the database.

`pnpm db:migrate` applies committed migrations without deleting records. `pnpm --filter @po/api db:validate` validates the Prisma schema. Builds generate the ignored Prisma client automatically. The Prisma CLI loads the root local `.env`; hosted deployments supply `DATABASE_URL` in their environment.

The current database includes custom SQL checks/triggers and JSON expression indexes for workflow and audit rules, and matches the reviewed Prisma model. Use migrations to retain these protections; `prisma db push` does not carry the custom SQL definition. See [the data model](DATA_MODEL.md). The consolidated setup command will remain the handoff entry point as the schema evolves. PO HTTP services are still pending. See [authentication](AUTHENTICATION.md) for the implemented login/logout, refresh, status enforcement, and Admin Users endpoints.

## Later deployment

The API will read `DATABASE_URL`, `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_FORCE_PATH_STYLE`. Update `APP_ORIGIN` and production JWT/cookie settings as part of deployment too. Never expose these server credentials through Vite's public environment variables.

Keep object keys in database records so changing providers does not bake a local hostname into the data. `S3_PUBLIC_ENDPOINT` is the browser-reachable signing endpoint when it differs from the API's storage endpoint. If the API later runs in Compose, internal hostnames are `postgres:5432` and `object-storage:9000`; browser links must still use a browser-reachable host.

Provision the hosted database and private bucket, configure TLS and restricted credentials, apply Prisma migrations, and transfer any needed data separately. Endpoint changes do not migrate local records/files automatically. Prisma's CLI and runtime may need separate connection URLs for providers with pooling.
