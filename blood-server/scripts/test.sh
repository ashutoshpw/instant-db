#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
export INSTANT_BLOOD_DB_URL="${INSTANT_BLOOD_DB_URL:-postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_test?sslmode=disable}"
cd "$root"
export INSTANT_BLOOD_MIG_DB_URL="${INSTANT_BLOOD_MIG_DB_URL:-postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_mig_test?sslmode=disable}"
mig_db=$(printf '%s' "$INSTANT_BLOOD_MIG_DB_URL" | sed -E 's#^.*/([^/?]+)(\?.*)?$#\1#')
psql "$INSTANT_BLOOD_DB_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"$mig_db\" WITH (FORCE)"
psql "$INSTANT_BLOOD_DB_URL" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE \"$mig_db\""
for migration in $(ls "$root/../server/resources/migrations/"*.up.sql | sort -V); do
  psql "$INSTANT_BLOOD_MIG_DB_URL" -v ON_ERROR_STOP=1 -q -f "$migration"
done
echo "applied migrations"
blood test
blood build --release -o "$root/instant-blood"

port=${INSTANT_BLOOD_PORT:-8899}
ssl_port=$((port + 1))
pids=""
cleanup() {
  for pid in $pids; do
    kill "$pid" 2>/dev/null || true
  done
  for pid in $pids; do
    wait "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT INT TERM HUP

# TLS envs are inline on this start only (spec phase3-tls): exported vars would
# leak into restart.mjs's spawned servers and make them collide on $ssl_port.
INSTANT_BLOOD_PORT=$port SSL_PORT=$ssl_port \
  INSTANT_BLOOD_TLS_CERT="$root/testdata/tls/cert.pem" \
  INSTANT_BLOOD_TLS_KEY="$root/testdata/tls/key.pem" \
  INSTANT_BLOOD_IN_MEMORY=1 "$root/instant-blood" &
live_pid=$!
pids="$pids $live_pid"

i=0
while [ $i -lt 100 ]; do
  if curl -sf "http://127.0.0.1:$port/health" >/dev/null; then
    break
  fi
  if ! kill -0 "$live_pid" 2>/dev/null; then
    echo "instant-blood exited before becoming healthy" >&2
    exit 1
  fi
  i=$((i + 1))
  sleep 0.1
done
if [ $i -ge 100 ]; then
  echo "timed out waiting for instant-blood /health" >&2
  exit 1
fi

cd "$root/integration"
if [ ! -d node_modules/@instantdb/core ]; then
  npm install
fi
INSTANT_BLOOD_PORT=$port node live.mjs
SSL_PORT=$ssl_port node tls.mjs
# Two-process scaling block: spawns its own servers on free ports sharing
# INSTANT_BLOOD_DB_URL, with the notify channel enabled on that pair only.
node scaling.mjs

kill "$live_pid" 2>/dev/null || true
wait "$live_pid" 2>/dev/null || true
pids=""

node restart.mjs
