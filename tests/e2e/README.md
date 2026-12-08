# End-to-end tests

They use ThorMail as a person does: the Docker images of `docker/`, the public API and the SMTP adapter that is published in npm. `../run.sh` runs them.

- **Mailpit** is the SMTP server, and its API says what arrived.
- **One real adapter**: `thormail-adapter-smtp`, at the version of the `devDependencies` of `package.json`, so Dependabot proposes each new version and the suite tries it first. Its review must say that the project published it. The other adapters, and the ones that anybody writes, are tested by their own repositories against the published images; the contract of the adapters is tested in `backend` and `worker` with adapters of the tests.
- The only thing that comes from the internet are the npm packages.

| File | What it proves |
|---|---|
| `use-cases.test.ts` | What users do, from the first login to a message that arrives |
| `performance.test.ts` | Thousands of messages are accepted and delivered, each one once, in a reasonable time |
| `structure.test.ts` | The rules of the code that no other tool checks |
| `documentation.test.ts` | The links work, and the example of the guide for adapters does what it says |

## Pictures of the guides

`screenshots/run.sh` makes the pictures of the [guides of the dashboard](../../docs/guides/dashboard) again, in `docs/images/guides`. It starts the same images with invented data, uses the dashboard in the browser, and draws numbered marks, frames and notes over the real buttons and fields (`screenshots/marks.ts`). Run it when a screen of a guide changes, and look at the pictures before the commit. It is not part of `../run.sh`.
