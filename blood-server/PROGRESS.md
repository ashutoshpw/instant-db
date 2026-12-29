# Blood server rewrite progress

Coordinator plan for the Blood rewrite of the InstantDB server (Blood 0.0.26 pinned).
Read this file first when resuming.

## Milestones

| # | Milestone | Spec | Owner | Status |
|---|-----------|------|-------|--------|
| 1 | Durable Postgres storage, backups and restore | `specs/storage.md` | storage subagent | adapter implemented; runtime wiring pending |
| 2 | Remaining InstaQL and transactions (`$fields`, cursors, aggregates, ordering, cascade deletes, schema changes, indexing) | `specs/instaql-tx.md` | TBD | spec done, blocked on M1 |
| 3 | Auth (magic codes, guests, OAuth, refresh tokens) | `specs/auth.md` | TBD | spec done, blocked on M1 |
| 4 | CEL permission rules on every query/write | `specs/permissions.md` | TBD | spec done, blocked on M3 |
| 5 | Admin HTTP API and dashboard routes | `specs/admin-api.md` | TBD | spec done, blocked on M1+M3 |
| 6 | File storage, presence, rooms, streams, sync tables | `specs/realtime-files.md` | TBD | spec done, blocked on M1 |
| 7 | TLS, multi-app isolation, rate limits, multi-core handling | `specs/ops-hardening.md` | TBD | spec done, blocked on M1–M6 |

All seven area specs are in `blood-server/specs/`. Implementation order: M1 first;
then M2/M3/M6 in parallel; M4 after M3; M5 after M1+M3; M7 last.

## Working agreements

- Work on `feat/blood-server-rewrite` unless a milestone is assigned its own worktree/branch.
- Pin Blood at `0.0.26`; run unit tests with `blood test --engine vm` and native binary builds with `BLOOD_CC=clang-18`.
- Keep module files separate so parallel milestones do not collide. Integration is owned by the coordinator.
- Commit in small focused steps once tests pass. Never bypass hooks.
- Each milestone has its own PR against `ashutoshpw/instant-db` (never against `instantdb/instant`).
- Done means: unmodified `@instantdb/core` and `@instantdb/admin` work for covered features, Blood responses are compared with upstream, sustained-load memory is measured and recorded, and `README.md` is updated.
- Implementers update this file (status, interfaces, PR URL/SHA) when done.
- Model policy: every subagent spawned (implementers, researchers, reviewers,
  verifiers) MUST be configured with model `aistack/coding-pro`. Do not leave the
  default/fallback model unset. Record model on handoffs.
- Blood debugging: when hitting ownership, linearity, or capability errors, check
  `blood guide` and read the actual package signatures (especially the `pg` package) before guessing.

## Shared interfaces (v1)

These names/signatures are the contract between milestones. Milestone 1 may refine
concrete Blood syntax while implementing them; any refinement must be recorded here
before other milestones start.

### 1. Persistence boundary (owned by M1, used by all)

- Modules: `storage.blood`, `storage_schema.blood`, `storage_tx.blood`,
  `backup.blood`, `restore.blood`, `clone.blood`.
- Pure in-memory types stay in `model.blood` (`AppDb`, `Attr`, `Triple`, `Ident`).
  Existing unit tests keep using the in-memory store unchanged.
- `AppSnapshot { app_id, attrs, triples, tx_id }` is the complete durable state for
  an app. Snapshot loading returns deleted-filtered attrs and triples.
- `Storage` owns Postgres connectivity/schema setup:
  - `Storage.open(StorageConfig)` / `Storage.close(storage)`
  - `Storage.load_app(storage, app_id) -> Option<AppSnapshot>`
  - `Storage.commit_plan(storage, app_id, plan) -> CommitResult` — all writes for a
    transaction happen atomically in one Postgres transaction; failures leave both
    SQL and process cache untouched and return a typed `StorageError`.
  - `Storage.backend()` or equivalent lets later repositories execute
    parameterized statements on the shared connection/pool without embedding SQL in
    protocol handlers.
- A `TransactionPlan` is produced by `transact.blood` from Wire tx steps. It lists
  inserted/updated/retracted attrs, triples, idents, and app metadata. `tx_id` is
  assigned/monotonic per app and returned in `CommitResult`.
- `Store`/runtime caches `AppDb` per app. On a transaction: clone/validate/build plan
  -> `commit_plan` -> install new `AppDb` in store -> broadcast refresh. Never
  broadcast or mutate cache before a successful commit. On storage load failure or
  missing DB config, fail startup clearly when Postgres mode is requested; default
  in-memory mode remains available for unit tests/explicit opt-out.
- Config: `INSTANT_BLOOD_DB_URL` (or `DATABASE_URL` fallback) enables Postgres mode;
  local tests use `postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_test?sslmode=disable`.
  `server.blood` constructs storage-backed runtime; `main.blood` reads config.

### 2. Backups, restore, clone (owned by M1; surfaced by M5)

