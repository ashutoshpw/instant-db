# Blood server rewrite progress

Coordinator plan for the Blood rewrite of the InstantDB server (Blood 0.0.26 pinned).
Read this file first when resuming.

## PR #2 fix plan (review 18:05Z)

- [x] `README.md:18-19`: fix contradictory default storage statements.
- [x] `restore.blood:386-405`: fail on `$files` `location-id` missing from `file_ids` (including empty `file_ids`) + test.
- [x] `server.blood:19-28`: remove `DATABASE_URL` fallback; require `INSTANT_BLOOD_DB_URL`.
- [x] `storage_schema.blood:109-116`: refuse unsupported existing schemas before any DDL; guard lines 163-165 and 216-224 destructive steps.
- [x] `storage.blood:241` + `restore.blood:424`: write attr `etype`/`label`/`reverse_*`; add migrations-backed write/restore test.
- [x] Record InstaQL core bugs (`last`, create overwrite, shallow deep-merge) in `PROGRESS.md`.

## PR #2 fix plan (review 20:27Z)

- [x] Test setup: make `scripts/test.sh` create a fresh `instant_blood_mig_test` and apply every `server/resources/migrations/*.up.sql` in numeric order (all 124 apply on Postgres 16; run Postgres 16 in Docker locally if needed). Rewrite `migrations_compat_tests.blood` to use that database, cover a normal write and a zeneca-backup.zip restore, and do not pre-seed a creator user in the test. (fresh DB provisioning in `b743fc8c`; restore test now uses the catalog `SYSTEM_CREATOR` with no test-inserted user)
- [x] `storage_schema.blood:7` + `storage.blood:225-226`: `SYSTEM_CREATOR` must be the catalog user `e1111111-1111-1111-1111-111111111ca7` (not the catalog app `a1111111-...`); ensure that user exists on both fresh Blood and migrated databases, fixing `apps_creator_id_fkey` on writes. Confirm a failed storage write is returned to the client as an error. (fresh Blood bootstrap seeds the catalog user; migrated DBs have it from migration 34; storage failure test asserts `op:"error"` reply keyed by `client-event-id`)
- [x] `restore.blood:110` + `:461`: don't set `is_required=true` on reserved `$` attrs outside the system catalog (`92_editable_attrs.up.sql` rejects it with `required_set_on_reserved_attrs`). (synthesized id attrs and inserted attrs both clear required for `$` etypes)
- [x] Small: exit with a non-zero code when startup is refused. (`serve` exits 1 after missing `INSTANT_BLOOD_DB_URL` or storage-open failure; verified compiled binary exits 1)

Verification: `BLOOD_CC=clang-18 ./scripts/test.sh` passes on the fresh migrated database (124 migrations; 49/49 tests; release build; live and restart integration).

## Milestones

| # | Milestone | Spec | Owner | Status |
|---|-----------|------|-------|--------|
| 1 | Durable Postgres storage, backups and restore | `specs/storage.md` | storage subagent | complete; acceptance review and PR pending |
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

## Post-M1 workflow (recorded 2026-12-29)

1. When milestone 1 is done and tested, push `feat/blood-server-rewrite` and open its
   pull request on `ashutoshpw/instant-db`. While PR #1 is still open, use
   `cursor/blood-core-server-7908` as the base; otherwise use `main`. Then stop and
   wait. An external reviewer will build and test it and either request changes or
   merge it.
2. Once milestone 1 is merged into `main`, switch from sequential milestones to
   parallel work. Split the remaining features into small, independent pieces. Start
   with InstaQL query features, auth, the admin HTTP API, presence and rooms, and
   file storage. Leave CEL permissions until auth and InstaQL have landed; leave TLS
   and multi-core handling for later.
3. Give each piece its own git worktree and branch from the latest `main`, and its
   own subagent on `aistack/coding-pro`. Run at most three pieces in parallel. Keep
   each piece small and mostly in its own files, with minimal edits to shared files
   like `server.blood`. Give each subagent only the files and API notes it needs.
4. Each piece ends as its own pull request against `main` of `ashutoshpw/instant-db`
   (never `instantdb/instant`), with focused commits and passing tests. Do not merge
   pull requests; report each pull request link in the thread.
5. If the reviewer requests changes, fix them on that same branch and push. After a
   pull request is merged, update the other open branches from `main` and rerun
   their tests.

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
- Config: `INSTANT_BLOOD_DB_URL` enables Postgres mode (no `DATABASE_URL` fallback);
  local tests use `postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_test?sslmode=disable`.
  `server.blood` constructs storage-backed runtime; `main.blood` reads config.

### 2. Backups, restore, clone (owned by M1; surfaced by M5)

- `backup.blood`: streaming export with bounded batches (no whole-app `Vec`), plus
  `app_backups` and `app_backup_jobs` CRUD/claim/progress APIs. Export payload matches
  upstream config + per-etype JSONL shape from `specs/storage.md`.
- `restore.blood`: validate config/schema/owner, remap/restore attrs & triples,
  reconstruct flags, reject existing destination, roll back atomically on failure.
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
  6. backups (6a schema bootstrap + bounded streaming export + tests; 6b jobs/backup
     CRUD)
  7. restore
  8. remaining review findings (clone, schema/differential/memory/tests/docs)
- Done: task 1 `1c5feef6`, task 2 `1c391e77`, task 3 `f325b6ee`, task 4 `da0fe3e7`,
  task 5 `19f84066`; 6a schema alignment `9b7b01ac` (app_backups/backup_jobs/app_backup_jobs
  match upstream 118/121/122/123, includes local legacy-column upgrade) and 6a export
  `8a5cf437` (`backup.blood` streaming consumer callback + config/schema defs +
  `backup_tests.blood`); 6b jobs/backup CRUD `515d80a9`; clone `bc419af4`; memory
  harness fix `1aa417b4`; docs `92264de7`; restore schema `d1dedbe7`, engine
  `aab86f87`, restore jobs `121e24ba`; Task 8 docs/differential checks in the
  current commit.
- Package dependency `pg` was added in `blood-server/package.blood` and
  `package.lock`.
