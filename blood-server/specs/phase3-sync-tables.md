# Blood phase 3: sync tables (admin whole-table sync protocol)

## Goal and scope

The Instant client exposes `_syncTableExperimental(query, cb)` (`client/packages/core/src/index.ts:931`), which delegates to `reactor.subscribeTable`. Its documented contract: sync one entire namespace for local/offline consumption; must be used with an admin token; no permissions, where clauses, or links; exactly one top-level namespace. The client implementation lives in `client/packages/core/src/SyncTable.ts`: it defines a dedicated sync protocol (ops `start-sync`, `remove-sync`, `resync-table` plus server push messages), sends everything over the same websocket session Blood already serves (`blood-server/protocol.blood`: `init`, `add-query`, `remove-query`, `transact`, room ops, `Session { session_id, app_id, inited, admin, user }`, storage-backed `handle_message_with_storage`).

This stream's goal: implement the server side of that sync protocol in Blood, reusing the existing query engine, transact diff machinery, and per-app monotonic `tx_id` from the storage milestone.

In scope: the three sync ops and their replies, snapshot streaming in batches, post-commit update pushes, subscription identity/token lifecycle, enforcement of the documented restrictions (inited admin session, single namespace), and the storage-backed whole-table scan.

Out of scope: permissions-aware sync, where clauses and links inside sync queries, multiple top-level namespaces, client-side storage engines, rooms/presence, admin HTTP API, and new migration files (see Storage below — no schema changes).

## Wire contract

All messages are JSON objects on the existing `/runtime/session` websocket; envelope is `{"client-event-id": "<uuid>", ...msg}` for client-to-server messages (the client passes `uuid()` as the first `trySend` argument) and replies echo it as `client-event-id`. Message shapes below are taken verbatim from `SyncTable.ts` types (lines 58–107) and senders (lines 525–546).

Client → server:

- `start-sync`: `{"op": "start-sync", "q": <instaql query>}`. `q` carries the single-namespace query object, e.g. `{"posts": {}}`, optionally with `{"posts": {"$": {"order": {"<field>": "asc"|"desc"}}}}` (client reads `$.order`, defaulting to `serverCreatedAt: 'asc'` locally). The server must echo `q` back verbatim in the ok reply.
- `remove-sync`: `{"op": "remove-sync", "subscription-id": "<uuid>", "keep-subscription": <bool>}`. `keep-subscription: true` means the server keeps tracking updates for that subscription (client may `resync-table` later); `false` tears the subscription down and invalidates its token.
- `resync-table`: `{"op": "resync-table", "subscription-id": "<uuid>", "tx-id": <number>, "token": "<string>"}` — client reconnect/reattach: server must validate the token against the subscription and replay `sync-update-triples` for committed transactions after `tx-id`.

Server → client:

- `start-sync-ok`: `{"op": "start-sync-ok", "client-event-id": "<echo>", "subscription-id": "<server-issued uuid>", "q": <echoed q>, "token": "<server-issued string>"}` (client type `StartSyncOkMsg`, `SyncTable.ts:76-83`).
- `sync-load-batch`: `{"op": "sync-load-batch", "subscription-id": "<uuid>", "join-rows": <array of triple-arrays>}` — snapshot streaming. Each element of `join-rows` is one entity's rows: an array of triples for that entity (`onSyncLoadBatch` calls `createStore(entRows)` per row). Triple shape is the client's 4-tuple `[entity-id: str, attr-id: str, value: any, n: number]`.
- `sync-init-finish`: `{"op": "sync-init-finish", "subscription-id": "<uuid>", "tx-id": <number>}` — sent after the last batch; `tx-id` is the app's transaction id at snapshot completion (client stores it as the resync watermark).
- `sync-update-triples`: `{"op": "sync-update-triples", "subscription-id": "<uuid>", "txes": [{"tx-id": <number>, "changes": [{"action": "added"|"removed", "triple": <Triple>}]}]}` — push after commits; changes are triple-level diffs for entities in the subscribed table.
- Errors: standard protocol error reply keyed by `client-event-id` of the initiating message (existing `error_json` shape: `{"replies": [{"event_id", "type": "error", "message"}]}`); the client surfaces `message` directly (`SyncTable.ts:880-905`).

Key contract facts from the client source:

- Attr definitions are NOT sent by the server: the client builds `values.attrsStore = this.getAttrs()` from its local schema (`SyncTable.ts:659`), so triples reference attr UUIDs the client already knows. Blood's existing forward-ident UUIDs satisfy this directly.
- Validation rules for `start-sync` (each violation → error reply): session not inited (existing "`init` has not run for this session." error); `session.admin` false (sync requires an admin token — client documents this restriction); `q` with zero or multiple top-level keys; namespace body containing `where`, `link`, or any restriction other than `$: {order}`. ASSUMPTION: `$.order` is accepted and honored (the client reads it server-side of streaming, so ordering must be consistent), while `where`/`link` are rejected with an explicit error rather than silently ignored.
- Ordering: entities in `join-rows` are streamed in the requested order (`$.order` field/direction; default ascending by server creation). ASSUMPTION: the numeric 4th tuple component `n` is the triple's committing app `tx_id` (Blood's monotonic per-app counter); this satisfies ordering/conflict uses in the client store and must be sanity-checked against client behavior in Task B testing.
- Auth model: `start-sync`/`remove-sync` require the inited session (`app_id` + `admin` set by `init` with an admin token). `resync-table` requires the session plus a valid `(subscription-id, token)` pair minted at `start-sync-ok`; the token is an opaque server-generated string bound to subscription and app. ASSUMPTION: the token is only usable on a session inited for the same app; token-only auth across fresh connections is a known gap below.
- Subscription registry: in-memory, per-server process state mapping `subscription-id → {app_id, table, query, token, tx_id_watermark, session}`. ASSUMPTION: subscriptions are process-local and not durable; upstream may persist tokens for cross-connection reattach, deferred here.

