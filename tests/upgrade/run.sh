#!/bin/sh
# Installs the published old version, fills it as a user does, updates it in place to this version and checks that
# nothing was lost. It downloads the old images, so it is not part of tests/run.sh. See README.md.
set -eu
cd "$(dirname "$0")"

trap 'docker compose --profile old --profile new --profile steps down --volumes --remove-orphans >/dev/null 2>&1' EXIT
step() { docker compose --profile steps run --rm -e THORMAIL_URL="$2" steps "$1"; }

docker compose --profile old pull --quiet postgres redis mailpit old-backend old-worker
docker compose --profile new build --quiet
docker compose --profile old up -d --wait postgres redis mailpit
docker compose --profile old up -d old-backend old-worker
step fill http://old-backend:4000

# Messages that wait in the database while the update happens, as when the workers are busy.
docker compose stop old-worker
step wait http://old-backend:4000

# The update of the documentation: the same database and volumes, new images, and no `down`.
docker compose stop old-backend
docker compose --profile old rm --force old-backend old-worker redis
docker compose --profile new up -d --wait new-backend new-worker
step check http://new-backend:4000
