#!/bin/sh
# The container starts as root only to give the adapters volume to the "node" user.
set -e

chown -R node:node "$EXTENSIONS_PATH"
export HOME=/home/node
exec setpriv --reuid=node --regid=node --init-groups "$@"
