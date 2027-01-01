# Phase 3 slice 2: cross-process rooms/presence fan-out over NOTIFY

## Goal

Extend the phase3-scaling NOTIFY channel (slice 1: `specs/phase3-scaling.md`)
so room membership, presence and client broadcasts converge across processes.
Room mutations in process A make process B render its local members into the
full room map (shadow members included) and deliver peer-originated
`server-broadcast` frames. Single-node default (channel unset) stays
byte-identical (R1). This slice is the "rooms/presence cross-process fan-out
deferred to the next slice" item of `phase3-scaling.md`.

## Wire contract (channel payload, `kind:"room"`)

One JSON object per NOTIFY on the same configured channel, UTF-8, total
payload ≤ 8000 bytes (`SCALING_MAX_PAYLOAD`), measured in bytes **before**
NOTIFY:

```
{"v":1,"kind":"room","app_id":"<uuid>","origin":"<process-id>",
 "room_id":"...","session_id":"...","op":"...","topic":"...","data":...}
```

- `v` = `1`; `kind` = `"room"`. `app_id` must be the canonical 8-4-4-4-12
  hex UUID form (`scaling_parse_uuid`). `origin` is the emitting process id
  (nonempty).
- `room_id` / `session_id`: 1..256 bytes (`ROOM_ID_MAX_BYTES`).
- `op` ∈ `join-room | leave-room | set-presence | client-broadcast |
  disconnect`. `disconnect` has no client op — it is the reap/close event.
- `topic`: present **only** for `client-broadcast`, 1..256 bytes
  (`ROOM_TOPIC_MAX_BYTES`).
- `data`: present only for `join-room`, `set-presence`, `client-broadcast`;
  any JSON value, carried as the canonical `data.encode()` text.

Strict per-op field sets (receivers reject any other count):

| op | fields |
|---|---|
| `join-room` | v, kind, app_id, origin, room_id, session_id, op, data (8) |
| `leave-room` | …without data (7) |
| `set-presence` | v, kind, app_id, origin, room_id, session_id, op, data (8) |
| `client-broadcast` | …+ topic + data (9) |
| `disconnect` | …without data (7) |

Mixed fleets are safe: a slice-1-only binary drops `kind:"room"` payloads in
its unknown-kind guard — no crash, no output.

## Emission (normative)

Emission is best-effort, **after** all local queuing, behind
`Option<ScalingEnv>` (channel unset ⇒ return immediately ⇒ R1). NOTIFY
failure never changes local client replies (R2/R3 reused verbatim).

| local op | envelope(s) emitted |
|---|---|
| `join-room` success | 1× `join-room` (member presence data) |
| `leave-room` success | 1× `leave-room` |
| `set-presence` success with `update.changed == true` | 1× `set-presence` |
| `set-presence` success with `changed == false` | none |
| `client-broadcast` success | 1× `client-broadcast`; oversize ⇒ **no envelope at all** |
| `refresh-presence` incl. `edits`/patch | **never emitted** |
| disconnect / WS close / reap (`cleanup_closed_rooms`) | **1× `disconnect` per room the session was in**, enumerated from the session's membership **before** removal |

Disconnect nuance: `RoomRegistry.disconnect` returns changes only for rooms
that stay non-empty; remote processes may still hold members in a room that
empties locally, so the emitter enumerates the session's rooms first
(`rooms_of_session`) and emits one envelope per room regardless of the local
room's fate. Rejoin still emits one `join-room` envelope; receiver-side apply
is idempotent.

### ≤8000-byte guard

- `join-room` / `set-presence`: if the encoded envelope exceeds 8000 bytes,
  **re-encode with `"data":{}`** and emit that — never truncated mid-JSON,
  never dropped. Membership must converge (it routes future refresh-presence
  maps); data fidelity is recoverable via the member's next small
  `set-presence`. Documented deviation vs upstream (upstream allows 16 KiB
  presence cross-instance; here peers may transiently see `{}`).
- `client-broadcast`: a reduced payload would be a wrong event, which is
  worse than a missed event under at-most-once NOTIFY — oversize emits
  **nothing** (local delivery unaffected).
- Oversize/encode failure logs at most a payload-free one-line counter to
  stderr (R7: no payload content in logs, ever).

## Receiver rules (apply + fan-out)

The tick dispatches on `kind`: `"refresh"` keeps the slice-1 path; `"room"`
runs the room path. Slice-1 guards apply unchanged: drop silently (no
payload logs, no client output, no crash) on empty/oversize payloads,
malformed JSON, non-objects, wrong field sets, `v != 1`, unknown kinds,
non-canonical `app_id`, empty origin, `origin == self` (R4), bound
violations, unknown ops, `topic` on non-broadcast ops, missing `data` on
data ops.

**Apply** — receivers mutate their local `Store.rooms` as *shadow* state for
remote members (`scaling_room_shadow_apply` → `rooms.blood` shadow ops):

- `join-room`: insert `Presence` (missing/null data → `{}`) if absent;
  idempotent if present (existing data is kept, mirroring local rejoin).
- `leave-room`: remove the session from that room; an emptied room is removed
  like a local leave.
- `set-presence`: upsert data; create-if-absent allowed (heals a missed join
  envelope; the client-facing `NotInRoom` guard does not apply to internal
  process-to-process traffic).
