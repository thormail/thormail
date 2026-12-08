#!/bin/sh
# Creates docker/.env with random secrets. Never overwrites an existing file.
# Usage: ./setup.sh admin@example.com [public-host]
set -eu
cd "$(dirname "$0")"

email="${1:-}"
host="${2:-localhost}"

if [ -e .env ]; then
    echo "docker/.env already exists. Nothing was changed." >&2
    exit 1
fi
case "$email" in
    *[!A-Za-z0-9.@_+-]* | "") valid=no ;;
    ?*@?*.?*) valid=yes ;;
    *) valid=no ;;
esac
case "$host" in *[!A-Za-z0-9.-]*) valid=no ;; esac
if [ "$valid" = no ]; then
    echo "Usage: ./setup.sh admin@example.com [public-host]" >&2
    exit 1
fi
command -v openssl >/dev/null || { echo "openssl is required." >&2; exit 1; }

password="$(openssl rand -hex 10)"
umask 077
sed -e "s|^EMAIL=.*|EMAIL=$email|" \
    -e "s|^STARTUP_PASSWORD=.*|STARTUP_PASSWORD=$password|" \
    -e "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -hex 24)|" \
    -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" \
    -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -hex 32)|" \
    -e "s|^PUBLIC_API_URL=.*|PUBLIC_API_URL=http://$host:4000|" \
    .env.example > .env

echo "Created docker/.env"
echo "  Dashboard: http://$host:3000"
echo "  Email:     $email"
echo "  Password:  $password"
echo "Start ThorMail with: docker compose up -d --build"
