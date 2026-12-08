---
type: guide
kit: 2
domain: adapters
title: Write an adapter
status: active
summary: Write, test and publish an npm package that connects ThorMail with a provider.
owner: ThorMail maintainers
updated: 2026-12-07
audience: developers of adapters
applies_to: thormail-adapter-* packages
paths: shared/src/adapters/**, worker/src/delivery/send.ts, backend/src/adapters/**, backend/src/webhooks/**
tags: adapters, npm, development
---

# Write an adapter

## When to use this

Your provider has no adapter in the repository. If it only needs one HTTP call, try `thormail-adapter-generic-rest` first, which needs no code.

This guide makes a complete adapter for an invented service. Everything that ThorMail expects is in the [contract of the adapters](../../contracts/adapters/adapter.md).

## Steps

### 1. Create the package

The name starts with `thormail-adapter-`, without a scope. This example is plain JavaScript in `index.js`, so it needs no build. To write it in TypeScript, see [Write it in TypeScript](#write-it-in-typescript).

```json
{
  "name": "thormail-adapter-example",
  "version": "1.0.0",
  "description": "Send email with Example Mail from ThorMail",
  "type": "module",
  "main": "index.js",
  "files": ["index.js"],
  "keywords": ["thormail", "thormail-adapter"],
  "license": "MIT",
  "engines": { "node": ">=24" }
}
```

Avoid dependencies. Node.js already has `fetch` and `node:crypto`, and each package that you add is more code that the users have to trust.

### 2. Write the class

```js
import { timingSafeEqual } from 'node:crypto';

const TIMEOUT_MS = 20_000; // ThorMail stops waiting after 30 seconds.
const EVENTS = { delivered: 'DELIVERED', opened: 'OPENED', clicked: 'CLICKED', soft_bounce: 'BOUNCED', hard_bounce: 'REJECTED', spam: 'COMPLAINED' };

export default class ExampleAdapter {
    #config;

    static getMetadata() {
        return { name: 'Example Mail', description: 'Sends email with Example Mail.' };
    }

    /** The dashboard makes the form from this. */
    static getConfigSchema() {
        return [
            { name: 'custom_name', label: 'Name', type: 'text', placeholder: 'Invoices', hint: 'How you see it in ThorMail.' },
            { name: 'apiKey', label: 'API key', type: 'password', required: true },
            { name: 'from', label: 'Sender', type: 'text', required: true, placeholder: 'Shop <hello@example.com>' },
            { name: 'apiUrl', label: 'Address of the API', type: 'text', defaultValue: 'https://api.example.com' },
            { name: 'webhookToken', label: 'Token of the notices', type: 'password', hint: 'The notices without it are refused.' }
        ];
    }

    /** It runs often, so it must not use the network. */
    constructor(config) {
        this.#config = config;
    }

    async validateConfig() {
        const response = await this.#request('GET', '/account');
        return response.ok
            ? { success: true, message: 'The connection works', canValidate: true }
            : { success: false, message: `Example Mail answered ${response.status}`, canValidate: true };
    }

    async sendMail({ to, subject, body, idempotencyKey }) {
        let response;
        try {
            response = await this.#request('POST', '/messages', { from: this.#config.from, to, subject, html: body }, { 'Idempotency-Key': idempotencyKey });
        } catch (error) {
            return { success: false, error: `No answer: ${error.message}`, isTemporary: true };
        }
        const answer = await response.json().catch(() => ({}));
        if (response.ok) return { success: true, id: answer.id };
        return {
            success: false,
            error: answer.message ?? `Example Mail answered ${response.status}`,
            // Another try can work. With any other error, it would fail again.
            isTemporary: response.status === 429 || response.status >= 500,
            // This adapter rests and the others send.
            ...response.status === 429 && { pauseDuration: Number(response.headers.get('retry-after')) || 60 }
        };
    }

    // `rawBody` has the bytes that the provider sent. Use it when the provider signs them with HMAC.
    async webhook(event, headers, rawBody) {
        if (!this.#isOurs(headers['x-example-token'])) throw new Error('Wrong token');
        const status = EVENTS[event?.type];
        return status ? { messageId: event.message_id, status } : null;
    }

    #isOurs(token) {
        const expected = Buffer.from(this.#config.webhookToken ?? '');
        const given = Buffer.from(String(token ?? ''));
        return expected.length > 0 && expected.length === given.length && timingSafeEqual(expected, given);
    }

    #request(method, path, content, headers = {}) {
        return fetch(new URL(path, this.#config.apiUrl || 'https://api.example.com'), {
            method,
            headers: { Authorization: `Bearer ${this.#config.apiKey}`, 'Content-Type': 'application/json', ...headers },
            body: content && JSON.stringify(content),
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });
    }
}
```

Four decisions matter most:

- **`isTemporary`.** With `true`, another adapter tries and then there are more attempts. With `false`, the message ends. If a wrong password is temporary, each message is tried many times for nothing. If a full server is permanent, messages are lost.
- **`id`.** Return the ID that the provider uses in its notices. Without it, the notices cannot find the message.
- **`idempotencyKey`.** ThorMail can send a message twice in rare cases. If the provider supports this key, the person gets only one.
- **The check of the notices.** The address is public and ThorMail does not know who calls. ThorMail gives you the JSON that it already read, and not the original bytes. If your provider signs the bytes, ask its API about the event in place of trusting it.

The templates are already filled in when `sendMail` runs. The options of one message, such as attachments, can come in `data`. Write in your README which ones you read.

For something that is not email, add a `type` to `getMetadata()`, such as `SMS`. The adapter then gets only the messages with that `type`.

### 3. Test it

A small local server takes the place of the provider, so the test needs no account. Save this as `index.test.js` and run `node --test`:

```js
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import Adapter from './index.js';

