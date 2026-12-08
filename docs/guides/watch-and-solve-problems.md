---
type: guide
kit: 2
title: Watch and solve problems
status: active
summary: Turn on the alerts, and what to look at when messages do not go out.
owner: ThorMail maintainers
updated: 2026-12-07
audience: administrators
applies_to: daily use, incidents
paths: backend/src/alerts/**, backend/src/maintenance/**, shared/src/alert-settings.ts, dashboard/src/screens/workers/**, dashboard/src/screens/suppression/**
tags: alerts, logs, problems
---

# Watch and solve problems

## When to use this

ThorMail is working and you want to know when something goes wrong, or something already went wrong.

## Steps

### 1. Turn on the alerts

They are off in a new installation. In **Settings > Alerts**:

1. Connect a service: Slack, Telegram, Discord, ntfy, Opsgenie or an address of yours. Use **Send a test**.
2. Turn on what you want to know. These four are a good start:

| Alert | Why |
|---|---|
| Nothing is sending messages | No worker is online |
| Messages wait and none goes out | It finds almost any other problem |
| Many messages fail | Usually wrong credentials or a blocked account |
| The health of an adapter is low | One provider fails, although the others may hide it |

The same problem is not announced again for 15 minutes. You can change it.

The **Workers** page shows each worker with its state, speed, load, CPU and memory. The ones that need attention come first, and it says why: it does not answer, many messages fail, messages wait too long, the CPU or the memory is at its limit, or an adapter is resting.

**Suppression list** shows how many recipients entered it today, in 7 days and in 30 days, and compares this week with the one before. Many more than usual mean bounces are growing: check where the addresses come from.

The alerts come from the master backend. If the whole server stops, nobody can send them, so also watch `GET /health` from outside. It answers `200` when the backend and its database work.

### 2. Find a message

In **Sending queue**, search a part of the address, words of the subject, or the ID that the API gave you. Open the message to see each step, with its time, its adapter and the error of the provider.

### 3. Read the logs

```bash
docker compose logs --since 1h backend worker
```

Each line is a JSON object. Set `LOG_LEVEL=debug` to see more.

## Common problems

| What you see | What to do |
|---|---|
| Messages stay in waiting | Is a worker online? Is there an active adapter of the same `type`, with messages left this month? The history of the message says why it waits |
| The backend does not start | The last line of its log says why. Often a required variable is missing, or PostgreSQL is not ready or is older than 18 |
| `Check ENCRYPTION_KEY` in the log | The key is not the one that encrypted the data. Put back the one of your `.env` backup. Without it, connect the accounts again, and delete the saved alerts to write them again: `DELETE FROM app_settings WHERE key = 'notifications_config'` |
| The dashboard opens but cannot sign in | `PUBLIC_API_URL` must be an address that your browser can open, and `CORS_ORIGIN` must allow the one of the dashboard |
| The dashboard does not change by itself | The reverse proxy must allow WebSocket connections to the backend |
| `401` in the API | The workspace ID and the API key must be of the same workspace |
| `403` with `suppression_list` | The address bounced before. The owner of the installation can take it off in **Suppression list** if it exists again |
| `503` with `busy` | PostgreSQL cannot keep up. The message was not saved, so send it again after `Retry-After` |
| Messages are `success` but never `delivered` in the dashboard | The notices of the provider do not arrive. Check the [webhook address](adapters/connect-providers.md#4-receive-the-notices-of-the-provider) |
| Nobody receives the code to recover a password | Choose in **Settings** which workspace sends the emails of ThorMail |
| The queue grows | Raise `CONCURRENCY` and then the number of workers. See [Scaling](../architecture.md#scaling) |
