# Local infrastructure

The application is still being planned. These commands prepare its PostgreSQL and S3-compatible dependencies; they do not start an API or frontend.

## Start

Use Node 24.22.3 from `.nvmrc` with your preferred version manager and start Docker Desktop. Then, from the repository root:

```sh
node scripts/setup-local-env.mjs
docker compose up -d --wait
docker compose run --rm storage-init
docker compose ps
```

The setup script creates a local `.env` with fresh random credentials and restrictive file permissions. It refuses to overwrite an existing file. The committed `.env.example` contains variable names only. Existing `.env` users can add missing settings manually; avoid printing credentials in logs or pasting them into chat.

| Service | Address | Persistence |
| --- | --- | --- |
| PostgreSQL 17.12 | `localhost:5432` | `postgres-data` named volume |
| RustFS 1.0.7 S3 API | `http://localhost:9000` | `object-data` named volume |
| RustFS console | `http://localhost:9001` | Same storage service |

Ports bind to `127.0.0.1`. The RustFS console uses `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` from your local `.env`. These are development bootstrap credentials. The one-shot `storage-init` setup service creates the bucket named by `S3_BUCKET` idempotently and blocks public access, then exits successfully. It is run explicitly so it is not treated as a continuously running service.

## Check and stop

```sh
docker compose exec postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
curl --fail http://localhost:9000/health
docker compose stop
```

`docker compose down` removes the containers/network and retains named-volume data. Do not add `--volumes` unless you intentionally want to delete the local database and stored PDFs. Container credentials initialize persistent state; changing an environment password does not reset an existing database volume.

## Later deployment

The API will read `DATABASE_URL`, `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `S3_FORCE_PATH_STYLE`. Update `APP_ORIGIN` and production JWT/cookie settings as part of deployment too. Never expose these server credentials through Vite's public environment variables.

Keep object keys in database records so changing providers does not bake a local hostname into the data. `S3_PUBLIC_ENDPOINT` is the browser-reachable signing endpoint when it differs from the API's storage endpoint. If the API later runs in Compose, internal hostnames are `postgres:5432` and `object-storage:9000`; browser links must still use a browser-reachable host.

Provision the hosted database and private bucket, configure TLS and restricted credentials, apply Prisma migrations, and transfer any needed data separately. Endpoint changes do not migrate local records/files automatically. Prisma's CLI and runtime may need separate connection URLs for providers with pooling.
