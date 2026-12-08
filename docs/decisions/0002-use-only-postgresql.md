---
type: decision
kit: 2
title: Use only PostgreSQL
status: active
summary: PostgreSQL is the only store. Redis is removed, and simultaneous requests are saved in groups to stay fast.
date: 2026-12-07
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: postgresql, queue, redis
---

# 0002. Use only PostgreSQL

## Context

Redis was an optional fast path. The backend accepted messages there and copied them to PostgreSQL later, so there were two ways of accepting a message with different behaviour. A message could be lost during the copy, its status could not be read at first, and idempotency keys worked only with Redis.

We measured inserts of 2 KB messages on a development server with real disk writes:

| Way | Messages per second, one process | 99% of them in less than |
|---|---|---|
| PostgreSQL, one insert for each message | 1,300 | 2,500 ms |
| PostgreSQL, simultaneous messages in groups | 16,000 | 50 ms |
| Redis, before the copy to PostgreSQL | 76,000 | 15 ms |

These numbers are for 400 simultaneous callers and only for saving, without HTTP or validation.

## Decision

- PostgreSQL keeps everything, including idempotency keys, counters of attempts and password recovery codes.
- Requests that arrive together are saved in one transaction. The backend answers when it is finished.
- Messages that wait in Redis during the update are not moved. The update notes say it.

## Consequences

- There is one service less to run, and an accepted message is a saved message.
- The peak that one backend accepts is lower than with Redis. More backends with `MASTER=false` raise it, up to the limit of PostgreSQL.
- If one day that is not enough, Redis can return in front of `backend/src/messages/job-store.ts`, the only place that saves jobs.
