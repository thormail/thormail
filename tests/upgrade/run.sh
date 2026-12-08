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
# The values of the .env of the beta, which step 2 reads. The installer of the beta made DB_USER the superuser.
DB_USER=thormail DB_PASSWORD=thormail DB_NAME=thormail
beta_sql() { docker compose exec -T -e PGPASSWORD="$DB_PASSWORD" postgres psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -Atc "$1"; }
# A user of the beta kept the messages for 120 days: the update must keep it.
beta_sql "UPDATE partman.part_config SET retention = '120 days' WHERE parent_table = 'public.email_queue'" > /dev/null
partman=$(beta_sql "SELECT extversion FROM pg_extension WHERE extname = 'pg_partman'")
[ "$partman" = 5.2.0 ] || { echo "The beta has pg_partman $partman: the new database needs PG_PARTMAN_VERSION=$partman" >&2; exit 1; }
DUMP=$(mktemp)
docker compose exec -T -e PGPASSWORD="$DB_PASSWORD" postgres pg_dump -Fc -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" > "$DUMP"
docker compose --profile new up -d --wait new-postgres
docker compose exec -T new-postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_restore --no-owner --role="$POSTGRES_USER" -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$DUMP"
rm -f "$DUMP"
docker compose --profile new up -d --wait new-backend new-worker
step check http://new-backend:4000
