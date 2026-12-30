# Phase 3: Blood file storage ($files catalog and /storage/* routes)

## Goal

Implement the narrow file-storage milestone for the Blood rewrite so unmodified `@instantdb/core` clients can upload, delete, sign, and download files against Blood's HTTP server, and every Blood database (fresh or migrated by upstream migrations) exposes the upstream `$files` system catalog.

Out of scope: the rules/CEL engine, S3/S3-compatible blob backend, sweeper, streams, and query-time `$files.url` rewriting (see "Known gaps" below).

## System catalog

`storage_schema.blood` installs the upstream `$files` attributes and idents in the system catalog app `a1111111-1111-1111-1111-111111111ca7` using the exact upstream UUIDs:

| attr | UUID | flags |
| --- | --- | --- |
| `$files.id` | `96653230-13ff-ffff-2a34-81ffffffffff` | blob/one, unique, indexed, no checked type, not required |
| `$files.path` | `96653230-13ff-ffff-2a34-f04cffffffff` | blob/one, unique, indexed, checked `string`, required |
| `$files.size` | `96653230-13ff-ffff-2a35-24609fffffff` | blob/one, not unique, indexed, checked `number`, required |
| `$files.content-type` | `96653230-13ff-ffff-2a34-29e5e4ffffff` | blob/one, not unique, indexed, checked `string`, not required |
| `$files.content-disposition` | `96653230-13ff-ffff-2a34-21a24fffffff` | blob/one, not unique, indexed, checked `string`, not required |
| `$files.location-id` | `96653230-13ff-ffff-2a34-b40fffffffff` | blob/one, unique, indexed, checked `string`, required |
| `$files.key-version` | `96653230-13ff-ffff-2a34-aaffffffffff` | blob/one, not unique, NOT indexed, checked `number`, not required |
| `$files.url` | `96653230-13ff-ffff-2a35-48afffffffff` | blob/one, not unique, NOT indexed, checked `string`, not required |

Forward idents use the same suffix with the `96653231-03ff-ffff-` prefix, `etype = '$files'`, `label = <attr label>`, `attr_id = <attr UUID>`, and no reverse idents.

Upstream migrations 70/71 set `is_required = true` for `path`, `size`, and `location-id`; migration 72 later drops the `NOT NULL` column constraint. Blood's bootstrap therefore records `is_required = true` on those three attributes in both fresh DDL inserts and for `$files` catalog rows found on migrated databases, while `attrs.is_required` remains nullable in the DDL.

Bootstrap compatibility:

- Fresh database: DDL includes the `$files` rows plus Blood-owned tables `app_upload_urls` (matching upstream migration 50: `id uuid primary key`, `app_id uuid not null references apps(id) on delete cascade`, `path text not null`, `created_at timestamp not null default now()`, `expired_at timestamp not null default now() + interval '5 minutes'`, plus `app_upload_urls_app_id_idx`) and `blood_file_blobs` (`app_id uuid not null references apps(id) on delete cascade`, `location_id text not null`, `content bytea not null`, `primary key (app_id, location_id)`).
- Migrated database: `app_upload_urls` already exists from migration 50; `blood_file_blobs` and its `CREATE TABLE IF NOT EXISTS` are created idempotently. Missing catalog rows for known auth/`$files` definitions are inserted with `ON CONFLICT DO NOTHING`. Existing rows whose IDs, attrs, flags, or idents conflict with the expected upstream definitions cause refusal; unrelated catalog rows are not modified. Catalog readiness requires the auth and `$files` rows exactly as specified.
- The `$files` attrs are stored in the system catalog app and are loaded into app snapshots by the existing catalog-app query, so app transactions/queries can write and read `$files` triples without query-layer changes.

## Routes

All routes live in `storage_files.blood` and are dispatched from `server.blood` before the WebSocket/404 path. Request bodies are read only after checking `Content-Length`; bodies above `MAX_UPLOAD_BYTES` (16 MiB) are rejected with HTTP 413 and an error JSON body. Missing `Storage` (in-memory server) returns HTTP 503 with a JSON error.

Common request parsing and errors:

- App id comes from the `app-id` header or `app_id` header/query parameter and must be a valid UUID; unknown app is 404 `{"error": {"message": "App not found."}}`-style JSON error (see below). Missing/invalid app id is 400.
- Authentication is `Authorization: Bearer <refresh-token>`, resolved with `auth.resolve_refresh_token` against the app. Missing or invalid token is 401 with JSON `{"error": "Unauthorized"}`-style upstream-compatible error body; a valid token for another app is invalid.
- Permission checks go through a small `StoragePolicy` seam (function taking app id, action `create|delete|view`, user, path). Blood has no rules engine, so the default policy is admin-only for authenticated sessions and denies anonymous requests; this is documented as the current Blood policy and is isolated so a rules engine can replace it later.
- Content type is trimmed, empty/`null`/`undefined` becomes absent, otherwise preserved. Content disposition is preserved when non-blank.
- JSON errors use `{"error": {"message": ...}}` with upstream-style HTTP statuses; success bodies are `{"data": ...}`.

