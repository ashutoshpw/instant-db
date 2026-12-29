# Phase 2C — ephemeral rooms and presence

Implement upstream-compatible ephemeral room/presence protocol behavior from `specs/realtime-files.md` and `server/src/instant/reactive/session.clj` (`handle-join-room!`, `handle-leave-room!`, `handle-set-presence!`, `handle-refresh-presence!`, `handle-client-broadcast!` near lines 643-730).

## Exact files / line ranges
- `blood-server/rooms.blood` (new): `RoomRegistry.join/leave/set_presence/broadcast/disconnect`; keyed by app+room+session; bounded map/payload sizes; rejects membership-less presence/broadcast; presence never persisted.
- `blood-server/protocol.blood:5-20` (`Session`), `:21-54` (`handle_message`), `:58-154` (storage-aware dispatch and dispatch table), and message serializers.
- `blood-server/server.blood:235-273` (frame handling / peer fan-out), `:296-317` (reap/close cleanup — disconnect removes room membership and presence).
- `blood-server/protocol_tests.blood` (room/presence tests; add a focused test file if helpful).

## Acceptance criteria
- `join-room` validates string `room-id`, requires initialized session/app, records membership, optionally installs `data`, replies `join-room-ok {room-id, client-event-id}`; peers receive join/presence refresh and joiner learns existing peers.
- `leave-room` removes membership and replies `leave-room-ok`; `set-presence` requires prior membership, updates only that session’s data, replies `set-presence-ok`, and peers receive `refresh-presence` with room/peer data. Empty edits are no-ops.
- `client-broadcast` enforces room/topic membership and delivers only to other sessions in the same app; payloads bounded; no cross-app leak.
- Disconnect/close/reap removes membership and presence and broadcasts peer update; restart retains nothing.
- Tests cover join/leave/set-presence/peer fan-out/broadcast, malformed and oversized payloads, cross-app isolation, and disconnect cleanup. Run `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 blood test protocol_tests.blood --engine vm` and full `BLOOD_CC=clang-18 ./scripts/test.sh`.

## Workflow / isolation
- Worktree DB names: `instant_blood_p3_test`, `instant_blood_p3_mig_test`; live test port `8903`. Parameterize this worktree's test DB constants/script defaults so concurrent suites never collide.
- Edit-first; one commit per step; never bypass hooks; never merge; open PR against `ashutoshpw/instant-db` `main` only. Keep unmodified clients working.
