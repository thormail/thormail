# ThorMail shared code

What the backend, the worker and the dashboard have in common. It has no dependencies and no build: the others import its TypeScript files directly, as `@thormail/shared/templates`.

| File | What it has |
|---|---|
| `adapters/` | The interface of the adapters, and how their npm packages are installed and loaded |
| `credentials.ts` | Encryption of the saved secrets |
| `templates.ts` | Fills in the variables of a message |
| `suppression.ts`, `provider-message.ts` | The hashes that find a blocked recipient, and the message of a webhook |
| `database.ts`, `signals.ts`, `activity.ts` | Options of the connection, and the signals between processes with `LISTEN/NOTIFY` |
| `env.ts`, `logger.ts` | Reading the variables, and the logs in JSON |
| `alert-settings.ts`, `reports.ts`, `json.ts` | The formats that the backend and the dashboard exchange |

The dashboard runs in a browser, so it can only import the files that do not use Node.js: `templates.ts`, `alert-settings.ts`, `reports.ts` and `json.ts`.

The tests are in `test` and the worker runs them: `cd worker && npm test`.
