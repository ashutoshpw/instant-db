# Blood server parity and test inventory

Readable snapshot of what is done on `origin/main`, what is only in an open PR or
pushed branch, and what is still missing, mapped to the seven original milestones
in `PROGRESS.md`. Companion to the coordination tables and gap matrix in
`PROGRESS.md`.

- Baseline: `origin/main` at `788e7963` ("Merge PR #5: Blood refresh-token auth
  on init").
- Toolchain: Blood pinned `0.0.26` (do not change `BLOOD_VERSION`).
- Status legend:
  - **main** — merged into `origin/main` and exercised by the current gate.
  - **open PR** — pushed branch with an open PR against `main`; not merged.
  - **branch, no PR** — pushed branch without a PR (CEL permissions), or a
    local-only branch (scaling spec). Never treat as available.
  - **spec only** — design text exists, no implementation or tests.
  - **missing** — no code, spec, or branch.

## Branch and PR map (verified 2027-01-01)

Merged PRs on `main` (all Phase 1/2):

| PR | Branch | Merge SHA | Content |
|---|---|---|---|
| #1 | `cursor/blood-core-server-7908` | `e510b3e0` | Initial Blood core server rewrite |
| #2 | `feat/blood-server-rewrite` | `57a490e4` | M1 durable Postgres storage, backups, restore, clone, memory harness |
| #3 | `feat/blood-query-options` | `fa6b88f4` | InstaQL query options and `last` fix |
| #4 | `feat/blood-rooms-presence` | `f6cf2374` | Ephemeral rooms, presence, broadcasts |
| #5 | `feat/blood-auth-refresh-init` | `788e7963` | Refresh-token auth on WebSocket `init` |
| #6 | `feat/blood-tx-modes` | `85af2ec2` | Transaction create/update mode validation |
| #7 | `docs/blood-lookup-ref-tx-queue` | `c3d6bbdf` | Docs: queue lookup-ref fix |
| #8 | `feat/blood-lookup-ref-tx` | `2fa81c23` | Lookup refs in transaction values/creates |
| #9 | `feat/blood-deep-merge` | `a9f0299f` | Recursive `deep-merge-triple` |
| #10 | `feat/blood-query-cursors` | `346125c6` | InstaQL cursor pagination |

Open PRs (not merged; base `origin/main` `788e7963`):

| PR | Branch | Head SHA | Scope | Spec |
|---|---|---|---|---|
| #11 | `docs/blood-phase3-progress` | `be95b280` | Docs only: merged-PR ledger, milestone checkoffs | — |
| #12 | `feat/blood-server-rewrite` | `7f90f41e` | InstaQL `aggregate: "count"`, admin-only | `specs/phase3-aggregates-count.md` |
| #13 | `feat/blood-admin-api` | `938320c2` | `/admin/*` app admin HTTP API, `app_admin_tokens` | `specs/phase3-admin-api.md` |
| #14 | `feat/blood-file-storage` | `0a92ce05` | `$files` catalog, `/storage/*` routes, Postgres blob store | `specs/phase3-file-storage.md` |
| #15 | `feat/blood-sync-tables` | `c7f57285` | Sync tables protocol, admin sessions via `__admin-token` | `specs/phase3-sync-tables.md` |
| #16 | `feat/blood-tls` | `7eebfa1b` | TLS listener on `SSL_PORT`, `integration/tls.mjs` | `specs/phase3-tls.md` |
| #17 | `docs/blood-load-evidence` | `e65451a2` | Docs only: independent sustained-load evidence | `LOAD_EVIDENCE.md` |

Branches not represented by a PR:

| Branch | Head SHA | State |
|---|---|---|
| `feat/blood-cel-permissions` | `4d8879d4` | Pushed, no PR. Tasks A–G plus local merges of #13 and #14. Queued on #13/#14 merging; must not be counted as merged or open-PR. Spec `specs/phase3-cel-permissions.md`. |
| `feat/blood-scaling` | `d37a2d85` | Local only, stacked on `feat/blood-tls` (`7eebfa1b`), unpushed. Adds only `specs/phase3-scaling.md` (slice 1 spec, slice 2 spec'd only). No code or tests. |
| `feat/blood-auth-parity`, `feat/blood-rate-limit`, `feat/blood-query-parity`, `feat/blood-streams`, `feat/blood-aggregates-count`, `docs/blood-pr-review` | `788e7963` | Local only, empty at `main` (no commits, not on origin). Planned work only. |

`docs/blood-load-evidence` and `docs/blood-phase3-progress` are docs-only; neither
changes server behavior or tests.

## Milestone parity

### M1 — Durable Postgres storage, backups, restore (spec `specs/storage.md`)

**main (complete for the milestone as scoped):**
- Postgres runtime storage with one SQL transaction per committed snapshot
  (`storage.blood`, `storage_tx.blood`), explicit `INSTANT_BLOOD_DB_URL`,
  `INSTANT_BLOOD_IN_MEMORY=1` opt-out (`server.blood`).
- Idempotent compatibility bootstrap (`storage_schema.blood` `BOOTSTRAP_SQL` :32,
  `bootstrap` :447) covering apps, attrs, idents, triples, backups/jobs/restore
  jobs and the shared system catalog; refuses incompatible schemas and legacy
  `blood_app_*` auth relations (:214, :224, :229, :258).
- Streaming backup export and `app_backups` / `app_backup_jobs` CRUD
  (`backup.blood`), restore engine with validation, atomic rollback, upload staging
  and `app_restore_jobs` (`restore.blood`).
- Local read-only clone interface (`clone.blood`: `create_read_clone` :13,
  `open_read_pool` :20, `delete_clone` :32); RDS orchestration explicitly deferred
  (:6-8).
- Gate: `scripts/test.sh` replays all 124 upstream migrations on the migration DB
  and runs `migrations_compat_tests.blood`, backup/restore/clone tests, live and
  restart integration.

**missing / deferred (documented, not parity):**
- Full upstream migration chain (bootstrap is an idempotent compatibility bootstrap
  only).
- WAL/logical replication, production triggers, object-store backup workers.
- RDS clone orchestration.
- Restoring the legacy non-UUID `server/resources/sample_triples/zeneca.json`
  directly.
- No live upstream (Clojure/Aurora) vs Blood differential harness exists in this
  environment; differential evidence is the zeneca fixture round trip and upstream
  source/DDL behavior reference.

**Suggested next slice:** none required to close M1 as scoped; ops work (WAL,
backup workers) belongs with M7 hardening.

### M2 — InstaQL and transactions (specs `specs/instaql-tx.md`, `phase2-*.md`, `transaction-modes.md`, `lookup-ref-tx.md`, `deep-merge.md`)

**main:**
- InstaQL: namespaces, nested links, `where` (`$in`/`in`, `$not`/`$ne`, `$isNull`,
  comparisons, `$like`/`$ilike`, `and`/`or`), `order`, `limit`/`first`/`last`,
  `offset`, `fields`, `pageInfo` (PR #3).
- Cursor pagination `before`/`after`/`afterInclusive`/`beforeInclusive` with
  cursor-aware `pageInfo` (PR #10; `query.blood` `parse_cursor` :125,
  `has_cursor_option` :271, `slice_page` :614, `cursor_compare` :632). Cursors are
  only valid with server-created ordering or the id-attribute branch (3-tuple
  cursors rejected for `serverCreatedAt` ordering); top-level only (`:250`).
- Transactions: add/retract triples, delete-entity, delete-attr (requires attr id
  `:362`/`:364`), create/update/upsert mode validation (PR #6;
  `transact.blood` `parse_step_mode` :41, `validate_tx_modes` :267-315), lookup refs
  (PR #8), recursive deep merge (PR #9).

**open PR #12 (`feat/blood-server-rewrite` `7f90f41e`):**
- InstaQL `aggregate: "count"` only, string `"count"`, admin queries only; rejects
  aggregates combined with child queries; returns `aggregate: {"<root>": {"count": N}}`
  alongside `datalog-result` and no page info; honors `where` and pagination bounds.
- Gaps: no aggregates other than `count`, no child-query aggregates, no non-admin
  aggregates (all per upstream contract; count is the only documented aggregate).

**missing:**
- Cascade `on-delete` enforcement. Schema rows carry `on_delete` (e.g.
  `storage_schema.blood` :103/:188, :274-275) but `model.blood:420` `delete_entity`
  removes only outbound triples and inbound ref-string refs.
- Schema migrations (attr add/update/delete through protocol) and background
  indexing jobs.
- Other upstream InstaQL features not listed above (e.g. no dedicated work for
  preload/`$$ruleParams` on main; `$$ruleParams` only in CEL branch).

**Suggested next slices:** (1) cascade `on-delete` semantics with tests against the
migrated schema; (2) schema change ops + validation; (3) indexing job pipeline.
Local branch `feat/blood-query-parity` is empty.

### M3 — Auth (spec `specs/auth.md`, `phase2-auth-refresh-init.md`)

**main:**
- Refresh-token lookup on `init` (PR #5): lowercase hex SHA-256 hash
  (`auth.blood` `hash_token` :19), `create_app_user` :96,
  `create_refresh_token` :136, `resolve_refresh_token` :166; app-scoped
  `$users`/`$userRefreshTokens` system-catalog triples; `is_guest` derived from
  user type (`auth.blood:204`).
- `init-ok.auth` payload with user and `admin?: false`; invalid supplied token
  fails `init` with `invalid refresh token`.
- `admin` is hardcoded false on main (`protocol.blood:33`, `:302`, `:316`); no
  admin token verification on main.

**open PRs:**
- PR #13 (`938320c2`): admin Bearer-token verification against `app_admin_tokens`
  in `admin.blood` (HTTP admin routes only).
- PR #15 (`c7f57285`): `app_admin_tokens` bootstrap (upstream migration 05 shape)
  and admin sessions via `__admin-token` on `init` (Task A.5); invalid token gives
  upstream message "This admin token may be expired or invalid...".

**missing:**
- Magic codes, signup, guest creation, OAuth providers/links/redirects, token
  revocation/token-management APIs.
- Email/OAuth provider clients.
- Admin token verification in `auth.blood` itself (PR #13 puts it in `admin.blood`).

**Suggested next slice:** auth parity slice on local `feat/blood-auth-parity`
(magic codes + guests + signup first, OAuth later), reusing system-catalog triples
and the `AuthContext` contract in `PROGRESS.md`.

### M4 — CEL permission rules (spec `specs/permissions.md`, `specs/phase3-cel-permissions.md`)

**main:** nothing beyond the session `AuthContext` placeholder (`Session.user`,
`Session.admin`); queries/writes are unconditionally allowed.

**open PR #13 baseline:** admin perm-check routes exist but are default-allow
(hardcoded `["view", <etype>, true]` stubs; `rule-wheres` always empty).

**branch, no PR (`feat/blood-cel-permissions` `4d8879d4`, queued on #13/#14):**
- Tasks A–G: rules storage in upstream `rules` shape (table created in fresh
  bootstrap, matching migrations 04+102), admin `GET/POST /admin/rules`, CEL
  lexer/parser/evaluator (`cel.blood`), fallback resolution chain + binds + put
  validation (`rules.blood`), WebSocket query view filtering + field programs +
  `$$ruleParams`, WebSocket transaction create/update/delete/link/unlink checks
  pre-commit, `$files` storage policy seam, real perm-check results with
  `rules-override`.
- Known gaps from the spec: no CEL `ref(...)`, no `rateLimit`/`$rateLimits`, no
  `matches`, no `string()`/`bytes()` conversions, no rule-wheres SQL pushdown
  (evaluates per returned entity; pagination caveat), no `rule_versions` history
  table, no `/dash/*` rules surface, no tx `:rule-params`; rules stored through the
  admin endpoint are stored as sent; no-program ⇒ allow except system etype
  fallbacks (`$files` deny by default, including apps with no rules).

**missing:** merged CEL implementation; dashboard rules UI; ref traversal and rate
limits.

**Suggested next slice:** merge #13 and #14, rebase CEL branch onto `main`, open
its PR, run full gate (including `integration/restart.mjs` changes), then follow
ups with `ref(...)` / rule-wheres pushdown if required. Branch
`feat/blood-rate-limit` is empty.

### M5 — Admin HTTP API and dashboard (spec `specs/admin-api.md`, `specs/phase3-admin-api.md`)

**main:** none. Only `GET /health` (`server.blood:174`) and WebSocket
`/runtime/session` (:186).

**open PR #13 (`938320c2`):**
- `admin.blood` routes: `POST /admin/query`, `POST /admin/transact`,
  `GET/POST /admin/schema`, `POST /admin/query_perms_check`,
  `POST /admin/transact_perms_check` (dispatched from `server.blood` :208-308).
- `app_admin_tokens` bootstrap (`storage_schema.blood`).
- Auth via `app-id` header/query param + `Authorization: Bearer <token>`; error
  shape upstream-compatible. Impersonation via `as-email`/`as-token`/`as-guest`
  (precedence `as-token` > `as-email` > `as-guest`; admin token required whenever
  `as-email` present; perm-check rejects admin impersonation "Cannot test perms as
  admin").
- Known gaps: perm checks default-allow until CEL; `rules-override`,
  `ip-override`, `origin-override`, `dangerously-commit-tx`,
  `inference?`/`throw-on-missing-attrs?` accepted but ignored;
  `checked-data-type` null; lazy guests; perms-transact dry-run uses in-memory app
  when missing; admin token lives in `admin.blood`.

**missing:**
- Dashboard `/dash/*` routes everywhere (PR #13 adds only `/admin/*`; CEL branch
  `admin.blood:1315-1422` uses `GET/POST /admin/rules`).
- Admin backup/restore routes (M1 modules are not surfaced over HTTP).
- Admin API merged to `main`.

**Suggested next slice:** land PR #13, then add `/dash/*` read routes backed by
existing storage/backup modules; keep `/dash` routes separate from `/admin/*`
token auth only if upstream dashboard needs its own auth.

### M6 — File storage, presence, rooms, streams, sync tables (specs `specs/realtime-files.md`, `phase3-file-storage.md`, `phase3-sync-tables.md`)

**main:**
- Ephemeral rooms and presence (PR #4): `rooms.blood` registry, protocol ops
  (`join-room`, `leave-room`, `set-presence`, `refresh-presence`,
  `patch-presence`, `client-broadcast`) and fan-out, disconnect cleanup
  (`protocol.blood`, `server.blood`, `protocol_tests.blood`). In-memory only,
  bounds 4096 rooms / 512 members / 64 rooms per session / 16 KiB payload.

**open PR #14 (`0a92ce05`):**
- `$files` system catalog with exact upstream UUIDs (15 attrs, 16 idents) in
  `storage_schema.blood`; fresh + migrated bootstrap compatibility.
- `storage_files.blood` routes: `PUT /storage/upload`,
  `GET /storage/<app-id>/<location-id>` (alias `/storage/files/...`),
  `DELETE /storage/files`, `POST /storage/signed-upload-url`,
  `PUT /storage/{upload-id}/consume-upload-url`, `GET /storage/signed-download-url`,
  `POST /storage/files` create.
- Blobs in Postgres `blood_file_blobs`, upload URLs in `app_upload_urls`;
  auth via refresh token Bearer; max upload 16 MiB (413); in-memory server returns
  503 `File storage is not enabled.`; default `StoragePolicy` denies anonymous until
  CEL branch switches to `$files` rules.
- Out of scope / gaps: no S3 or object-store backend, no sweeper, no query-time
  `$files.url` injection, no permissions from rules on main (PR #14 policy seam
  only).

**open PR #15 (`c7f57285`):**
- Sync table ops `start-sync`, `remove-sync`, `resync-table` plus pushes
  `sync-load-batch`, `sync-init-finish`, `sync-update-triples`
  (`protocol.blood` :79-85, :820-1128); snapshot whole-table scan, commit-ordered
  diffs, token lifecycle, `sync_tests.blood`.
- Admin-only via `__admin-token` on `init`; non-admin error exact "start-sync is
  currently supported for admins only." (:925).
- Gaps: token-only reattach across fresh connections, durable subscription tokens
  across restarts, permissions-aware sync, `where`/link in sync queries (rejected
  at :844-849), multiple namespaces (exactly one top-level, :834), chunked delta
  for very large tables; numeric triple component `n` is stored `created_at`, not
  tx-id (documented).

**missing:**
- Streams entirely (no code or branch commits; `feat/blood-streams` empty).
- Query-time `$files.url` rewriting.
- File sweeper and S3-compatible `BlobStore`.
- Sync tables / file storage merged to `main`.

**Suggested next slice:** land #14 and #15; then streams (`StreamStore` per
`PROGRESS.md` contract), then `$files.url` presign injection and sweeper.

### M7 — TLS, multi-app isolation, rate limits, multi-core (specs `specs/ops-hardening.md`, `phase3-tls.md`, `phase3-scaling.md`)

**main:**
- Multi-app isolation only via `app-id` on `init` and app-scoped storage queries;
  single-threaded HTTP+WS loop (`server.blood:3`, `http.listen_on` :29).
- `GET /health` only (:174); no `/ready`, no rate limits, no TLS, no multi-core
  workers, no graceful-shutdown hardening beyond disconnect cleanup.

**open PR #16 (`7eebfa1b`):**
- Second TLS listener on `SSL_PORT` (default 8889), enabled iff both
  `INSTANT_BLOOD_TLS_CERT` and `INSTANT_BLOOD_TLS_KEY` are set and readable;
  otherwise plain-only unchanged. Load failure exits 1 with
  `unable to load TLS identity from <path>: <reason>`; second listener line
  `instant-blood listening on 0.0.0.0:$ssl_port (tls)`.
- `pkg/tls` + `pkg/tls.io` (pre-alpha, accepted for this project); `tls_tests.blood`
  3/0; `integration/tls.mjs` wired into `scripts/test.sh`.
- Documented deviations: PEM chain + unencrypted key instead of JKS/password,
  TLS 1.3 only, no client certs, no resumption/0-RTT, no OCSP/CRL, same poller/event
  loop; no `/ready` or rate limits.

**branch, spec only (`feat/blood-scaling` `d37a2d85`, stacked on TLS, unpushed):**
- Slice 1 (spec only): cross-process live-query refresh over Postgres
  `LISTEN`/`NOTIFY`; env `INSTANT_BLOOD_PG_NOTIFY_CHANNEL` (unset/empty = disabled,
  single-node byte-identical) and `INSTANT_BLOOD_PROCESS_ID` (random 16-byte hex
  default); JSON envelope
  `{"v":1,"kind":"refresh","app_id":"<uuid>","origin":"<pid>"}` ≤ 8000 bytes;
  requirements R1–R11 (non-blocking NOTIFY on dedicated connection, origin
  self-echo suppression, reload app + replay `refresh-ok` per session, app
  isolation, identifiers only in payload, per-tick listener drain with backoff,
  malformed payloads ignored, in-memory + channel fails startup exit 1, invalid
  channel name fails startup). Planned `scaling.blood`, `scaling_tests.blood`,
  and `integration/scaling.mjs` (slice 2). Slice 2 cross-process rooms/presence
  spec'd only.
- No code, no tests.

**missing:**
- Rate limits (`feat/blood-rate-limit` empty local branch).
- Multi-core workers/bounded worker queues; server remains single-threaded.
- `/ready` readiness endpoint, graceful-shutdown hardening, TLS merged to main.
- Cross-process refresh implementation (scaling slice 1) and cross-process
  rooms/presence (slice 2), clustering.
- Ops-hardening items in `specs/ops-hardening.md` beyond TLS.

**Suggested next slice:** land TLS (#16); rebase `feat/blood-scaling` onto it, push
and implement slice 1 (`scaling.blood` pure encode/parse guards + Postgres NOTIFY
test), then rate limits and `/ready`.

## Test inventory

Unit tests are `*_tests.blood` files run by `blood test`; `@tag("postgres")` tests
need a live Postgres. Counts are `tests` / `postgres-tagged`.

### On `origin/main` (`788e7963`)

| File | Tests / pg |
|---|---|
| `model_tests.blood` | 10 / 0 |
| `query_tests.blood` | 25 / 0 |
| `transact_tests.blood` | 27 / 0 |
| `auth_tests.blood` | 5 / 3 |
| `backup_jobs_tests.blood` | 6 / 6 |
| `backup_tests.blood` | 3 / 1 |
| `clone_tests.blood` | 1 / 1 |
| `migrations_compat_tests.blood` | 2 / 2 |
| `protocol_tests.blood` | 16 / 4 |
| `restore_tests.blood` | 11 / 7 |
| `server_storage_tests.blood` | 4 / 3 |
| `storage_tx_tests.blood` | 6 / 6 |
| **Total** | **116 / 33** |

### Added or changed by open PRs and branches (each relative to `main`; not merged)

| Ref | Tests added/changed | Notes |
|---|---|---|
| PR #12 `feat/blood-server-rewrite` | `query_tests` 27/0 (+2), `protocol_tests` 17/4 (+1) | total 119 |
| PR #13 `feat/blood-admin-api` | `admin_tests.blood` 6 / 5 | total 122 |
| PR #14 `feat/blood-file-storage` | `storage_files_tests.blood` 4 / 4 | total 120; `server_storage_tests`/`storage_tx_tests` touched for catalog refusals |
| PR #15 `feat/blood-sync-tables` | `sync_tests.blood` 4 / 4 | total 120; `protocol_tests` reshaped, same count 16/4 |
| PR #16 `feat/blood-tls` | `tls_tests.blood` 3 / 0 | total 119; `integration/tls.mjs` added to `scripts/test.sh` |
| `feat/blood-cel-permissions` (no PR) | `admin_tests` 6/5, `cel_perms_check_tests` 6/6, `cel_query_tests` 1/1, `cel_tests` 2/2, `cel_tx_tests` 1/1, `rules_tests` 3/3, `storage_files_tests` 4/4 | total 139; includes merged #13/#14 files |
| `feat/blood-scaling` | none | spec only (`scaling_tests.blood` planned) |

### Integration and load harnesses

- `scripts/test.sh` gate on `main`: fresh migration DB replay of all
  `server/resources/migrations/*.up.sql` (sort -V), `blood test`, release build
  (`BLOOD_CC=clang-18`), in-memory server (`INSTANT_BLOOD_IN_MEMORY=1`) on
  `INSTANT_BLOOD_PORT` (default 8899), `integration/live.mjs`, then
  `integration/restart.mjs` (Postgres-backed).
- `integration/live.mjs` (515 lines): unmodified `@instantdb/core@1.0.67` with
  `fake-indexeddb`/window shims; connect, write, query, live update, offset
  pagination, cursor pagination (`pageInfo.startCursor`/`endCursor`, forward and
  backward, inclusive flags), lookups, deep merge.
- `integration/restart.mjs` (306 lines): Postgres persistence across server
  restart.
- `integration/memory.mjs` (376 lines): Postgres sustained-load harness, env
  `INSTANT_BLOOD_MEMORY_WARMUP` (8), `ROUNDS` (32), `GOALS` (12), report
  `memory-report.json`; fails on growth/slope > 160 KB/round or leaked Postgres
  connections; `NO_PRELOAD=1` opt-out; **not run by `scripts/test.sh`**.
- `integration/tls.mjs` (192 lines): only on PR #16 branch, wired into that
  branch's `scripts/test.sh`.
- No upstream Clojure/Aurora differential harness; no integration coverage for
  streams, multi-core/workers, rate limits, sync tables, file storage, or scaling
  on `main`.

### Memory/load evidence and gaps

- `README.md` records in-memory RSS 2.3 MB start → 4.0 MB after 400 inserts + 800
  updates of 50 live entities with 1 subscriber (flat after), and Postgres harness
  (8 warmup + 32 measured rounds, 12 goals/round, `BLOOD_RT_NOCACHE=1` with
  mimalloc preload as in `scripts/run.sh`) at 3.4 MB RSS/HWM, 0.0 KB/round slope,
  max 1 Postgres connection.
- Open PR #17 (`docs/blood-load-evidence`, `e65451a2`) adds `LOAD_EVIDENCE.md`:
  independent run from `main` `788e7963`, Blood `0.0.26` (`#9278c48e`), release
  binary via `scripts/test.sh`, Postgres mode, `BLOOD_RT_NOCACHE=1`, libmimalloc
  absent so preload skipped; 8 warmup + 48 measured rounds, 672 updates; gate
  116/116 tests, `memory.mjs` exit 0: RSS 3748 → 3920 KB (slope 3.28 KB/round), HWM
  3920 KB, pg connections max 1. Difference from README baseline (~0.4 MB) is
  build/host, not growth.
- Gaps: no sustained-load evidence on multi-core/workers, TLS, clustering, file
  storage, sync tables, CEL evaluation overhead, or scaling/NOTIFY; evidence is
  single-threaded only; no long-duration soak or multi-app isolation load test.

## Suggested next slices (summary)

1. Land open PRs #11 (docs), #12 (aggregate count), #13 (admin API), #14 (file
   storage), #15 (sync tables), #16 (TLS), #17 (load evidence) as their reviews
   clear.
2. Rebase `feat/blood-cel-permissions` onto `main` after #13/#14 and open its PR;
   follow-ups `ref(...)`/rule-wheres pushdown/rate limits if needed.
3. Cascade `on-delete` enforcement, then schema change ops and indexing jobs (M2).
4. Auth parity: magic codes, guests, signup, token revocation (M3).
5. Dashboard `/dash/*` routes and admin backup/restore surface (M5).
6. Streams, `$files.url` query-time injection, S3 backend, sweeper (M6).
7. Rebasing/holding `feat/blood-scaling`: implement cross-process refresh slice 1
   after TLS, then rate limits, `/ready`, multi-core worker model (M7).
8. Add sustained-load/memory evidence per new surface (TLS, admin/storage routes,
   CEL, sync) and consider wiring `memory.mjs` into a non-blocking CI job.
