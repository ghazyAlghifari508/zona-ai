# Altare deployment preparation

Build outside Altare with Bun 1.3.14: `bun install --frozen-lockfile && bun run build`. The build produces `.output` including public assets and the extraction worker. Build and run the image from the repository root:

```sh
docker build -t ghcr.io/OWNER/REPO:sha-COMMIT .
docker run --rm --env-file /secure/path/runtime.env -p 3000:3000 ghcr.io/OWNER/REPO:sha-COMMIT
```

Use lowercase owner/repository names. CI verifies pull requests and main; manually dispatch the workflow on main to publish `sha-<full commit SHA>` to GHCR after verification. Record the registry digest for deployment and rollback; restrict package access as appropriate. There is no automatic deployment. Never commit the runtime env file or pass secrets as build arguments.

Set `NODE_ENV=production`, `HOST=0.0.0.0`, and configurable `PORT` (default 3000); map the same port in ingress and Docker. Required runtime variables are `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `APP_URL`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NINE_ROUTER_BASE_URL`, `NINE_ROUTER_API_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `TAVILY_API_KEY`. APP_URL and BETTER_AUTH_URL must share an HTTPS origin. See `.env.example` and `docs/d2-production-readiness.md` for optional limits, embeddings and conditional payment variables. Production verifies PostgreSQL TLS. 9Router must be reachable separately; localhost inside the container is the container itself.

Before deployment: back up an existing database, run migration, run bootstrap if needed, deploy the image, then check `GET /healthz`, `GET /readyz` and the landing page. `/healthz` is liveness; `/readyz` checks database connectivity. Stop deployment on any migration failure. Do not migrate on container startup.

Run one-off tasks from a trusted checkout at the same commit with Bun and frozen dependencies installed, with `DATABASE_URL` set securely and `NODE_ENV=production`:

```sh
bun run db:migrate
bun run db:bootstrap
```

The migration role needs appropriate schema permissions and PostgreSQL with pgvector and pgcrypto; provision extensions beforehand if the role cannot create them. Bootstrap is transactional and skips a populated catalog. These tasks require the checkout, migrations, snapshot and dependencies; they are not included in the runtime image. No persistent application volume is expected: database and attachments live in external PostgreSQL and R2. In-memory limits reset on restart and apply per instance.

## Backup and recovery

Use managed backups or `pg_dump` on a secured operator machine with a PostgreSQL client compatible with the server. Before risky migrations, save a custom-format backup outside the container and server disk. For example, with credentials supplied securely via `PGSERVICE`/`.pgpass` and a restricted directory:

```sh
umask 077
pg_dump --format=custom --file=zona-pre-migration.dump "$PGSERVICE_URL"
```

`PGSERVICE_URL` should reference a configured service (for example `service=zona-production`), without embedding a password in shell history. Encrypt the dump before transfer to a private, access-restricted external backup location, such as a private R2 bucket or prefix, and verify access controls. Configure retention in the backup provider to match recovery requirements and capacity; do not retain unbounded copies on Altare or in Git. Schedule backups and perform actual restore verification in deployment/production QA. A database dump does not include R2 attachment objects or 9Router configuration; back those up separately.

For recovery, create an isolated recovery database with compatible extensions and privileges, decrypt a copy in a restricted location, then run `pg_restore --exit-on-error --no-owner --dbname="$RECOVERY_DATABASE_URL" zona-pre-migration.dump`. Verify data and application compatibility before any production recovery; never restore blindly over a live database.

## Rollback and D4 checks

Redeploy the previously recorded image digest and verify health and readiness. Image rollback does not undo schema migrations: use backward-compatible migrations across releases, or plan a coordinated recovery from the pre-migration backup, accounting for writes since that backup.

In the Altare console verify image pull access (including GHCR private package support or an approved alternative), platform architecture, runtime environment secret injection, port/ingress and HTTPS configuration, shutdown grace period and signals, health checks, outbound access to PostgreSQL, R2 and 9Router, and whether one-off tasks can run outside the application container. Do not assume private registry, custom startup commands or persistent volumes are supported. Configure deployment only in D4.
