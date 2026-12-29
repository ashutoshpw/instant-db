#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
# Blood 0.0.26 can retain memory freed on another thread. This server is
# single-threaded, but the mitigation is safe to enable under load.
export BLOOD_RT_NOCACHE="${BLOOD_RT_NOCACHE:-1}"
if [ -z "${LD_PRELOAD:-}" ] && [ -e /usr/lib/x86_64-linux-gnu/libmimalloc.so.2 ]; then
  export LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libmimalloc.so.2
  export MIMALLOC_PURGE_DELAY="${MIMALLOC_PURGE_DELAY:-0}"
fi
exec blood run --release -- "$@"
