# Blood auth compatibility spec

## Scope and compatibility target

This spec describes the upstream Instant runtime auth contract that the Blood server must reproduce for the unmodified Instant client. The public contract is JSON/HTTP plus the `/runtime/session` WebSocket init message; implementation storage may be Blood-native, but must preserve app isolation, one-time semantics, error behavior, and returned field names.

## Magic-code auth

### Send

`POST /runtime/auth/send_magic_code` accepts JSON `{ "app-id": UUID, "email": string }` and returns `{ "sent": true }`. Upstream normalizes/coerces email, creates a six-digit code, stores only a SHA-256 code hash in the app magic-code catalog, and sends a templated email (custom verified template when configured, otherwise the app/default sender). The code is associated with app + email, not a caller session.

Sending is rate-limited per `(app-id,email)`: the current implementation uses Bucket4j (`try-consume-create-magic-code`) by default, with a legacy Caffeine counter fallback (max 100,000 keys, one-hour TTL; configured hourly limit). Verification is separately rate-limited by `(app-id,email)` via `try-consume-consume-magic-code`. Blood must make these limits configurable, bounded, and observable; do not retain unbounded per-email state.

Blood seam note: email delivery is the injectable `MagicCodeMail` service in `blood-server/auth.blood`. Production defaults to `MagicCodeMail.Spool`, a real local delivery path: the fully rendered email is written atomically (one rename) as an RFC-822-style message file into the local outbox directory — `BLOOD_MAGIC_MAIL_DIR` when set, otherwise `$TMPDIR/instant-magic-mail-outbox` — and the send reports success only when the message file is in place, so self-hosted operators and test harnesses can read delivered mail without any external network or mail server. The layer emits only redacted notices (no recipient, no code). `MagicCodeMail.LogOnly` remains as the explicit no-delivery opt-out (redacted notice, failed send), and tests can provide `MagicCodeMail.Memory`, a deterministic in-memory capture; a real SMTP/Postmark client would be another layer of the same service. Per-`(app-id,email)` throttling (Bucket4j / legacy Caffeine fallback) is deliberately not implemented: it is blocked on the rate-limit integration prerequisite (`1a93fcb4`, #24). Runtime `/runtime/auth/send_magic_code` and `/runtime/auth/verify_magic_code` route parity therefore remains pending.

### Verify

`POST /runtime/auth/verify_magic_code` accepts `{ "app-id", "email", "code", "refresh-token"?: UUID, "extra-fields"?: object }` and returns `{ "user": UserWithoutCreated, "created": boolean }`. Before consuming the code, upstream checks whether the email user exists and, for a new user, validates `$users` create permission and extra-field names. This ordering is important: failed permission checks do **not** burn the one-time code. It then atomically finds by app/email + hash, deletes the code, checks expiry, and upserts the user. Codes are six digits, one-time, hashed at rest, and expire according to `apps.magic_code_expiry_minutes` (friendly email text is derived from the same setting); expired codes are rejected even though consume is delete-on-attempt. Blood's `consume_magic_code` now matches this delete-on-attempt order (previously the expiry filter sat inside the match, so expired codes were never deleted).

If `refresh-token` resolves to a guest in the same app, the guest is upgraded/relinked to the email user where possible. A fresh app-user refresh token is generated and returned in `user.refresh_token`; `created` means the email user was newly created. Replays, wrong app/email/code, malformed UUIDs, expired codes, unknown extra fields, and denied signup permissions must be errors, not successful auth.

## Guests and users

`POST /runtime/auth/sign_in_guest` accepts `{ "app-id": UUID, "extra-fields"?: object }`. It creates a new app user with `type: "guest"`, random UUID, no email, validated extra fields, and a random refresh token; response is `{ "user": User }`. Client-visible user shape includes `id`, optional `email`/`imageURL`, `type` (`user` or `guest`), `isGuest`, and `refresh_token`.

A guest refresh token may be supplied to magic-code verification or OAuth token/id-token exchange. The existing guest is linked to the resulting permanent user (or upgraded when that user does not already exist). Linking must preserve app boundaries and avoid returning a user from another app. Guest creation and all user creation still run `$users` create permission checks (admin flows may explicitly skip them).

## Refresh tokens, signout, and auth payload

`POST /runtime/auth/verify_refresh_token` accepts `{ "app-id", "refresh-token": UUID }` and returns `{ "user": UserWithSameRefreshToken }`. `POST /runtime/signout` accepts `{ "app_id", "refresh_token" }`, deletes that token, and returns `{}`; deletion must work even when an app is read-only/disabled. HTTP framework queries use `Authorization: Bearer <refresh-token>` and resolve the token in the requested app.

Tokens are opaque UUIDs to clients and must be hashed at rest (upstream catalog key `$userRefreshTokens`; legacy SQL table is `app_user_refresh_tokens`). A token is app-scoped and maps to exactly one app user; lookup of a missing/revoked token must fail rather than authenticate. There is no JWT refresh rotation in this runtime contract.

WebSocket clients send `init` with `app-id`, optional `refresh-token`, and optional `__admin-token`. Upstream builds session auth `{ app, user, admin? }`: refresh-token lookup is app-scoped; `__admin-token` is checked against `app_admin_tokens` for that app. `init-ok` echoes `auth` (with the full app object, user or null, and boolean `admin?`), `session-id`, `client-event-id`, `attrs`, and `app-status`. The current Blood implementation emits `{auth:{app:{id},user:null,"admin?":true}}` unconditionally; this is incompatible and must be replaced with actual token/admin resolution and `admin?` false for ordinary clients.

The Reactor sends the auth values as `{"op":"init","app-id":...,"refresh-token":...,"__admin-token":...}`. Blood session state needs `user`, `refresh_token` identity (or resolved user), and `admin?`, and every query/transaction permission context must use them. A session must reject non-init messages before auth is established and must never leak auth between connections.

## OAuth providers and flows

### Browser authorization-code flow

`GET /runtime/oauth/start` and `GET /runtime/:app_id/oauth/start` accept app/client/redirect parameters (including `client_name`, `redirect_uri`, optional PKCE `code_challenge`/method, and provider extras such as Google `hd`). Upstream verifies the client and authorized redirect origin, creates a random state and cookie, stores a hashed state lookup containing app, OAuth client, redirect URL, cookie, PKCE challenge, and eventual redirect target, then redirects to the provider authorization endpoint. Cookie is HTTP-only, `/runtime/oauth` scoped, prefixed `instantdb_`, secure outside dev, and expires with the state record.

Provider callback is `GET` or `POST /runtime/oauth/callback`. It validates/consumes state and cookie, exchanges the provider code, obtains verified identity (`email`, provider `sub`, optional image), and redirects to the caller with a short-lived internal OAuth code (or an error). The client then calls the token endpoint. The callback must reject state mismatch, expired/used state, unauthorized redirect, provider errors, and code reuse.

Supported upstream provider implementations include GitHub OAuth (authorization + token + `/user` and primary verified email APIs) and generic OIDC/OAuth clients (authorization endpoint, token endpoint, JWKS/issuer/userinfo metadata; Apple has special client-secret handling). Provider configs are represented by `app_oauth_service_providers` and `app_oauth_clients`; discovery endpoints must be SSRF guarded.

### Code exchange and native ID tokens

`POST /runtime/oauth/token` and `/runtime/:app_id/oauth/token` accept `app_id`, `code`, optional `code_verifier`, optional `refresh_token` (guest upgrade), and optional `extra_fields`. The internal OAuth code is one-time/short-lived, PKCE-checked, app/client-bound, and consumed atomically. It upserts `(app, provider, sub)` to an app user, links a guest if supplied, creates a refresh token, and returns `{ user, created, refresh_token }` (the client type also accepts the token inside `user`).

`POST /runtime/oauth/id_token` accepts `app_id`, `client_name`, `id_token`, optional `nonce`, optional `refresh_token`, and `extra_fields`. It resolves the configured client, verifies JWT signature via JWKS plus issuer, audience (unless explicitly allowed for a client), subject, verified email, and nonce rules (Google nonce relaxation and Apple nonce/hash compatibility are upstream-specific), then performs the same OAuth-link/upsert and refresh-token response. `/runtime/:app_id/.well-known/openid-configuration` returns authorization and token endpoint URLs.

OAuth identity matching first considers email and the provider link. If multiple users are found, upstream disambiguates only when exactly one email match exists; otherwise errors. New links are unique on `(app-id, sub, provider-id)`. Existing users may have image/email refreshed and links may be reassigned during guest conversion; all writes remain app-scoped.

## Tables/catalog entities

Legacy migrations establish: `instant_users` (global console identity), `instant_user_refresh_tokens`, `instant_user_magic_codes`; `apps`; `app_users` (app identity, later extended with `type`, image/extra fields); `app_user_refresh_tokens`; `app_user_magic_codes`; and `app_admin_tokens`. OAuth migration adds `app_oauth_service_providers`, `app_oauth_clients`, `app_oauth_redirects` (SHA-256 state lookup, cookie, redirect, client, created time), `app_oauth_codes` (SHA-256 code lookup, app/user, created time), `app_user_oauth_links`, and `app_authorized_redirect_origins`.

Current upstream model code stores several runtime records in the system catalog rather than relying solely on legacy SQL: `$users`, `$userRefreshTokens`, `$magicCodes`, and `$oauthUserLinks`; refresh tokens and magic-code values are hashed. Blood should expose equivalent durable records/indexes, with TTL/cleanup for redirect and OAuth-code records, uniqueness for email and provider-sub links, and deletion cascades or explicit cleanup when users/apps are deleted. `instant_users` is the global owner/admin identity and is distinct from app-scoped `app_users`; Blood should not collapse these concepts.

## Blood integration and APIs needed

1. Add an auth repository/service to Blood with `send_magic_code`, `consume_magic_code`, `create_guest`, `resolve_refresh_token`, `revoke_refresh_token`, `upsert_oauth_link`, and `verify_admin_token` operations. Storage APIs need atomic compare/delete, hashed-key lookup, uniqueness constraints, timestamps, app scoping, and bounded TTL/rate-limit buckets.
2. Add HTTP routing/body parsing/JSON responses for all runtime auth and OAuth routes above, including both hyphenated and underscored request fields exactly as upstream uses. Email delivery and OAuth provider HTTP clients must be injectable interfaces; tests can use deterministic fakes.
3. Extend `Session` and `Conn` in `blood-server/protocol.blood`/`server.blood` with resolved auth. WebSocket upgrade should remain unauthenticated transport setup; `init` performs app/token/admin resolution and returns the compatible `init-ok.auth`. Query and transaction evaluation must receive current user/admin context.
4. Return protocol errors with operation and `client-event-id`; distinguish malformed input, unauthorized/invalid token, expired code, rate limited, OAuth state/provider failure, and permission denial. Do not reveal whether an email is registered during code send.
5. Never log raw magic codes, refresh tokens, OAuth client secrets, admin tokens, or ID tokens. Use constant-time comparisons for secrets where applicable, hash tokens/codes at rest, and cap WebSocket/message/body sizes. Close or reject sessions on invalid auth rather than silently treating them as admin.

## Test and comparison plan

- Build a fixture app with `$users` create rules, one normal user, one guest, OAuth provider/client, authorized redirect, and admin token. Run the same request vectors against upstream Instant and Blood and compare status, normalized JSON shape, user fields, `created`, `refresh_token` usability, and error class/message hints.
- Magic codes: send success; per-email/app send limit; malformed email/app; wrong code; wrong email/app; expiry at boundary; replay; permission denial does not consume; valid consume creates user; existing consume returns `created:false`; extra-field validation; guest upgrade; code/token values never appear in storage/logs.
- Guests/tokens: guest creation, guest extra fields, app isolation, verify/revoke/replay, signout in read-only mode, bearer framework query, concurrent token lookup/revoke, and guest-to-magic/OAuth conversion without duplicate users.
- OAuth: start redirect and cookie/state, authorized-origin rejection, callback GET/POST, state/cookie expiry and replay, provider error, GitHub identity, generic OIDC signature/issuer/audience/nonce checks, PKCE success/failure, one-time token code, native ID-token flow, link uniqueness, ambiguous email collision, and redirect injection/SSRF defenses.
- WebSocket: init with no token, valid user token, guest token, invalid/revoked token, valid/invalid admin token, exact `auth` map in `init-ok`, pre-init rejection, app isolation, permissioned query/transaction context, and no auth persistence after connection close.
- Sustained-load memory test: run 1–10 minutes of repeated send/verify failures, unique emails, OAuth starts/callback failures, token churn, and WebSocket connect/init/close at controlled concurrency; record RSS/heap and cache cardinality over time. Assert bounded rate-limit/state caches, expiry cleanup, no linear growth after steady state, and compare Blood slope/peak against upstream with identical vectors.

## Upstream source files inspected

- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/runtime/routes.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/runtime/magic_code_auth.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/auth/oauth.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/session.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/store.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/model/app_user.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/model/app_user_magic_code.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/model/app_user_refresh_token.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/model/app_user_oauth_link.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/resources/migrations/01_bootstrap.up.sql`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/resources/migrations/05_add_app_admin_tokens.up.sql`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/resources/migrations/10_add_app_oauth_login.up.sql`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/resources/migrations/100_shorten-magic-code-lifetime.up.sql`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/packages/core/src/authAPI.ts`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/packages/core/src/Reactor.js`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/packages/core/src/clientTypes.ts`

## Current Blood delta

`blood-server/protocol.blood` currently has only `Session { id, app_id, inited, queries }`, accepts any non-empty app id, and emits `user:null,"admin?":true`; it has no HTTP auth routes. `blood-server/server.blood` only serves `/health`, `/`, and the WebSocket upgrade at `/runtime/session`, with no header/body routing or auth token extraction. The first implementation milestone is therefore an auth boundary and repository/API layer before enabling permissioned data operations.

Magic-code slice status (branch `feat/blood-auth-lifecycle`): the admin routes `/admin/magic_code`, `/admin/send_magic_code`, and `/admin/verify_magic_code` exist with app admin-token auth and both `app-id` header and `app_id` query-param sources. `/admin/magic_code` keeps upstream admin parity (`{"code": ...}`, create without delivery). `/admin/send_magic_code` creates the code, renders the default email (upstream default-email-params), delivers it through the injectable `MagicCodeMail` service (production default `MagicCodeMail.Spool`: real local file-sink delivery into `BLOOD_MAGIC_MAIL_DIR` or `$TMPDIR/instant-magic-mail-outbox`), and returns the upstream runtime send shape `{"sent":true}` instead of upstream admin `{:code code}` so the plaintext code never leaves the server over HTTP. Codes are stored only as upstream-compatible SHA-256 hashes, `consume_magic_code` is delete-on-attempt with expiry checked after deletion, and no log, error path, or HTTP response carries a code or recipient. Not implemented (and blocked): per-`(app-id,email)` send/verify throttling (needs the #24 rate-limit integration, `1a93fcb4`), the runtime auth routes, guests via `sign_in_guest`, and OAuth.

Dashboard auth/session slice (branch `feat/blood-dash-auth-session`, 2027-01-01): the four dashboard session routes exist with instant-user (console) identity, mirroring `instant/dash/routes.clj`. `POST /dash/auth/send_magic_code` coerces the email in the upstream `email/coerce` order (trim → ASCII lowercase → shape check), find-or-creates an `instant_users` row, hashes a six-digit code with the same `hash_magic_code` SHA-256 used for app magic codes, delivers through the injectable `MagicCodeMail` service with the dashboard sender identity (`Instant <verify@dash-pm.instantdb.com>`, upstream dashboard copy, 10-minute expiry phrasing), and returns `{"sent":true}` carrying no code or recipient. `POST /dash/auth/verify_magic_code` consumes one-time delete-before-verdict (SQL-side interval expiry) and returns the upstream dash shape `{"token": <uuid>, "user": {"id","email","created_at"}}` with `created_at` in the `YYYY-MM-DD"T"HH24:MI:SS"Z"` UTC form; wrong code → 400 `record-not-found` `Record not found: instant-user-magic-code`, expired → 400 `record-expired`. `GET /dash/me` returns `{"user": {...}}` and `GET /dash` returns `{apps, orgs, profile, invites, user, superuser, sunset}`: apps are the user's personal apps plus org apps through `org_members` (`{id,title,created_at}`), orgs carry the membership `role`, and `profile` is `null`, `invites` empty, `superuser` false, `sunset` static (`{"stage":"none","app-creation-allowed":true,...}`) with no `instant_config_app_id`. Session tokens are rows in the new Blood table `instant_user_refresh_tokens` (UUID PK used as the plaintext bearer token like upstream, user FK with delete cascade) — deliberately separate from app-scoped refresh tokens; dash codes live in new `instant_user_magic_codes` (hashed `code`, user FK). Bearer parsing mirrors upstream `string/split` quirks: everything after the last case-sensitive `"Bearer "`, trimmed (`"Bearer A Bearer B"` → `"B"`, `"Bearer "` → `""`, lowercase scheme is not a scheme). Errors use the upstream `wrap-errors` envelopes: missing/malformed inputs render `param-missing`/`param-malformed` with `["headers" "authorization"]` / `["body" "email"]` / `["body" "code"]` messages, unknown tokens upgrade `record-not-found` `Record not found: instant-user` to 401 via the `auth?` hint, and method mismatches on dash paths answer the generic `{"message":"not found"}` 404.

Deviations from upstream in the dashboard slice (deliberate, recorded): dash magic codes are hashed at rest (upstream stores them plaintext in `instant_user_magic_codes`); error hints carry only `{"record-type": ...}` while upstream echoes `:in`/`:original-input`/args containing the submitted code and email (redaction requirement); no `trace-id` is emitted; there is no rate limiting (same #24 blocker as runtime auth) and no signup-permission/extra-fields gate (dashboard signup is unconditional find-or-create, matching upstream dash permissions); the dashboard email pins the upstream dashboard default sender with an empty `X-Instant-App-Id` header because dash codes are not app-scoped; responses are narrowed to exactly upstream's dash shapes.
