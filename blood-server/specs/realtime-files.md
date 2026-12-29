# Blood rewrite milestone: files and realtime

## Scope and compatibility target

This spec targets current `instantdb/instant` behavior and the unmodified `@instantdb/core` protocol. It extends Blood's existing `/runtime/session` WebSocket while preserving current `init`, query, transaction, and refresh behavior. Blood currently has one in-memory `Store`, one `Session` per connection, broadcasts refreshes to same-app connections, treats every session as admin, and supports no auth, HTTP API, durable storage, presence/rooms, streams, or sync tables (`blood-server/README.md`, `protocol.blood`, `server.blood`).

## File storage

### Data model and references

Install the system `$files` namespace in every app. Upstream attributes are:

- `$files.id`: unique/indexed UUID identity.
- `$files.path`: required, unique/indexed string; the client addresses files by path and may use lookup refs (`lookup('path', path)`).
- `$files.size`: required/indexed number.
- `$files.content-type`, `$files.content-disposition`: optional indexed strings.
- `$files.location-id`: required, unique/indexed string; opaque blob location.
- `$files.key-version`: optional number for object-key migration/versioning.
- `$files.url`: derived, non-indexed string, always returned by queries; never let clients edit it.

File entities participate in ordinary InstaQL and transactions: query `$files`, link a file entity from an application entity, and delete with `$files[id].delete()` or a path lookup. The server must return a usable `url` for every surviving file and preserve file references in normal query/link results. `$streams` additionally has a many `$files` ref (reverse `$stream`), `clientId`, `machineId`, `done`, `size`, `hashedReconnectToken`, and `abortReason`; stream chunks are represented by `$files`.

### Upload, claim, delete

Canonical upload is `PUT /storage/upload`, authenticated by bearer refresh token. Headers/query parameters provide `app-id` (or `app_id`), `path` (or `filename`), content type/disposition, and body; content length is taken from the request. `storage/coordinator/upload-file!` checks storage permission, creates a random UUID `location-id`, uploads the bytes first, reads metadata, then creates the `$files` record. If metadata creation fails, the response exposes upload metadata for cleanup; copy-bucket failure deletes the just-uploaded object best-effort before rethrowing.

Legacy two-phase flow: `POST /storage/signed-upload-url` creates a short-lived URL/token; `PUT /storage/:upload-id/consume-upload-url` consumes it once, validates expiry, then performs the same upload; `GET /storage/signed-download-url` returns a temporary URL for a path. Delete is `DELETE /storage/files` (single path) and dashboard also has batch delete. Deletion removes the logical file record immediately, but S3 cleanup is asynchronous.

The upstream S3 object key is `app-id/bin/location-id`, where `bin = abs(hash(location-id)) mod 10`; `location-id` is not a user filename. Blood should initially expose a `BlobStore` interface (`put(app,path,bytes,metadata) -> location_id`, `url(app,location_id)`, `delete`, optional `signed_upload/download`) with an in-memory implementation for tests and a later S3 implementation. Do not retain whole uploads in unbounded WebSocket/session state; stream HTTP bodies or enforce a bounded maximum.

### Sweeper and cleanup

Upstream records deleted/unclaimed objects in `app-files-to-sweep`, claims rows with `FOR UPDATE SKIP LOCKED`, only after a 32-day grace period (or stale worker claim after 5 minutes), deletes S3 keys, then deletes sweep rows. Blood needs a bounded periodic sweeper or explicit test hook: delete orphan blob objects only after a grace interval, make claims idempotent, and clean objects when an upload succeeds but `$files` creation fails. App deletion and expired upload tokens are separate cleanup paths.

## Presence, rooms, and topics

Room membership is ephemeral and scoped by `(app-id, room-id, session-id)`. On `join-room`, validate a string `room-id`, require app read access, record the session in the room, optionally install initial `data`, and reply `{op:"join-room-ok",room-id,client-event-id}`. `leave-room` removes membership and replies `leave-room-ok`. A disconnected session must leave every room and remove its presence; upstream keeps a session->rooms index specifically for this cleanup.

`set-presence` requires prior membership, accepts JSON `data`, updates only that session's current presence, and replies `set-presence-ok`. Room peers receive `refresh-presence` with `room-id` and the peer map/data; newer clients can receive `patch-presence` with `edits` instead. Empty edits are a no-op. Presence is never persisted as normal triples and must not survive disconnect/restart. Initial join should cause the joining client to learn current peers and existing peers to learn the new peer. Add `client-broadcast` (room/topic/data, to other sessions) and `server-broadcast` (server-originated room/topic/data) as ephemeral messages; enforce membership for client broadcasts.

A minimal Blood API is `RoomRegistry.join/leave/set_presence/broadcast/disconnect`, with maps keyed by app+room and session. Bound map sizes, validate JSON payload sizes, and avoid retaining closed connections. Topic events are delivery-only; they do not create database entities.

## Streams

Streams are resumable, persisted logical data, unlike presence. Client messages are:

