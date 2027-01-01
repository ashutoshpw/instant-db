# Phase 3: Blood scaling (multi-process fan-out over Postgres)

## Goal

Run N `instant-blood` processes against one shared Postgres database with
cross-process realtime fan-out, opt-in via env, while the single-node default
stays byte-identical to today. `feat/blood-scaling` is stacked on `feat/blood-tls`
(7eebfa1b) and ships in slices:

1. **Cross-process live-query refresh** (slice 1, landed): a committed transact that
   yields `refresh_app` in process A makes every other process B replay
   `refresh-ok` to its upgraded sessions subscribed to that app.
2. **Cross-process rooms/presence** (slice 2, landed on
   `feat/blood-rooms-fanout`): room/presence/client-broadcast mutations fan
   out the same way — spec'd in `specs/phase3-rooms-fanout.md`.

## Upstream behavior and transport choice

Upstream Instant runs a single JVM reactive server; multi-instance deployments
already coordinate through Postgres as the shared durable store. Blood's
single-process server keeps per-app `Store` caches and per-connection sessions
in memory, so two processes see each other's writes only on reload. Postgres
`LISTEN`/`NOTIFY` is the coordination bus:

- No new infrastructure or tables (no migration changes).
- NOTIFY is transactional and at-most-once; a missed notification is healed by
  the next refresh/reload, so delivery is best-effort, not a durability log.
- Payloads are capped at 8000 bytes by Postgres (below the 8000-byte hard limit
  of the protocol).

### Configuration (exact env contract)

| Env | Meaning | Default |
|---|---|---|
| `INSTANT_BLOOD_PG_NOTIFY_CHANNEL` | Postgres NOTIFY channel. **Unset or empty = disabled** (single-node default, byte-identical). | unset |
| `INSTANT_BLOOD_PROCESS_ID` | Origin id included in every payload so receivers suppress self-echo. | random 16-byte hex per process startup (`std.sys.Random`) |

- Opt-in only: when `INSTANT_BLOOD_PG_NOTIFY_CHANNEL` is unset/empty the server
  opens no listener connection, emits no NOTIFY, adds no output lines, and
  behaves exactly as before this slice.
- When enabled, Postgres mode only. If `INSTANT_BLOOD_IN_MEMORY` is set while
  a channel env is configured, startup FAILS (stderr message, exit 1) — an
  in-memory process cannot participate in cross-process fan-out silently.
- If the channel name is not a valid plain identifier (`[A-Za-z_][A-Za-z0-9_$]*`,
  max 63 bytes) startup FAILS with a stderr message and exit 1.
- If opening/`LISTEN`ing the dedicated notification connection fails (or the
  DB URL is missing/invalid), fail fast at startup with the existing
  storage-open failure style. Once running, a dropped listener connection is
  non-fatal: the loop closes it, logs one line to stderr (`stderr` only, no
  payloads), and retries with bounded backoff. Local replies and in-process
  fan-out never depend on the listener.

### Wire contract (channel payload)

One JSON object per NOTIFY on the configured channel, UTF-8, total payload
**≤ 8000 bytes** (bytes, not code points; measured before NOTIFY):

```
{"v":1,"kind":"refresh","app_id":"<uuid>","origin":"<process-id>"}
```

- `v`: protocol version, currently `1`.
- `kind`: `"refresh"` (slice 1); the reserved room kind landed in slice 2 as
  `"room"` (same envelope: `v`, `kind`, `app_id`, `origin`, plus `room_id`,
  `session_id`, `op`, and bounded data — see
  `specs/phase3-rooms-fanout.md`) — no other kinds are accepted.
- `app_id`: the affected app, validated to be a canonical UUID text form before
  emission and on receipt.
- `origin`: the emitting process id (`INSTANT_BLOOD_PROCESS_ID`).
- Maximum payload is bounded constructively: the envelope with max-size ids is
  well under 8000 bytes; emitters hard-reject > 8000 bytes (no NOTIFY) and
  receivers drop > 8000-byte payloads and malformed JSON/wrong-version/unknown
  kinds/unknown fields without logging the payload.
- Unknown/malformed payloads are ignored (drop), never crash the loop and never
  produce a client message.

### Semantics (normative requirements)

- **R1 — single-node default unchanged:** with the channel env unset, no new
  connection, no new NOTIFY, no changed output; in-process `broadcast_refresh`
  is unchanged.
- **R2 — emission on transact:** when a transact in a process yields
  `HandleResult.refresh_app = Some(app_id)` and notification is enabled, that
  process emits exactly one `NOTIFY` on the channel with the refresh envelope.
  Emission failure (SQL error, missing listener connection) MUST NOT change or
  delay the local client reply: the transaction already committed; log at most a
  payload-free counter/message to stderr and continue.
- **R3 — emission is non-blocking-safe:** NOTIFY is issued on a dedicated
  connection (not the request's storage/storage connection while it holds no tx
  state) through `pg.Conn.notify` with a deadline/rollback-safe failure path;
  a failing connection is discarded(non-fatal) and re-opened, never wedging the
  event loop.
- **R4 — origin/self-echo suppression:** every process (including the emitter)
  may receive its own NOTIFY. A receiver MUST skip any payload whose `origin`
  equals its own `INSTANT_BLOOD_PROCESS_ID`. Self-suppression is by `origin`,
  not by backend pid.
