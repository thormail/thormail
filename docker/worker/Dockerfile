# Build from the root of the repository: docker build -f docker/worker/Dockerfile .
FROM node:24-slim

ENV NODE_ENV=production \
    EXTENSIONS_PATH=/app/extensions \
    ALIVE_FILE=/tmp/thormail-worker-alive \
    NODE_COMPILE_CACHE=/app/.compile-cache \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

COPY shared /shared
COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY docker/entrypoint.sh /usr/local/bin/thormail-entrypoint
COPY worker/src ./src

# Each process needs about 20 MB less when the types are already removed from the code.
# This start has no configuration, so it loads the code, fills the cache and ends. The cache belongs to one user.
RUN install -d -o node -g node "$NODE_COMPILE_CACHE" \
    && { setpriv --reuid=node --regid=node --clear-groups node src/index.ts > /dev/null 2>&1 || true; } \
    && test -n "$(ls "$NODE_COMPILE_CACHE")"

# The worker installs the adapters here.
RUN mkdir extensions && chown node:node extensions
VOLUME /app/extensions

# Healthy while the heartbeat reaches the database: it writes ALIVE_FILE every 5 seconds.
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=3 \
    CMD node -e "const f = require('node:fs'); process.exit(Date.now() - f.statSync(process.env.ALIVE_FILE).mtimeMs < 30000 ? 0 : 1)"

# The arguments of "docker run" go to the worker, for example --name=worker-1.
ENTRYPOINT ["thormail-entrypoint", "node", "src/index.ts"]