- Modules: `storage.blood`, `storage_schema.blood` (idempotent compatibility
  bootstrap matching the relevant upstream tables), `backup.blood`, `restore.blood`,
  `clone.blood`; `storage_tx` remains a coordinator integration seam in
  `transact.blood`. The schema is an idempotent compatibility bootstrap rather than
  the full upstream migration chain; production-only triggers/WAL/file sweeps are
  deferred and must not be treated as parity.
- Current verification: `blood check` passes; full `BLOOD_CC=clang-18 blood test`
  passes 47/47 (including Postgres tests) and `scripts/test.sh` covers unit tests,
  live WebSocket integration, and Postgres restart persistence. The memory harness
  report is recorded in `README.md` (0.0 KB/round RMS slope, 1 Postgres connection).
- Differential verification uses the upstream zeneca backup fixture (export/restore
  round trip below) and upstream source/DDL as behavior reference. Running the
  upstream Clojure/Aurora server side-by-side is not available in this environment,
  so no live upstream-vs-Blood protocol differential harness was executed.
- Specs list all upstream source files inspected per area.

### Task 6b — backup and backup-job CRUD (`515d80a9`, done)

`backup.blood` now exposes Postgres persistence for `app_backups`,
`app_backup_jobs`, and machine-wide `backup_jobs`; timestamps are returned as
deterministic UTC text (`YYYY-MM-DDTHH:MM:SSZ`). `backup_jobs_tests.blood` adds
six `@tag("postgres")` tests covering enqueue/get/active/duplicate guard, FIFO
claims, progress/complete/fail/cancel/scoping, stale-job reclaim, `app_backups`
CRUD/filter/soft-delete, and machine-wide helpers. Full default `blood test`
suite passes 37/37 (run repeatedly without env overrides).

`storage_schema.blood` also wraps `BOOTSTRAP_SQL` DDL in an advisory-xact-locked
readiness guard so concurrent `Storage.open` calls skip redundant DDL and avoid
AccessExclusiveLock deadlocks. The new tests serialize on an advisory lock
because `grab_oldest_app_backup_job` operates on the shared waiting queue.

Exported types/fields:

- `BackupJobError { Database { message: str }, Codec { message: str }, ActiveJobExists, NotFound }`
- `NewBackup { id: str, app_id: str, isn: Option<str>, backup_at: str, storage_prefix: str, files_size: Option<i64>, db_size: Option<i64>, uncompressed_size: Option<i64>, description: Option<str>, expires_at: Option<str> }`
- `BackupRecord { id: str, app_id: str, isn: Option<str>, backup_at: str, storage_prefix: str, files_size: Option<i64>, db_size: Option<i64>, uncompressed_size: Option<i64>, description: Option<str>, expires_at: Option<str>, deletion_marked_at: Option<str> }`
- `BackupJob { id: str, app_id: str, app_backup_id: Option<str>, worker_id: Option<str>, job_status: str, description: Option<str>, error: Option<str>, work_estimate: Option<i64>, work_completed: Option<i64>, created_at: str, updated_at: str, done_at: Option<str> }`
- `BackupJobClient { id: str, app_id: str, app_backup_id: Option<str>, job_status: str, description: Option<str>, work_estimate: Option<i64>, work_completed: Option<i64>, created_at: str, updated_at: str, done_at: Option<str> }` (deliberately omits raw `error` and `worker_id`)

Exported functions (all `fails { BackupJobError }`, reading/mutating `mut
storage: Storage`, with `std.sys.Net, std.sys.Poll` needs unless noted):

- `job_to_client(job: BackupJob) -> BackupJobClient` (no needs/fails)
- `insert_app_backup(mut storage, input: NewBackup) -> BackupRecord`
- `get_app_backups_by_app_id(mut storage, app_id: str) -> Vec<BackupRecord>`
- `get_app_backup_by_id(mut storage, app_id: str, backup_id: str) -> Option<BackupRecord>`
- `mark_app_backup_deleted(mut storage, app_id: str, backup_id: str) -> bool`
- `create_app_backup_job(mut storage, app_id: str, description: Option<str>) -> BackupJob` (also needs `std.sys.Random`)
- `get_app_backup_job(mut storage, app_id: str, job_id: str) -> Option<BackupJob>`
- `get_app_backup_job_for_client(mut storage, app_id: str, job_id: str) -> Option<BackupJobClient>`
- `get_active_app_backup_jobs(mut storage, app_id: str) -> Vec<BackupJobClient>`
- `grab_oldest_app_backup_job(mut storage, worker_id: str) -> Option<BackupJob>`
- `report_app_backup_job_progress(mut storage, worker_id: str, job_id: str, work_completed: i64) -> bool`
- `complete_app_backup_job(mut storage, worker_id: str, job_id: str, app_backup_id: str, work_completed: i64) -> bool`
- `fail_app_backup_job(mut storage, worker_id: str, job_id: str, error_message: str) -> bool`
- `cancel_app_backup_job(mut storage, app_id: str, job_id: str) -> Option<BackupJob>`
- `reclaim_stuck_app_backup_jobs(mut storage, threshold_minutes: i64) -> i64`
- `insert_backup_job(mut storage, id: str, backup_at: str, machine_id: str) -> ()`
- `update_backup_job_progress(mut storage, id: str, max_app_id: Option<str>, triple_count: i64, app_count: i64) -> bool`
- `complete_backup_job_row(mut storage, id: str) -> bool`

Deliberately skipped for Task 6b (wire when runtime/admin integration needs
them): backup feature-flag gating, ephemeral-app handling, and max-triples
gating. `work_estimate` approximates active work with
`count(*) FROM triples WHERE app_id = $1 AND NOT deletion` because
`attr_sketches` is not available in this rewrite.

Composite `isn` limitation: Blood callers cannot construct Postgres composite
values, so `NewBackup.isn` and `BackupRecord.isn` are text-mapped
(`$3::isn`/`isn::text`) and `insert_backup_job` uses the fixed literal
`'(0,0/0)'::isn`. Real machine-wide LSNs require a later SQL update or typed
composite binding.

### Task 7a Slice 2 — restore engine plan