let status = 200;
const server = createServer((request, response) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Retry-After': '30' }).end('{"id":"m-1"}');
});
let adapter;
before(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    adapter = new Adapter({ apiKey: 'key', from: 'a@example.com', webhookToken: 'token', apiUrl: `http://127.0.0.1:${server.address().port}` });
});
after(() => server.close());

const send = answer => {
    status = answer;
    return adapter.sendMail({ to: 'b@example.com', subject: 'Hello', body: 'Hello', data: {}, idempotencyKey: '1' });
};

test('says what happened to the message', async () => {
    assert.deepEqual(await send(200), { success: true, id: 'm-1' });
    assert.equal((await send(400)).isTemporary, false);
    assert.equal((await send(500)).isTemporary, true);
    assert.equal((await send(429)).pauseDuration, 30);
});

test('accepts only the notices of the provider', async () => {
    const event = { type: 'hard_bounce', message_id: 'm-1' };
    assert.deepEqual(await adapter.webhook(event, { 'x-example-token': 'token' }), { messageId: 'm-1', status: 'REJECTED' });
    await assert.rejects(adapter.webhook(event, { 'x-example-token': 'other' }));
    await assert.rejects(adapter.webhook(event, {}));
});
```

### 4. Try it in ThorMail before you publish it

ThorMail installs adapters only from an npm registry, so use a private one such as [Verdaccio](https://verdaccio.org) on your computer:

1. Start the registry and publish your package there with `npm publish --registry <address>`.
2. In ThorMail, open **Settings** and write the address in **Repository of adapters**. The backend and the workers must be able to open it: from a container, `localhost` is the container itself.
3. Open **Adapters > Repository**, and install and connect your adapter.
4. To try a change, publish a new version. A version that is installed is never downloaded again.

ThorMail uses one registry at a time. Verdaccio also gives the public packages, so the others keep working.

### 5. Publish it

```bash
npm publish
```

The repository finds the packages by their name, so it can take a few minutes until npm shows a new one. Before the installation, the user sees a review of your code. To have nothing in it:

- Do not run commands or code made from text, use files or read environment variables. The configuration has all that you need.
- Publish code that a person can read: without minifying it and without long encoded texts.
- Do not use install scripts. ThorMail never runs them.
- Write the license in `package.json`.

When GitHub Actions publishes it with npm trusted publishing, the review reads from its provenance which repository published it. Only the adapters of the [official repository](https://github.com/thormail/thormail-ecosystem) show as published by the ThorMail project. Do you want yours to be official? Propose it there.

## Write it in TypeScript

Node.js does not run TypeScript inside `node_modules`, so publish the JavaScript that `tsc` builds, with its types:

```jsonc
{
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
  "files": ["dist"],
  "scripts": { "build": "tsc", "prepublishOnly": "npm run build" }
}
```

- `exports` needs the `default` condition: ThorMail finds the entry as `require.resolve` does, and does not find an entry that has only `import`.
- Build an ES module, with the class as `export default`. Built to CommonJS, `export default` becomes `exports.default`, which ThorMail does not load.
- In `tsconfig.json`, use `"sourceMap": true` and not `inlineSourceMap`: the review warns about long encoded texts in the code.
- Build in `prepublishOnly`, never in `prepare` or `postinstall`: ThorMail installs without scripts.

The [adapters of the project](https://github.com/thormail/thormail-ecosystem) are written this way.
