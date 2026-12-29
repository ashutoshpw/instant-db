# Ops hardening (final milestone)

## Current baseline and upstream references

Blood 0.0.26 currently has a hand-written, single-threaded nonblocking HTTP/WebSocket loop (`server.blood`): one listener, `std.sys.Poll`, `Conn` objects, 8 MiB WebSocket frame ceiling, `/health`, and `/runtime/session`. `Session.app_id` is the only tenant discriminator; `Store.apps` is an in-process `Map<str, AppDb>`. Every session is currently returned as `admin?: true`, with no auth or permission checks. Restart loses all state. The public server contract is plain HTTP/`ws://` today.

Relevant upstream behavior is in `server/src/instant/core.clj` (Undertow HTTP + optional HTTPS, CPU-scaled IO/worker threads, graceful shutdown), `server/src/instant/lib/ring/undertow.clj` (keystore/SSL-context listener options and graceful shutdown), `server/src/instant/config.clj` (`DATABASE_URL`, `PORT`, `SSL_PORT`, `INSTANT_BACKEND_URL`), `server/src/instant/health.clj` (`/health/system` reports WAL health), and `server/src/instant/rate_limit.clj` (app/user/email-keyed token buckets persisted through Hazelcast/Postgres). These are comparison targets, not dependencies to copy into Blood.

## Interfaces and configuration

Add a typed startup config (fail fast on invalid values) with these defaults:

- `INSTANT_BLOOD_PORT` (default `8888`), and optionally `INSTANT_BLOOD_HOST` (default `0.0.0.0`). Keep `PORT` as a compatibility fallback only if explicitly documented.
- `DATABASE_URL`: required once durable storage is enabled; absent is valid only for the current in-memory/dev mode. Do not log credentials.
- TLS: `INSTANT_BLOOD_TLS_CERT_FILE`, `INSTANT_BLOOD_TLS_KEY_FILE`, optional `INSTANT_BLOOD_TLS_CA_FILE`, and `INSTANT_BLOOD_TLS_REQUIRED` (default false for local development, true for production). Require cert and key together, readable, and reject startup on malformed/mismatched material.
- Limits: `INSTANT_BLOOD_MAX_CONNECTIONS`, `INSTANT_BLOOD_MAX_FRAME_BYTES` (current 8 MiB), `INSTANT_BLOOD_MAX_HTTP_BODY_BYTES`, plus per-IP/per-app/per-user/auth/message rate-limit capacities and refill periods. Defaults must be conservative and surfaced in startup logs without secrets.
- `INSTANT_BLOOD_SHUTDOWN_GRACE_MS` and health/readiness settings.

Expose `GET /health` as process/liveness (no database dependency) and `GET /ready` as readiness: listener initialized, storage initialized, and (when `DATABASE_URL` is configured) database connectivity/migrations available. Return structured JSON and non-2xx for not-ready. `/health/system` may mirror upstream WAL/database health once WAL exists.

## TLS and upstream expectations

Use Blood 0.0.26's `http` TLS facilities (the package already grants `http/tls` and `http/tls.io` filesystem/network capabilities), but verify exact constructor names/signatures against the pinned compiler before implementation. Prefer one TLS listener terminating HTTP and WebSocket upgrades; HTTP/1.1 Upgrade semantics remain unchanged after TLS. A TLS client connects to `https://host/...` and `wss://host/runtime/session`; browsers must never be told to downgrade from an HTTPS origin to `ws://`.

Support either direct TLS or a documented reverse-proxy mode. In proxy mode, Blood receives plain HTTP only on a private/trusted hop, and the proxy must forward `X-Forwarded-Proto`/client identity safely; never trust arbitrary public forwarding headers. In direct mode, certificate rotation should be atomic (load a new context and swap for new connections; existing sockets drain), and key/cert files must not be readable through static routes. Upstream accepts HTTP and HTTPS listeners (`ssl-port`, keystore/SSL context), while WebSockets use the same handler; Blood should match that observable behavior and close failed handshakes with a clear 4xx/5xx response.

## Multi-app isolation guarantees

Make the app context explicit and immutable after `init`: validate a canonical UUID app id (or the exact upstream accepted format), bind it to the connection/session, and reject any later operation that supplies a different app id. Every read/write/query, invalidation, presence room/topic, file object key, auth lookup, admin operation, cache key, rate-limit key, and log/metric label must carry the app id. Never use a process-global “current app”.

Required invariants and tests:

- **Storage:** all triples, attributes, schema, WAL/snapshots, indexes, and migrations are keyed by app id; app A cannot query or transact against app B, including malformed lookup refs and refresh broadcasts.
- **Permissions/auth:** authenticate before app access; evaluate permissions in the app context; admin credentials are app-scoped unless an explicitly protected superadmin API says otherwise. Do not retain the current `admin?: true` behavior outside dev mode.
- **Presence/realtime:** room/topic names are namespaced by `(app_id, room)`; broadcasts only reach sessions of the same app; disconnect cleanup cannot remove another app's presence.
- **Files:** use `app_id/location_id` object prefixes and validate the app id both when generating and consuming signed URLs; prevent `..`, slash, and alternate-encoding escapes.
- **Admin:** require explicit app authorization on every route; global operations must be separate, authenticated, audited, and unavailable to client WebSocket sessions.

Use separate per-app state objects (`AppRuntime`) behind a top-level registry, with no cross-app references in connection-local state. For durable storage, enforce app id in SQL predicates/foreign keys, not only in application code.

