---
type: guide
kit: 2
domain: api
title: Send messages
status: active
summary: "Send your first message from an application, and the options that you need later: batches, dates, retries and status."
owner: ThorMail maintainers
updated: 2026-12-07
audience: developers
applies_to: applications that send messages
paths: backend/src/messages/**
tags: api, http, batch, idempotency
---

# Send messages

## When to use this

Your ThorMail is running, one adapter is connected ([how](../adapters/connect-providers.md)), and you want to send from your application. Every field, limit and error is in the [contract of the API](../../contracts/api/send.md).

## Steps

### 1. Get the workspace ID and the API key

Both are in **Developers**, in the dashboard. Keep the key in your server. Never put it in a web page or a mobile app, because anyone who has it can send messages.

```bash
export THORMAIL_URL=http://localhost:4000
export THORMAIL_WORKSPACE=...   # Workspace ID
export THORMAIL_KEY=...         # API key
```

### 2. Send a message

```bash
curl "$THORMAIL_URL/v1/send" \
  -H "X-Workspace-ID: $THORMAIL_WORKSPACE" \
  -H "X-API-Key: $THORMAIL_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "ana@example.com",
    "subject": "Hello, {{name}}",
    "body": "<p>Your order {{order.id}} is on its way.</p>",
    "data": { "name": "Ana", "order": { "id": 1042 } }
  }'
```

```json
{ "id": "0c7e2a4e-6f0b-4b53-9d55-0f5a1f0e7f10", "status": "accepted" }
```

`202` means that the message is saved in the queue. A worker sends it a moment later.

The same in JavaScript, without a library:

```js
const response = await fetch(`${process.env.THORMAIL_URL}/v1/send`, {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'X-Workspace-ID': process.env.THORMAIL_WORKSPACE,
        'X-API-Key': process.env.THORMAIL_KEY
    },
    body: JSON.stringify({ to: 'ana@example.com', subject: 'Hello', body: '<p>Hello, Ana</p>' }),
    signal: AbortSignal.timeout(10_000)
});
if (!response.ok) throw new Error(`ThorMail answered ${response.status}: ${await response.text()}`);
const { id } = await response.json();
```

**Developers** also writes the code for your message in several languages, and can send it.

### 3. Know what happened

```bash
curl "$THORMAIL_URL/v1/status/<id>" -H "X-Workspace-ID: $THORMAIL_WORKSPACE" -H "X-API-Key: $THORMAIL_KEY"
```

`success` means that the provider accepted the message. To know if it was delivered, opened or returned, add the webhook address of the adapter to your provider ([how](../adapters/connect-providers.md#4-receive-the-notices-of-the-provider)).

### 4. Do not send twice

If your application loses the answer, it does not know if the message was saved. Send an `X-Idempotency-Key` that is the same in each try, such as `order-1042-shipped`:

- The first request answers `202`.
- The next ones answer `409`, with the ID of the first job. Count it as success.

Try again after a network error, `429`, `500` or `503`, and wait longer each time. When the answer has `Retry-After`, wait those seconds. Do not repeat the other errors: the request has to change.

This protects the request. A message can still be delivered twice in rare cases, for example when a worker stops after the provider accepted it.

## More options

### Many messages in one request

Up to 100. What is outside `emails` is for all of them, and each one can change it:

```bash
curl "$THORMAIL_URL/v1/send-batch" \
  -H "X-Workspace-ID: $THORMAIL_WORKSPACE" -H "X-API-Key: $THORMAIL_KEY" -H "Content-Type: application/json" \
  -d '{
    "subject": "News for {{name}}",
    "body": "<p>Hello, {{name}}</p>",
    "emails": [
      { "to": "ana@example.com", "data": { "name": "Ana" } },
      { "to": "luis@example.com", "data": { "name": "Luis" }, "subject": "Luis, this is for you" }
    ]
  }'
```

If one message is wrong, none is saved. The answer says which one with `index` and `recipient`.

### Send later

Add `scheduledAt` with a date in ISO 8601, with its time zone: `"2027-01-15T09:00:00-05:00"`. Messages that wait can be discarded in **Sending queue**.

### Use a template

Send `templateId` in place of `body`. See [Write templates](write-templates.md).

### Choose the adapter

By default ThorMail chooses it, and uses another one when it fails. With `adapterId`, such as `thormail:smtp`, the message goes **only** to that adapter, so there is no other one if it fails. The identifier is in the configuration of the adapter. For fixed conditions, use [routing rules](../adapters/connect-providers.md#5-decide-which-messages-go-with-each-one).

### Send something that is not email

Some adapters have their own type, such as `TELEGRAM`. Send it in `type`, and in `to` what that adapter expects:

```json
{ "type": "TELEGRAM", "to": "123456789", "body": "The backup is ready" }
```

Only the adapters of that type receive it.

## Libraries

[`@thormail/client`](https://www.npmjs.com/package/@thormail/client) is a client for Node.js. The API is plain HTTP and JSON, so any language works without a library.
