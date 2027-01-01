# Blood admin HTTP API and dashboard parity

## Scope and parity target

This spec targets the current `instantdb/instant` server behavior, not only the older fork in this checkout. Blood currently serves `/health`, `/`, and the `/runtime/session` WebSocket; its README explicitly places auth, durable storage, dashboard, permissions, schema migration, indexing, and backups outside the implemented milestone. The first admin milestone should provide a small, compatibility-first surface for the existing dashboard and Admin SDK, then expand toward full route parity.

## Upstream route inventory

### App admin API (`/admin/*`)

All app-admin routes take the app identifier from `app-id` header or `app_id` query parameter and authenticate with `Authorization: Bearer <app-admin-token>`. Platform personal/OAuth tokens may also be accepted where the required scope is present; an app-admin token bypasses platform scopes. The essential payloads and responses are:

| Method/path | Request | Response / behavior |
|---|---|---|
| `POST /admin/query` | `{query: <InstaQL>, ...auth context}`; optional `as-token`, `as-email`, `as-guest` headers | Query result, normally `{data: ...}`; permission context is evaluated server-side. |
| `POST /admin/transact` | `{steps: [...]}` | `{tx-id: <uuid>}` (or transaction result in conflict/error cases). |
| `POST /admin/query_perms_check` | `{query: ...}` | `{check-results, result, rule-wheres}`. |
| `POST /admin/transact_perms_check` | `{steps: [...]}` | Permission-check result. |
| `POST /admin/sse`, `/admin/sse/push`, `/admin/subscribe-query` | Query/subscription body | SSE/subscription stream or push response; preserve streaming and reconnect semantics when implemented. |
| `POST /admin/sign_out` | Auth body/token | `{ok: true}`. |
| `POST /admin/refresh_tokens` | Refresh-token body | Refreshed auth tokens. |
| `POST /admin/magic_code`, `/send_magic_code`, `/verify_magic_code` | User/email/code payloads | Magic-code/auth responses; exact auth fields must be copied from upstream fixtures/client SDK. |
| `POST /admin/sign_in_guest` | Guest auth payload | `{user, refresh_token, ...}`. |
| `GET /admin/users` | app id, optional pagination/filter params | App users collection. `DELETE /admin/users` deletes the selected user. |
| `GET /admin/schema` | app id | `{schema, attrs}` (schema endpoint returns current attribute-derived schema). |
| `GET /admin/soft_deleted_attrs` | app id | `{attrs, grace-period-days}`. |
| `POST /admin/storage/signed-upload-url` | Storage path/content metadata | Signed upload URL. |
| `GET /admin/storage/signed-download-url` | Storage path query params | Signed download URL. |
| `PUT /admin/storage/upload` | Raw upload body and storage headers | Upload result. |
| `GET /admin/storage/files` | app id/path/pagination | File records. `DELETE /admin/storage/files` deletes one; `POST /admin/storage/files/delete` accepts `{filenames: [...]}` and returns `{data: ...}`. |
| `GET /admin/rooms/presence` | `room-type`, `room-id` | `{sessions: ...}`. |

Admin SDK compatibility requires JSON object/array coercion, UUID handling, raw upload bodies, streaming responses, rate limits, and stable envelope names. Do not expose an app token in a browser-rendered page.

### Dashboard API (`/dash/*`)

The upstream Clojure routes below are JSON APIs consumed by the Next dashboard. The `/dash` route is not itself a server-rendered HTML implementation in the server: the frontend page is rendered by `client/www/pages/dash/index.tsx`; the server returns JSON.

**Dashboard/session and app list/overview**

- `GET /dash`: authenticated user aggregate: `{apps, orgs, profile, invites, user, superuser, sunset}` (and `instant_config_app_id` for superusers). This is the app-list/home data source.
- `GET /dash/me`: `{user}`.
- `POST /dash/profiles`: `{meta: ...}` -> `{profile}`.
- `POST /dash/apps`: `{id, title, admin_token, org_id?, schema?, rules?: {code: ...}}` -> `{app}`. Schema is planned/applied during creation; rule code is validated.
- `GET /dash/apps/:app_id`: `{app}` (overview/configuration record).
- `GET /dash/apps/:app_id/stats`: overview statistics.
- `POST /dash/apps/:app_id/rename`: rename payload; `POST .../status` changes status; `DELETE /dash/apps/:app_id` marks deletion; `POST .../clear` clears app data.
- `POST /dash/apps/:app_id/tokens`: `{admin-token: <uuid>}` regenerates the app admin token.

