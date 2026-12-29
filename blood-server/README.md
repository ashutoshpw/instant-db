# InstantDB core server in Blood

This directory is a first-milestone rewrite of the InstantDB sync server in [Blood](https://github.com/anomalyco/blood). Behavior follows current upstream [instantdb/instant](https://github.com/instantdb/instant). The surrounding InstantDB tree in this fork is older than that upstream.

The unmodified `@instantdb/core` client can connect, write, query, and receive live updates.

## What works

- `/runtime/session` WebSocket protocol: `init` / `init-ok`, `add-query` / `add-query-ok`, `remove-query`, `transact` / `transact-ok`, `refresh-ok`
- Instant data model: triples, attributes, cardinality one/many, uniqueness
- InstaQL: namespace queries, `where` equality, `$in` / `in`, `$not` / `$ne`, `$isNull`, comparisons, `$like` / `$ilike`, `and` / `or`, `order` (multi-key, `asc` / `desc`), `limit` / `first` / `last`, `offset`, `fields` projection, nested links
- Writes: `add-attr`, `add-triple`, `retract-triple`, `delete-entity`, `deep-merge-triple`, lookup refs
- Live updates pushed to every subscribed session of the same app

## Storage

PostgreSQL is the default runtime storage through the Blood adapter in `storage.blood`. Unit tests and deliberate local demos can opt into process-local memory with `INSTANT_BLOOD_IN_MEMORY=1`. The adapter uses the pinned Blood `pg` client, parameterized extended queries, an idempotent compatibility bootstrap, and one SQL transaction for snapshot commits. The bootstrap covers apps, attrs, idents, triples, backups and job tables, including the one-active-backup-job partial uniqueness rule. `storage_schema.blood` documents the reserved system-catalog ID.

`Storage.open(StorageConfig { url })` accepts the same `postgres://` URL described in the milestone spec. `load_app` returns deleted-filtered rows and `commit_snapshot` rolls back all SQL writes on any error. The server uses PostgreSQL by default and requires `INSTANT_BLOOD_DB_URL`; set `INSTANT_BLOOD_IN_MEMORY=1` to opt out explicitly for unit tests and local demos.

`backup.blood` exposes a sink-based JSONL export and `app_backups` / backup-job CRUD. `restore.blood` validates destination ownership/collision, parses both upstream typed restore configs and Blood export configs, and restores attrs, idents, and triples in one transaction (reminting attr and ident UUIDs while preserving entity UUIDs; failed restores roll back completely). It also implements the `app_restore_jobs` lifecycle and upload staging at `<TMPDIR-or-/tmp>/instant-restore-uploads/<job-id>.zip`. The bootstrap's `app_restore_jobs` table mirrors upstream migration 123 except `org_id` has no foreign key to `orgs` (not created by this bootstrap) and `app_id` has no foreign key to `apps`, matching upstream; org restores remain rejected. The upstream `checked_data_type` schema metadata is accepted by the parser but has no Blood `Attr` field to persist.

`clone.blood` provides the local read-only PostgreSQL clone interface; RDS orchestration is explicitly deferred.

Every session is treated as admin. There is no permission check.

## Blood toolchain

Pin: **Blood 0.0.26** (`BLOOD_VERSION`, `package.blood` `toolchain: "0.0.26"`). Blood releases change frequently and are not backward compatible before 1.0.

Install the pinned compiler:

```sh
./scripts/install-blood.sh
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
blood --version   # blood 0.0.26
```

Linux needs Clang 16+ and glibc 2.27+. The install script downloads the official `v0.0.26` archive and checks SHA-256.

## Build and run

```sh
cd blood-server
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
blood test
blood build --release -o ./instant-blood
INSTANT_BLOOD_PORT=8888 ./instant-blood
```

Or:

```sh
./scripts/run.sh
```

The server listens on `0.0.0.0` (override the port with `INSTANT_BLOOD_PORT`, default `8888`).

- `GET /health` → `ok`
- `GET /runtime/session` → Instant WebSocket

Point the client at it:

```js
import { init, id } from '@instantdb/core';

const db = init({
  appId: '11111111-1111-4111-8111-111111111111',
  apiURI: 'http://127.0.0.1:8888',
  websocketURI: 'ws://127.0.0.1:8888/runtime/session',
});

await db.transact(db.tx.goals[id()].update({ title: 'hello' }));
```

## Tests

Unit tests cover the data model, InstaQL, transactions, and session messages:

```sh
blood test
```

The integration test uses the published `@instantdb/core@1.0.67` package with no source changes. Instant core only finishes booting when `window` exists, so the Node runner sets browser globals and `fake-indexeddb`. The client package itself is unmodified.

```sh
./scripts/test.sh
```

That script runs unit tests, starts the server, then checks that one client can write and query while another client receives the live update, and that offset/limit pagination returns the expected rows and `pageInfo` through the unmodified client. It also runs `restart.mjs`, which writes through the client, restarts the server against the same Postgres database, and verifies the data persisted.

The sustained-load harness runs against a Postgres-backed server:

```sh
cd integration
node memory.mjs
```

It writes a bounded working set through many transaction/query/subscription rounds, samples RSS/HWM and Postgres connection counts, writes `memory-report.json`, and fails on linear RSS growth or leaked connections.

## Memory

On Blood 0.0.26 the default allocator can retain memory freed across threads. This server is single-threaded, which avoids that path.

Measured on this tree with the default in-memory capture: RSS was 2.3 MB at start, 4.0 MB after 400 inserts plus 800 updates of 50 live entities with one subscriber, and stayed flat after the load stopped.

The Postgres-backed sustained-load harness (8 warmup + 32 measured rounds, 12 goals per round, 480 writes; `BLOOD_RT_NOCACHE=1` with mimalloc preload as in `scripts/run.sh`) stayed at 3.4 MB RSS with a 3.4 MB high-water mark, 0.0 KB/round RSS slope, and at most 1 Postgres connection. `scripts/run.sh` sets `BLOOD_RT_NOCACHE=1` and preloads mimalloc when the library is present, which is the mitigation that fixed cross-thread retention in earlier Blood testing.

## Not yet supported

- Permissions / CEL rules
- Auth (users, magic codes, guests, OAuth, refresh tokens)
- WAL, logical replication, object-store backup workers, and RDS clone orchestration
- Restoring the legacy non-UUID `server/resources/sample_triples/zeneca.json` export directly (it contains schema-meta rows and non-UUID ids; restore expects UUID entity/attr ids)
- Dashboard and admin HTTP API
- Presence, rooms, topics, streams, sync tables
- Schema migrations and indexing jobs
- Cursors (`after` / `before`), aggregates
- Cascade `on-delete` beyond removing inbound ref triples
- TLS (plain `ws://` only)
- Multi-app isolation beyond the `app-id` on `init`
- Clustering

## Attribution

InstantDB is Apache-2.0. This rewrite implements the public Instant protocol and data model. Other rewrites such as [orenaksakal/instantdb-blood](https://github.com/orenaksakal/instantdb-blood) (Apache-2.0) and [tsconfigdotjson/instantdb-rust](https://github.com/tsconfigdotjson/instantdb-rust) (MIT) were consulted as behavioral references. No source from those projects is included here.
