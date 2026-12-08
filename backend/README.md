# ThorMail backend

The API, the scheduled tasks and the database migrations. How it works is in [docs/architecture.md](../docs/architecture.md).

## Run

With Docker, see [docker/README.md](../docker/README.md). From source, with Node.js 24 and PostgreSQL 18 (a new database also needs the `pg_partman` extension available):

```bash
npm ci
npm start
```

The start creates or updates the tables. If there are no users, it creates the first one with `EMAIL` and prints its password.

## Settings

They come from the environment or from `backend/.env`.

| Variable | Default | Meaning |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME` | `localhost`, `5432`, `thormail_db` | Database |
| `DB_USER`, `DB_PASSWORD` | Required | Database user |
| `DB_SSL` | `false` | Encrypts the connection. The certificate is not verified |
| `ENCRYPTION_KEY` | Required | Encrypts the adapter credentials. The same in every backend and worker |
| `JWT_SECRET` | Required | Signs the dashboard sessions. The same in every backend |
| `PORT` | `4000` | Port of the API |
| `MASTER` | `true` | `false` in every backend except one. The master runs the migrations and the scheduled tasks |
| `EMAIL`, `STARTUP_PASSWORD` | None, random | First user, the owner of the installation. Used only when there are no users |
| `CORS_ORIGIN` | `*` | Addresses that can call the backend from a browser, separated by commas |
| `DASHBOARD_URL` | `CORS_ORIGIN`, if it is one address | The HTTPS address of the dashboard. Without it there are no passkeys |
| `TRUST_PROXY_HOPS` | `1` | Number of reverse proxies in front of the backend |
| `MAX_PAYLOAD_MB` | `2` | Maximum size of a request |
| `IDEMPOTENCY_TTL` | `86400` | Seconds that an idempotency key is remembered |
| `EXTENSIONS_PATH` | `extensions` | Folder for the adapters |
| `NPM_REGISTRY` | `https://registry.npmjs.org` | Used when the dashboard has no registry configured |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |

The backend stops if it loses the database for more than a minute. Use a Docker restart policy or systemd to start it again.
