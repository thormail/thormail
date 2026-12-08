# ThorMail worker

Takes messages from the queue in PostgreSQL and sends them through the adapters. Run as many as you need, on any server that reaches the database. How it works is in [docs/architecture.md](../docs/architecture.md).

## Run

With Docker, see [docker/README.md](../docker/README.md). From source, with Node.js 24:

```bash
npm ci
npm start
```

The backend must have started once before, because it creates the tables.

## Settings

They come from the environment or from `worker/.env`.

| Variable | Default | Meaning |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME` | `localhost`, `5432`, `thormail_db` | Database |
| `DB_USER`, `DB_PASSWORD` | Required | Database user |
| `DB_SSL` | `false` | Encrypts the connection. The certificate is not verified |
| `ENCRYPTION_KEY` | Required | The same as the backend |
| `WORKER_NAME` | Host name | Name in the dashboard. Also `--name=...` |
| `WORKER_ID` | New at each start | Fixed identity. Different for each worker |
| `BATCH_SIZE` | `100` | Most jobs taken at once, and never more than 4 times `CONCURRENCY`. Also `--batch-size=...` |
| `CONCURRENCY` | `5` | Messages sent at the same time |
| `MAX_RETRIES` | `5` | Total attempts per message. Also `--max-retries=...` |
| `EXTENSIONS_PATH` | `extensions` | Folder for the adapters |
| `NPM_REGISTRY` | `https://registry.npmjs.org` | Used when the dashboard has no registry configured |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |

The logs are JSON, one object per line.

When an adapter is installed, updated or removed from the dashboard, the worker follows the change without a restart.

The worker stops if it loses the database for more than a minute. Use a Docker restart policy or systemd to start it again.