## Storage and persistence

No new tables, no bootstrap DDL, no migration work. Snapshot reads are a whole-table scan through the existing storage-backed query path (`Storage.query` / `ensure_app_loaded`) filtered to the namespace's forward attrs; update pushes derive from the transact plan's added/retracted triples (already computed by `transact.blood`/`handle_transact_with_storage`) filtered to the subscribed table, pushed only after `Storage.commit_plan` succeeds — the same no-broadcast-before-commit invariant as the storage milestone. Task A must confirm the storage query path has no silent result truncation for whole-table reads (a sync is expected to return every entity) and map query errors to the protocol error shape.

## Tasks

Sequential; each task has exactly one focused `@tag("postgres")` test.

- **Task A — snapshot path (bootstrap/storage).** Scope: subscription registry plus `start-sync` handling — validation (inited admin session, single namespace, restriction check), mint `subscription-id`/`token`, reply `start-sync-ok` with `q` echoed, stream the snapshot as `sync-load-batch` messages (one entity per `join-row`, ordered per `$.order` or default), then `sync-init-finish` with the app's current `tx-id`; confirm the storage whole-table scan is untruncated. Test: `@tag("postgres")` — seed N entities across two namespaces on a migrated DB, run `start-sync` through the handler, assert the ok reply shape (`subscription-id`, `token`, `q` echo), assert every seeded entity of the target namespace appears exactly once in `join-rows` with 4-tuple triples using real attr UUIDs, assert `sync-init-finish.tx-id` equals the app's tx id. Gate env: fresh DBs `instant_blood_sync_a_test` and `instant_blood_sync_a_mig_test` on port 5433; `INSTANT_BLOOD_PORT` set to the next free port.
- **Task B — updates and resync (core handler).** Scope: commit-driven `sync-update-triples` push (map committed tx triples to the subscribed table, only after commit, only to the subscribing session), and `resync-table` — validate `(subscription-id, token)`, replay txes after the client's `tx-id` watermark, update the watermark. Test: `@tag("postgres")` — subscribe as admin, transact an add and a retract via a second session, assert exactly one update push containing those triple diffs with the new `tx-id`; then replay `resync-table` from an older watermark and assert the replayed `txes` match the same diffs. Gate env: fresh DBs `instant_blood_sync_b_test` and `instant_blood_sync_b_mig_test` on port 5433; `INSTANT_BLOOD_PORT` next free port.
- **Task C — lifecycle and edge cases.** Scope: `remove-sync` with `keep-subscription` false tears down (no further pushes, token invalid) and true keeps tracking; error matrix (not inited, non-admin, zero/multi namespace, `where`/`link` restrictions) with distinct messages; empty table yields `start-sync-ok` + `sync-init-finish` with no batches, not an error; cross-app isolation (pushes never delivered for other apps' txes); bounded batch sizing consistent with the storage milestone's streaming rules. Test: `@tag("postgres")` — subscribe, transact, `remove-sync` (keep false), transact again, assert zero pushes after removal and that reusing the token errors; assert the four error replies and the empty-table sequence. Gate env: fresh DBs `instant_blood_sync_c_test` and `instant_blood_sync_c_mig_test` on port 5433; `INSTANT_BLOOD_PORT` next free port.

## Edge cases and verification

1. Validation matrix: not-inited, non-admin, zero/multi top-level keys, and `where`/`link` bodies each produce the standard error shape with a distinct message.
2. Empty namespace: ok reply, no batches, `sync-init-finish` only.
3. Commit ordering: updates only after `Storage.commit_plan` succeeds; no pushes for rolled-back txes or other apps.
4. Duplicate subscriptions of the same table on one session: allowed, each gets its own `subscription-id`/`token` and pushes.
5. Regression: existing `add-query`/transact/room tests pass unchanged; sync ops must not special-case or alter ordinary query handling.

## Known gaps and follow-ups

- Token-only reattach across fresh connections (resync without a session inited for the same app) and durable subscription tokens across server restarts.
- Permissions-aware sync for non-admin users, if the client ever lifts the admin-token restriction.
- Where-clause and link support inside sync queries (server rejects rather than silently ignoring).
- Multiple top-level namespaces and delta/chunked delivery for very large tables (current contract: full triple-level diffs, batch sizing bounded only by the storage milestone's streaming rules).
- Exact semantics of the numeric triple component `n` versus upstream (ASSUMPTION above: app `tx_id`); verify against client ordering during Task B and correct the spec if upstream uses a different counter.