- **R5 — receiver reload + replay:** for a valid refresh payload from another
  origin, the receiving process reloads the app snapshot from storage (invalidating
  any stale cached `AppDb` for `app_id`; if the app row no longer exists, ensure
  an empty app or skip so stale data is never replayed) and then replays
  `refresh-ok` messages to every upgraded, non-closed connection whose
  `session.app_id == app_id`, matching `broadcast_refresh` semantics (including
  sessions with no queries producing no messages, and one `refresh-ok` per
  upgraded session's subscribed queries via `refresh_messages`).
- **R6 — isolation by app id:** a refresh for app A never messages connections
  of app B. No cross-app reload/replay; cache entries for other apps are not
  disturbed.
- **R7 — payload safety:** NOTIFY payloads carry identifiers only — no triple
  values, user data, tokens, or query results. Logs never contain payloads.
- **R8 — listener lifecycle:** one dedicated `pg.Conn` opened at startup when
  enabled, `LISTEN`ed before the server loop accepts traffic; drained every
  loop tick beside `tls_sweep` using non-blocking `poll_notification` until
  `None` or a bound (e.g. 64 per tick) to keep latency bounded; on error/EOF
  close and reconnect (backoff, capped), re-`LISTEN` on success. No listener
  when disabled.
- **R9 — channel reserved for cross-process refresh (and later room fan-out):**
  the channel transports only the versioned JSON envelope above; it is not a
  public client surface and has no HTTP route. Room/presence replication is NOT
  part of this slice; its kinds are reserved in the envelope (slice 2 uses
  `kind:"room"`, see `specs/phase3-rooms-fanout.md`).
- **R10 — resilience:** malformed JSON, wrong version, unknown kind, invalid
  `app_id`, oversized payload, or own-origin payloads are ignored with no crash
  and no client output. A storage reload error while handling a refresh is
  non-fatal (skip replay for that notification; do not disconnect clients).
- **R11 — node restart:** a process restarted with the same envs re-`LISTEN`s and
  resumes fan-out; `INSTANT_BLOOD_PROCESS_ID` may be stable across restarts
  (no dependency on pid adjacency or uniqueness beyond echo suppression).

### Documented deviations

1. Opt-in `INSTANT_BLOOD_PG_NOTIFY_CHANNEL` (upstream single-node JVM has no
   equivalent env; upstream relies on one reactive process).
2. Cross-process delivery is best-effort at-most-once NOTIFY, not a durable
   event log; correctness on missed notifications is eventual via storage reload.
3. Origin suppression uses a per-process id (not Postgres backend pid/`pg_pid`),
   so processes sharing a pooled backend still distinguish origins.
4. Rooms/presence cross-process fan-out is deferred to slice 2
   (`specs/phase3-rooms-fanout.md`, landed on `feat/blood-rooms-fanout`).

## Where it hooks in (`blood-server/server.blood` on this base)

- `serve` reads the env contract after the TLS identity setup and before the
  loop. Disabled (channel unset): `notify` state is `Option.None`, zero
  behavior change. Enabled: opens a dedicated `pg.Conn` (via a helper in a new
  `scaling.blood` module so tests can exercise encoding/parsing/guards directly)
  and `LISTEN`s. `HandleResult.refresh_app` in `handle_frame` triggers the
  existing `broadcast_refresh` AND an emit hook (best-effort) after local
  replies are queued.
- Each iteration after `tls_sweep` calls a `notify_drain` sweep: poll the
  listener connection non-blockingly, parse/validate payloads, drop self-origin
  and invalid ones, and for cross-origin refresh reload the app in `store` from
  `storage` and call the same `broadcast_refresh` path over all conns.
- New module `scaling.blood`: payload encode/parse/validate/size guard,
  env resolution (`channel`, `process_id`), and `NotifyConn` open/listen/drain/
  emit/close helpers. Pure encode/parse/guard functions are hermetic and tested
  without Postgres.

## Test strategy

1. **Focused hermetic tests** (new `blood-server/scaling_tests.blood`):
   refresh envelope encode/decode round-trip, size guard (>8000 bytes rejected;
   max-length envelope accepted), malformed JSON, wrong `v`, unknown `kind`,
   invalid `app_id`, unknown fields, empty payload, own-origin suppression.
2. **One `@tag("postgres")` test** in `scaling_tests.blood`:
   - open storage + two dedicated notification connections on a unique test
     channel; prove `emit` produces a NOTIFY parsed on the other connection with
     exact `app_id`/`origin`/`kind`;
   - origin suppression: a payload emitted with the receiver's own process id
     is skipped; cross-process id is accepted;
   - cross-connection refresh replay: process A connection (store A/conns A)
     transacts through `handle_message_with_storage` + emits NOTIFY; process B
     (separate `Store`, `Session` initialized on the same app with an added
     query, separate notification connection) drains, reloads app via storage,
     and queues `refresh-ok` frames to B's upgraded conns containing the new
     triple (not stale), while a B conn for another app gets nothing;
   - malformed/oversized payloads injected via `NOTIFY` (or parsed directly)
     are ignored with no conn output and no crash.
3. **Full gate:** `./scripts/test.sh .` from `blood-server/` with
   `INSTANT_BLOOD_DB_URL=.../instant_blood_scaling_test` and
   `INSTANT_BLOOD_MIG_DB_URL=.../instant_blood_scaling_mig_test`,
   `INSTANT_BLOOD_PORT=8913`, `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18`.
4. **Two-process integration + memory evidence (next task):** spawn two
   `instant-blood` binaries sharing one Postgres DB with the channel enabled,
   connect a WebSocket client with a query to process B, transact on process A,
   assert B receives `refresh-ok`; repeat sustained fan-out (N connects/transacts
   with RSS sampling) confirming bounded memory and no leaked connections.
   Covered by a new `integration/scaling.mjs` wired into `scripts/test.sh` when
   the second slice lands; this slice's gate covers the storage-level
   cross-connection proof.
5. Never assert tx-id adjacency; only durable tx ids returned by commits.
