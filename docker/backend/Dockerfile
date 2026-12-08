# Build from the root of the repository: docker build -f docker/backend/Dockerfile .
FROM node:26-slim

ENV NODE_ENV=production \
    EXTENSIONS_PATH=/app/extensions \
    NODE_COMPILE_CACHE=/app/.compile-cache \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

COPY shared /shared
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY docker/entrypoint.sh /usr/local/bin/thormail-entrypoint
COPY backend/database ./database
COPY backend/src ./src

# Each process needs about 20 MB less when the types are already removed from the code.
# This start has no configuration, so it loads the code, fills the cache and ends. The cache belongs to one user.
RUN install -d -o node -g node "$NODE_COMPILE_CACHE" \
    && { setpriv --reuid=node --regid=node --clear-groups node src/index.ts > /dev/null 2>&1 || true; } \
    && test -n "$(ls "$NODE_COMPILE_CACHE")"

# Adapters are installed here while the system runs.
RUN mkdir extensions && chown node:node /app extensions
VOLUME /app/extensions

EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health?output=plain').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

ENTRYPOINT ["thormail-entrypoint"]

CMD ["node", "src/index.ts"]
