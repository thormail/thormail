---
type: architecture
kit: 2
title: Architecture
status: active
summary: A Node.js API and independent workers that share a PostgreSQL queue, and a React dashboard.
owner: ThorMail maintainers
updated: 2026-12-07
scope: backend, worker, dashboard, database
paths: backend/src/**, shared/src/**, worker/src/**, dashboard/src/**, dashboard/server/**, backend/database/migrations/**
tags: queue, workers, postgresql
---

# Architecture

## Overview

```mermaid
flowchart LR
    App[Your application] -->|HTTP /v1| API[Backend API]
    UI[Dashboard] -->|HTTP /api and Socket.IO| API
    API -->|save jobs| DB[(PostgreSQL)]
    DB <-->|claim jobs and save results| W[Workers]
    W -->|adapter| P[Providers]
    P -->|webhooks| API
```

Workers never call the backend. They need the same database and encryption key, and access to the npm registry, because each worker installs the adapters itself.

### The path of a message

1. The application calls `POST /v1/send` with its workspace ID and API key.
2. The backend validates the message, checks the suppression list, loads the template and evaluates the routing rules.
3. The backend saves the job in PostgreSQL and then answers `202`. Requests that arrive together share one transaction, so the groups grow with the traffic.
4. Each worker polls `email_queue` every second when idle. It claims a batch with `FOR UPDATE SKIP LOCKED`, so two workers do not claim the same job at the same time. The jobs for recipients that entered the suppression list while they waited end as `suppressed`. Until then the dashboard shows them as waiting.
5. The worker sends up to `CONCURRENCY` messages at the same time (default: 5). When one ends, the next one starts. It fills in the template variables and calls the adapter, with a limit of 30 seconds.
6. The worker saves the result. A temporary error moves on to the next adapter and, when none is left, schedules a retry. A permanent error ends the job.
7. If the provider sends webhooks, the backend updates the job to `delivered`, `opened`, `bounced` and so on. A result that arrives before the worker saves the send waits in `early_provider_events`, and the master applies it seconds later.

### Choosing an adapter

- A message with `adapterId` goes only to that adapter.
- A routing rule has one or more adapters with weights. One of the active ones is chosen at random by weight, and the message goes only to it. If none is active, the next rule is tried.
- A rule with a pattern (regex) reads the first 5,000 characters of the field, and each try has at most about 50 ms, because nobody else has an answer meanwhile. A pattern that needs more fits no message until the rules load again, a minute later at most, and the log says so. The other rules read all of the field.
- Any other message can use every active adapter of the workspace that matches its type, is not paused and has quota left.
- Candidates are ordered by `priority × health / 100`. Adapters with the same value are shuffled. An adapter with health below 10 goes last.
- Health goes from 0 to 100. Every finished minute moves it toward the success rate of the sends of that minute: fast when it is worse and slowly when it is better, and less when the minute had few sends, so one failure is not an outage. Bounces and complaints are about the address and do not count. An adapter without sends for 10 minutes gets 5 points every 5 minutes, and a role that can change connections can reset it to 100, which also ends its pause.

### Retries

`MAX_RETRIES` is the total number of attempts. The wait before retry number `n` is about `1800 × (n / MAX_RETRIES)²` seconds, plus up to 10 random seconds. The default of `MAX_RETRIES` is 5, which gives four retries with waits from about 1 to 19 minutes.

A job for one specific adapter follows the same rules, always with that adapter.

When no adapter can try, because they are paused, missing or out of quota, the job waits up to 5 minutes and is checked again. That wait has no limit and does not count as an attempt.

### Monthly quota

An adapter with a quota takes one unit in PostgreSQL before each send, so all the workers together never pass the limit. A failed send gives the unit back.

## Layers and modules

| Part | Where | Responsibility |
|---|---|---|
| Messages | `backend/src/messages` | Public API: API keys, validation, saving jobs, idempotency and status |
| Auth | `backend/src/auth` | Login, sessions, password recovery and limits of attempts |
| Routing, templates, suppression | `backend/src/routing`, `templates`, `suppression` | What a message needs before it is saved |
| Adapters | `backend/src/adapters` | npm catalogue, review and installation of packages, and the configuration of each workspace |
| Webhooks, workspaces | `backend/src/webhooks`, `workspaces` | Events of the providers, and the workspaces of each user |
| Members, settings | `backend/src/members`, `settings` | People of each workspace, and settings of the whole installation |
| Queue, statistics | `backend/src/queue`, `statistics` | What the dashboard shows and does with the jobs, and the reports made from the daily counters |
| Alerts, live updates | `backend/src/alerts`, `live` | Checks and messages to Slack, Telegram and others, and changes sent to the open dashboards |
| Maintenance, database | `backend/src/maintenance`, `database` | Scheduled tasks, migrations and partitions |
| Composition | `backend/src/composition.ts` | Creates the parts of the backend and connects them |
| Migrations | `backend/database/migrations` | SQL files that the master backend runs in order at startup |
| Worker: delivery | `worker/src/delivery` | Claiming jobs, choosing the adapter, sending, retries and job history |
| Worker: status webhooks | `worker/src/webhooks` | Telling the applications the results of their messages ([decision 0007](decisions/0007-tell-the-status-of-a-message-to-an-address-of-its-request.md)) |
| Worker: adapters | `worker/src/adapters` | Installing and loading the packages, workspace configurations, pauses and quotas |
| Worker: node | `worker/src/node` | Identity and heartbeat of the worker, and the file that tells the health check of its image that it is alive |
| Shared | `shared/src` | Encryption, database options and signals, templates, logger, configuration and adapter packages. The backend and the worker use it, and the dashboard uses its template engine and the format of the alerts and reports |
| Dashboard | `dashboard/src`, `dashboard/server` | React application in English and Spanish. The build is only static files, and `server` serves them in the Docker image |

### Master backend

Exactly one backend instance must be the master. It is the default, so every other instance needs `MASTER=false`. The master runs the migrations, the scheduled tasks and the alerts. Other instances only serve traffic. Each instance is one Node.js process.

### Scheduled tasks

| Every | Task |
|---|---|
| 10 seconds | Delete the workers without news for 30 seconds |
| 30 seconds | Update the health of the adapters with the last finished minute |
| 1 minute | Return to the queue the jobs that were in `processing` for more than 5 minutes, and look for the problems that have an alert |
| 5 minutes | Raise the health of the adapters that are not used, and delete the status events that nobody received in a day |
| 10 minutes | Start the monthly quotas on their day |
| 1 hour | Create and delete partitions, delete what expired, and end the messages that waited more than 3 days |

A task never runs twice at the same time. If it fails, the error is in the log and it runs again the next time.

### Scaling

- **More messages with the same server:** raise `CONCURRENCY`. One worker with 50 uses much less memory than 10 workers with 5 ([measurements](decisions/0004-keep-the-workers-in-node-js.md)). Keep `BATCH_SIZE` higher than `CONCURRENCY`, because it is the most that a worker takes at once.
- **More workers:** raise `WORKER_REPLICAS`, or start workers on other servers. They need only PostgreSQL, the npm registry and the same `ENCRYPTION_KEY`.
- **More requests:** start more backends with `MASTER=false` behind a load balancer.
- **Limits:** PostgreSQL is one server and the final limit. There is one master, and no other instance takes its place. While it is stopped, the messages are still accepted by the other backends and sent by the workers, but the scheduled tasks wait. Use a restart policy.

### Data

Everything is in PostgreSQL: users, workspaces, adapters, rules, templates, the queue, the logs, the idempotency keys and the counters of login attempts. `email_queue` and `worker_logs` have one partition for each day. The master creates them 7 days ahead and deletes the ones that are older than the retention of the settings (30 days at least), which frees their disk space at once. Messages for a later date wait in the default partition.

The statistics come from daily counters that triggers of PostgreSQL keep up to date, not from counting jobs. The results of each hour (`hourly_results`, 2 days) are added by the workers, once a second and together with the history, so they cost nothing for each message. The reasons of the failures come from the last 1,000 failures of the day, which have their own index. So the main screen costs the same with a thousand messages and with millions.

The results that an application asked to receive with `webhookUrl` wait in `status_events`, which a trigger fills in the transaction that changes the status. `status_destinations` has only the addresses that a worker is calling or that failed. Both are almost empty when the applications answer.

Each backend keeps API keys, rules and templates in memory for up to a minute, and forgets them when a signal says that they changed.

PostgreSQL `LISTEN/NOTIFY` tells the other processes when workspaces, rules, templates, installed adapters or workers change, and when an adapter configuration is created, updated or deleted. It does not announce new messages: workers find those by polling.

### Live updates

The dashboard does not ask every few seconds. It keeps a Socket.IO connection with its session, and the backend sends the event `changed` with the topics that changed: `queue`, `adapters`, `rules`, `templates`, `workers` or `packages`. The event has no data. The dashboard asks again for what is on the screen, and the permissions are checked there.

- The topics `queue`, `adapters` and `rules`, and `templates` for a template of a workspace, are sent only to the workspace that changed.
- The members, the settings and the suppression list change rarely and are not announced. A dashboard shows the changes of another person when it opens the screen again. Saving never undoes them: the alerts send only the part that changed, and a template says which version was edited.
- The lists of messages never have their content. The dashboard asks for it when somebody opens a message.
- The workers and the backends announce the activity of the queue with the signal `queue_activity`, at most once a second in each process, and not for each message. PostgreSQL saves the transactions with a signal one by one, so one for each message would slow down the sending.
- Each backend joins the changes of 2 seconds in one event. Without activity, or with no dashboard open, nothing is sent.
- The daily counters stay in memory for 30 seconds, and `queue_activity` deletes them before. All the open dashboards of a workspace share one query.

A template is global or belongs to one workspace (`templates.workspace_id`). A workspace uses the global ones and its own; for it, a template of another workspace does not exist, and the API answers `404` as for a missing one. The ID is unique in the installation, so every `templateId` keeps its meaning. Only an owner creates, changes or deletes a global template, or makes one of the workspace global; an admin works with the templates of the workspace. A global template never goes back to one workspace, because other workspaces can use it.

The search of the queue finds the words of the address and of the subject by their beginning. They are in their own table, `message_words`, partitioned by day as the queue: a trigger writes them once, when a message arrives, and the workers never touch them, so the search costs nothing to the sending. It adds about 5 µs to each arrival.

The suppression list is shared by all the workspaces. A hard bounce in one workspace blocks that address in all of them. The list keeps only 16 bytes of the SHA-256 hash of each recipient, so it can say if one is there, but not show them. With 5 million recipients it uses 362 MB of disk, and 100 searches take less than 2 ms in PostgreSQL.

### Access

| Caller | Authentication |
|---|---|
| Applications (`/v1`) | `X-Workspace-ID` and `X-API-Key` headers |
| Dashboard (`/api`) | JWT signed with `JWT_SECRET`. The token only says who the user is, where, and the number of their sessions; the database says what they can do in every request, so a change of role, a suspension, a removal or ending the sessions works at once. A token lasts 24 hours; the open dashboard renews it in its last 12 hours (`POST /api/auth/renew`), and renewals stop 30 days after the password |
| Provider webhooks (`/api/v1/webhooks`) | None in the backend. Each adapter must verify the provider's signature |

Signing in:

- With the password, and then a code of an authenticator app (TOTP, RFC 6238) or a recovery code if the user turned on two-step verification. Between both steps the user holds a ticket of five minutes, signed with a key derived from `JWT_SECRET`, so it can never be used as a session. Each code works once, and a few wrong codes lock the second step for a while. The secret of the app is encrypted with `ENCRYPTION_KEY`; recovery codes are saved as hashes.
- With a passkey (WebAuthn), without the password: the device and its fingerprint, face or PIN are already two steps. Passkeys belong to the address of the dashboard (`DASHBOARD_URL`, or the only address of `CORS_ORIGIN`), and each challenge is answered once.
- Changing the password, resetting it, or **Sign out elsewhere** raises `users.session_version`, and every token with another number stops working at once.

Who can do what:

- **The owner of the installation** is one account: the first user. They can do everything in every workspace, are in no workspace, and nobody sees or changes them in the dashboard. Only the owner does what all the workspaces share: installing adapters, the settings of the system, the retention, the alerts, the list of blocked recipients and the global templates, and creating or deleting workspaces. Only the owner receives the saved credentials of an adapter.
- **Each workspace has its own roles** (`workspace_roles`). A role is a list of permissions, `<screen>.<action>`, from the catalogue in `shared/src/permissions.ts`: `view` on every screen, and `create`, `edit` and `delete` only where the screen changes something. The server checks the same names on each route, and the dashboard only hides what the server refuses anyway.
- **Every workspace starts with three roles** that can be changed: admin (everything in the workspace, also its people and roles), manager (everything but people and roles) and member (the home, the queue, the workers and the developers page). Nobody gives or takes away a permission that their own role does not have, and nobody changes their own role.

Adapter credentials and the settings of the alerts are encrypted in the database with AES-256-GCM and `ENCRYPTION_KEY`. The master converts the ones saved by older versions when it starts. The backend and all the workers need the same key. Losing it makes the saved credentials unreadable.

## Decisions that shape it

- **[TypeScript everywhere](decisions/0001-use-typescript-everywhere.md)**, run from source without a build step.
- **[PostgreSQL is the only store](decisions/0002-use-only-postgresql.md)**, and also the queue.
- **Workers are independent.** More workers can be added on any server that reaches the database.
- **Adapters are npm packages.** They are installed from the dashboard, and the core does not know any provider. Each version goes in its own folder, so the backend and the workers load a new one without a restart.
- **Adapters are installed in two steps.** First the server downloads an exact version and reviews it without running it. Then it installs only a version that has the signed approval of that review.
- **[The workers stay in Node.js](decisions/0004-keep-the-workers-in-node-js.md)**, because the adapters are npm packages.
- **[The cryptography resists quantum computers](decisions/0005-use-cryptography-that-resists-quantum-computers.md)**.
- **[One owner of the installation and roles per workspace](decisions/0006-one-owner-of-the-installation-and-roles-per-workspace.md)**, checked by the server on every route.

The formal contracts are [the send API](contracts/api/send.md) and [the adapter interface](contracts/adapters/adapter.md).

## Constraints

- PostgreSQL 18 is required, because the schema uses `uuidv7()`. A new installation also needs the `pg_partman` extension available: the first migrations use it, and migration 073 removes it.
- Delivery is **at least once**. A job that stays in `processing` for more than 5 minutes goes back to the queue. A worker renews its claim before each send when more than a minute has passed. A job can be sent twice if a worker stops or loses the database before saving the result, or if a provider accepts a message after the 30 seconds. Adapters receive an idempotency key to avoid duplicates when the provider supports it.
- A pending message whose scheduled time is more than 3 days old is not sent. The workers skip it, and every hour the master marks it as failed, with the reason in its history.
- Adapters run inside the backend and worker processes with full access. The review before an install only reads the code: it reduces the risk, but it does not isolate them. Install only adapters you trust.
- **The owner of the installation can make the server call any address**: an alert channel, the npm registry or a test of the registry, also in the private network. A role of a workspace cannot.
- The emails of ThorMail itself, such as the codes to recover a password, are private: nobody can read their content in the dashboard or the API. The adapter that sends them does.
- A review of an adapter covers its package and not its dependencies. Each backend and worker installs them from the registry, so they can have a newer version than another one.
- With `DB_SSL=true` the connection pool encrypts traffic but does not verify the server certificate.
- An adapter pause lives in the memory of one worker. It ends when its time passes or when someone changes the configuration of the workspace.
- `TRUST_PROXY_HOPS` is the number of proxies in front of the backend (default: 1). If it is wrong, callers can invent their address or share one, and the limits of attempts by address do not work as expected. The limit of failures of each account still applies.
- When PostgreSQL cannot keep up, the backend answers `503` instead of keeping messages in memory without limit.
