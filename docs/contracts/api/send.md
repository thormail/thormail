---
type: contract
kit: 2
domain: api
title: Send API
status: active
summary: The public HTTP API that applications use to send messages and read their status.
owner: ThorMail maintainers
updated: 2026-12-08
area: send
paths: backend/src/messages/**, worker/src/webhooks/**, shared/src/webhook-address.ts, backend/src/routing/**, backend/src/templates/**, backend/src/suppression/**
version: 1.1
consumers: user applications, @thormail/client, WordPress plugin
enforced_by: backend/test/integration/send.test.ts, backend/test/integration/status-events.test.ts and worker/test/integration/status-webhook.test.ts
tags: api, http, queue
---

# Send API

Every change to `/v1` must keep this contract, or publish a new version.

## Types and shapes

### Message

| Field | Type | Required | Meaning |
|---|---|---|---|
| `to` | string | Yes | Recipient. A valid email address when `type` is `EMAIL` |
| `subject` | string | For `EMAIL` without a template | Overrides the template subject |
| `body` | string | No | Content, usually HTML. Ignored when `templateId` is set |
| `templateId` | integer | No | ID of an active template: a global one or one of the workspace of the request |
| `data` | object | No | Template variables and options for the adapter |
| `type` | string | No | Message type. Default: `EMAIL` |
| `adapterId` | string | No | Sends only through this adapter and skips the routing rules. Use the identifier shown in the dashboard, such as `thormail:smtp` |
| `scheduledAt` | ISO 8601 date | No | Earliest time to send. Default: now. A time that has passed also means now |
| `webhookUrl` | string | No | Address that receives each result of the message. See [the status webhook](#the-status-webhook) |

Other fields are stored with the message and can be used by routing rules, but they are **not** passed to the adapter. Use `data` for adapter options.

### Job status

| Value | Meaning |
|---|---|
| `pending` | Waiting, or waiting for a retry |
| `processing` | A worker is sending it |
| `success` | Sent, delivered, opened or clicked |
| `failed` | Ended with an error |
| `bounced` | Bounced, rejected or marked as spam |
| `discarded` | Cancelled from the dashboard |
| `unknown` | Any other internal state, such as suppressed |

## Interfaces

All requests need `X-Workspace-ID` and `X-API-Key`.

### `POST /v1/send`

Body: one message. Optional header: `X-Idempotency-Key`.

Answer `202`: `{ "id": "<job id>", "status": "accepted" }`

### `POST /v1/send-batch`

Body: `emails`, a list of 1 to 100 messages. Any other field is a default for all of them, and each message can override it.

Answer `202`: `{ "status": "accepted", "count": 2, "ids": ["<job id>", "<job id>"] }`

### `GET /v1/status/:id`

Answer `200`: `status`, `response`, `provider_identifier` and `created_at`. When the job failed or bounced it can also have `error`, an object. `response` is `null` or has the provider `id` and the final subject and body in `compiled`. The emails of ThorMail itself, such as the codes to recover a password, never have `compiled`.

### The status webhook

ThorMail sends `POST` to the `webhookUrl` of the messages, with `Content-Type: application/json` and this body:

```json
{
  "workspaceId": "7b1c2a4e-6f0b-4b53-9d55-0f5a1f0e7f10",
  "events": [
    { "eventId": "0197a3c4-6f0b-7b53-9d55-0f5a1f0e7f10", "id": "0c7e2a4e-6f0b-4b53-9d55-0f5a1f0e7f10", "event": "delivered", "adapterId": "thormail:smtp", "date": "2026-12-08T20:15:00.123Z" }
  ]
}
```

| Field | Meaning |
|---|---|
| `workspaceId` | Workspace of all the events. Its API key signed the request |
| `events` | 1 to 100 events, of one or of several messages |
| `eventId` | Unique. The same when an event is sent again |
| `id` | The ID that `/v1/send` or `/v1/send-batch` answered |
| `event` | `sent`, `failed`, `delivered`, `bounced`, `rejected`, `complained`, `opened`, `clicked`, `suppressed` or `discarded`. Others can be added |
| `adapterId` | Adapter of the message, or `null` if none was chosen |
| `date` | When the status changed |

`X-ThorMail-Signature` is `t=<seconds>,v1=<signature>`. The signature is the HMAC-SHA256, in hexadecimal, of `<seconds>.<body>` with the API key of the workspace, where the seconds are the Unix time of the request and the body is exactly the bytes that arrived.

## Rules and invariants

- `202` means that the message is saved in the queue, not that it was delivered. Its status can be read at once.
- A batch is all or nothing: if one message is invalid, none is queued.
- A suppressed recipient is rejected: in single sends for the `EMAIL` and `SMS` types, and in batches for every type. If an `EMAIL` or `SMS` recipient is suppressed while the message waits in the queue, it is not sent.
- A repeated `X-Idempotency-Key` in the same workspace answers `409` with the first job ID for `IDEMPOTENCY_TTL` seconds (default: 24 hours). In a batch the key belongs to the whole request, and the answer has the first job ID. Simultaneous requests with one key save only one.
- `webhookUrl` is an `https` address of the public internet, of up to 2,048 characters and without user or password. In a batch, a message with `null` has none. With a repeated idempotency key, the address of the first request stays.
- The status webhook was received when it answers `2xx` in 5 seconds. The body of the answer is not read, and a redirect is a failure.
- If it was not received, the address waits 30 seconds, 1 minute, 5 minutes and then 15 minutes each time, until it receives something. The other events of that workspace for the same address wait with it. After 24 hours an event is deleted, and the history of the message says it.
- Each event is saved with the change of status. It is sent at least once, so it can arrive twice, and the order is not guaranteed.
- There is an event when the status changes to a new result, not for each notice of the provider: the second time that a message is opened has none. If the provider tells the opening before the delivery, there is no `delivered`.
- A user can send a message again from the dashboard, so after `failed`, `bounced`, `rejected` or `discarded` the same `id` can have other events.
- Requests larger than `MAX_PAYLOAD_MB` (default: 2 MB) are rejected.
- `adapterId` must be configured in the workspace, or the answer is `400`. If it is paused or inactive, the message waits.
- Only `adapterId` chooses the adapter. A field called `provider`, which older versions also read, is now ignored.
- Each workspace has a limit, in each backend process, of `RATE_LIMIT_PER_MINUTE` requests per minute (by default 10,000,000) for each of two groups: single sends with status, and batches. Answers include `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`.

## Errors

| HTTP | `code` | When |
|---|---|---|
| 400 | `invalid_email`, `missing_subject`, `invalid_schedule`, `invalid_content`, `invalid_webhook_url`, `unknown_adapter`, `invalid_json` or none | Invalid request. `invalid_content` means characters that cannot be saved, such as the null character |
| 401 | none | Missing or wrong credentials |
| 403 | `suppression_list` | Suppressed recipient |
| 404 | none | Template or job not found |
| 409 | `idempotency_key_exists` | Repeated idempotency key |
| 413 | `payload_too_large` | Request too large |
| 429 | none | Rate limit. Wait the seconds in `Retry-After` |
| 500 | `internal_server_error` | Unexpected error |
| 503 | `busy` | Too many requests are waiting. The message was not saved: try again after the seconds in `Retry-After` |

Errors are JSON with `error` and, in some cases, `code`. In a batch, `index` and `recipient` identify the invalid message, and every error of one message answers `400`, except suppression (`403`). A `templateId` shared by the whole batch that does not exist answers `404`.