Blood status (slice D1, `feat/blood-dash-auth-session`, 2027-01-01): `POST /dash/auth/send_magic_code`, `POST /dash/auth/verify_magic_code`, `GET /dash/me`, and `GET /dash` are implemented in `blood-server/auth.blood` + `blood-server/server.blood` with instant-user session tokens stored in Blood's `instant_user_refresh_tokens` / `instant_user_magic_codes` (shapes and recorded deviations in `specs/auth.md`). All other `/dash/*` routes remain unimplemented.

**Schema and rules**

- `POST /dash/apps/:app_id/schema/push/plan`: `{schema, check_types?, supports_background_updates?}` -> schema plan.
- `POST /dash/apps/:app_id/schema/push/apply`: same body -> merged plan/apply result.
- `POST /dash/apps/:app_id/schema/steps/apply`: `{steps: [...]}` -> apply result (including deletes).
- `GET /dash/apps/:app_id/schema/pull`: `{schema, attrs, app-title}`.
- `GET /dash/apps/:app_id/perms/pull`: `{perms: <rule code>}`.
- `POST /dash/apps/:app_id/rules`: `{code: <rules object>}` -> `{rules}`; invalid CEL/rules return validation details.
- `GET /dash/apps/:app_id/rule-versions`: rule history.
- `GET /dash/apps/:app_id/soft_deleted_attrs`: `{attrs, grace-period-days}`.

**Data explorer**

The dashboard's Explorer uses the app admin token and the same `/admin/query`, `/admin/transact`, `/admin/schema`, and user/storage endpoints. It is not a separate server route. Blood should support the exact InstaQL and transaction envelopes already used by the runtime, with app isolation checked on every request.

**Backups and restore**

- `GET /dash/apps/:app_id/backups`: `{backups: [{id, isn, backup_at, files_size, db_size, uncompressed_size, description, expires_at}]}`.
- `POST /dash/apps/:app_id/backups`: optional `{description}` -> `{job}`; this queues an on-demand backup and is rate-limited per app and client IP.
- `GET /dash/apps/:app_id/backup-jobs`: `{jobs: [...]}`; `GET .../backup-jobs/:job_id`: `{job}`; `DELETE .../backup-jobs/:job_id`: `{id}`.
- `DELETE /dash/apps/:app_id/backups/:backup_id`: admin-only soft deletion; expired backups must be rejected.
- `GET /dash/apps/:app_id/backups/:backup_id/files`: `{files: [{name, size}]}`, with `config.json` first.
- `GET .../backups/:backup_id/file-url?name=...`: `{url}` signed for one hour.
- `GET .../backups/:backup_id/storage-files`: newline-delimited JSON `{locationId, path, url}` rows followed by `{done: true}`; response content type is `application/x-ndjson`, no-cache, and must stream rather than buffer.
- Internal restore UI routes also exist: `POST /dash/restores/zip`, `GET /dash/restore-jobs`, `GET /dash/restore-jobs/:id`, `DELETE /dash/restore-jobs/:id`. App-level restore needs a Blood design once durable snapshots exist; do not claim restore support from an in-memory process.

Other dashboard route groups (auth, CLI login, storage, invites, OAuth, webhooks, orgs, billing) are in the upstream inventory, but are not required for the initial schema/data/backups parity gate. The complete route list is preserved in the inspected `dash/routes.clj` route block.

## Authentication, rendering, CORS, and errors

- Dashboard JSON calls use `Authorization: Bearer <dashboard refresh/personal/OAuth token>` and are checked as a user plus app/org role (`collaborator`, `admin`, `owner`); app-admin/ref tokens are accepted for app-scoped calls where upstream permits them. CLI login is a short-lived two-step ticket: `POST /dash/cli/auth/register` returns `{secret, ticket}`, browser `.../claim` or `.../void` consumes the ticket, and CLI `.../check` consumes the secret and returns `{token, email}`. Treat this token as a dashboard refresh token, not an app admin token.
- App/Admin SDK calls use `Authorization: Bearer <app-admin-token>`; platform tokens require scopes. `app-id` may be in the header or query; never trust it without matching the bearer credential. `as-token`, `as-email`, and `as-guest` are explicit query-permission test contexts and must be restricted to the same authenticated app/platform rules.
- Next `client/www/pages/dash/*` pages are server/client-rendered frontend routes. Blood only needs JSON and streaming API routes unless it is intentionally replacing the Next frontend; a minimal `GET /dash` can return JSON as upstream does.
- Upstream wraps JSON responses globally and allows CORS for API routes (`GET`, `PUT`, `POST`, `DELETE`). Preflight is cached with `Vary: origin, Access-Control-Request-Headers` and an `Access-Control-Max-Age` flag. OAuth start/grant are explicitly not CORS-enabled; OAuth claim allows only the configured dashboard origin. Blood should default to an explicit configured allowlist, never `*` with credentials, and answer `OPTIONS` consistently.
- Error JSON is `{type, message, hint?, trace-id?}`. Auth failures are HTTP 401; ordinary validation/not-found/permission failures are generally HTTP 400; timeout and rate limit are HTTP 429; unexpected failures are HTTP 500. Preserve `hint.errors` for schema/rule validation and `hint.retry-at`/retry information for backup throttling.

