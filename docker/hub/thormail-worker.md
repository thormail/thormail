# ThorMail worker

Takes the messages of the queue and sends them with the adapters of [ThorMail](https://github.com/thormail/thormail): self-hosted email and messaging with the providers that you choose, free and open source under the MIT license.

This image runs with the backend, the dashboard and PostgreSQL 18. Add workers on other servers to send more: they only need the database. Use the compose file of the repository: it starts all of them.

```bash
git clone https://github.com/thormail/thormail.git
cd thormail/docker
./setup.sh you@example.com
docker compose up -d
```

- [Settings](https://github.com/thormail/thormail/blob/main/docker/README.md#settings): the variables of each image.
- [In production](https://github.com/thormail/thormail/blob/main/docker/README.md#in-production): HTTPS, backups and more backend servers.
- [Update an installation of an older version](https://github.com/thormail/thormail/blob/main/docs/guides/update-an-installation-of-an-older-version.md): from the paid beta, the beta tags or the all-in-one image.

## Tags

`2.0.0` is one exact version. `2.0` gets its fixes, and `2` every version that keeps working with yours. Use `2` unless you need to fix one exact version. `latest` is the newest version. The older paid beta keeps its own tags: to move from it, follow the update guide.

Images for `linux/amd64` and `linux/arm64`, also at `ghcr.io/thormail/thormail-worker`.
