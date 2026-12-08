# Contribute to ThorMail

Thank you for helping. Bugs, ideas, documentation, translations and code are all welcome.

## Before you write code

- **A bug:** open an issue with the version, what you did, what you expected and what happened. Remove addresses, keys and the content of messages from the logs.
- **An idea:** open an issue first and describe the problem that it solves. [Vision](docs/vision.md) says what ThorMail is and what it is not.
- **A provider:** it does not go in this repository. [Write an adapter](docs/guides/adapters/write-an-adapter.md) and publish it in npm. To make it an official adapter of the project, propose it in [thormail-ecosystem](https://github.com/thormail/thormail-ecosystem).
- **A security problem:** follow [SECURITY.md](SECURITY.md).

## Prepare your computer

You need Node.js 24 and Docker. `backend`, `worker` and `dashboard` are separate projects, and each one needs `shared` next to it.

1. Start a PostgreSQL 18 with `pg_partman`, only for development:

   ```bash
   docker build -t thormail-postgres docker/postgres
   docker run -d --name thormail-dev-db -p 127.0.0.1:5432:5432 \
     -e POSTGRES_USER=thormail -e POSTGRES_PASSWORD=thormail -e POSTGRES_DB=thormail_db thormail-postgres
   ```

2. Create `backend/.env` and `worker/.env`. The worker does not need the last three lines:

   ```bash
   DB_USER=thormail
   DB_PASSWORD=thormail
   ENCRYPTION_KEY=only-for-development
   JWT_SECRET=only-for-development
   EMAIL=admin@example.com
   STARTUP_PASSWORD=only-for-development
   ```

3. Start each part in its own terminal, with the backend first because it creates the tables:

   ```bash
   cd backend && npm ci && npm run dev
   cd worker && npm ci && npm run dev
   cd dashboard && npm ci && npm run dev
   ```

4. Open <http://localhost:3000>.

To send without a real provider, use the SMTP adapter with a local mailbox such as [Mailpit](https://mailpit.axllent.org).

## Test

```bash
tests/run.sh
```

It checks the types and runs all the tests in Docker, with its own database. The last part uses the real images and the published SMTP adapter, with a local mailbox, so it needs no accounts ([how](tests/e2e/README.md)). The other adapters are tested by their own repositories, against the published images: anybody can write one, so ThorMail guarantees the [contract of the adapters](docs/contracts/adapters/adapter.md) instead. It must pass before each pull request. While you work, use `npm test` and `npm run typecheck` in one project.

## Documentation

The documents of the repository are also [the website](https://thormail.github.io/thormail/), made with VitePress in [`website`](website): the README is its home page, and each document is a page, so there is only one copy of each. The workflow `.github/workflows/deploy-website.yml` publishes it after each change on `main`. To see it while you write:

```bash
cd website && npm ci && npm run dev
```

The test suite builds it, and a broken link fails. A link to something that is not a page, such as a folder or `LICENSE`, opens it on GitHub. When a screen of a [guide of the dashboard](docs/guides/dashboard/connect-a-provider.md) changes, make its pictures again with `tests/e2e/screenshots/run.sh`.

## What a change needs

- **Tests.** A fix starts with a test that fails.
- **Nothing that users have breaks:** their adapters, credentials, API keys, webhook addresses and data. The API and the adapters have [contracts](docs/contracts).
- **Strict TypeScript**, without `any`. Node.js runs the files directly, so use only syntax that can be erased: no `enum`, no `namespace` and no parameter properties.
- **Few dependencies.** Explain why a new one is better than some lines of our own.
- **A new migration** in place of a change in an old one ([how](backend/database/migrations/README.md)).
- **The texts of the dashboard in English and Spanish**, in `dashboard/src/i18n`. The type check fails if one is missing.
- **The documentation in the same pull request**, in simple English.

Use one pull request for each subject, and commit messages such as `fix: keep the order of the rules`.

## Release a version

The maintainers publish a version with a tag. Versions follow [semantic versioning](https://semver.org): a change that needs the users to do something is a new major version.

1. The whole test suite passes, and so does `tests/upgrade/run.sh` when the change touches migrations or saved data.
2. The [changelog](CHANGELOG.md) has the version and its date.
3. The update notes are in [the update guide](docs/guides/update-an-installation-of-an-older-version.md), if the version changes something for the users.
4. `git tag v2.0.0 && git push origin v2.0.0`.

The workflow of the releases, `.github/workflows/release.yml`, builds the four images for `linux/amd64` and `linux/arm64` and publishes them on Docker Hub (`thormail/…`) and on `ghcr.io/thormail/…`, with the tags `2.0.0`, `2.0` and `2`. It also writes their pages on Docker Hub from [`docker/hub`](docker/hub). It needs two secrets of the repository: `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`, a personal access token of Docker Hub with the permissions "Read, Write, Delete": the action that writes the pages of Docker Hub needs them.

`latest` goes to the newest version by itself. To point it to a version that is already published, run the workflow **Release** by hand with that version. Compose files and the docs use the major version, such as `:2`, because a new major version can need the steps of an update guide.
