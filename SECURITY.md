# Security

## Report a problem

Do not open a public issue. In the GitHub page of the repository, open **Security** and choose **Report a vulnerability**. Only the maintainers can read it.

Write the version, what somebody could do, and the steps to see it. Use your own installation and invented data.

ThorMail is made by volunteers. There is no fixed time for an answer and no reward, but security goes before any other work. We tell you when it is fixed, and name you in the notes if you want.

Fixes are made for the last version only.

## What to know about your installation

- **An adapter has full access to ThorMail.** It runs inside the backend and the workers. The review before the installation helps you decide, but it does not isolate the code.
- **`ENCRYPTION_KEY` protects the accounts of your providers.** Keep a copy outside the server, and never next to a copy of the database.
- **`JWT_SECRET` and `ENCRYPTION_KEY` must be long random values**, such as the ones of `setup.sh`. The backend and the workers warn in their log when one looks easy to guess.
- **The messages are saved without encryption** in PostgreSQL until the retention of the settings deletes them. Protect the disk and the backups.
- **The webhook addresses are public.** Each adapter checks its own, so fill in its signing secret.
- **Anybody with an API key chooses the `webhookUrl` that the workers call.** Only public addresses with HTTPS and a valid certificate are called, and redirects are not followed. The requests are signed with the API key of the workspace, so check the signature in your application. The address is saved without encryption, as the messages: do not write in it a secret that opens anything else.
- **`DB_SSL=true` does not verify the certificate** of the database. Use a private network or a VPN.
- **The review of an adapter covers its package, not its dependencies.** Each backend and worker installs them from the registry, so a later version of a dependency can arrive. Install adapters of authors you trust, and use your own registry if you need to freeze them.
- **The values of a template are inserted as they are.** If a value comes from a person, such as a name in a form, escape its HTML in your application before you send it.
- **The owner of the installation can do everything**, also make the server call any address: an alert channel, the npm registry or a test of the registry. It is one account, the first user; keep its password safe. The roles of a workspace never reach what all the workspaces share.
- **`TRUST_PROXY_HOPS` must be the number of proxies in front of the backend.** With the default `1` and no proxy, a client can invent its address and skip the limits of attempts by address; the limit of failures of each account still applies. Use `0` if the backend is open to the clients directly.
- **Passwords** are hashed with bcrypt, need 8 characters with upper and lower case, a digit and a symbol, and at most 72 bytes.
- **Turn on two-step verification or use passkeys**, above all for the owner, who can do everything. If somebody loses their phone, the owner removes their sign-in methods; if the owner loses theirs, they use a recovery code, or [the command of the server](docker/README.md#sign-in-after-losing-the-phone).
- **Adding a passkey, turning on two-step verification or removing them needs the password**, so an open session that somebody else uses cannot take the account. Five wrong passwords there, or five wrong codes of the second step, lock them for 15 minutes; somebody who knows the password can use that to delay the second step of its owner, but not to enter.
- **Use HTTPS** and set `CORS_ORIGIN` and `TRUST_PROXY_HOPS`, as [In production](docker/README.md#in-production) explains.

An adapter with a problem is not part of this repository. Report it to its author, and to us if it is from the ThorMail project.
