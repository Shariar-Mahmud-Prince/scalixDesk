#!/usr/bin/env sh
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] Applying Prisma migrations..."
  ./node_modules/.bin/prisma migrate deploy
fi

if [ "${RUN_SEED:-true}" = "true" ]; then
  echo "[entrypoint] Running idempotent seed script..."
  node dist/prisma/seed.js
fi

exec "$@"