## Blood dependencies and interfaces

1. **Auth milestone (prerequisite):** durable users, refresh/personal/CLI tokens, app admin tokens, role/scope checks, Bearer parsing, and error mapping. Until then, an explicit development-only static token may be used, but it must not be presented as parity.
2. **Storage milestone (prerequisite for production API):** Postgres-backed attrs/triples/users/rules and transactions; app isolation; migrations/indexes; object storage or filesystem abstraction for signed files; background job persistence. Backups and restore require durable snapshots, job state, checksums, expiry, and streaming downloads. The current in-memory `Store` cannot provide these guarantees across restart or multiple processes.
3. **Blood `http` APIs needed:** request parsing (including JSON and raw PUT bodies), response headers/status, CORS/preflight, chunked/streaming or NDJSON bodies, URL/query/path routing, and WebSocket coexistence. Current `server.blood` manually parses requests and queues strings; add a small router/request/response layer rather than duplicating parsing in every handler.
4. **Blood `pg` APIs needed:** pooled connections, parameterized queries, transactions, migrations, UUID/timestamp/JSON decoding, and a way to stream large result sets. `package.blood` already declares `pg`, but the current server does not use it.
5. **Templates/frontend APIs:** no Blood template dependency is currently declared. Prefer keeping the existing Next dashboard and implement JSON APIs; if standalone dashboard parity is required, add a Blood template/rendering facility or serve static assets, with CSRF-safe cookie/session handling. Do not build HTML by concatenating unescaped data.

## Edge cases and invariants

- Reject malformed/missing UUIDs, blank titles/paths, invalid JSON, missing required body keys, wrong content types, and unknown app IDs with upstream-compatible error envelopes.
- Enforce app-id/token matching before touching data; prevent a header app id from shadowing a body/path app id; never let `as-*` headers bypass authorization.
- Enforce role distinctions: collaborator can read/write only routes upstream allows; backup deletion and token regeneration are admin-level; personal-app deletion is owner-only.
- Return a deterministic empty list for no backups/jobs/files; distinguish missing, expired, soft-deleted, and in-progress records. Put `config.json` first and terminate storage-files streams with `{done:true}` only after complete production.
- Bound request body, query/transaction size, concurrent backup jobs, and stream buffering. Return 429 with retry metadata on rate limits; do not hold entire backup files or NDJSON in memory.
- Preserve CORS/security headers, avoid leaking admin tokens, and include a trace id for diagnosable server errors.

## Test and comparison plan

1. Build a route contract table from the upstream handlers and run the same request corpus against upstream Instant and Blood: status, headers, JSON shape, UUID/timestamp normalization, error `{type,message,hint}`, CORS/preflight, and streaming termination.
2. Auth matrix: no token, malformed Bearer, wrong app token, valid app token, valid personal/OAuth token with and without scopes, CLI register/claim/check/void, collaborator/admin/owner, and cross-app attempts.
3. Functional fixtures: create/list/get app; schema pull/plan/apply/steps; rules pull/push including invalid rules; Admin query/transact and permission contexts; data explorer read/write; upload/delete/signed URLs; backup creation/poll/cancel/list/delete, expired backup, file listing/URL, NDJSON storage-files, and restore job lifecycle.
4. Compatibility tests should use the existing dashboard/client fetch helpers and `@instantdb/admin` rather than only handcrafted requests. Add golden response fixtures only for stable fields; ignore generated ids/timestamps.
5. Fault tests: Postgres rollback/reconnect, object-store 404, duplicate/invalid schema, oversized body, rate-limit retry, disconnect during NDJSON, concurrent writes, and restart during a backup job. Verify no partial restore is advertised as successful.
6. Sustained-load memory test: run a single Blood process and a multi-client workload (queries, transactions, dashboard polling, backup metadata and streamed files) for at least 30–60 minutes; record RSS/heap/open FDs at baseline, peak, after GC/idle, and after repeated job cancellation. Repeat with the existing `scripts/run.sh` allocator settings and without them. Fail the milestone on monotonic RSS growth, unreaped connections, unbounded body/stream buffering, or leaked job state; compare the same workload's latency and memory profile with upstream.

## Upstream source files inspected

- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/admin/routes.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/dash/routes.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/core.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/util/http.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/util/exception.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/model/app_admin_token.clj`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/www/pages/dash/index.tsx`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/www/components/dash/Backups.tsx`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/www/components/dash/Perms.tsx`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/server.blood`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/README.md`
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/package.blood`
