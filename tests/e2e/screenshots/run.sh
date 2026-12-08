#!/bin/sh
# Makes the pictures of the guides of the dashboard (docs/guides/dashboard) again, with the real images and invented data.
# Run it when a screen of a guide changes, and look at the pictures before the commit.
set -eu
cd "$(dirname "$0")/../.."
trap 'docker compose down --volumes --remove-orphans >/dev/null 2>&1' EXIT
docker compose build --quiet
docker compose --profile screenshots run --rm screenshots
