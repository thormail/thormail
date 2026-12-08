---
type: decision
kit: 2
title: Keep the workers in Node.js
status: active
summary: The workers stay in Node.js because the adapters are npm packages. One worker with high concurrency replaces many workers.
date: 2026-12-07
deciders: ThorMail maintainers
supersedes:
superseded_by:
tags: workers, memory, performance
---

# 0004. Keep the workers in Node.js

## Context

Two real installations used too much memory. One of them had 10 workers with 567 MB in total, and each one used less than 1% of a processor. We asked if the workers should be in another language, such as Go or Rust.

A worker almost only waits for the network. We sent 3,000 messages of about 10 KB on a development server, with a provider that took about 250 ms for each one:

| Workers × `CONCURRENCY` | Time | Peak memory of the workers | Database connections, with the backend |
|---|---|---|---|
| 10 × 5 | 16.5 s | 603 MiB | 59 |
| 2 × 25 | 20.0 s | 323 MiB | 45 |
| 1 × 50 | 17.7 s | 182 MiB | 43 |

The connections were measured before the limit of 10 for each worker.

## Decision

- The workers and the backend stay in Node.js. The adapters are npm packages that run inside them, so another language would also need a Node.js process beside it.
- The recommended way to send more is a higher `CONCURRENCY` in one or two workers, not more workers.
- The images keep the compiled code of Node.js. An idle worker went from 44 to 23 MiB, and an idle backend from 65 to 57 MiB.
- A worker opens at most 10 connections to send, whatever its `CONCURRENCY` is, because a message uses one for a few milliseconds.

## Consequences

- The adapters that people already use keep working.
- Existing installations with many workers must lower `WORKER_REPLICAS` and raise `CONCURRENCY` themselves.
- One worker uses one processor. An adapter that calculates a lot needs more workers.