Routes:

1. `PUT /storage/upload`
   - Input: app id, bearer token, `path` header or query `filename` (668 if missing), optional `content-type` / `content-disposition` headers, raw binary body (length from `Content-Length`; missing/invalid length 400/411).
   - Allocates a random UUID entity id and location id, derives object bin as `abs(hash(location-id)) mod 10`, stores the bytes in `blood_file_blobs` under `(app_id, location_id)` (metadata path/mime/disposition is persisted in the `$files` triples), and commits `$files` triples in one transaction: `id = entity uuid`, `path`, `size = body length`, `content-type` when present, `content-disposition` when present, `location-id`, `key-version = 1`. If the path already exists, return a 400 JSON error indicating the path already exists (upstream unique-path behavior). Entity id equals the file id.
   - Response 200: `{"data": {"id": "<entity uuid>", "location-id": "<location uuid>", "size": <bytes>}}`. On metadata failure the response includes the synonymous upload metadata fields needed by the coordinator (`id`/`location-id`/`size` in `data` or error body) and best-effort deletes the stored blob.
   - `GET /storage/<app-id>/<location-id>` (and alias `/storage/files/<app-id>/<location-id>`) serves stored bytes with stored content type/disposition and 404 when missing.

2. `DELETE /storage/files`
   - Input: app id, bearer token, query `filename` (or `path`), or JSON `{path}`. Deletes the `$files` entity for the path (all its triples) immediately and removes the blob row best-effort.
   - Response 200: `{"data": {"id": "<deleted entity uuid>"}}`, or `{"data": {"id": null}}` when no file matched (idempotent).

3. `POST /storage/signed-upload-url`
   - Input: app id, bearer token, JSON body `{app_id, filename}` (or `app-id`/`path` equivalents). Inserts an `app_upload_urls` row with a random UUID and returns `{"data": "<scheme>://<host>/storage/<upload-id>/consume-upload-url"}` where origin is derived from the `Host` header (`http` unless `x-forwarded-proto` says `https`).
   - Permission check uses the `create` action for the filename.

4. `PUT /storage/{upload-id}/consume-upload-url`
   - Input: upload id path segment, app id, bearer token, body bytes plus upload metadata headers/query (same as direct upload).
   - Looks up `app_upload_urls` by id and app id; if absent, expired (`expired_at <= now()`), or already consumed, returns the upstream validation error `{"error": {"message": "The upload URL is expired or invalid."}}` (or `{"error": "The upload URL is expired or invalid."}` matching Blood's error convention; tests assert the message). On success deletes the upload-url row (single-use), then performs the same upload as (1) with default content type `application/octet-stream` when absent.
   - Expired/consumed rows are not reusable.

5. `GET /storage/signed-download-url`
   - Input: app id, bearer token, query `filename` or `path`.
   - Verifies the `$files` entity exists for the path, returns `{"data": "<origin>/storage/<app-id>/<location-id>"}`. Missing file is 404 JSON error.

`$files.url` policy: Blood stores no S3 and has no query-time `$files` transform (query.blood is out of scope), so `url` is not injected into query results by this milestone. Clients that need a URL use the signed-download-url route or construct the blob route from `location-id`. This is a documented gap relative to upstream's query-time presigned URL derivation and `realtime-files.md`'s "url always returned" statement.

## Verifiable test plan

- Catalog bootstrap on a fresh database includes all 15 auth/`$files` attrs with exact UUIDs/flags/requiredness and 16 idents; bootstrap is idempotent on rerun.
- Catalog bootstrap on a migrated (upstream migration) database with existing auth rows inserts missing `$files` rows, refuses conflicting `$files` rows, and leaves `app_upload_urls` intact.
- Unit tests for content-type coercion, UUID/app-id extraction, bin calculation, and path lookup helpers.
- HTTP/PG integration tests: auth failures (missing/invalid/wrong-app token), missing app/path, upload round-trip metadata/content, duplicate path conflict, delete by path and idempotent missing delete, signed-upload-url -> consume once -> expired/invalid error, signed-download-url, blob serving, oversized body rejection, and `$files` triples visible through app queries.
- Unmodified client contract test in `integration/live.mjs` (or focused storage smoke test if in-memory server has no Storage) verifying upload/delete/signed flow shapes.
