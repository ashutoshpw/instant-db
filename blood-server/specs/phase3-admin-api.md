# Phase 3 — app admin HTTP API

Implement the upstream-compatible app-admin HTTP surface used by the dashboard and `@instantdb/admin` for app-scoped data access and permission debugging.

## Plan

1. `storage_schema.blood`: bootstrap `app_admin_tokens(token uuid PRIMARY KEY, app_id uuid NOT NULL UNIQUE, created_at TIMESTAMP NOT NULL DEFAULT NOW(), FK fk_app_id -> apps(id) ON DELETE CASCADE)`, tolerant of databases already migrated by upstream.
2. `auth.blood`: verify admin tokens by `(token, app_id)` lookup; invalid/missing returns the exact upstream error message. Resolve `as-token`/`as-email`/`as-guest` impersonation contexts and reject admin impersonation on perm-check routes (`Cannot test perms as admin`).
3. New focused `admin.blood` module implementing:
   - `POST /admin/query`: evaluate InstaQL, return upstream object tree as plain JSON 200.
   - `POST /admin/transact`: apply tx steps, commit, return `{"tx-id": N}`.
   - `POST /admin/query_perms_check`: return `{"check-results", "result", "rule-wheres"}`.
   - `POST /admin/transact_perms_check`: return `{"tx-id", "all-checks-ok?", "committed?", "check-results"}` with reduced `program` tuples.
   - `GET /admin/schema`: return `{"schema": {"refs": {...}, "blobs": {...}}}` excluding non-`$users` system attrs.
4. `server.blood`: parse method/path/headers/query/body JSON (wait for Content-Length), dispatch `/admin/*` to `admin.blood`, emit JSON responses with proper status/content-type.
5. Focused `admin_tests.blood`: auth failures (missing/invalid/wrong app), route success/errors, schema, query/transact, perms checks, impersonation.
6. Update README/PROGRESS; run targeted tests then full isolated gate (`BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18`, `instant_blood_admin_test`/`instant_blood_admin_mig_test`, port 8894).

## Acceptance criteria

- Requests authenticate via `app-id` header or `app_id` query param plus `Authorization: Bearer <token>` against `app_admin_tokens`; failures return HTTP 400 `{"type":"record-not-found","message":"This admin token may be expired or invalid. Or you may have provided an incorrect app ID.", ...}`.
- Responses are plain JSON (no `{data}` wrapper) compatible with `@instantdb/admin`: query object tree, `tx-id`, perm-check shapes, schema shape.
- `as-token`/`as-email`/`as-guest` contexts resolve per upstream; perm-check routes reject admin impersonation.
- Tests pass under `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18`.

## Known gaps (follow-up streams)

- Permission checks are default-allow: the CEL rule engine is a separate
  phase 3 stream, so `rule-wheres` is always empty and `check-results`
  never deny until it lands.
- Rule-override, `ip-override`, `origin-override`, `dangerously-commit-tx`
  and the inference/`throw-on-missing-attrs?` options are accepted but
  ignored, matching the reduced perm-check shapes above.
- Admin token verification and impersonation resolution
  (`as-token`/`as-email`/`as-guest`) live in `admin.blood`, not
  `auth.blood` as the plan sketch above suggests; `auth.blood` keeps
  refresh-token resolution only.
- The admin Bearer token is required whenever an `as-email` header is
  present, even combined with `as-token`/`as-guest`; only token-less
  `as-token`/`as-guest` impersonation (without `as-email`) skips it.
- `perms-transact` dry-runs against an in-memory app when the app is
  missing, so it never commits anything.
