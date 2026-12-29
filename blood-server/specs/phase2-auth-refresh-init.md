# Phase 2B — refresh-token verify on WebSocket init

Implement the first auth slice from `specs/auth.md`: resolve an app-scoped refresh token during `/runtime/session` `init` and emit the compatible auth payload. Reference upstream: `server/src/instant/model/app_user_refresh_token.clj`, `app_user.clj`, `reactive/session.clj`, and checked-in migrations.

## Exact files / line ranges
- `blood-server/auth.blood` (new): hashed-token helpers, `create_refresh_token` (test/helper), `resolve_refresh_token(storage, app_id, token) -> Option<User>`; app-scoped, missing/revoked token -> `None`, token hashed at rest.
- `blood-server/storage_schema.blood`: bootstrap/readiness support for the auth tables needed by this slice (`app_users`, `app_user_refresh_tokens`, and/or upstream-compatible hashed token storage); fresh and upstream-migrated schemas both accepted; partial/unknown schemas still refused before DDL.
- `blood-server/protocol.blood:5-20` (`Session` fields), `:58-84` (storage-aware init), `:206-241` (`handle_init`).
- `blood-server/auth_tests.blood` (new) and `blood-server/protocol_tests.blood`.

## Acceptance criteria
- `init` accepts optional `refresh-token`; when present it is resolved only within `app-id`. Valid token -> `init-ok` with `auth.user` fields (`id`, optional `email`/`imageURL`, `type`, `isGuest`, `refresh_token` behavior without leaking raw token in logs), `admin?` false unless explicitly resolved later.
- Missing token -> `init-ok` with `user: null`, `admin?` false. Invalid/revoked/other-app token -> error reply referencing `init`; session stays uninitialized and no query/transact is allowed.
- Session records resolved user identity for future permission context; no auth leaks between connections. Hashed tokens at rest; no raw token/code logging.
- Tests cover guest/user lookup, app isolation, revoked/unknown token, and init-ok shape. Run `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 blood test auth_tests.blood protocol_tests.blood --engine vm` (plus Postgres tests) and full `BLOOD_CC=clang-18 ./scripts/test.sh`.

## Workflow / isolation
- Worktree DB names: `instant_blood_p2_test`, `instant_blood_p2_mig_test`; live test port `8902`. Parameterize this worktree's test DB constants/script defaults so concurrent suites never collide.
- Edit-first; one commit per step; never bypass hooks; never merge; open PR against `ashutoshpw/instant-db` `main` only. Keep unmodified clients working.