- `backup.blood`: streaming export with bounded batches (no whole-app `Vec`), plus
  `app_backups` and `app_backup_jobs` CRUD/claim/progress APIs. Export payload matches
  upstream config + per-etype JSONL shape from `specs/storage.md`.
- `restore.blood`: validate config/schema/owner, remap/restore attrs & triples,
  reconstruct flags, reject existing destination, clean partial app on failure.
- `clone.blood`: `create_read_clone`, `open_read_pool`, `delete_clone` interface with
  test/local implementation; RDS orchestration explicitly deferred/documented.
- M5 admin/dashboard routes call these modules; they do not issue backup SQL directly.

### 3. Auth context (owned by M3, consumed by M4/M5/M6)

- `AuthContext { app_id, user: Option<User>, admin: bool, origin: Option<str>, ip: Option<str>, now: i64 }`.
- Repository/service API: `send_magic_code`, `consume_magic_code`, `create_guest`,
  `resolve_refresh_token`, `revoke_refresh_token`, `upsert_oauth_link`,
  `verify_admin_token`.
- `init-ok.auth` is `{app, user, admin?}` with resolved user/admin (never hard-code
  `user:null, admin?:true`). Sessions carry resolved `AuthContext` after `init`.
- Email/OAuth provider clients are injectable interfaces; secrets/codes/tokens are
  hashed at rest and never logged.
- Auth tables are created by M3's schema bootstrap using the shared storage DB
  handle; M1 schema covers `apps/attrs/idents/triples/app_backups/*jobs` + system catalog.

### 4. Permissions (owned by M4, uses M3)

- `PermissionSet { code: JSON, version: i64, compiled: ... }` attached to app state.
- `check_rule(ctx, RuleInput) -> Result<bool, PermissionError>` and
  `permissioned_query(ctx, query)` / `permissioned_transact(ctx, steps)`.
- Staged clone validation before commit; admin bypass per upstream; rule changes bump
  version and refresh subscribed sessions. Unsupported CEL is an explicit error, never
  silently allowed.

### 5. Realtime/files (owned by M6, uses M1/M3)

- `BlobStore { put, url, delete, ... }` interface (test in-memory first, S3 later);
  `$files` system attrs installed per app.
- Ephemeral presence/room state is per-app/session in server loop; streams use a
  bounded `StreamStore` with offsets/done/abort/one-writer/replay; sync tables extend
  query/tx protocol without changing regular query semantics.
- All protocol stays compatible with unmodified `@instantdb/core`; errors echo
  `client-event-id`.

### 6. Admin API and ops (owned by M5/M7)

- M5 adds `/admin/*` and `/dash/*` routes using shared storage, auth, backup modules.
- M7 adds typed config, TLS/`wss://`, readiness, token-bucket rate limits, app
  isolation checks, graceful shutdown, and bounded multi-core worker queues; server
  loop ownership stays explicit, socket writes remain poller-owned.

## Current notes / handoffs

- M1 is split into small sequential `aistack/coding-pro` subagent tasks so each
  has a narrow context and commits one verified piece:
  1. make current WIP compile
  2. save one transaction to Postgres
  3. load an app's data from Postgres
  4. wire save/load into the server
  5. add restart-persistence test
  6. backups (6a schema bootstrap + bounded streaming export + tests in progress;
     6b jobs/backup CRUD)
  7. restore
  8. remaining review findings (clone, schema/differential/memory/tests/docs)
- Done: task 1 `1c5feef6`, task 2 `1c391e77`, task 3 `f325b6ee`, task 4 `da0fe3e7`,
  task 5 `19f84066`; 6a schema alignment `9b7b01ac` (app_backups/backup_jobs/app_backup_jobs
  match upstream 118/121/122/123, includes local legacy-column upgrade). 6a export
  (`backup.blood` streaming consumer callback + config/schema defs + `backup_tests.blood`)
  is committed separately when verified.
- Earlier `aistack/codex-mini` and `aistack/coding-pro` M1 subagents were cancelled
  mid-fix. Existing commits `f09c5dbc`, `306f6cf5`, `12cebb64`, plus uncommitted
  `server.blood`/`storage.blood` edits are useful WIP to continue (not complete).
- M1 implementation started from research specs; package dependency `pg` was added in
  `blood-server/package.blood` and `package.lock`.
- Added `storage.blood`, `storage_schema.blood`, `storage_tx` remains a coordinator integration seam,
  plus `backup.blood`, `restore.blood`, and `clone.blood`. The schema is an idempotent compatibility
  bootstrap rather than the full upstream migration chain; production-only triggers/WAL/file sweeps
  are deferred and must not be treated as parity.
- Current verification: `blood test --engine vm` (20/20) and `BLOOD_CC=clang-18 blood build --dev` pass.
  Upstream differential execution and sustained-load measurement were not feasible in this subagent pass.
- Specs list all upstream source files inspected per area.
