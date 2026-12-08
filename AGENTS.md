# ThorMail: rules for agents

How to work in this repository. Details are in `docs/`.

## Read first

- [docs/vision.md](docs/vision.md): what this is and what it is not.
- [docs/architecture.md](docs/architecture.md): how it is built.
- [docs/contracts/](docs/contracts/): what every change must keep true.

## Layout

- `backend/`: Express API, scheduled tasks and SQL migrations.
- `worker/`: processes the queue and calls the adapters.
- `shared/`: code used by the backend, the worker and the dashboard. It has no dependencies.
- `dashboard/`: React application. Its build is only static files, and `dashboard/server` serves them in the Docker image.
- `docker/`: container files.
- `website/`: the documentation website (VitePress). Its pages are the documents of the repository, not copies.

`backend`, `worker` and `dashboard` are separate Node.js 24 projects with their own `package.json`. They need `shared/` next to them.

## Commands

Run them inside the project folder, after installing its dependencies.

| Project | Development | Run | Build |
|---|---|---|---|
| `backend` | `node --watch src/index.ts` (`dev`) | `node src/index.ts` (`start`) | None |
| `worker` | `node --watch src/index.ts` (`dev`) | `node src/index.ts` (`start`) | None |
| `dashboard` | `vite` (`dev`) | `node server/index.ts` (`start`) | `vite build` (`build`) |

- The backend and the worker need PostgreSQL 18. A new database also needs the `pg_partman` extension available, because the first migrations use it. The variables are in `backend/src/config/config.ts` and `worker/src/config.ts`.
- The backend runs as master by default and runs the migrations. Extra instances need `MASTER=false`.
- `tests/run.sh` runs the type check and all the tests of `dashboard`, `worker` and `backend` in Docker, and then the [end-to-end tests](tests/e2e/README.md) with the real images and the published SMTP adapter. The CI runs the same command. Say in your report what you ran and what you did not.
- `tests/upgrade/run.sh` updates an installation of the published old version to this one and checks that nothing is lost. Run it when a change touches migrations or saved data ([how](tests/upgrade/README.md)).

## Hard rules

- **Every change has tests, and the whole test suite must pass before a pull request.** A bug fix starts with a test that fails.
- **An update does not break what users already have working:** configured adapters, saved credentials, API keys, endpoints, webhook addresses and data. Get there with a good design, not with aliases or branches for old versions. Security comes first: a security fix can break compatibility, and then it goes in the update notes.
- **Code, comments, docs and commits are in English.**
- **Never commit secrets**, `.env` files, keys or real customer data.
- **Do not break `/v1` or the adapter interface.** Their contracts are in `docs/contracts/`.
- **Never edit a migration that already exists.** Add a new numbered file.
- **Keep adapter credentials encrypted** with `shared/src/credentials.ts`. A change of format needs a conversion of the saved data.
- **Keep the core free of providers.** A provider integration is an adapter package.
- **No license checks, usage limits by plan, obfuscated code or calls to a vendor server.**
- **All code is strict TypeScript**, tests included. `tests/check-js.sh` enforces it, and `tests/run.sh` runs it first.
- Every visible text of the dashboard goes in `dashboard/src/i18n`, in English and Spanish.
- Update the docs in the same change as the code they describe.
