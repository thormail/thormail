# Changelog

The changes of each version of ThorMail. The format follows [Keep a Changelog](https://keepachangelog.com), and the versions follow [semantic versioning](https://semver.org).

## [2.1.1] - 2026-12-09

### Security

- A pattern (regex) of a routing rule has a limit of time. Before, a person who could create or try rules could write one that stopped the API of all the workspaces for half a minute or more.

## [2.1.0] - 2026-12-08

### Added

- `webhookUrl` in `/v1/send` and `/v1/send-batch`: ThorMail tells your application each result of the message, signed with your API key, in groups and with retries for 24 hours ([how](docs/guides/api/send-messages.md#receive-the-changes-of-status)).
- **See the content** of a message says whether it carried attachments, and which ones.

### Changed

- A routing rule with a pattern (regex) reads the first 5,000 characters of the field. The other kinds of rules still read all of it.

### Fixed

- A result that the provider told before the worker saved the send was lost, so the message stayed as sent and never as delivered.

### Security

- A request with a valid API key and a very long `to`, or a very long field that a rule with a pattern reads, could stop the API for minutes.

## [2.0.1] - 2026-12-08

### Added

- Adapters written in TypeScript: the entry of an adapter is what `main` or `exports` of its `package.json` gives, so a build in `dist/` loads ([contract 1.2](docs/contracts/adapters/adapter.md)).
- An adapter that GitHub Actions publishes with npm trusted publishing shows as published by the ThorMail project only when its provenance says that it was built by [thormail-ecosystem](https://github.com/thormail/thormail-ecosystem).
- The worker image has a health check: the worker writes `ALIVE_FILE` after each heartbeat that reaches the database.
- `PG_PARTMAN_VERSION`, to restore a database of the paid beta that had another version of `pg_partman`.

### Changed

- The tag `latest` of the images is the newest version. An installation of the paid beta that has not moved yet pins its images first, as the [update guide](docs/guides/update-an-installation-of-an-older-version.md) says.

### Fixed

- The open dashboard renews its session, so a person who works is not sent to the sign-in after 24 hours. Renewals stop 30 days after the password, and changing it or **Sign out elsewhere** still ends the session at once.
- The update guide from the paid beta: version 2 runs as its own Compose project, so it never replaces the containers of the beta; the copy uses the user and the database of the beta; the days of history are kept; and it says which addresses to change for HTTPS.

## [2.0.0] - 2026-12-08

ThorMail is now free and open source, under the [MIT license](LICENSE). It was rewritten from the ground up: the same API for your applications, with a new core, a new dashboard and nothing to pay. To move an installation of the paid beta, read [Update an installation of an older version](docs/guides/update-an-installation-of-an-older-version.md).

### Highlights

- **Free and open source.** No license, no plans and no limits of workers, adapters or workspaces. ThorMail calls no server of its own.
- **Messages for any channel.** Email, SMS, WhatsApp, push, data or IoT: each adapter says what it sends, and the [ecosystem of adapters](https://github.com/thormail/thormail-ecosystem) is open to anybody.
- **Only PostgreSQL.** Redis and PM2 are gone. The queue, the sessions and the limits live in PostgreSQL 18, and more workers or backends only need the database.
- **TypeScript everywhere.** The backend, the workers, the dashboard and their shared code are strict TypeScript on Node.js 24, run from source without a build step.
- **A new dashboard** in React, in English and Spanish, with live updates and a light and a dark theme.
- **Teams.** One owner of the installation, roles per workspace with permissions for each screen, two-step verification and passkeys.

### Added

- **Dashboard**
  - A home that shows the state of the system, the messages of today, the workers, the deliveries of the week and a live log, with widgets that each user can arrange.
  - A sending queue with a tile for each status, filters, and a search by part of the address or words of the subject. Each message shows its content, its history step by step and how long it took.
  - A page for the workers: their state, speed, load, CPU and memory, and the ones that need attention first. Workers can have a name (`WORKER_NAME`).
  - A repository of adapters to install, with a review of the code of each one before it is installed, and a guided form to connect each provider, which tries the connection before it saves it.
  - Routing rules written as sentences, which can be tried, ordered and turned off.
  - A gallery and an editor of templates, with a preview made by the same code that sends them. A template is global or belongs to one workspace, and lives in a folder.
  - The block list shows if more recipients enter it than before.
  - Users and roles: a table of the people of the workspace with search and a filter by role, and an editor of roles with the permissions of each screen.
  - A profile with two-step verification, passkeys and a button to sign out on other devices.
  - Alerts in Slack, Telegram, Discord, ntfy, Opsgenie or a webhook, and notices when something is missing, such as workers or adapters.
- **Roles and permissions.** Each workspace has its own roles, and every workspace starts with Administrator, Manager and Member. The owner of the installation does what all the workspaces share, such as installing adapters.
- **Sign-in.** Two-step verification with an authenticator app and recovery codes, passkeys (`DASHBOARD_URL`), and ending the sessions of other devices at once.
- **Adapters.**
  - New versions load without restarting the workers.
  - Webhooks give the adapter the original bytes, to verify the signature of the provider.
  - The health of an adapter is fairer, weighted by its number of sends, and can be reset.
- **Operations.**
  - `setup.sh` creates `.env` with random secrets.
  - Docker images for the backend, the worker, the dashboard and PostgreSQL.
  - Retention that really deletes old messages, with tables partitioned by day.
  - `DB_SSL_VERIFY`, `DB_SSL_CA`, `RATE_LIMIT_PER_MINUTE` and `DASHBOARD_URL`.
  - A warning when a secret looks easy to guess.
  - A command to reset the sign-in methods of the owner.
- **Quality.**
  - Tests for every part: unit, integration on a real PostgreSQL, end to end with the real images and the published adapters, in a real browser, and an update test from the paid beta.
  - Formal contracts for the [send API](docs/contracts/api/send.md) and the [adapter interface](docs/contracts/adapters/adapter.md).

### Changed

- **API.**
  - `adapterId` is the only way to choose the adapter of a message, and one that is not configured in the workspace answers `400`.
  - A message that waited more than 3 days is not sent, and ends as failed with the reason in its history.
- **Permissions.** Installing adapters, the settings of the system, the retention, the alerts, the block list, the global templates, and creating or deleting workspaces are only for the owner of the installation. Only the owner reads the saved credentials of an adapter.
- **Members.**
  - A new member chooses their password with "Forgot password", and no password is sent by email.
  - A person removed from their last workspace can be added again; a person blocked on purpose stays blocked.
- **Data.**
  - The credentials of the adapters and the secrets of the alert channels are encrypted with AES-256-GCM. The first start converts the saved ones.
  - The suppression list keeps only a hash of each recipient.
- **Configuration.** The dashboard reads `PUBLIC_API_URL`, its port is `DASHBOARD_PORT`, its compose service is `dashboard`, and its image is `thormail/thormail-dashboard`. `MASTER` replaces `IS_MASTER`, and `JWT_SECRET` is required.

### Removed

- The license system, its screens and its calls to `licenses.thormail.io`.
- Redis, PM2 and `BACKEND_PROCESSES`.
- The `pg_partman` extension. A new database still needs it available, for the first migrations.
- The routes of `/api` that only the old dashboard used, and `MIGRATION_FORCE`.
- The all-in-one image `thormail/thormail-oia`. The image `thormail/thormail-frontend` is replaced by `thormail/thormail-dashboard`.

### Security

- Sessions are checked against the database on every request, so a change of role, a block or ending the sessions works at once.
- Passwords have rules and a limit of 72 bytes, failures lock the account for a while, and every attempt has a limit by address and by account.
- A routing rule cannot use a pattern that would stop the server.
- An adapter is reviewed before it is installed, and installed without the scripts of its packages.
- Nobody reads the content of the emails of ThorMail itself, such as the codes to recover a password.
- The API answers with headers that stop browsers from guessing types or keeping answers in a cache, and webhooks of adapters have a time limit.
- Saved data and sessions use cryptography that resists quantum computers ([decision 0005](docs/decisions/0005-use-cryptography-that-resists-quantum-computers.md)).

### Performance

- Accepting messages does not wait for the whole batch, and simultaneous requests share one transaction.
- The search of messages has its own table, so sending pays nothing for it.
- The backend and the workers use less memory ([decision 0004](docs/decisions/0004-keep-the-workers-in-node-js.md)).
- Open dashboards are told what changed, instead of asking every few seconds.

[2.1.1]: https://github.com/thormail/thormail/releases/tag/v2.1.1
[2.1.0]: https://github.com/thormail/thormail/releases/tag/v2.1.0
[2.0.1]: https://github.com/thormail/thormail/releases/tag/v2.0.1
[2.0.0]: https://github.com/thormail/thormail/releases/tag/v2.0.0
