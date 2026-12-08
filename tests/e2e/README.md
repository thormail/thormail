# End-to-end tests

They use ThorMail as a person does: the Docker images of `docker/`, the public API and the adapters that are published in npm. `../run.sh` runs them.

- **Mailpit** is the SMTP server, and its API says what arrived.
- **The other providers are invented** by `test/providers.ts`. In the network of the tests, names such as `api.resend.com` are the container of the tests, with a certificate that is created for each run. So the adapters do not know that it is a test, and their messages stay in that network. The accounts are invented too. **An adapter that calls another name needs it in `docker-compose.yml`**, in the aliases and in the certificate.
- The only thing that comes from the internet are the npm packages. The versions of the adapters are fixed in `test/published-adapters.test.ts`.

| File | What it proves |
|---|---|
| `use-cases.test.ts` | What users do, from the first login to a message that arrives |
| `published-adapters.test.ts` | The 7 adapters of the project are installed, send, fail and receive notices |
| `performance.test.ts` | Thousands of messages are accepted and delivered, each one once, in a reasonable time |
| `structure.test.ts` | The rules of the code that no other tool checks |
| `documentation.test.ts` | The links work, and the example of the guide for adapters does what it says |
