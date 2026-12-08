#!/bin/sh
# Installs the paid beta, fills it as a user does, moves it to a new installation of this version as the update guide
# says, and checks that nothing was lost. It downloads the images of the beta, so it is not part of tests/run.sh.
# See README.md.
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

# The steps of the update guide: a copy of the database of the beta, restored in a new installation before it starts.
# The beta stops first, so nothing changes after the copy.
docker compose stop old-backend
DUMP=$(mktemp)
# The database of the beta asks for the password also inside its container, so it comes from the variables of the container.
docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -Fc -h 127.0.0.1 -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$DUMP"
docker compose --profile new up -d --wait new-postgres
docker compose exec -T new-postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_restore --no-owner --role="$POSTGRES_USER" -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$DUMP"
rm -f "$DUMP"
docker compose --profile new up -d --wait new-backend new-worker
step check http://new-backend:4000
