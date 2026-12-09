# ThorMail

**A self-hosted messaging API for any channel, with any provider behind it.** Your application sends a message to ThorMail: an email, an SMS, a WhatsApp or push message, or data for another system or an IoT device. ThorMail saves it in a queue, delivers it through the providers that you choose, and changes to another one by itself when the first fails.

Each provider is an adapter, and the adapter says what kind of message it sends. The [ecosystem of adapters](https://github.com/thormail/thormail-ecosystem) is open: use the published ones (SMTP, Amazon SES, Resend, Mandrill, OneSignal, Telegram, any HTTP API…) or [write your own](docs/guides/adapters/write-an-adapter.md).

It runs on your own server: an open-source alternative to SendGrid and Mailgun. There are no plans, license keys or limits, and your messages only go to the providers that you choose.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/dashboard-dark.png">
  <img alt="The dashboard: the state of the system, the messages of today, the workers and the deliveries of the week" src="./docs/images/dashboard-light.png">
</picture>

## What it does

- **Keeps sending when a provider fails.** It tries the next adapter, and then again later. An adapter that fails loses its place by itself.
- **Shares the messages** between providers by priority, health, monthly limit or your own rules, such as the domain of the recipient.
- **Sends at any scale.** The queue is in PostgreSQL. Add workers on any server that reaches it.
- **Shows what happened to each message**, step by step, in a live dashboard in English and Spanish.
- **Tells your application what happened.** Add `webhookUrl` to a message, and each result arrives there, signed and with retries ([how](docs/guides/api/send-messages.md#receive-the-changes-of-status)).
- **Protects your reputation.** An address that does not exist goes to the suppression list and gets nothing more.
- **Templates, batches, messages for later and alerts** in Slack, Telegram, Discord, ntfy, Opsgenie or a webhook.
- **Connects with anything.** An adapter is a small npm package, so any provider of any channel fits: install one from the dashboard, or publish yours in the [open ecosystem](https://github.com/thormail/thormail-ecosystem).
- **Works for teams.** Workspaces with their own providers, API key and roles, permissions for each screen, two-step verification and passkeys.

<table>
  <tr>
    <td><img alt="Sending queue: a tile for each status, the state of the adapters and how far the messages got" src="./docs/images/queue.png"></td>
    <td><img alt="Workers: their state, speed, load, CPU and memory, and the ones that need attention first" src="./docs/images/workers.png"></td>
  </tr>
  <tr>
    <td><img alt="Repository: the adapters of the providers, ready to install" src="./docs/images/repository.png"></td>
    <td><img alt="Templates: global or of one workspace, with a preview of each one" src="./docs/images/templates.png"></td>
  </tr>
</table>

ThorMail is not a mail server: a provider or an SMTP server makes the final delivery. It is not a tool for campaigns or contact lists either. More in [Vision](docs/vision.md).

## Start

You need Docker with the Compose plugin, `openssl`, 2 GB of free memory and 5 GB of disk.

1. Get the code, create the secrets and start everything. The first time, Docker builds the images:

   ```bash
   git clone https://github.com/thormail/thormail.git
   cd thormail/docker
   ./setup.sh admin@example.com
   docker compose up -d --build
   ```

2. Open <http://localhost:3000> and sign in with the password that `setup.sh` printed. This first user is the owner of the installation.
3. In **Adapters > Repository**, install the one of your provider. Then connect your account in **My adapters**.
4. Copy the workspace ID and the API key from **Developers**, and send the first message:

   ```bash
   curl http://localhost:4000/v1/send \
     -H "X-Workspace-ID: <workspace ID>" \
     -H "X-API-Key: <API key>" \
     -H "Content-Type: application/json" \
     -d '{ "to": "you@example.com", "subject": "Hello", "body": "<p>My first message</p>" }'
   ```

5. Look at it in **Sending queue**.

Before you use it for real, read [In production](docker/README.md#in-production) and [make a backup](docker/README.md#back-up) of the database **and** the `.env` file.

Do you run the paid beta, or another older version? Read [Update an installation of an older version](docs/guides/update-an-installation-of-an-older-version.md): the license is no longer needed, and everything that you configured stays.

## Documentation

| I want to... | Read |
|---|---|
| Install, configure, update or make a backup | [Run with Docker](docker/README.md) |
| Use the dashboard, step by step with pictures | [Connect a provider](docs/guides/dashboard/connect-a-provider.md), [create a template](docs/guides/dashboard/create-a-template.md), [write a routing rule](docs/guides/dashboard/write-a-routing-rule.md), [add a person](docs/guides/dashboard/add-a-person.md), [turn on two-step verification](docs/guides/dashboard/turn-on-two-step-verification.md), [follow a message](docs/guides/dashboard/follow-a-message.md) |
| Send from my application | [Send messages](docs/guides/api/send-messages.md) |
| Write a message once and fill it in each time | [Write templates](docs/guides/api/write-templates.md) |
| Use one or more providers | [Connect providers](docs/guides/adapters/connect-providers.md) |
| Know that something fails, and fix it | [Watch and solve problems](docs/guides/watch-and-solve-problems.md) |
| Connect a provider that has no adapter | [Write an adapter](docs/guides/adapters/write-an-adapter.md) |
| Look up a field, a limit or an error | Contracts of the [API](docs/contracts/api/send.md) and the [adapters](docs/contracts/adapters/adapter.md) |
| Understand how it works inside | [Architecture](docs/architecture.md) and [decisions](docs/decisions) |
| Read all of it as a website | [thormail.github.io/thormail](https://thormail.github.io/thormail/) |
| Know what is new in each version | [Changelog](CHANGELOG.md) |
| Move from the paid beta | [Update an installation of an older version](docs/guides/update-an-installation-of-an-older-version.md) |

## Parts

| Folder | What it is |
|---|---|
| [`backend`](backend/README.md) | The API, the scheduled tasks and the database migrations |
| [`worker`](worker/README.md) | Takes messages from the queue and sends them |
| [`dashboard`](dashboard/README.md) | The web application |
| [`shared`](shared/README.md) | Code that the three use |
| [`docker`](docker/README.md) | Images and compose file |

All of it is TypeScript on Node.js 24, with PostgreSQL 18 as the only service.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, read [SECURITY.md](SECURITY.md) and do not open a public issue.

## License

[MIT](LICENSE). Free to use, change and share, also in commercial products.