- `RestoreRequest { config, config_json, entity_files: Vec<RestoreEntityFile>, file_ids: Vec<str> }`
- `RestoreTriple { e, a, v: std.json.Value, created_ms: i64 }`
- `restore_app(mut storage: Storage, req: RestoreRequest) -> RestoreSummary needs { Net, Poll, Random } fails { RestoreError }`
- Flow: `parse_restore_schema` -> destination exists check (`apps.id`) -> `validate_restore` -> creator exists (`instant_users.id`) -> parse JSONL entity lines (`{"entity":{...},"createdAt":ms}`, JSON arrays expand per value only for `many`-cardinality links, `.One` blob arrays stay one triple, `id` triple emitted from `entity.id`, unknown attr fails) -> `$files` `location-id` validation against `file_ids` (`MissingFile`) -> one `storage.conn.tx` inserting `apps`, `attrs`, `idents`, batched `triples` (500 rows/statement, `to_timestamp($ms/1000.0)`, `md5(v.encode())`, flags derived from attrs) -> on error the transaction rolls back and pg error is mapped (no post-tx `DELETE`).
- Signatures used: `pg.Param.{uuid,text}`, `pg.decode_uuid`, `pg.decode_i64`, `std.fs` not needed in engine (JSONL lines already supplied; zip extraction is caller concern). `Storage.conn` is pub; `pg.Conn.tx(|mut c: pg.Conn| -> RestoreSummary { ... })`.

### Task 7b — restore engine and `app_restore_jobs` lifecycle (done)

`restore.blood` now implements the full restore engine and restore-job CRUD
against the upstream `123_app_restore_jobs.up.sql` schema. The bootstrap DDL
upgrades pre-existing local tables in place (missing columns, creator FK,
status defaults/not-null, `app_restore_jobs_app_id_idx`, and the
`update_updated_at_trigger` trigger).

Engine behavior (from Task 7a Slice 2) covers typed upstream configs and Blood
export configs, reminted attr/ident UUIDs, preserved entity UUIDs, synthesized
and parsed implicit `id` attrs and links, `$files` `location-id` validation
(`MissingFile`), batched triple inserts, and full rollback on transaction
failure. Restore-job behavior mirrors upstream
`instant.db.app-restore-jobs`: staged zips live under
`<TMPDIR-or-/tmp>/instant-restore-uploads/<job-id>.zip`, recent jobs are
newest-first limited to 20, transitions are `waiting -> processing ->
completed`, `waiting|processing -> errored|cancelled`, progress is accepted only
while `processing` (also the cancellation checkpoint), and timestamps are
returned as UTC `YYYY-MM-DDTHH:MM:SSZ` text. The admin projection exposes
`id, app_id, title, job_status, progress, error, created_at, done_at,
updated_at`.

Exported types: `RestoreRequest`, `RestoreConfig`, `RestoreEntityFile`,
`RestoreTriple`, `RestoreSchema`, `RestoreSummary`, `RestoreError`,
`RestoreJob`, `NewRestoreJob`, `RestoreJobAdmin`.

Exported restore-job functions (all read/mutate `mut storage: Storage`, need
`std.sys.Net, std.sys.Poll`, fail `RestoreError`; callers supply job ids):

- `job_to_admin(job: RestoreJob) -> RestoreJobAdmin`
- `create_restore_job(mut storage, input: NewRestoreJob) -> RestoreJob`
- `get_restore_job(mut storage, id: str) -> Option<RestoreJob>`
- `get_recent_restore_jobs(mut storage) -> Vec<RestoreJob>`
- `mark_restore_job_processing(mut storage, id: str) -> bool`
- `mark_restore_job_completed(mut storage, id: str) -> bool`
- `mark_restore_job_errored(mut storage, id: str, error_message: str) -> bool`
- `report_restore_job_progress(mut storage, id: str, progress: str) -> bool`
- `cancel_restore_job(mut storage, id: str) -> Option<RestoreJob>`
- `restore_upload_dir() -> str` (needs `std.sys.Env`)
- `store_restore_zip(job_id: str, zip_bytes: Vec<u8>) -> str` (needs
  `std.sys.Env, std.sys.Fs`, fails `std.sys.IoError`)

`org_id` is stored as a plain UUID column with no FK because the Blood
bootstrap does not create `orgs`; org restores remain rejected by
`validate_restore`. `restore_tests.blood` covers schema parsing, validation,
zeneca fixture round-trip, job lifecycle/state guards, recent-job ordering and
limit, and upload staging under `TMPDIR`.

### Task 8 — differential fixture tests, clone, memory, integration, docs (done)

- Restore/export differential assertions live in
  `restore_tests.blood`'s zeneca round-trip test. The extracted
  `test_resources/zeneca/` fixture is byte-identical to
  `server/dev-resources/zeneca-backup.zip`. It parses as 445 JSONL lines with
  441 unique entity ids (four `$users` ids are shared with `users`) and 2855
  triples. After `restore_app`, exporting the loaded snapshot yields the same
  445 lines, 441 unique ids, 2855 triples, per-etype counts (`$$users` 4,
  `books` 392, `bookshelves` 45, `users` 4), and matching config counts and
  `tripleCount` as the upstream fixture config. Export now groups entities by
  `(entity id, etype)` so shared `users`/`$users` ids stay in separate JSONL
  lines instead of colliding in one entity object.
- Legacy fixture limitation: `server/resources/sample_triples/zeneca.json` has
  3386 rows (76 `db/*` schema-meta rows + 3310 data rows) with non-UUID entity
  and attr ids, while `restore_app` expects the UUID-based typed config/JSONL
  backup format. It is therefore not a direct restore input; the zip fixture
  above is the round-trip corpus.
- Restore-job schema notes: `app_restore_jobs` mirrors upstream migration 123
  (`no apps FK`; creator FK to `instant_users(id) ON DELETE SET NULL`;
  `org_id` plain UUID with no FK because `orgs` is absent from the Blood
  bootstrap; `app_restore_jobs_app_id_idx` and updated-at trigger installed).
- `restore.blood` staging uses `<TMPDIR-or-/tmp>/instant-restore-uploads/<job-id>.zip`
  (`store_restore_zip` reads `TMPDIR` and creates the directory).
- `clone.blood` provides read-only local/test Postgres pool cloning
  (`default_transaction_read_only=on`); RDS copy-on-write orchestration is
  deferred. `Storage.open_read_only` supports read-only opens.
