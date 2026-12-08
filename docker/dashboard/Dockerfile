# Build from the root of the repository: docker build -f docker/dashboard/Dockerfile .
FROM node:24-slim AS build

ENV NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /repo/dashboard

COPY tsconfig.base.json /repo/
COPY shared /repo/shared
COPY dashboard/package.json dashboard/package-lock.json ./
RUN npm ci

COPY dashboard ./
RUN npm run build

FROM node:24-slim

ENV NODE_ENV=production

WORKDIR /app

# The server has no dependencies.
COPY dashboard/package.json ./
COPY dashboard/server ./server
COPY --from=build /repo/dashboard/dist ./dist

USER node
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000)).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node", "server/index.ts"]
