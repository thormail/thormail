---
type: guide
kit: 2
title: Update an installation of an older version
status: active
summary: What to do, and what changes, when an installation of an older ThorMail moves to this version.
owner: ThorMail maintainers
updated: 2026-12-08
audience: administrators
applies_to: installations of the older versions, with Redis or the images of Docker Hub
paths: backend/database/migrations/**, docker/**
tags: update, upgrade, migration
---

# Update an installation of an older version

## When to use this

You run an older ThorMail: the paid beta with a license, with Redis, or with the images of Docker Hub. The update keeps your users, API keys, adapters and their credentials, webhook addresses, templates, rules and the messages that wait. A test installs the published old version, fills it, updates it and checks all of it on every release.

## From the paid beta to the open source version

ThorMail is now open source under the [MIT license](../../LICENSE), and everything is free. When you update:

- **The license is no longer needed or read.** The update deletes the saved license. There is no key to enter, nothing to renew, and the dashboard has no license screen.
- **The limits of the plans end.** The beta limited the number of workers, adapters and workspaces, and without a valid license it connected no adapters and sent nothing. Now there are no limits but the ones of your server and your providers.
- **ThorMail calls no server of its own.** The beta checked its license with `licenses.thormail.io` from time to time; that server is gone, and nothing replaces it. ThorMail only calls the npm registry, to install adapters, and your providers.
- Everything that you configured stays: users, workspaces, API keys, adapters and their credentials, webhook addresses, templates, rules and the messages that wait.

If you paid for the beta, thank you: it made this version possible. If the project is useful to you, you can still support it with the **Donate** link of the dashboard.

## Steps

1. **Make a backup** of the database and keep your `.env`, as [the guide of Docker](../../docker/README.md#back-up) explains. After this update the database cannot go back to an older version.
2. **Stop the applications that send messages** a few seconds before the update: messages that wait in Redis are not sent.
3. If your installation came from the images of Docker Hub, follow [the next section](#from-the-images-of-docker-hub) first.
4. Get the new code and run `docker compose up -d --build --remove-orphans`. The migrations run by themselves. `--remove-orphans` removes the Redis container, and the one of the dashboard, whose service was called `frontend`: without it, the old container keeps the port of the dashboard.
5. Update the workers on other servers at the same time: the first start converts the saved adapter credentials to a stronger encryption, which an older worker cannot read.
6. **Wait for the first start.** It creates new indexes and prepares the partitions, and meanwhile no message is accepted or sent. With 3 million messages and 9 million lines of history (7 GB) it took about 40 seconds. It also downloads the installed adapters again, so the server needs access to the npm registry.

## From the images of Docker Hub

Installations made with the first public compose file keep their database in an **unnamed volume**. `docker compose down` followed by `up` starts with an empty database.

1. Make a backup as above, and keep your `.env`.
2. Do not run `docker compose down`.
3. Build the new images from the root of this repository:

   ```bash
   for part in backend worker dashboard; do
     docker build -f docker/$part/Dockerfile -t thormail-$part .
   done
   ```

4. In your compose file, use the images `thormail-backend`, `thormail-worker` and `thormail-dashboard` (in the service `dashboard`), delete their `pull_policy` lines and add `restart: unless-stopped` to the three services.
5. Run `docker compose up -d`.

Users, API keys, adapters, webhook addresses and queued messages are kept. Two variables need attention:

- `JWT_SECRET` is now required.
- `IS_MASTER` is now `MASTER`. Change it on extra backend servers **before** the update, or they run the scheduled tasks twice.

## What changes

### Redis and PM2

The backend is now one process, without PM2. `BACKEND_PROCESSES` is ignored. To use more processes, run more backend containers with `MASTER=false` behind a load balancer. Each one opens about 11 database connections.

Redis is no longer used:

- **Messages that are still waiting in Redis are not sent.** To avoid it, stop the applications that send messages a few seconds before the update.
- Idempotency keys from before the update are forgotten, and so are unfinished password recoveries.
- The `REDIS_*` variables are ignored. Run `docker compose up -d --build --remove-orphans` to remove the Redis container.

### Other changes

- The adapters receive the original bytes of each webhook, so they can verify the signature of the provider. Adapters that do not use them work as before.
- New variables: `DB_SSL_VERIFY`, `DB_SSL_CA` and `RATE_LIMIT_PER_MINUTE`. A query that takes more than a minute ends, except in the migrations.
- A message that waited more than 3 days was never sent and stayed waiting. Now it ends as failed, with the reason in its history.
- An adapter is installed without running the scripts of its packages, for security. All the published adapters work like this.
- The statistics per adapter of older versions (`provider_stats`) are deleted by the update: nothing read them. The health and the results of each adapter start from the update.
- `MIGRATION_FORCE` is no longer read: it ran a script that deleted all the tables.

The queue finds a message by part of its address or words of its subject. The first start builds an index for it, which takes about as long as the one of the first update.

Templates can belong to one workspace. The ones you have are global, as before, and keep their IDs. Only the owner of the installation creates or changes global templates; the others create the ones of their workspace. The table `global_templates` is now `templates`, and the dashboard routes `/api/global-templates` are now `/api/templates`; only the dashboard used them.

A message for an `adapterId` that is not configured in the workspace now answers `400`. Before, it was accepted and never sent.

### Roles and permissions

Roles and permissions are new. Nobody loses access to their workspace:

- **One owner manages the installation.** The first owner of the first workspace (the person who installed ThorMail) becomes the owner of the installation: they can do everything in every workspace, and are no longer listed in any of them.
- **Each workspace has its own roles**, with permissions for each screen: see, create, change and delete. Every workspace gets three: Administrator, Manager and Member. Other owners of a workspace become its Administrators, admins become Managers, and members stay Members, with what they could do before. A role can be changed, and new ones created, in **Users › Roles**.
- **Security change:** installing adapters, the settings of the system, the retention, the alerts, the list of blocked recipients, the global templates, and creating or deleting workspaces are now only for the owner of the installation. Before, the owners and admins of any workspace could change them for everybody. Only the owner sees the saved credentials of an adapter; the others replace them.
- The dashboard routes of members take `roleId` instead of `role`, and the session gives `role`, `permissions` and `isOwner`. Only the dashboard used them.
- Members no longer read the routing rules, the templates, the adapters or the settings of the workspace through `/api`. The dashboard did not show them to members; give a role those screens if somebody needs them.
- A person removed from their last workspace is now `inactive`, not blocked: adding them again lets them in, but a block made on purpose stays. Older versions did not tell them apart, so the update treats every blocked person who is in no workspace as removed: check them in the dashboard if you blocked one on purpose.
- After this update the database cannot go back to an older version, because the old column of roles is removed. Make a backup before you update.

### Signing in

Signing in is safer:

- Each person can turn on two-step verification with an authenticator app, with recovery codes, and add passkeys to sign in without a password. Passkeys need `DASHBOARD_URL`, or a `CORS_ORIGIN` with one HTTPS address. The owner of the installation can remove both from somebody who lost their phone.
- **Sign out elsewhere** ends the sessions of every other device at once. Before, a session opened in the same second as a change of password could stay open. People who changed their password in the last day sign in again after the update.

### Adapters and webhooks

Webhooks are stricter:

- The server reviews an adapter before it installs it, and installs only the version that it reviewed. The old routes `install`, `update`, `validate` and `audit` of `/api/modules`, and `queue/status` and `adapters` of `/api/workspace`, are removed. The dashboard did not use them.
- A webhook for an adapter that is configured but not loaded answers `503`, so the provider sends it again. An event that arrives late no longer moves a message back, for example from `clicked` to `delivered`.

### Retention and the first start

Old data is now really deleted:

- **Messages and history older than the retention of the settings are deleted** (30 days if you never changed it). Older versions showed this setting but did not delete anything. To keep more days, change it in the dashboard **before** the update.
- Most of the data of an old installation is in one partition. It is deleted in one go, when all of it is older than the retention: with 30 days, about a month after the update. The oldest days can be deleted in the first start.
- **The first start needs a pause.** It creates new indexes and prepares the partitions, and meanwhile no message is accepted or sent. On a development server, 3 million messages with 9 million lines of history (7 GB) took about 40 seconds.
- The update removes the extension `pg_partman` from the database: ThorMail manages its partitions by itself now. A new database still needs it available, because the first migrations use it.

### Members and alerts

- A new member no longer receives a password by email. They create it with "Forgot password".
- Only somebody who can manage the people of all the workspaces of a person can block them. The others can remove the person from their workspace.
- Nobody can read the content of the emails of ThorMail itself, such as the codes to recover a password.
- The documented way to choose the adapter of a message is `adapterId`. A field called `provider` no longer does it too.
- The routes `/api/settings/providers`, `/api/members/:id/reset-password` and `DELETE /api/queue/jobs/:id` are removed. The dashboard did not use them.
- The secrets of the alert channels are encrypted with `ENCRYPTION_KEY`, and the dashboard no longer shows them. The first start converts the saved ones.
- The alerts about workers, failures, inactive adapters and health `0` did not work before. If they are turned on, they start to arrive.

### The dashboard

The dashboard is new:

- It has the same address, port and variables. Users sign in again only if their session ended.
- Some routes of `/api` that only the old dashboard used are removed: `stats/funnel`, `stats/growth`, `stats/workspaces`, `stats/providers/:adapter`, `queue/stats-history`, `health/providers`, `settings/stats/redis`, and `health`, `analyze-update` and `update-final` of `modules`. The public API (`/v1`) and the webhooks do not change.