- Integration coverage: `scripts/test.sh` runs the full Blood test suite,
  builds the release binary, starts an in-memory server for `integration/live.mjs`,
  then stops it and runs `integration/restart.mjs` against the same Postgres
  database URL to verify persistence across restarts. `integration/memory.mjs`
  is the standalone sustained-load harness documented in `README.md`; its latest
  run passed with flat RSS and 1 Postgres connection.
- Test totals: `restore_tests.blood` has 9 tests (4 VM + 5 Postgres, the last
  covering `.One` blob arrays and `many` link splitting); full suite is 49
  tests passing with `BLOOD_CC=clang-18 ./scripts/test.sh`.
- Review fixes: restore now splits JSON arrays only for `many` links (a `.One`
  blob array is stored as one JSONB triple); failed restores rely on
  transaction rollback instead of deleting `apps` by id (avoiding deletion of a
  concurrently created app); bootstrap now adds missing `triples.t bigint NOT
  NULL DEFAULT 0` so upstream-migrated databases become ready and writable.

## Schema compatibility (done in d5ec265b, e421d661)

- The `BOOTSTRAP_SQL` readiness check accepts both fresh Blood and
  upstream-migrated schemas: it requires the 11 shared `triples` columns and
  treats Blood-only `t`/`deletion`/`size` as optional while still refusing
  partial/unknown schemas.
- `triples.created_at` is written as raw bigint milliseconds on upstream
  schemas and as `timestamptz` on Blood schemas; `t`/`deletion` are only
  written when present. `storage.blood` commit upserts do the same.
- Migrations-backed test: `migrations_compat_tests.blood` runs against
  `instant_blood_mig_test` with the minimal `69_attrs_etype_label_data.up.sql`
  attrs DDL, writes one attr+triple through `Storage.commit_plan`, then
  restores the zeneca fixture (`test_resources/zeneca`, byte-identical to
  `server/dev-resources/zeneca-backup.zip`) with `restore_app` (2855 triples,
  441 entities, bigint ms timestamps). Full replay of
  `server/resources/migrations/*.up.sql` from scratch is blocked on PG12: the
  role lacks `CREATE EXTENSION pgcrypto`, and migration 64 needs PG16
  `pg_input_is_valid`.
- InstaQL core bugs for M2: create mode overwrites existing entities
  (`transact.blood:93-96`); deep-merge is shallow (`transact.blood:178-179`).
  (`last` returning first N was fixed with Phase 2A query options.)
- Deferred cleanup for M2: `storage.blood:260` passes `attr.required`
  unconditionally into the attrs upsert, so a reserved `$` attr outside the
  system catalog could set `is_required=true` (upstream migration 92 rejects
  this).

## Phase 2 selected pieces (2026-12-29)

- [x] **P1 InstaQL query options** — fixed `limit`/`offset`/`order`/`fields` and `last` in
  `blood-server/query.blood`, emitted upstream-compatible `page-info`, and added
  coverage in `blood-server/query_tests.blood` and `blood-server/protocol_tests.blood`
  plus unmodified `@instantdb/core` offset/pagination coverage in
  `blood-server/integration/live.mjs`; spec `blood-server/specs/phase2-query-options.md`.
  Cursors (`after`/`before`) and aggregates remain unsupported; unknown-option and
  nested-offset validation match upstream messages.
- [x] **P2 refresh-token auth on init** — add app-scoped hashed refresh-token lookup
  (`blood-server/auth.blood`), auth schema readiness (`storage_schema.blood`), and
  verified `init` auth payloads (`protocol.blood`, `auth_tests.blood`);
  spec `blood-server/specs/phase2-auth-refresh-init.md`.
- [x] **P3 presence and rooms** — add ephemeral room/presence registry
  (`blood-server/rooms.blood`) and protocol/server fan-out plus disconnect cleanup
  (`protocol.blood`, `server.blood`, `protocol_tests.blood`);
  spec `blood-server/specs/phase2-rooms-presence.md`.

### Phase 2B — refresh-token auth on init (done)

- `storage_schema.blood` bootstraps the shared system-catalog creator/app and
  the deterministic upstream Instant system-catalog attrs and idents for
  `$users` (`id`, `email`, `type`, `imageURL`) and `$userRefreshTokens` (`id`,
  `hashedToken`, `$user` with reverse `$users.$userRefreshTokens`) on fresh
  and upstream-migrated schemas. Bootstrap is idempotent, refuses partial or
  incompatible system catalogs and legacy `blood_app_*` auth relations before
  DDL runs, and never alters or deletes pre-existing tables.
- `auth.blood` implements upstream-compatible token hashing (lowercase hex
  SHA-256 of the 16-byte UUID token), `User` with JSON serialization,
  user/refresh-token creation, and app-scoped `resolve_refresh_token` as
  shared system-catalog triples stored under the owning `app_id` with
  matching `ea/eav/av/ave/vae` lookup columns. Refresh-token entities use a
  deterministic UUID derived from the hash and link to users in the same app;
  unknown, malformed, revoked, or other-app tokens resolve to `None`, and raw
  tokens are never stored.
- `protocol.blood` resolves an optional `refresh-token` during storage-aware
  `init` before marking the session initialized and records `Session.user` and
  `Session.admin` for future permission context. Valid tokens emit `init-ok`
  with `auth.user` (`id`, optional `email`/`imageURL`, `type`, `isGuest`) and
  `auth.admin? false`; missing tokens emit `user: null` and `admin? false`;
  supplied tokens that fail to resolve return an `init` error
  (`invalid refresh token`), leave the session uninitialized, and block
  subsequent `add-query`/`transact`. Raw tokens are never logged or returned.
- `backup.blood` exports app-owned `$users`/`$userRefreshTokens` triples and
  system-catalog schema without leaking other-app triples; `restore.blood`
  normalizes catalog attrs/idents to their deterministic system IDs, restores
  auth triples in the destination app, and keeps restored refresh tokens
  resolvable. `migrations_compat_tests.blood` seeds an Instant-format catalog
  before Blood opens a migrated database, and `restore_tests.blood` covers the
  Postgres backup/restore auth round trip.