## Rate limiting and overload behavior

Implement a small token-bucket interface with monotonic time: `allow(scope, key, cost) -> allowed, retry_after_ms, remaining`. Scope keys must be HMAC/non-reversible where persisted or logged. Initial dimensions:

1. per-IP: connection attempts, HTTP requests, and unauthenticated traffic;
2. per-app: aggregate requests, open connections, bytes and transactions (prevents one tenant starving others);
3. per-user: authenticated queries/transacts and expensive operations;
4. auth endpoints: separate tight buckets by `(IP, app, email/identifier)` for magic-code create/consume, guest creation, OAuth callbacks and refresh; never reveal whether an account exists;
5. WebSocket: connection rate plus message rate/bytes per `(connection, IP, app, user)`, with separate costs for query, transact, presence publish and file operations.

Return HTTP `429` with `Retry-After` and stable JSON. For WebSocket exhaustion, send a protocol error when safe, then close with a documented application close code; enforce max queued outbound bytes and close slow consumers. Rate limiting must happen before expensive parse/query work, and limits must be atomic across workers. A single-process implementation may use locked shared maps; multi-instance deployments need Redis/Postgres/Hazelcast-equivalent shared buckets or accept explicitly per-instance semantics. Upstream's rate limiter keys magic-code limits by app+email (and custom sender globally), and user rules by app+bucket+bucket key; preserve those boundaries when auth/permissions land.

## Multi-core, workers, and memory

The current poller is deliberately single-threaded: `Store` and `conns` are mutated only in the event loop, avoiding locks and Blood cross-thread allocator retention. Blood 0.0.26 exposes threads/tasks/channels and pollers, but exact APIs and Send/Sync constraints must be checked in the pinned toolchain before use. Do not move mutable `Store` or a `Conn` between workers casually.

Preferred evolution is one poller/acceptor plus bounded worker tasks: decode/validate and query work can be dispatched through channels to per-app workers; results return to the poller for ordered socket writes. Each app actor owns its mutable runtime, preserving transaction ordering and isolation. An alternative is one complete server process per core behind a load balancer, but WebSockets require sticky routing and shared durable/pub-sub state; do not claim multi-core safety from multiple processes alone.

If using shared state, define ownership and synchronization explicitly (immutable snapshots, message passing, or Blood mutex/atomic primitives if available). Bound every channel, task queue, connection count, and output buffer. Poller fairness must cap frames/messages handled per connection per iteration so one client cannot starve others. Keep `BLOOD_RT_NOCACHE=1`; retain optional mimalloc preload and `MIMALLOC_PURGE_DELAY=0` mitigation from `scripts/run.sh`. Measure RSS/heap after allocation churn, especially with workers; allocator/cache retention is an operational concern even when logical objects are freed.

## Graceful shutdown and edge cases

Handle SIGTERM/SIGINT through Blood's supported signal API (verify exact 0.0.26 API), set readiness false, stop accepting, and allow existing HTTP requests/WebSockets to drain until `INSTANT_BLOOD_SHUTDOWN_GRACE_MS`. Send WebSocket close frames, stop new work, flush bounded outbound buffers, persist/flush WAL and snapshots, close database/TLS/poller resources, then exit. On a second signal or timeout, close sockets and exit non-zero. Shutdown must be idempotent and avoid blocking the poller indefinitely.

Cover: partial HTTP headers and fragmented WebSocket frames; TLS handshake failures; oversized frames/bodies/headers; slow readers and write-buffer exhaustion; duplicate `init`, app-id changes, invalid UUIDs, stale auth, reconnect storms; database outage during readiness; cert rotation; clock jumps (use monotonic time for limits); proxy/client-IP spoofing; and worker crash/backpressure. Never broadcast refresh, presence, or errors across app boundaries.

## Test and acceptance plan

- Unit-test config validation, TLS cert/key loading, canonical app IDs, isolation predicates/keys, token bucket refill/retry headers, queue bounds, shutdown state machine and memory counters.
- Protocol tests: plain HTTP and HTTPS `/health`/`/ready`; `ws://` locally and `wss://` with a test CA; bad cert, wrong SNI, missing upgrade headers, frame/body limits, ping/close, fragmented frames and backpressure.
- Isolation matrix with two apps and two users: storage/query/transact, refresh fanout, permissions/admin, presence rooms/topics, file paths/signed URLs, caches and rate-limit counters. Include concurrent cross-app fuzzing and encoded path traversal.
- Upstream comparison: run identical `@instantdb/core` scenarios against the Clojure/Undertow server and Blood, recording status codes, WebSocket close codes, message JSON, auth/permission errors, health semantics, and rate-limit retry behavior. Differences must be documented or fixed.
- Load test mixed HTTP/WebSocket clients at increasing connection, query, transaction and message rates; verify per-app fairness, latency, no unbounded queues, and clean reconnects. Run sustained load long enough to capture RSS/heap before, during, and after churn (single-threaded and each worker mode), including allocator/cache settings; record p50/p95/p99, errors, open connections, queue depth and memory slope.
- Termination test SIGTERM at idle and under load, asserting readiness flips first, connections drain within the configured grace period, data/WAL flushes, and a restart is safe.

Acceptance is a release binary that passes the isolation and upstream-diff suites, serves direct TLS or a tested proxy contract, reports health/readiness correctly, enforces bounded multi-dimensional limits, and has a recorded sustained-load memory result for every enabled concurrency mode.