- `disconnect`: remove the session from the envelope's room only.
- Shadow apply **bypasses capacity guards** (the origin already enforced
  them) but enforces identifier/size bounds; shadow members share the same
  capacity budget as local members (a room genuinely at 512 members counting
  shadows returns `RoomFull` to a new local join). Bounds failures drop the
  envelope silently.
- **No presence persistence**: shadow state lives only in the in-memory
  registry; restart starts empty.

**Fan-out after apply**, all via `queue_text` (per-conn outbuf FIFO — never a
priority insert, so stream backlogs stay ordered ahead of room frames):

- `join-room` / `leave-room` / `set-presence` / `disconnect`: render the full
  map with `room_refresh_json` from the **post-apply** registry and queue it
  to every local conn with `upgraded && !closed && session.app_id == app_id`
  that is a member of the room and whose `session.id != envelope.session_id`.
- `client-broadcast`: queue `server_broadcast_json(room_id, topic,
  session_id, data)` to local member conns of that app+room, excluding the
  sender session id.
- Isolation (R6 analog): apply and fan-out are keyed by `app_id` + `room_id`
  and filtered by `session.app_id == app_id` — an envelope for app A never
  messages app-B conns.
- No relay hop: receivers never re-emit what they apply; each process fans
  out to its own sessions only.

## Ordering and failure handling

- Same-origin envelopes arrive and are applied in emission order (Postgres
  preserves NOTIFY order per emitting connection; one listener conn drained
  in arrival order). Cross-origin ordering is unspecified, as in slice 1.
- Emission failure discards the emitter conn; the next tick reconnects with
  the capped 100ms→5s backoff and re-`LISTEN`s (R8). Local replies were
  already queued before the emit hook ran.
- Best-effort at-most-once: a missed room envelope is **not** healed by
  storage (presence is never persisted). It heals via a later envelope for
  the same room (every refresh-presence carries the full rendered member map
  known to that process). Accepted divergence: a missed
  `leave-room`/`disconnect` leaves a shadow member (appears in presence maps,
  receives nothing) until a matching envelope arrives or the process restarts.
- **Non-goals for this slice:** shadow-member TTL / liveness sweep;
  presence persistence.

## Channel unset (default)

With the channel env unset, every emit/apply path returns before touching
anything: no listener conn, no NOTIFY, no extra output, the registry never
holds shadow members — byte-identical to single-node (R1). The
`INSTANT_BLOOD_IN_MEMORY` + channel fail-fast is inherited from slice 1.

## Client-visible surface

No protocol change: unmodified clients see the same op set with identical
JSON shapes. Cross-process fan-out only widens *who* is in the rendered
member map and adds `server-broadcast` deliveries originated by sessions on
other processes. The channel remains non-public (R9).

## Where it hooks in

- `protocol.blood`: `HandleResult` gains `room_event: Option<RoomEvent>`
  (`app_id, room_id, session_id, op, topic?, data?`). The four room handlers
  fill it (set-presence only when `update.changed`); errors,
  `refresh-presence` and patch replies stay `None`.
- `server.blood`: `handle_frame` emits via `scaling_notify_emit_room` after
  replies + peer fan-out, mirroring the refresh emit ordering.
  `cleanup_closed_rooms` (driven from `flush_and_reap`) enumerates the
  closing session's rooms before `disconnect` and emits one `disconnect`
  envelope per room after the local refresh fan-out.
- `scaling.blood`: `RoomEvent`/`ScalingRoomEnvelope`, per-op field-count
  table, canonical payload builder, `scaling_encode_room` (guards +
  oversize reduction), `scaling_parse_room` (strict parse + self-echo),
  `scaling_notify_emit_room`, `scaling_room_shadow_apply`,
  `scaling_apply_room_envelope` (apply + local fan-out), and the tick's
  `kind` dispatch.
- `rooms.blood`: `rooms_of_session` and `shadow_join` / `shadow_leave` /
  `shadow_set_presence` (bounds enforced, capacity bypassed, shared budget).

## Test strategy

1. **Hermetic** (`scaling_tests.blood`, no Postgres): envelope encode/parse
   round-trips with canonical field order; strict per-op field-set guards;
   identity/bounds/shape encode guards; oversize reduction (`join-room` /
   `set-presence` re-encoded with `"data":{}`; oversize `client-broadcast`
   emits nothing); shadow apply semantics (idempotent join, leave/emptied
   room, presence heal, per-room disconnect, bounds); apply routing (member
   fan-out with sender exclusion, app isolation, broadcast routing).
2. **`@tag("postgres")`**: cross-process fan-out through a real NOTIFY tick
   (join → peer refresh, broadcast → `server-broadcast`, disconnect → reduced
   map, self-echo no-op, app isolation, channel-env-`None` no-op) and mixed
   `kind` dispatch (refresh + room + malformed payloads on one channel).
3. **Two-process integration** (`integration/scaling.mjs`): raw room sockets
   on two servers — joins cross via the tick, `client-broadcast` arrives as
   `server-broadcast`, socket close produces a refreshed map without the
   disconnected member; disabled-channel control proves joins stay 1-member
   and no `server-broadcast` crosses with the env unset. Wired into
   `scripts/test.sh` (full gate).
