---
type: contract
kit: 2
domain: adapters
title: Adapter interface
status: active
summary: What an npm package must export so ThorMail can configure it and send messages through it.
owner: ThorMail maintainers
updated: 2026-12-08
area: adapter
paths: shared/src/adapters/**, worker/src/adapters/**, worker/src/delivery/send.ts, backend/src/adapters/**, backend/src/webhooks/**
version: 1.2
consumers: thormail-adapter-* packages
enforced_by: assertAdapterClass in shared/src/adapters/packages.ts, shared/test/packages.test.ts, backend/test/integration/adapters.test.ts and worker/test/integration
tags: adapters, npm, providers
---

# Adapter interface

Published adapters depend on this interface. A change that breaks them needs a new major version of ThorMail.

## Types and shapes

### Configuration field

`getConfigSchema()` returns a list of these. The dashboard builds the form from it.

| Property | Required | Meaning |
|---|---|---|
| `name` | Yes | Key of the value in the saved configuration |
| `label` | Yes | Text shown in the form |
| `type` | Yes | `text`, `password`, `number`, `boolean`, `select`, `textarea` or `json-template` |
| `required` | No | Boolean |
| `options` | For `select` | List of values |
| `placeholder`, `hint`, `group` | No | Help for the form |
| `defaultValue` | No | The value that the form shows in a new configuration. A saved value always goes first |

A field named `customHeaders` is shown as a list of keys and values. Published adapters also use `customHeaders` as its `type`.

The form only depends on this schema. No field has a special editor because of its name.

### Send result

| Property | When | Meaning |
|---|---|---|
| `success` | Always | Boolean |
| `id` | On success | Message ID of the provider. Needed to match webhooks |
| `error` | On failure | Text |
| `isTemporary` | On failure | `true` allows failover and retries. `false` ends the job |
| `pauseDuration` | Optional | Seconds to stop using this adapter, for example after a rate limit. Best effort: it applies to one worker, and ends early if the configuration changes |

### Webhook result

One object, or a list of them, with `messageId` and `status`:

| `status` | Job becomes |
|---|---|
| `ACCEPTED`, `DELIVERED` | `delivered` |
| `SOFT-REJECT`, `BOUNCED` | `bounced` |
| `HARD-REJECT`, `REJECTED` | `rejected`, and the recipient is added to the suppression list |
| `COMPLAINED`, `SPAM` | `complained` |
| `OPENED` | `opened` |
| `CLICKED` | `clicked` |

A result without `messageId` is ignored. A result with another `status` is only added to the history.

Providers do not send events in order, so a job never goes back: `delivered` does not replace `opened`, `clicked` or `complained`, `opened` does not replace `clicked` or `complained`, `clicked` does not replace `complained`, and `bounced` does not replace any of them.

## Interfaces

The package exports a class as its default export.

| Method | Returns |
|---|---|
| `static getMetadata()` | `name` and `description`. Optional: `type`, `icon`. ThorMail sets `group` |
| `static getConfigSchema()` | List of configuration fields |
| `constructor(config)` | Receives the saved configuration, already decrypted |
| `async validateConfig()` | `{ success, message, canValidate }` |
| `async sendMail({ to, subject, body, data, idempotencyKey })` | Send result |
| `async webhook(event, headers, rawBody)` | Webhook result, or `null` if not supported. `rawBody` is a `Buffer` with the bytes that the provider sent |
| `async healthCheck()` | Optional. `HEALTHY`, `DEGRADED`, `UNHEALTHY` or `null`. Not called today |

When the message has `data`, `subject` and `body` arrive with the template variables already filled in. The values are not escaped as HTML. `data` is always an object: it is empty when the message has none.

## Rules and invariants

- The package name starts with `thormail-adapter-` and then has only lowercase letters, numbers and `-`.
- Use a default export. The worker does not load named exports.
- An adapter without `type` handles email. An adapter with another `type` handles only messages of that same type.
- The package loads in less than 5 seconds. The constructor makes no network calls: the backend creates an adapter for each webhook and each test of the credentials.
- The entry is the file that `main` or `exports` of `package.json` gives, found as `require.resolve` finds it: `exports` needs a `default` or a `require` condition, because one with only `import` is not found. A built package, such as `dist/index.js`, works.
- The entry is JavaScript: Node.js does not run TypeScript inside `node_modules`. Write the adapter in TypeScript if you want, and publish its build.
- In an ES module, the class is the `export default`. In CommonJS, it is `module.exports`: TypeScript builds `export default` to CommonJS as `exports.default`, which ThorMail does not load.
- Source maps go in their own `.map` files. An inline map is a long encoded text, and the review before the installation warns about it.
- The package works without install scripts. ThorMail installs it with `--ignore-scripts`.
- `sendMail` has 30 seconds. After that, ThorMail treats the send as a temporary error, even if the provider accepted the message.
- `idempotencyKey` is the same in every attempt of a job. It is unique only inside one ThorMail database. Pass it to the provider when it supports one.
- `webhook` verifies the signature of the provider. The backend does not authenticate webhook calls. It passes the parsed body, and the original bytes in `rawBody` to check a signature made over them.
- Webhooks arrive at `POST /api/v1/webhooks/<workspace id>/<adapter identifier>`.
- A result can arrive before `sendMail` ends. It waits while the messages of that moment are being sent, and is applied when its own is saved as sent.
- An adapter does not read local files, run commands or write secrets to the logs.
- Each installed adapter can be configured up to 5 times in a workspace: `key`, `key_2` to `key_5`.

## Errors

- `sendMail` returns failures instead of throwing. If it throws, only timeouts, connection errors and `EENVELOPE` count as temporary.
- `webhook` has 10 seconds. If it throws or takes longer, the provider receives `400` with a fixed message, and the log of the backend has the error.
- An adapter that cannot be loaded is marked as `corrupted` and is not used until it is fixed.
