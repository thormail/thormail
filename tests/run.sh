#!/bin/sh
# Runs the whole test suite in Docker. It must pass before every pull request.
set -eu
cd "$(dirname "$0")"

./check-js.sh

trap 'docker compose down --volumes --remove-orphans >/dev/null 2>&1' EXIT
docker compose build --quiet
status=0
docker compose run --rm dashboard || status=1
docker compose run --rm website || status=1
docker compose run --rm worker || status=1
docker compose run --rm backend || status=1
docker compose run --rm --use-aliases e2e || status=1
exit $status
