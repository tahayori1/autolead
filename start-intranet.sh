#!/usr/bin/env sh
set -eu

# Load .env if present
if [ -f ".env" ]; then
  set -a
  . ./.env
  set +a
fi

export NODE_ENV="${NODE_ENV:-production}"
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-3000}"
export INTRANET_MODE="${INTRANET_MODE:-true}"
export DATA_DIR="${DATA_DIR:-./data}"

if [ ! -f "dist/server.cjs" ] || [ ! -f "dist/index.html" ] || [ "server.ts" -nt "dist/server.cjs" ] || [ "server/divarService.ts" -nt "dist/server.cjs" ] || [ "server/mysqlApi.ts" -nt "dist/server.cjs" ] || [ "server/mysqlAppStore.ts" -nt "dist/server.cjs" ]; then
  echo "Building AutoLead standalone bundle..."
  npm run build
fi

echo "Starting AutoLead in standalone intranet mode on http://${HOST}:${PORT} ..."
exec node dist/server.cjs --production
