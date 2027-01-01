# Sustained-load memory evidence (Postgres-backed server)

Independent run on branch `docs/blood-load-evidence` from `origin/main` `788e7963`, Blood pinned `0.0.26` (`#9278c48e`, store vintage `#33f2e756`), release binary built by `scripts/test.sh`.

## Environment

- Linux `5.15.0-198-generic` x86_64, AMD Ryzen 9 3900, `clang-18`
- PostgreSQL `16.11` at `127.0.0.1:5433`
- Harness: `blood-server/integration/memory.mjs` (unchanged), `@instantdb/core@1.0.67`, `fake-indexeddb@6.0.0`
- Server env: Postgres mode (no `INSTANT_BLOOD_IN_MEMORY`), `BLOOD_RT_NOCACHE=1`; `libmimalloc.so.2` is **not installed** on this host, so the harness skipped the mimalloc preload (see Anomalies)
- Workload: 8 warmup + 48 measured rounds, 12 goals per round, 672 client updates; each round = 1 transaction, 1 `queryOnce`, 1 live subscription check by a second client

## Reproducible commands

```sh
cd blood-server
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"

# 1. Full gate (unit tests, release build, live.mjs, restart.mjs) against fresh DBs
BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 \
  INSTANT_BLOOD_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_load_test \
  INSTANT_BLOOD_MIG_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_load_mig_test \
  INSTANT_BLOOD_PORT=8918 ./scripts/test.sh .

# 2. Sustained-load evidence against a fresh Postgres DB
psql postgres://instant_blood:instant_blood@127.0.0.1:5433/postgres -v ON_ERROR_STOP=1 \
  -c 'DROP DATABASE IF EXISTS instant_blood_load_memory WITH (FORCE)' \
  -c 'CREATE DATABASE instant_blood_load_memory'
BLOOD_NO_VERDICT_CACHE=1 \
  INSTANT_BLOOD_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_load_memory \
  INSTANT_BLOOD_MEMORY_WARMUP=8 INSTANT_BLOOD_MEMORY_ROUNDS=48 INSTANT_BLOOD_MEMORY_GOALS=12 \
  INSTANT_BLOOD_MEMORY_REPORT=memory-report.json node integration/memory.mjs
```

## Results

| Metric | Value |
| --- | --- |
| RSS start | 3748 KB (3.66 MB) |
| RSS after warmup round 1 | 3748 KB (3.66 MB) |
| RSS peak / HWM | 3920 KB (3.83 MB) |
| RSS end / settled (after clients closed) | 3920 KB (3.83 MB) |
| RSS growth over 48 measured rounds | 172 KB (allowed 12 MB) |
| Linear RSS slope | 3.28 KB/round (limit 160) |
| Postgres connections (baseline / max / settled) | 0 / 1 / 1 |
| Rounds / writes | 8 warmup + 48 measured, 672 |
| RSS change point | 3748 KB through round 39, 3920 KB from round 40 onward, flat after |

The only RSS step (+172 KB, `RssAnon` 188 -> 360 KB, `VmData` flat at 420 KB) is a single small step at measured round 40, not a linear trend; the slope (3.28 KB/round) is the tail of that one step. Settled RSS equals the end-of-load value. Assertions passed: growth within limit, slope under 160 KB/round, max connections <= baseline+1, no connection leak.

## Gate

- `./scripts/test.sh .` exit 0: `ok listed=0 picked=116 executed=116 passed=116 failed=0 skipped=0 refused=0`, release build ok, `integration ok: connect, write, query, live update, offset pagination, cursor pagination, lookups, deep merge`, `restart integration ok: goal d68551e7-b3b2-478c-960e-681beb2a8601 persisted across server restart`
- `blood test .` re-run against the same env exit 0, 116/116 passed
- Existing unit tests include `@tag("postgres")` cases (e.g. `auth_tests.blood`, `backup_jobs_tests.blood`); none were modified
- `memory.mjs` exit 0: `memory ok: 672 updates across 56 rounds, RSS 3748 -> 3920 KB (slope 3.3 KB/round), HWM 3920 KB, pg connections max 1 settled 1`

## Anomalies / notes

- `libmimalloc.so.2` was absent, so this run exercised the server with `BLOOD_RT_NOCACHE=1` only, not the mimalloc-preload mitigation described in `README.md`. Memory was still bounded.
- Committed `README.md` cites 3.4 MB RSS at 8+32 rounds; the fresh release binary here started at 3.66 MB and stayed <= 3.83 MB at 8+48 rounds. Different build/host; the difference is ~0.4 MB baseline, not growth.
- `memory-report.json` is not gitignored and was written to `/tmp` or left untracked; only this report is committed.
- No harness or `.blood` source changes were needed.
