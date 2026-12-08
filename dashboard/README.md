# ThorMail dashboard

The web application, in React. Its build is only static files. How it gets its data and its live updates is in [docs/architecture.md](../docs/architecture.md#live-updates).

## Run

With Docker, see [docker/README.md](../docker/README.md). It can also be in [a static hosting](../docker/README.md#the-dashboard-in-a-static-hosting).

From source, with Node.js 24 and a backend in `http://localhost:4000`:

```bash
npm ci
npm run dev
```

Vite passes the calls to the backend. If yours has another address, set `API_TARGET`.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_API_URL` | Empty | Address of the backend as seen from the browser. Empty when both have the same one. The build and the server read it. Without it, they read `NUXT_PUBLIC_API_BASE`, the name of older versions |
| `PORT` | `3000` | Port of the server of the Docker image |

## Where things are

| Folder of `src` | What it has |
|---|---|
| `screens` | One folder for each screen |
| `shell` | The menu, the header and the workspaces |
| `ui` | The parts that all the screens use: buttons, fields, dialogs, charts |
| `adapters`, `alerts`, `members`, `messages`, `templates` | What each subject means, without screens |
| `api`, `data`, `session` | Calls to the backend, the saved answers and the session |
| `i18n` | All the visible texts, in English and Spanish |
| `styles` | Colours, sizes and fonts. The components use these and have no colours of their own. Colours are flat, without gradients |

`server` is the small web server of the Docker image.

## Rules

- Each visible text goes in `i18n/en.ts` and `i18n/es.ts`.
- A screen is made with the parts of `ui`. If one is missing, add it there.
- What a message or a template contains is never put in the page. It is shown in a frame without scripts.