- Supported: refresh-token lookup on `init` backed by the shared system
  catalog. Still unsupported: signup, magic codes, guests, OAuth, token
  management/revocation APIs, and permission enforcement.
- Intentional notes: `admin?` is always `false` for now, the raw
  `refresh_token` is omitted from `auth.user` replies while unmodified
  `@instantdb/core` clients keep working, and auth lives in upstream-compatible
  system-catalog triples rather than Blood-specific auth tables.

### Phase 2C — ephemeral rooms and presence (done)

- `rooms.blood` implements a bounded in-memory `RoomRegistry` keyed by
  `(app, room)` for rooms and `(app, session)` for memberships, with per-app
  isolation and no persistence. `join` preserves existing member data on rejoin,
  `set_presence` reports whether data changed, `broadcast` excludes the sender,
  `leave` deletes empty rooms, and `disconnect` returns remaining rooms/members
  for peer refresh. Bounds: room id/topic 256 bytes, JSON payload 16 KiB, 4096
  rooms, 512 members/room, 64 rooms/session.
- `protocol.blood` dispatches `join-room`, `leave-room`, `set-presence`,
  `refresh-presence` (full snapshot, patch for non-empty `edits`, no-op for empty
  edits), and `client-broadcast`; all validate initialized session/app,
  membership, and input bounds, echo `client-event-id` on replies/errors, and emit
  `peer_messages` for other sessions in the same app. Ephemeral room ops never
  touch storage.
- `server.blood` delivers peer messages only to matching live upgraded
  connections in the same app/session and cleans disconnected/closed/reaped
  connections through `RoomRegistry.disconnect`, notifying remaining peers.
- `protocol_tests.blood` adds five room tests covering join/rejoin/leave,
  set-presence fan-out and no-op semantics, refresh/patch/empty edits,
  client-broadcast and cross-app/outsider isolation, malformed/oversized inputs,
  disconnect cleanup, and restart-empty behavior.
- Test configuration: Blood tests and integration scripts read
  `INSTANT_BLOOD_DB_URL` and `INSTANT_BLOOD_MIG_DB_URL` with the standard test
  defaults, `INSTANT_BLOOD_PORT` defaults to `8899`, and `scripts/test.sh`
  derives the migration database name from `INSTANT_BLOOD_MIG_DB_URL`.
- Verification: `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 blood test
  auth_tests.blood protocol_tests.blood` and `BLOOD_NO_VERDICT_CACHE=1
  BLOOD_CC=clang-18 ./scripts/test.sh` pass against fresh and
  upstream-migrated test databases using environment overrides. Main's baseline
  is 54/54 tests plus live and restart integration against a fresh database.

## Org schema slice (done in 60f77513, 2027-01-01)

- `storage_schema.blood` mirrors upstream `79_add_orgs` / `80_org-invites` in
  both bootstrap paths: fresh DDL creates `orgs`, `org_members`,
  `org_member_invites` (after `instant_users`, before `apps`), makes
  `apps.creator_id` nullable, adds `apps.org_id uuid REFERENCES orgs(id)` with
  `apps_org_id_idx`, and creates `update_updated_at_trigger` on
  `orgs`/`org_members`; the fill branch adds the same relations idempotently to
  pre-org Blood databases. A new `orgs_ready` readiness flag (separate from
  `base_ready`, so pre-org databases upgrade in place instead of being
  refused) checks table shapes: orgs tolerates the extra upstream 82 billing
  columns (required-column presence, not exact count); org_members and
  org_member_invites use exact column counts, plus pk/unique/FK-cascade/
  trigger/index checks and nullable `apps.creator_id`. Incompatible existing
  org relations refuse the bootstrap like other relations.
- Deferred on purpose (documented in `storage_schema.blood`): 82
  subscriptions/billing (Blood has no `instant_subscriptions` and none is
  invented), 86 last-owner triggers, 89 `requires_creator_or_org` check
  (exclusivity enforced in restore/org-app helpers), 123 `app_restore_jobs`
  org FK, and 17 `app_members`/`app_member_invites` (teams; the org/authz
  slice resolves app roles via `apps.creator_id` + `org_members` only).
