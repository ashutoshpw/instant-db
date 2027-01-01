# InstantDB core server in Blood

This directory is a first-milestone rewrite of the InstantDB sync server in [Blood](https://github.com/anomalyco/blood). Behavior follows current upstream [instantdb/instant](https://github.com/instantdb/instant). The surrounding InstantDB tree in this fork is older than that upstream.

The unmodified `@instantdb/core` client can connect, write, query, and receive live updates.

## What works

- `/runtime/session` WebSocket protocol: `init` / `init-ok`, `add-query` / `add-query-ok`, `remove-query`, `transact` / `transact-ok`, `refresh-ok`
- Refresh-token auth on `init`: app-scoped `$users` / `$userRefreshTokens` system-catalog triples, SHA-256 token hashes, and `init-ok.auth` payloads
- Ephemeral rooms and presence: `join-room` / `join-room-ok`, `leave-room` / `leave-room-ok`, `set-presence` / `set-presence-ok`, `refresh-presence`, `patch-presence`, `client-broadcast` / `client-broadcast-ok`, and `server-broadcast`
- Instant data model: triples, attributes, cardinality one/many, uniqueness
- InstaQL: namespace queries, `where` equality, `$in` / `in`, `$not` / `$ne`, `$isNull`, comparisons, `$like` / `$ilike`, `and` / `or`, `order` (multi-key, `asc` / `desc`), `limit` / `first` / `last`, `offset`, `before` / `after` cursors, `fields` projection, nested links
- Writes: `add-attr`, `add-triple`, `retract-triple`, `delete-entity`, `deep-merge-triple`, lookup refs
- Live updates pushed to every subscribed session of the same app

## Ephemeral rooms and presence

Room membership, presence data, and broadcasts live only in memory for the lifetime of the server process and are never written to Postgres. Rooms are keyed by app, room id, and server session id, so identical room ids in different apps are isolated.

- `join-room` and `leave-room` maintain membership; rejoining keeps the member's existing presence data, leaving notifies remaining members, and empty rooms are removed. Joining returns a full `refresh-presence` snapshot to the joiner and peers.
- `set-presence` requires membership, updates only the caller's data, replies `set-presence-ok`, and sends `refresh-presence` to the room only when the data changed.
- `refresh-presence` requires membership. A non-empty `edits` array is echoed as `patch-presence`; an empty `edits` array is a no-op; otherwise the caller receives the full room snapshot.
- `client-broadcast` requires membership and delivers `server-broadcast` only to other sessions in the same app and room, never back to the sender.
- Invalid room/topic ids (empty or over 256 bytes), oversized presence/broadcast data (over 16 KiB JSON), unknown rooms, and non-members receive an `error` reply echoing `client-event-id`. Room limits: 4096 rooms, 512 members per room, 64 rooms per session.
- Closing or disconnecting a session removes all its memberships and presence and sends updated `refresh-presence` snapshots to remaining peers. Restarting the server retains no room state.

## Storage

PostgreSQL is the default runtime storage through the Blood adapter in `storage.blood`. Unit tests and deliberate local demos can opt into process-local memory with `INSTANT_BLOOD_IN_MEMORY=1`. The adapter uses the pinned Blood `pg` client, parameterized extended queries, an idempotent compatibility bootstrap, and one SQL transaction for snapshot commits. The bootstrap covers apps, attrs, idents, triples, backups and job tables, including the one-active-backup-job partial uniqueness rule, and ensures the shared system-catalog creator/app plus the deterministic upstream Instant `$users` / `$userRefreshTokens` attrs and idents exist on fresh and migrated schemas. `storage_schema.blood` documents the reserved system-catalog IDs and refuses incompatible or legacy `blood_app_*` auth relations.

`Storage.open(StorageConfig { url })` accepts the same `postgres://` URL described in the milestone spec. `load_app` returns deleted-filtered app triples together with shared system-catalog attrs/idents, and `commit_snapshot` rolls back all SQL writes on any error. The server uses PostgreSQL by default and requires `INSTANT_BLOOD_DB_URL`; set `INSTANT_BLOOD_IN_MEMORY=1` to opt out explicitly for unit tests and local demos.

`backup.blood` exposes a sink-based JSONL export and `app_backups` / backup-job CRUD; app exports include app-owned auth triples without other-app data. `restore.blood` validates destination ownership/collision, parses both upstream typed restore configs and Blood export configs, and restores attrs, idents, and triples in one transaction (reminting ordinary attr and ident UUIDs while preserving entity UUIDs; system-catalog auth attrs/idents reuse their deterministic IDs instead of being duplicated into the destination app; failed restores roll back completely). It also implements the `app_restore_jobs` lifecycle and upload staging at `<TMPDIR-or-/tmp>/instant-restore-uploads/<job-id>.zip`. The bootstrap's `app_restore_jobs` table mirrors upstream migration 123 except `org_id` has no foreign key to `orgs` (not created by this bootstrap) and `app_id` has no foreign key to `apps`, matching upstream; org restores remain rejected. The upstream `checked_data_type` schema metadata is accepted by the parser but has no Blood `Attr` field to persist.

`clone.blood` provides the local read-only PostgreSQL clone interface; RDS orchestration is explicitly deferred.

Sessions carry the user resolved from an optional `refresh-token` on `init`. There is no permission check, and `auth.admin?` is always `false`.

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

The test suite uses `INSTANT_BLOOD_DB_URL` (default `postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_test?sslmode=disable`), `INSTANT_BLOOD_MIG_DB_URL` (default `postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_mig_test?sslmode=disable`), and `INSTANT_BLOOD_PORT` (default `8899`). Override those environment variables to target a different database or port; the Blood test files honor `INSTANT_BLOOD_DB_URL` and `INSTANT_BLOOD_MIG_DB_URL`, the integration scripts honor `INSTANT_BLOOD_DB_URL` and `INSTANT_BLOOD_PORT`, and `scripts/test.sh` drops and recreates the migration database derived from `INSTANT_BLOOD_MIG_DB_URL` and replays all `server/resources/migrations/*.up.sql` files in numeric order.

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
- Auth beyond refresh-token lookup on `init` (signup, magic codes, guests, OAuth, token management)
- WAL, logical replication, object-store backup workers, and RDS clone orchestration
- Restoring the legacy non-UUID `server/resources/sample_triples/zeneca.json` export directly (it contains schema-meta rows and non-UUID ids; restore expects UUID entity/attr ids)
- Dashboard and admin HTTP API
- Streams and sync tables (client-broadcast topics are supported within ephemeral rooms)
- Schema migrations and indexing jobs
- Aggregates (only `aggregate: "count"`, admin-only, in open PR #12; not merged)
- Cascade `on-delete` beyond removing inbound ref triples
- TLS (plain `ws://` only)
- Multi-app isolation beyond the `app-id` on `init`
- Clustering

## Parity status

What is done on `main`, what is only in an open PR or branch, and what is still
missing is tracked per milestone in [`PARITY.md`](PARITY.md), with coordination
tables and a gap matrix in [`PROGRESS.md`](PROGRESS.md). The "Not yet supported"
list above describes `main` at `788e7963` unless it names an open PR.

## Attribution

InstantDB is Apache-2.0. This rewrite implements the public Instant protocol and data model. Other rewrites such as [orenaksakal/instantdb-blood](https://github.com/orenaksakal/instantdb-blood) (Apache-2.0) and [tsconfigdotjson/instantdb-rust](https://github.com/tsconfigdotjson/instantdb-rust) (MIT) were consulted as behavioral references. No source from those projects is included here.
