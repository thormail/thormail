# Update test

It proves that an installation of the published old version updates to this one without losing anything. `./run.sh` does it all and deletes everything at the end. It downloads the old images, so it is not part of `../run.sh`: run it before a release, or after a change of the migrations or of saved data.

1. It starts the old images with their public compose settings (`thormail/thormail-backend`, `thormail/thormail-worker`, `thormail/postgres-thormail` and Dragonfly).
2. `fill`: through the old API it installs the SMTP adapter, and creates a template, a routing rule, a blocked address and an alert channel. It sends a message, and one for later.
3. `wait`: without a worker, 20 messages wait in the database during the update.
4. It stops the old containers, without `docker compose down`, and starts the new images on the same database and volumes, as [the update guide](../../docs/guides/update-an-installation-of-an-older-version.md#from-the-images-of-docker-hub) says.
5. `check`: the same password and API key work, the adapter sends with its saved credentials, every waiting message and the one for later arrive once, the message sent before is not sent again, the template keeps its ID, the rule and the block list apply, the alerts keep their settings, and the webhook address of the adapter answers.

The old version needs a license to connect an adapter and to send, and its license server no longer exists. So `fill` writes those two things in the database as the old version wrote them: the connection with its credentials encrypted in the old format, and a finished message. Everything else goes through the old API.

On a server whose Docker networks must use a given range, add a compose file that sets the subnet of the network `default`, and list it in `COMPOSE_FILE`:

```bash
COMPOSE_FILE=docker-compose.yml:my-network.yml ./run.sh
```
