#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
cd "$root"
blood test
blood build --release -o "$root/instant-blood"

port=${INSTANT_BLOOD_PORT:-8899}
INSTANT_BLOOD_PORT=$port "$root/instant-blood" &
pid=$!
cleanup() { kill "$pid" 2>/dev/null || true; }
trap cleanup EXIT

i=0
while [ $i -lt 50 ]; do
  if curl -sf "http://127.0.0.1:$port/health" >/dev/null; then
    break
  fi
  i=$((i + 1))
  sleep 0.1
done

cd "$root/integration"
if [ ! -d node_modules/@instantdb/core ]; then
  npm install
fi
INSTANT_BLOOD_PORT=$port node live.mjs
