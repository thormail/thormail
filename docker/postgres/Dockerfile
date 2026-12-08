# PostgreSQL 18 with the pg_partman extension, which the first migrations need.
FROM postgres:18-alpine

ARG PG_PARTMAN_VERSION=5.2.0

# The JIT bitcode is not needed, so the build does not need LLVM.
RUN apk add --no-cache --virtual .build-deps gcc make musl-dev \
    && mkdir /tmp/pg_partman \
    && wget -qO- "https://github.com/pgpartman/pg_partman/archive/refs/tags/v${PG_PARTMAN_VERSION}.tar.gz" \
        | tar -xz -C /tmp/pg_partman --strip-components=1 \
    && make -C /tmp/pg_partman NO_BGW=1 with_llvm=no install \
    && rm -rf /tmp/pg_partman \
    && apk del .build-deps