- `orgs.blood` adds the storage layer: create/get/rename/delete orgs, member
  CRUD with role validation (`owner`/`admin`/`member`/`collaborator`,
  duplicate membership → Constraint), invite upsert by
  `(org_id, invitee_email)` keeping the invite id and resetting
  `status='pending'`/`sent_at`/role (mirrors upstream `member_invites.clj`),
  `create_org_app` (NULL creator, org pre-checked, NotFound when missing),
  `get_app_owner`, and `get_memberships_for_user` feeding
  `authz.Membership`. `delete_org` relies on member/invite cascades; the
  database refuses deleting an org that still has apps (upstream 79: "No
  cascade on apps when the org is deleted").
- `restore.blood` drops the obsolete `UnsupportedOrg` guard: exactly one of
  `creator_id`/`org_id` with upstream messages ("Provide either a creator-id
  or an org-id, not both."), org restores require an existing org, insert the
  app with NULL creator + `org_id`, and `app_restore_jobs` rows carry the
  given `org_id` with NULL creator (upstream dash parity).
- Tests: `orgs_tests.blood` (fresh-bootstrap schema shape incl. FK cascades,
  uniques, triggers, `apps_org_id_idx`, nullable `apps.creator_id`; storage
  round-trip incl. title bounds, rename `updated_at` bump, duplicate member,
  invite upsert, org-with-app delete refusal); `authz_tests.blood` grounds
  `resolve_app_role` on real `org_members` rows (owner/admin rank 2 allows
  org-app delete, member rank 0 denied, collaborator rank 1);
  `migrations_compat_tests.blood` verifies the same storage works on the
  fully upstream-migrated schema (89 check satisfied with NULL creator, 86
  triggers tolerated); `restore_tests.blood` covers org-owned restore and
  job persistence.
- Verification: full gate `picked=154 executed=154 passed=154 failed=0
  skipped=0 refused=0` plus release build, live integration and
  restart-persistence integration (port 8950, gate DBs
  `instant_blood_gate_orgschema_*`); the five new `@tag("postgres")` tests
  also pass `--engine native`. Gate DBs are torn down after the run.
- Cold-fill wording correction (review finding 2): on a clean cold
  pure-replay database the **first** bootstrap run fills the missing Blood
  relations non-destructively (org tables, nullable `apps.creator_id`,
  `apps.org_id`, blob/rule tables); only **subsequent** runs hit the
  `orgs_ready` fast path and return silently. Earlier notes saying the
  migrated-DB bootstrap "early-returns silently" described only the second
  and later runs, and the fill NOTICEs on a first run are the fill branch
  working, not a stray debug table. Related nit fixed here: `validate_restore`
  now says "Provide an app-id for the restored app." when `app_id` is
  missing (was "app and creator are required"), and its test asserts on
  "app-id".

## Org bootstrap deadlock fix (2027-01-01)

Review finding 1: concurrent cold opens of a pre-org (or upstream-migrated)
database deadlocked with SQLSTATE 40P01. Mechanism: each bootstrapper's
readiness probes read `apps` before queuing on the bootstrap advisory lock
(`pg_advisory_xact_lock(742019385113)`), so every waiter already held
`AccessShareLock` on `apps`; the fill branch then held the advisory lock and
requested `AccessExclusiveLock` on `apps` for two unconditional
`ALTER TABLE apps` statements (`ADD COLUMN IF NOT EXISTS org_id`,
`creator_id DROP NOT NULL`) — PostgreSQL takes `AccessExclusiveLock` even
for a no-op `IF NOT EXISTS`/already-nullable ALTER — closing a cycle with
every queued waiter (40P01, "deadlock detected").

Fix in `storage_schema.blood`, both halves needed:

1. Both `catalog_ready` computations (the pre-lock fast-path twin and the
   under-lock re-check twin) are now gated on `base_ready AND orgs_ready`.
   While org relations are missing — exactly when the fill branch still
   needs the ALTERs — a bootstrapper reads only catalogs before queueing on
   the advisory lock and holds no user-table locks; once `orgs_ready` holds,
   no ALTER is ever needed again (see 2), so the readiness data-reads cannot
   participate in a cycle. Cycle-freedom: pre-lock data reads now happen
   only when the guards below make the ALTERs no-ops.
2. The two `ALTER TABLE apps` statements are catalog-guarded
   (`information_schema.columns` checks for `org_id` presence and
   `creator_id` nullability), so already-shaped databases (upstream
   migration 79 replayed, or a previous fill) never re-request
   `AccessExclusiveLock` on `apps` at all. The real upgrades still run, at
   most once, under the advisory lock while every other bootstrapper queues
   lock-free.

The refusal checks for incompatible org relations run unchanged before the
fill branch, so the guards cannot bypass them.

Regression coverage in `migrations_compat_tests.blood` (both
`@tag("postgres")`, deterministic, self-cleaning — per-run disposable
fixture databases dropped `WITH (FORCE)`, temp SQL removed at scope exit):
six concurrent cold bootstrappers per test run the real `BOOTSTRAP_SQL`
through `psql` children (`std.sys.run_batch`) — the exact statement
`Storage.open` sends — against (a) an already-shaped org database whose fill
branch still runs (`blood_file_blobs` dropped after seeding; guarded ALTERs
would be no-ops) and (b) a genuinely pre-org database (org relations
stripped, `apps.creator_id` restored to `NOT NULL`, so both ALTERs are
genuinely needed under the race). Every child must exit 0 with no 40P01 in
its stderr, and SQL probes must show the fill/upgrade completed with the
system catalog app and its creator preserved. Old head
`252701870157fa4d963f94ec6b214f9ced5062ad` fails both tests (raw-`psql`
reproduction there: 5/6 and 3/4 concurrent children die with
`ERROR: 40P01: deadlock detected`, serial runs pass — matches the review's
attribution matrix); the fixed head passes both.

Verification of the fix (all uncached, `BLOOD_NO_VERDICT_CACHE=1`, port
8950, gate DBs `instant_blood_gate_orgfix_{test,mig_test}`): full gate
`picked=156 executed=156 passed=156 failed=0 skipped=0 refused=0` (154
prior + the 2 new tests) with live and restart integration ok; repo-wide
native postgres sweep `picked=71 executed=71 passed=71 failed=0`; the two
new tests pass 4 repeat storm runs plus a `BLOOD_JOBS=1` serial control
(2/2 each; every execution spawns 6 concurrent cold bootstrappers); release
binary 2,879,424 bytes, sha256 `9c761fd9429981a121904f692f004ed6534d6728c
2244f15d2a5cd5dcfc23a93`. Gate DBs and fixture databases are dropped
`WITH (FORCE)` after the runs.

## Composed candidate: org-schema + schema-ops slice 3 on compose-rss (2027-01-01)

Combined candidate branch `feat/blood-compose-org-schemaops`, composed by a single
writer with pre-verified ancestry (66360a5f ancestor of ca27f5a0; 6dcc26fa ancestor
of b26d732c; `git merge-tree ca27f5a0 b26d732c` clean with expected tree
`a53bf5e4`). Both merges applied `--no-ff` and landed clean — no conflict
resolutions; only automatic content merges of `migrations_compat_tests.blood`,
`restore.blood` and `server_storage_tests.blood` — and the composed tree is
exactly the expected `a53bf5e457806b65c5a0d16abf7fd89b821145f9`.

- Base: `66360a5fb009429522624125de5bfdc884383529` (feat/blood-compose-rss).
- Merge 1: `09aee617d187b08b896bd25f8843e03093883ad6` = merge of
  `ca27f5a033e61420b57d27b858ae53c1730a6e63` (feat/blood-org-schema, APPROVED
  after the deadlock fix recheck `69dc4340`); brings the authz core
  `43c9379c` required by the dashboard slice.
- Merge 2: `c0cd3b38fa6388a5e191451fa6e2bb6df10e74ce` = merge of
  `b26d732c414dca53a394c0e4975dcb31381638ca` (feat/blood-schema-ops-slice3,
  APPROVED by independent review `2d5d9d53`).
- Commits on top of base (12): the two merge commits plus, from the org-schema
  side, `60f77513` + `25270187` (org/member/invite schema, storage layer,
  org-aware restore, PROGRESS record), `640fa45d` + `ca27f5a0` (cold-open
  bootstrap deadlock fix + regression), `a0b6671d`, `43c9379c`, `c445cd2c`
  (authz core + matrix tests); from the slice-3 side, `6dcc26fa` (update-attr
  partial patch + delete-attr soft delete, slices 1-2), `6810cb38` +
  `b26d732c` (restore-attr op, tombstone-aware snapshot, acceptance +
  PG collision/rollback tests). Diffstat vs base: 23 files changed, 3838
  insertions(+), 75 deletions(-).
- Excluded (deliberately, not regressions): schema-ops slice 4 (`7d339e08`,
  review still in flight; to be composed after its verdict), rooms
  (`27b613fe`), auth-lifecycle (`daec073c`), rate-limit (`1a93fcb4`),
  streams (`41b80367`), sync tables (`8bf29a33`), TLS (`7eebfa1b`),
  scaling (`bdf382d8`). No TLS commit is composed and no TLS env var was
  set anywhere in the gate.
- Gate env (all runs uncached, `BLOOD_NO_VERDICT_CACHE=1`, `BLOOD_CC=clang-18`,
  lane-fenced): gate HTTP port 8940, restart port 8946, fresh gate DBs
  `instant_blood_gate_composeorgsops_test` / `instant_blood_gate_composeorgsops_mig_test`
  on 127.0.0.1:5433 (own lane's DBs only, dropped `WITH (FORCE)` before
  creating and after the runs).
- Results:
  - Focused org merge (orgs/authz/restore/migrations_compat, `--tag postgres
    --engine native`): `picked=18 executed=18 passed=18 failed=0 skipped=0
    refused=0`, including both new parallel cold-bootstrap deadlock tests
    (2/2) and the migrated-schema org support tests.
  - Focused schema-ops (admin/model/storage_tx/transact/query/backup/
    server_storage whole-file `--engine native` + migrations_compat/restore
    `--tag postgres --engine native`): `picked=98 executed=98 passed=98
    failed=0` and `picked=14 executed=14 passed=14 failed=0`, including
    `schema_ops_postgres_soft_delete_partial_index_excluded` (native postgres
    partial-index exclusion case) and the restore-attr PG collision/rollback
    tests, against an owned live server on 8940.
  - Full gate `scripts/test.sh` (port 8940, fresh DB pair, release build,
    then `blood test`, live.mjs integration, restart.mjs persistence on
    port 8946): `picked=169 executed=169 passed=169 failed=0 skipped=0
    refused=0` (base compose-rss 147 + org-schema + slice-3 additions);
    "integration ok: connect, write, query, live update, offset pagination,
    cursor pagination, lookups, deep merge" and "restart integration ok ...
    persisted across server restart".
  - Repo-wide `--tag postgres --engine native` sweep with an owned live
    Blood server on 8940 against the gate DB: `picked=73 executed=73
    passed=73 failed=0 skipped=0 refused=0` (base 71 + 2; includes the two
    raw-TCP IO framing tests against the live server).
  - Release binary: 2,894,656 bytes, sha256
    `9b64e41435f8005bcec627ce73ebd56ad1dff4aa276b300d086516bfb594a9d0`.
  - Teardown: gate DBs and fixture DBs dropped `WITH (FORCE)` (no
    `instant_blood_orgfix_*` leftovers), server processes stopped, ports
    8940/8946 free, no `/tmp/orgfix_bootstrap_*` or orgfix temp SQL files,
    other lanes' DBs and ports untouched.

## Auth slice 1 — magic-code email seam, redaction, consume parity (done, `feat/blood-auth-lifecycle`)

- `auth.blood` adds the injectable `MagicCodeMail` email-delivery service (specs/auth.md §2): production default `MagicCodeMail.LogOnly` (no network I/O, redacted notice, failed send), deterministic in-memory `MagicCodeMail.Memory` fake with `MagicCodeMail.MemoryControl` for tests. `send_magic_code` renders the upstream default email (explicit default sender constants, app title, friendly expiry from `MAGIC_CODE_EXPIRY_MINUTES`) and delivers through the service.
- `/admin/send_magic_code` now creates + delivers and returns the upstream runtime send shape `{"sent":true}` — deliberately deviating from upstream admin `{:code code}` so codes never leave the server over HTTP; failures keep the stored code and return a static 500. `/admin/magic_code` keeps upstream admin parity (`{"code": ...}`).
- `consume_magic_code` fixed to upstream delete-on-attempt order (previously the expiry filter sat inside the match, so expired codes were never deleted); expired codes are rejected and consumed in one statement, wrong codes/emails burn nothing.
- Tests (`auth_tests.blood`): send→fake→verify round trip with response/Log redaction assertions, wrong-email and cross-app attempts burning nothing, expired-code rejection/consumption, hash-only at rest, and pure layer determinism/redaction tests.
- Not implemented (blocked): per-`(app-id,email)` send/verify throttling needs the rate-limit integration prerequisite (`1a93fcb4`, #24); runtime `/runtime/auth/*` route parity, guest signup, and OAuth remain pending.

## Auth slice 1 follow-up — real local delivery via `MagicCodeMail.Spool` (done, `feat/blood-auth-lifecycle-delivery`, 2027-01-01)

- Supersedes slice 1's `MagicCodeMail.LogOnly` default: the production default is now `MagicCodeMail.Spool`, a real local delivery path. Delivery means the fully rendered email is written atomically (`std.sys.Fs.write_atomic`: temp file + one rename, no partial reads) as an RFC-822-style message file (`From`/`To`/`Subject`/`X-Instant-App-Id`/`X-Instant-Delivered-At-Ns`/`Content-Type` headers + HTML body) into `BLOOD_MAGIC_MAIL_DIR` when set, otherwise `$TMPDIR/instant-magic-mail-outbox` (same TMPDIR fallback as `restore_upload_dir`). `send_magic_code` returns 200 `{"sent":true}` only when the message file is in place; a failed write keeps the stored code and returns the static 500. No external network or mail server is involved. File names carry `<unix-nanos>-<uuid>-<12-hex of sha256(recipient)>.eml`: neither the recipient address nor the code ever reaches a log line, filename, or HTTP response (success/failure stderr notices are redacted).
- `MagicCodeMail.LogOnly` stays as the explicit no-delivery opt-out; `MagicCodeMail.Memory` is unchanged for tests. This restores stock `@instantdb/admin` client parity for `db.auth.sendMagicCode` (previously a documented 500-vs-`{hasCode}` delta against the 66360a5f baseline).
- Tests (`auth_tests.blood`): hermetic Spool unit test (in-memory FS + test env/clock/random/captured stderr: message contents, redacted filenames and notices, second-delivery uniqueness, blocked-outbox failure path) and a postgres end-to-end test (send route under the production default layer delivers exactly one message whose rendered code round-trips through `verify_magic_code`, while neither HTTP response carries the code).
- Not changed: stock harness/reference expectations (`compare-magic.mjs` row 13 must pass unmodified), throttling blockers, runtime route parity.

## Composed candidate: auth-compatible compose-compat (2027-01-01)

Candidate `compose-compat`, composed by a single writer on
`feat/blood-compose-auth-delivery`: base `66360a5f` + org-schema `ca27f5a0`
+ schema-ops slice 3 `b26d732c` (i.e. `527c8d98`) + the approved
auth-delivery lineage `3b1c327e` (one commit on approved `daec073c`).
`git merge-tree 527c8d98 3b1c327e` showed the expected modify/modify
conflict in `blood-server/PROGRESS.md` only; resolution keeps both sides'
appended records in chronological order (composition records, then the two
auth-delivery records; heading levels of the auth records aligned to `##`,
text verbatim) and keeps `527c8d98`'s queued follow-up additions
(`3b1c327e` did not touch that section). `daec073c` enters as an ancestor
via `3b1c327e` only, not as a merge parent. Excluded (deliberately):
schema-ops slice 4 (`7d339e08`), rooms (`27b613fe`), rate limit
(`1a93fcb4`), streams (`41b80367`), sync (`8bf29a33`), TLS (`7eebfa1b`),
scaling (`bdf382d8`). Independent validation (uncached gate, native
postgres sweep, stock-harness comparison, delivery smoke) pending.

## Dash auth/session slice D1 — console login + session routes (done, `feat/blood-dash-auth-session`, 2027-01-01)

- New routes (upstream `instant/dash/routes.clj` parity, instant-user
  identity): `POST /dash/auth/send_magic_code` (email coerce
  trim→lowercase→shape, find-or-create `instant_users`, six-digit code
  hashed with the existing SHA-256 `hash_magic_code`, delivery through
  `MagicCodeMail` with the dashboard sender `Instant
  <verify@dash-pm.instantdb.com>` and upstream copy, response
  `{"sent":true}`), `POST /dash/auth/verify_magic_code` (upstream shape
  `{"token":...,"user":{"id","email","created_at"}}`, one-time
  delete-before-verdict, 10-minute SQL-side expiry), `GET /dash/me`, and
  `GET /dash` (apps = personal ∪ org apps via `org_members`, orgs with the
  membership role, `profile:null`, `invites:[]`, `superuser:false`, static
  `sunset`, no `instant_config_app_id`). Bearer parsing mirrors upstream
  `string/split` quirks (last case-sensitive `"Bearer "` wins, `"Bearer "`
  → `""`). Errors use the upstream `wrap-errors` envelopes:
  `param-missing`/`param-malformed` with `["body" "email"]`-style
  messages, wrong code 400 `record-not-found`, expired 400
  `record-expired`, unknown token 401 via the `auth?` upgrade, generic 404
  on method mismatch.
- Storage: additive Blood tables `instant_user_refresh_tokens` (session
  token = row id, plaintext like upstream; user FK with delete cascade)
  and `instant_user_magic_codes` (hashed code, user FK), provisioned by
  the catalog-only `dash_ready` probe at both bootstrap sites with
  fill/fresh DDL. Session tokens are deliberately separate from
  app-scoped refresh tokens.
- Deviations (deliberate, recorded in specs/auth.md): dash codes hashed at
  rest (upstream plaintext); hints carry only `{"record-type": ...}`
  (upstream echoes the submitted code/email in `:in`/`:original-input`);
  no `trace-id`; no rate limiting (same #24 blocker); no
  signup-permission gate (dash signup is unconditional find-or-create like
  upstream); pinned dashboard sender + empty `X-Instant-App-Id` (dash
  codes are not app-scoped).
- Tests (`dash_tests.blood`): hermetic coercion/bearer/render vectors
  (including `"Bearer A Bearer B"` → `"B"`), PG+Memory round trip with
  exact envelope compares and replay, `/dash/me` + `/dash` exact bodies,
  method-mismatch 404s, body-param errors, PG apps/orgs surface via
  `create_org`/`add_org_member`/`create_org_app`, PG hash-at-rest +
  11-minute backdated expiry + short-code NotFound, and PG Spool delivery
  scanned by recipient out of the shared lane outbox. Full suite
  (in-memory dev server on the lane port): 179/179.
- Not implemented (out of slice): remaining `/dash/*` routes (profiles,
  apps CRUD, schema/rules, backups, orgs CRUD, invites, CLI tickets), D2
  runtime Bearer→Caller PAT/OAuth, superuser flag, CORS.

## Queued follow-up pieces

- **Org dashboard routes** (unblocked by the org schema slice): build the
  dashboard org routes on `orgs.blood` — org CRUD behind `decide_*` authz,
  member listing/add/remove, invite create/accept, and org-scoped app
  create/list/delete using `create_org_app`/`get_app_owner` +
  `get_memberships_for_user`. Open items inherited from the deferrals: no
  last-owner protection in Blood-bootstrapped databases (86 triggers only
  exist on upstream-migrated ones), no `requires_creator_or_org` DB check
  (helpers must keep creator/org exclusivity), and no subscriptions/billing.
- [x] **Lookup-ref transactions** (done: PR #8 merged at `2fa81c23`; spec `blood-server/specs/lookup-ref-tx.md`) — queued after PR #6 merges because both touch
  `blood-server/transact.blood`. On `main`, a client lookup-ref create fails with
  `storage error: StorageError.Codec { message: invalid uuid length }`, and a
  lookup-ref update reports success but rewrites the entity's id value to the
  lookup array. Fix lookup-ref create/update resolution and persistence, and add
  unmodified `@instantdb/core` regression coverage.