- `start-stream`: `client-id`, `reconnect-token`, optional `rule-params`; reply `start-stream-ok` with `stream-id`, initial `offset`.
- `append-stream`: `stream-id`, string `chunks`, byte/character `offset`, `done`, optional `abort-reason`; writer receives `stream-flushed {stream-id,offset,done}` or `append-failed`.
- `subscribe-stream`: identify by `stream-id` or `client-id`, optional nonnegative `offset` and rule params; server emits `stream-append` with `files:[{url,size}]`, offset, done, abort reason, and stream/client IDs.
- `unsubscribe-stream`: `subscribe-event-id`; cancel the reader.

Upstream persists stream metadata and chunks as `$streams` plus `$files`; completed streams remain readable until explicitly deleted. A reader resumes at an offset by skipping whole file chunks and starting at the containing chunk. At most one writer is allowed per stream; reconnect tokens/client IDs make creation/resume idempotent. Blood should initially implement a bounded append log (`StreamStore`) with durable-interface semantics, chunk offsets, done/abort state, one writer, replay from offset, and a memory/file backend selectable in tests. Never hold all chunks in every subscriber queue; use per-reader cursors and bounded backpressure. Required edge cases: missing stream, invalid offset, duplicate/out-of-order append, append after done, writer disconnect, unsubscribe, abort, and reader reconnect.

## Sync tables

Sync tables use a separate protocol and lifecycle from ordinary `add-query`: `start-sync {q}` (upstream currently admin-only) returns `start-sync-ok {subscription-id,token,q}`; server sends batched `sync-load-batch {subscription-id,join-rows}` followed by `sync-init-finish {subscription-id,tx-id}`. Subsequent changes are `sync-update-triples {subscription-id,txes:[{tx-id,changes:[{action:"added"|"removed",triple:[e,a,v,t]}]}]}`. Client sends `refresh-sync-table`, `remove-sync {subscription-id,keep-subscription}`, and `resync-table {subscription-id,tx-id,token}`.

Unlike regular namespaces, sync-table subscriptions materialize a query-specific initial snapshot, retain a subscription token/topic set, and deliver ordered transaction deltas; they require replay/resync when a client falls behind. Upstream batches initial rows (100) and update txes (100), then requeues remaining work. Blood must maintain per-subscription query, token, last sent tx, and bounded tx history; use the existing transaction log as the source, send add/remove changes in order, and return a clear resync-required error when history is unavailable. Do not treat `$files`, `$streams`, presence, or topics as ordinary sync-table rows without explicit upstream-compatible policy.

## Protocol and Blood integration

Extend `Session` with rooms/presence, stream readers/writer state, and sync subscriptions; extend `handle_message` dispatch for `join-room`, `leave-room`, `set-presence`, `client-broadcast`, `start-stream`, `append-stream`, `subscribe-stream`, `unsubscribe-stream`, `start-sync`, `remove-sync`, `refresh-sync-table`, and `resync-table`. Add HTTP routing before the current 404 path for storage endpoints, preserving raw binary request bodies and JSON error shape. `server.blood` must call disconnect cleanup when a WebSocket closes, cap frame/body sizes, and avoid O(connections*app-data) refresh work for unrelated features.

Every successful event should echo `client-event-id` where upstream does; validation errors should identify the operation and offending fields. Preserve exact null/omitted distinctions in stream and presence payloads. Storage authorization is absent in current Blood, so milestone behavior may remain admin-only but should isolate an `AuthPolicy` interface rather than hard-code trust into storage/rooms.

## Test plan

1. Add unit tests for `$files` attrs, path lookup, URL derivation, links, upload metadata, delete idempotence, orphan cleanup, storage limits, and object-key binning.
2. Add protocol tests for room join/leave/set/patch presence, peer fan-out, topics, disconnect cleanup, malformed/oversized payloads, and session isolation across apps.
3. Add stream tests for start/append/flush, replay at offsets inside and between chunks, duplicate/out-of-order offsets, abort/done, reconnect, unsubscribe, and bounded reader queues.
4. Add sync tests for snapshot batching, ordered deltas, remove/keep-subscription, token-checked resync, missing history, and `$files`/normal namespace isolation.
5. Run the same scripted scenarios against upstream Instant and Blood using an unmodified `@instantdb/core`/admin client; normalize UUIDs, signed URLs, timestamps, and storage hostnames, then compare event op/payload semantics and query results.
6. Run sustained-load tests: many rooms/presence updates, long-lived stream readers/writers, sync-table churn, uploads/deletes, reconnect storms, and closed-client churn. Record RSS/heap, retained sessions/readers, queue sizes, throughput, and post-idle plateau; fail if memory grows with completed/disconnected work.

## Upstream source files inspected

- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/storage/routes.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/storage/coordinator.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/storage/s3.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/storage/sweeper.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/system_catalog.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/session.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/ephemeral.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/store.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/packages/core/src/Stream.ts`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/packages/core/src/SyncTable.ts`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/packages/resumable-stream/src/index.ts`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/protocol.blood`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/server.blood`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/model.blood`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/README.md`
