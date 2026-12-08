# Run ThorMail with Docker

This folder builds and starts everything from source: PostgreSQL 18 with `pg_partman`, the backend, the dashboard and the workers.

## Requirements

- Docker with the Compose plugin.
- `openssl`, to create the secrets.
- 2 GB of free memory and 5 GB of disk.

## Start

```bash
cd docker
./setup.sh admin@example.com
docker compose up -d --build
```

`setup.sh` creates `.env` with random secrets and prints the password of the first user, the owner of the installation. Open <http://localhost:3000> to sign in, and change the password.

If you open the dashboard from another computer, pass the name or IP of the server: `./setup.sh admin@example.com 203.0.113.10`.

The database tables are created when the backend starts.

## Settings

Edit `.env` and run `docker compose up -d` again.

| Variable | Default | Meaning |
|---|---|---|
| `EMAIL` | Required | Email of the first user, the owner of the installation |
| `STARTUP_PASSWORD` | Random | Password of the first user. Used only when there are no users |
| `DB_PASSWORD` | Required | Database password. Changing it here does not change an existing database |
| `JWT_SECRET` | Required | Signs the dashboard sessions |
| `ENCRYPTION_KEY` | Required | Encrypts the adapter credentials. **Keep a copy** |
| `PUBLIC_API_URL` | `http://localhost:4000` | Address of the backend as seen from the browser |
| `BACKEND_PORT`, `DASHBOARD_PORT` | `4000`, `3000` | Ports on this machine |
| `WORKER_REPLICAS` | `1` | Number of workers. To send faster, raise `CONCURRENCY` first |
| `CORS_ORIGIN` | `*` | Addresses that can call the backend from a browser, separated by commas |
| `DASHBOARD_URL` | `CORS_ORIGIN`, if it is one address | The HTTPS address of the dashboard. Without it there are no passkeys |
| `TRUST_PROXY_HOPS` | `1` | Number of reverse proxies in front of the backend. Use `0` if it is open to the clients directly |
| `MAX_PAYLOAD_MB` | `2` | Maximum size of a request |
| `BATCH_SIZE`, `MAX_RETRIES` | `100`, `5` | Most jobs that a worker takes at once (never more than 4 times `CONCURRENCY`), and attempts per job |
| `WORKER_NAME` | Container name | Name of the worker in the dashboard. Leave it empty with several replicas, so each one keeps its own |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `DB_SSL` | `false` | Encrypt the connection to PostgreSQL. Alone, it does not verify the certificate of the server |
| `DB_SSL_VERIFY` | `false` | Encrypt and verify the certificate with the public authorities. For a certificate of your own, give `DB_SSL_CA`, the path of its file inside the container, in an override file with a volume |
| `NPM_REGISTRY` | npm | Address of the registry for the adapters, for example a mirror of your company. The dashboard can change it too |
| `IDEMPOTENCY_TTL` | `86400` | Seconds that an `X-Idempotency-Key` is remembered |
| `RATE_LIMIT_PER_MINUTE` | `10000000` | Requests of `/v1` per minute, for each workspace and backend process. The default only stops a broken loop |
| `CONCURRENCY` | `5` | Messages that a worker sends at the same time. `setup.sh` writes 25 for new installations. Each worker opens at most `min(CONCURRENCY, 10) + 3` database connections, so 13 or fewer |

## Common tasks

```bash
docker compose ps                  # state of each service
docker compose logs -f backend     # logs
docker compose down                # stop and keep the data
docker compose down -v             # stop and DELETE all the data
```

### Back up

The backup needs the database and the `.env` file. Without the same `ENCRYPTION_KEY`, the adapter credentials cannot be read.

```bash
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > thormail.dump
```

### Sign in after losing the phone

The owner of the installation removes the two-step verification and the passkeys of anybody in **Users**. If the owner lost their own phone and their recovery codes, do it on the server. Their open sessions end, and the password is enough again:

```bash
docker compose exec backend node src/reset-sign-in.ts owner@example.com
```

### Update

Make a backup, get the new code and run `docker compose up -d --build --remove-orphans`. New migrations run by themselves, and `--remove-orphans` removes the containers of services that a new version renamed or no longer has. Update the workers on other servers at the same time. The first start downloads the installed adapters again, so the server needs access to the npm registry.

If your installation is of an older ThorMail, such as the paid beta, with Redis or the images of Docker Hub, read [Update an installation of an older version](../docs/guides/update-an-installation-of-an-older-version.md) first.

### Use less memory

Many workers with a low `CONCURRENCY` waste memory. If you have several, use one or two with a higher number, for example `WORKER_REPLICAS=1` and `CONCURRENCY=50` in place of 10 workers with 5. Check the sending limits of your providers: they see the same number of messages at the same time. The measurements are in [decision 0004](../docs/decisions/0004-keep-the-workers-in-node-js.md).

## Workers on other servers

A worker needs only the database and the same `ENCRYPTION_KEY`. Build it from the root of the repository:

```bash
docker build -f docker/worker/Dockerfile -t thormail-worker .
docker run -d --init --restart unless-stopped --stop-timeout 40 --env-file worker/.env thormail-worker
```

`worker/.env.example` lists the variables. Give each one a `WORKER_NAME`, such as `mail-server-2`, so the **Workers** page says which one it is. Docker sees a worker as healthy while its heartbeat reaches the database: it writes the file `ALIVE_FILE` every 5 seconds, and the health check of the image reads its time. The compose file does not publish the PostgreSQL port. If you open it, use a private network or a VPN.

## The dashboard in a static hosting

The dashboard is only static files, so Cloudflare Pages, Netlify, an S3 bucket or any web server can host it. It needs no functions or workers. The backend stays on your server, with HTTPS.

| Setting | Value |
|---|---|
| Root folder | The root of the repository, because the build also needs `shared/` |
| Build command | `cd dashboard && npm ci && npm run build` |
| Output folder | `dashboard/dist` |
| Node.js version | 24 |
| Build variable `PUBLIC_API_URL` | Address of the backend, for example `https://api.example.com` |

- Set `CORS_ORIGIN` of the backend to the address of the dashboard.
- The address of the backend is written in the page by the build. To change it, build again.
- Every address that is not a file must answer `index.html`. Cloudflare Pages does it by itself. In others, turn on the option for single-page applications.
- `dist/_headers` has the security headers for Cloudflare Pages and Netlify. In others, add them by hand.

## In production

- Put a reverse proxy with HTTPS in front of the dashboard and the backend. It must allow WebSocket connections to the backend.
- Set `PUBLIC_API_URL` to the HTTPS address of the backend, and `CORS_ORIGIN` to the address of the dashboard. Passkeys then work on that address.
- Close ports 3000 and 4000 to the outside.
