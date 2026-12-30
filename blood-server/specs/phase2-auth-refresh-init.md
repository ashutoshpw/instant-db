# Phase 2B — refresh-token verify on WebSocket init

Resolve app-scoped Instant refresh tokens during `/runtime/session` `init`, recognize Instant-created sessions, emit compatible `init-ok` auth, and preserve backup/restore compatibility.

## Plan

1. `storage_schema.blood`: remove custom auth tables; bootstrap/validate the system-catalog app, `$users`/`$userRefreshTokens` attrs and idents on fresh and migrated schemas; refuse partial or incompatible catalogs.
2. Map users to `$users` triples (`id`, `email`, `type`, `imageURL`) under app isolation, and refresh tokens to `$userRefreshTokens` triples (`id`, `hashedToken`, `$user`) linked to the same app.
3. Use the deterministic system-catalog attr/ident IDs and system-catalog triples (`ea`/`eav` lookup columns) so Instant and Blood write/read the same rows.
4. `auth.blood`: create/resolve users and refresh tokens as system-catalog triples; store only lowercase hex SHA-256 of the 16-byte UUID token; return `None` for missing, malformed, revoked, other-app, or invalid tokens.
   - Store triples with `triples.app_id` = the owning app id and `attr_id` = the shared system-catalog attr ids.
   - `$users` entity id and `id` value are the user UUID; `$userRefreshTokens` entity id is a deterministic UUID derived from the hashed token and its `id` value equals that entity UUID.
   - Set `ea/eav/av/ave/vae` from the attr definition exactly like storage triple upserts; `$user` stores the target user entity UUID as a JSON string.
   - Resolve only non-deleted triples in the requested app, matching `hashedToken` as a JSON string.
5. `auth_tests.blood`: keep fresh-schema guest/user/app-isolation/revoked/invalid coverage against triples; assert hashes are stored, not raw tokens.
6. `migrations_compat_tests.blood`: add migrated-database coverage that inserts an Instant-format refresh-token/user triple set and verifies init succeeds.
7. `protocol_tests.blood`: remove custom-table assumptions; preserve invalid/missing token init behavior and Phase 3 rooms/presence coverage.
8. Update `README.md`/`PROGRESS.md`; verify `blood check`, `lint`, `build`, targeted tests, and full `scripts/test.sh` with runtime env overrides only.

## Acceptance criteria

- Missing token -> `init-ok` with `auth.user: null`, `admin?: false`; valid app-scoped token -> `init-ok` with `id`, optional `email`/`imageURL`, `type`, `isGuest`, `admin?: false`.
- Invalid/revoked/other-app token -> error referencing `init`; session remains uninitialized and blocks queries/transacts; no raw token logging.
- No `blood_app_users` or `blood_app_refresh_tokens` storage remains; fresh and upstream-migrated schemas both work; tests pass with `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18`.
