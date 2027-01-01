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

## Queued follow-up pieces

- [x] **Lookup-ref transactions** (done: PR #8 merged at `2fa81c23`; spec `blood-server/specs/lookup-ref-tx.md`) — queued after PR #6 merges because both touch
  `blood-server/transact.blood`. On `main`, a client lookup-ref create fails with
  `storage error: StorageError.Codec { message: invalid uuid length }`, and a
  lookup-ref update reports success but rewrites the entity's id value to the
  lookup array. Fix lookup-ref create/update resolution and persistence, and add
  unmodified `@instantdb/core` regression coverage.

### 13:57 UTC checkpoint — composed CEL candidate `bd94a725`

- `feat/blood-cel-compose` reconciled merge of #13 `57fd838d` over #14
  `1fd7a330` -> `bd94a725` (pushed, clean, hooks ran). Fresh composed gate
  `instant_blood_gate_cel_{test,mig}_test` port 8948: 144/144 passed exit 0,
  integration + restart green.
- Composed raw-TCP cap=1024 probe: 200 small / 413 oversized / 411 missing /
  400 malformed, duplicate, conflicting CL.
- Composed classified stock harness: exit 0; stock tx create+query/delete/link
  green; `$attrs` divergence classified; as-guest 403 fail-closed. Auth parity
  awaits candidate including #28.
- Open: CEL PR blocked on user merging #13/#14; rooms/presence fan-out,
  long-duration memory, whole-stack isolation, dashboard routes, schema/indexing
  (single-owner conflict with uncommitted `model.blood`/`query.blood` work),
  auth mail delivery/throttling/lifecycle, #28 merge decision.

### 15:19 UTC checkpoint — auth-inclusive `40a82439` verified, three owners launched

- `feat/blood-cel-compose` published `40a82439` (merge of #28 `311346a8` over
  `bd94a725` + composed catalog fix `cf88e27f` + expiry type fix `40a82439`):
  fresh gate 145/145 exit 0 (port 8950, integration + restart), raw-TCP cap
  probe green, classified stock magic-code fixture 30 rows / 0 unexpected,
  integrated isolation fixture 68/68 (kept separate from prior 54/54 baseline)
  with boot 3.7 MiB -> connected 856.2 MiB (~16.7 MiB/conn) -> peak 889.1 MiB ->
  cleanup 40.3 MiB and zero cross-tenant violations. Details in
  `COMBINED_GATE_RESULTS.md`.
- Three independent owners launched (single writer per worktree; read-only RSS
  fixture writes only `/tmp/opencode/rss-fixture/`):
  - `auth-expiry-fix-20270101-1519` on `feat/blood-auth-parity` (port 8919):
    port `40a82439` expiry correction + migrated-schema regression test to PR
    #28; head remains standalone `311346a8` until it returns.
  - `guest-cel-parity-20270101-1519` on `feat/blood-cel-compose` (port 8952):
    replace guest 403 fail-closed with real upstream `get-perms!` `.Guest`/
    `.Entity` CEL enforcement for `/admin/query` and `/admin/transact`.
  - `rss-diagnosis-20270101-1519` on `/tmp/opencode/instant-blood-celauth-40a82439`
    (port 8935): staged per-stage VmRSS to separate connection-setup cost from
    traffic and test the 8 MiB `WS_FRAME_MAX` allowance hypothesis.
- Open/dependencies unchanged: pending user merge of #13/#14 to unblock CEL PR;
  #13 vs `feat/blood-file-storage` ~13 `server.blood` conflict hunks; #28
  approval/landing; guest impersonation parity in progress; perm-check fail-open
  observation (as-email + admin bearer -> 200 vs spec 400) still needs
  contract-parity evidence; admin tx missing WS `refresh-ok` push unowned;
  optional-admin-token divergence (Blood requires admin token on as-token/*
  as-guest vs upstream null-token success); dashboard routes, schema/indexing,
  rooms/presence fan-out remain unowned/open; auth mail delivery, throttling,
  wrong/expired code status mapping open.

### 16:19/16:34 UTC checkpoint — guest-CEL `318cde48` approved; two owners launched

- `feat/blood-cel-compose` published `318cde48`: guest impersonation parity
  for `/admin/query` + `/admin/transact` through the task-E/F CEL paths;
  owner gate 145/145 (port 8952), independent exact-head review
  `review-guestcel-318cde48-20270101-1555` **APPROVE** with independent gate
  145/145 (port 8953), live fixture (guest success/deny, as-email/as-token
  owner/other, cross-app 400, perm-check admin 400, admin unchanged) and
  teardown clean. Details in `COMBINED_GATE_RESULTS.md`.
- Supervisor checkpoint 16:19 UTC reply + launches 16:34 UTC (one writer per
  worktree, no overlap):
  - `compose28-5107f952-20270101-1634` on `feat/blood-cel-compose` (port 8955,
    DBs `instant_blood_gate_compose28_*`): merge #28 `5107f952` (preview
    verified: +51 test-only lines in `migrations_compat_tests.blood`,
    `auth.blood` identical), push, fresh gate expecting 146/146, release
    binary.
  - `session-rss-20270101-1634` on prepared `feat/blood-session-rss` (port
    8937 gate, 8936 staging fixture, DBs `instant_blood_gate_sessionrss_*`):
    bounded first-frame/session allocation remediation for the diagnosed
    ~17 MiB/conn connected RSS (first init frame dominant; 8 MiB allowance
    hypothesis rejected), staged before/after proof, one new postgres test,
    push -u origin.
- Next: exact-head review + stock fixture rerun (guest success/deny +
  negative controls, classified `$attrs` divergence) + isolation repeat on
  the new composed SHA; preserve `318cde48` evidence. Open/dependencies: pending
  user merge of #13/#14 to unblock CEL PR; rooms/presence fan-out (owner
  unassigned, depends on `9a39af75`); schema/indexing (transact.blood/#13 owner
  overlap); dashboard routes (unowned, #27 `43c9379c` approved, #13 alignment
  pending); admin perm-check fail-open observation, admin-tx missing WS
  `refresh-ok`, optional-admin-token divergence; auth mail delivery, route
  throttling, wrong/expired code mapping.

### Composed 8c09e53b — test-only #28 composition gated 146/146 + isolation 68/68

- `feat/blood-cel-compose` now at `8c09e53b` = `318cde48` + merged #28
  `5107f952`; delta vs `318cde48` is only the 51-line bigint expiry regression
  test in `migrations_compat_tests.blood` (no production change).
- Owner gate fresh port 8955: 146/146 exit 0, integration + restart ok
  (`/tmp/opencode/compose28-gate.log`), binary
  `/tmp/opencode/instant-blood-compose28-8c09e53b`.
- Isolation repeat 68/68 on `8c09e53b` (port 8932, DB dropped, pid killed);
  zero cross-tenant violations; RSS peak 884.0 MiB / end 41.5 MiB; soft
  ~16.8 MiB/conn setup cost still open under `feat/blood-session-rss` owner.
- In flight: independent exact-head review + stock/live fixtures of `8c09e53b`;
  bounded session-RSS remediation on `feat/blood-session-rss`.

### Independent review of composed 8c09e53b — APPROVE

- `review-compose28-8c09e53b-20270101-1640`: APPROVE. Independent gate 146/146
  (port 8938), stock harness 30 rows `failed:false` with classified
  guest-200 + `$attrs` divergence (port 8939), live guest success/deny
  controls (i)–(viii) pass (port 8941), negative controls consistent (app-B
  token on app A 403 magic-code / 400 query is base behavior), teardown clean.
- Still in flight: `session-rss-20270101-1634` on `feat/blood-session-rss`.

### 17:15 UTC checkpoint — session-RSS fix `a2d074ee` complete; rooms-fanout contract + #23 slice-12 owner launched

- `session-rss-20270101-1634` COMPLETE on `feat/blood-session-rss` head
  `a2d074ee` (= origin, clean): chunked first-frame recv reservations +
  reaper fast-path; gate 146/146 exit 0 (port 8937, new postgres test fired),
  staged fixture same binary/DB: ~4 MiB at initial connection (init frame 1),
  init-at-48 715.03→45.42 MiB (corrected 17:49; reviewer 43.56 MiB at 48),
  peak 781.83→77.9 MiB,
  per-conn through 1 MiB traffic 13.181→1.415 MiB; teardown clean.
- Launched `rooms-fanout-20270101-1715` (read-only slice-2 contract +
  verification plan; no worktree edits) with full taskId
  `...delegate-task%3Ab38f85ec-84c7-4ddf-ad52-5141f22dbf1c`.
- Launched `schemaops-slice12-20270101-1715`, first #23 schema/indexing
  implementation owner (slices 1–2 only; fresh isolated worktree
  `feat/blood-schema-ops` from composed `8c09e53b`; gate port 8956/8957) with
  full taskId `...delegate-task%3A60d1d579-4acf-4664-bfb2-d21e69e7d4d6`.
- Open: dashboard routes (unowned); rooms/presence slice-2 implementation
  (depends on contract output + #25 scaling base); #23 slices 3–8; #13/#14
  landing + CEL PR await user merge approval; no production deployment.

### 17:19/17:35 UTC checkpoint — RSS `a2d074ee` APPROVE + rerun matched; `66360a5f` composed 147/147; verifier owner dispatched; #23 slices 1–2 complete `6dcc26fa`

- `review-rss-a2d074ee-20270101-1732` (`...4f2f034d-f9e8-4e70-a643-01cd8538f45a`):
  APPROVE, nits only; independent gate 146/146, native postgres test fired;
  independent staged rerun matched owner (peak 75.78 vs owner 77.90 vs
  baseline 781.83 MiB; 1.375 MiB/conn; post-close +10 s 5.59 MiB); teardown
  clean.
- `compose-rss-20270101-1732` (`...ca32c619-e3f3-49c5-8dd4-df053fce00b5`):
  `feat/blood-compose-rss` = origin = `66360a5f`, clean, parents `8c09e53b` ×
  `a2d074ee`, tree equals merge-preview tree, diff only RSS fix + test;
  fresh gate 147/147 exit 0, integration + restart ok, release binary
  `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`;
  teardown clean; no stock/isolation/memory fixtures run by
  compose writer.
- Verification owner `verify-compose-rss-66360a5f` dispatched separately
  (`...3c3154f5-6b65-4e78-9eba-838da7cde5a7`): stock harness port 8942,
  isolation/restart port 8944, sustained-load/RSS port 8947, DBs
  `instant_blood_gate_verify_*`, evidence
  `/tmp/opencode/verify-compose-rss-66360a5f/`; first dispatch attempt was
  rejected for invalid enums and retried with valid args.
- Rooms/presence slice 2 `aff714a9` still in progress on
  `feat/blood-rooms-fanout` (`rooms.blood`/`scaling.blood`), contract
  unchanged (missed-leave divergence + shadow cleanup limits), owns port
  8924 + `instant_blood_roomsfan_*`.
- #23 schema/indexing slices 1–2 writer `60d1d579` COMPLETE:
  `feat/blood-schema-ops` = origin = `6dcc26fa`, clean, 16 files
  +1183/−59, gate 153/153 exit 0 + integration + restart, 7 acceptance
  tests incl. native postgres partial-index exclusion, binary
  `/tmp/opencode/instant-blood-schemaops-6dcc26fa`; teardown clean.
  Independent exact-head review `review-schemaops-6dcc26fa` dispatched
  (`...ddcf8896-f1bb-4279-8920-4f0046aa5a39`), own ports 8948/8949 + DBs
  `instant_blood_gate_schemaopsreview_*`.
- Dashboard routes: no `/dash/*` or `/superadmin/*` routes on `66360a5f`;
  #27 authz core `43c9379c` clean-merges (tree `f495d276…`) but uncomposed;
  concrete prerequisites recorded in `COMBINED_GATE_RESULTS.md` (compose
  authz core, orgs/members/invites/roles schema, dashboard session token
  issuance/acceptance, CLI ticket store, then disjoint route slices).
  Route owner or prerequisite slice to be named at next ownership pass.
- Open: slices 3–8 blocked on `6dcc26fa` review; auth lifecycle (mail
  delivery, throttling, wrong/expired code mapping); #13/#14 landing + CEL
  PR await user merge approval; full-stack composition and per-milestone
  sustained-load evidence. No PR merged/deployed; Blood 0.0.26 preserved.

### 18:05 UTC — 17:49 corrections + org-schema prerequisite owner launched

- Full binary digest `66360a5f`:
  `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`
  (all shortened values superseded); owner init-at-48 measurement corrected
  to 45.42 MiB (reviewer 43.56, baseline 715.03; "~4 MiB" was init frame 1).
- Verifier `verify-compose-rss-66360a5f` (`...3c3154f5`): binary identity
  confirmed; in progress; `memory-run.log` shows `Permission denied: not
  perms-pass?` failure not yet diagnosed; no verdict/teardown.
- Schemaops reviewer `...ddcf8896`: in progress; `gate-test-full.log`
  153/153 `ok`, ports 8948/8949, DBs `instant_blood_gate_schemaopsreview_*`.
- Rooms slice 2 `aff714a9`: `b3094942` committed locally (parent `bdf382d8`),
  further uncommitted `scaling_tests.blood` edit at 18:01; not pushed; still
  in progress.
- Dashboard prerequisite owner LAUNCHED: `orgschema-authz-20270101-1805`
  (`...6847130f-705e-4fd5-b472-d9c0081ee52e`), worktree
  `feat/blood-org-schema` from merge `a0b6671d` (`66360a5f` × `43c9379c`,
  tree `f495d276…`), implementing orgs/org_members/invites + `apps.org_id` +
  nullable `apps.creator_id` + restore `org_id` + authz grounding; owns
  ports 8950/8951, DBs `instant_blood_gate_orgschema_*`, evidence
  `/tmp/opencode/orgschema-gate-20270101/`.
- Still open: dashboard session tokens, CLI ticket store, then route
  slices; auth lifecycle (mail delivery, throttling, wrong/expired code
  mapping); slices 3–8 blocked on schemaops review; #13/#14 + CEL landing
  await user approval. No PR merged/deployed; Blood 0.0.26 preserved.

### 18:09 UTC — integrated verification PASS + schemaops fixture sequencing

- `verify-compose-rss-66360a5f` (`...3c3154f5`) COMPLETE — **PASS all
  three suites** on exact `66360a5f`, binary full sha256
  `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`
  matched independently. Stock: exit 0, `failed:false`, 30 rows, 0
  unclassified/unexpected, byte-identical to compose28 reference.
  Isolation: 68/68 (check-ID set identical), magic-code 10/10,
  cap-framing 4/4, 0 cross-tenant violations, 0 leftover connections,
  RSS peak/end 5.0 MiB. Sustained-load: unmodified `memory.mjs` failed
  from pre-existing harness staleness (predates CEL task F `94cea25c`
  ws add-attr admin-only); copied `memory-verify.mjs` with only
  `bootstrapAppSchema`-style seeding override passed: 480 writes / 40
  rounds, RSS flat 4440→4440 KB, slope 0, PG 1/1. Both workloads
  retained (steady-state 4440 KB vs independent large-frame 75.78 MiB).
  Teardown clean (all `instant_blood_gate_verify_*` DBs dropped, ports
  8942/8944/8947 free, own PIDs gone).
- Schemaops review (`ddcf8896`): live permission denial traced to
  reviewer fixture sequencing (first ws touch cached empty app; admin
  transact does not refresh stale AppDb cache). Clean rerun reproduced
  writer integration-ok and restart persistence; 153/153; same-tx
  step-order probes underway; verdict pending.
- Rooms slice 2 (`aff714a9`): stray-paren parse error fixed; two runtime
  assertion failures under probe tests; not yet pushed.
- Org-schema/authz (`6847130f`): recon of authz/restore/model and
  upstream org role strings underway; no commit yet.
- Auth-lifecycle first disjoint slice: owner to be named after schemaops
  verdict; dependency = independent verdict; base `66360a5f` own
  worktree. No PR merged/deployed; Blood 0.0.26 preserved.

### 18:15 UTC — coordinator bootstrap comparison + verifier report correction

- Coordinator 4-case comparison (`/tmp/opencode/schemaops-compare-20270101/`,
  summary `summary.md`) on fresh migrated DBs `instant_blood_gate_schemaopscompare_*`,
  ports 8952/8953: writer seed-first ordering → `integration ok` exit 0 on
  both `8c09e53b` and `6dcc26fa`; reviewer ws-touch-first ordering →
  `empty-ws-touch {"data":{"goals":[]}}` + `Permission denied: not perms-pass?`
  exit 1 on both. Confirms the reviewer live denial is a pre-existing
  stale-`AppDb`-cache fixture artifact, not a `6dcc26fa` regression. Teardown
  clean (0 compare DBs, ports free, no own PIDs).
- Verifier summary corrected: prior successful `memory.mjs` reports exist
  under `memory-smoke.json`, `memory-full.json`, `memory-postgres-48.json`;
  this head's unmodified harness still fails pre-task-F; composed run flatter
  (slope 0.0 vs 3.28 KB/round).
- Schemaops independent review verdict still pending; slices 3–8 gated on it.
  Rooms `aff714a9` still in progress (probe file + scaling tests edit, 2
  runtime failures); org-schema `6847130f` first edit in `storage_schema.blood`
  + `bootstrap_extract.sql`, no commit yet.

### 18:50 UTC — schemaops review APPROVE; rooms/org-schema published; four owners launched

- Supervisor checkpoints 18:19, 18:34 and 18:49 UTC acknowledged; cadence 15 min,
  healthy streak 0; no landing approval; no PR merged/deployed; Blood 0.0.26
  preserved.
- #23 schemaops slices 1–2 independent review `ddcf8896` **APPROVE** with
  non-blocking F1–F4 (`6dcc26fa`; 153/153 fresh uncached, native 1/1, 6/6
  focused, live/restart, same-tx 17/17; report
  `/tmp/opencode/schemaops-review-20270101/review.md`). F1 tombstoned-ident
  collisions surface as storage error on PG instead of `BadAttr` (uniqueness
  never violated; atomic) — follow-up owner schemaops slice 3 writer
  `ed330cca`; F4 same validation layer if feasible; F2 gate-binary
  non-reproducibility note (committed tree gate green); F3 cosmetic
  `attr_label` cursor-message leak. Teardown clean.
- Live permission denial attributed to pre-existing stale-`AppDb`-cache
  fixture artifact on `8c09e53b` and `6dcc26fa`; retained as existing parity
  gap.
- Rooms slice 2 `aff714a9` COMPLETE **`27b613fe`** on `feat/blood-rooms-fanout`
  (pushed, no PR): gate 126/126 (44 executed + 82 cached), integration
  phases 1/2/2.5/3/3b ok (phase 2 RSS 14 MB peak, fds 24→12), binary sha
  `4d654f5e…`, clean teardown; limitations retained (channel/reconnect,
  missed-leave).
- Org-schema `6847130f` COMPLETE **`25270187`** on `feat/blood-org-schema`
  (pushed, no PR): 8 files +1104/−13, gate 154/154 uncached, 5 native
  postgres cases, live/restart, fresh/upgrade/bootstrap/restore verified,
  binary sha `68c9cbaa…`, clean teardown; upstream 79/80 mirrored (79/80)
  with recorded deferrals; owner gate does not establish deferred triggers,
  creator/org constraint, app_members, subscriptions, restore-job FK or
  dashboard routes.
- Launched four disjoint tasks (all running at 18:50): rooms review
  `83d03fa7` (port 8950, worktree `review/rooms-27b613fe`), org review
  `ff356c6e` (port 8952, worktree `review/orgschema-25270187`), schemaops
  slice 3 + F1 `ed330cca` (port 8954, `feat/blood-schema-ops-slice3` off
  `6dcc26fa`), auth-lifecycle slice 1 `81285d20` (port 8956,
  `feat/blood-auth-lifecycle` off `66360a5f`; excludes #24 throttling/OAuth/
  #24-dependent routes; `1a93fcb4` not in base). Branch pushes and no PRs
  required; evidence dirs under `/tmp/opencode/{schemaops-slice3,auth-lifecycle-slice1}-20270101/`
  empty at 18:50.
- Open: rooms/org review verdicts pending; schemaops slices 4–8 (slice 3 in
  flight); auth mail delivery (slice 1 in flight), throttling blocked on #24,
  wrong/expired code mapping; dashboard session tokens + CLI ticket store +
  route slices; #13/#14 landing + CEL PR await user merge approval; full-stack
  composition and sustained-load/per-milestone evidence.

### 18:56 UTC — rooms slice 2 review APPROVE (`27b613fe`)

- Supervisor checkpoint 18:52 UTC (run ordinal 56) already ACKed at 18:50;
  supervisor confirmed all four assignments in registry and ledger
  `82f23df5`; cadence 15 min, healthy streak 0; no landing approval; no PR
  merged/deployed; Blood 0.0.26 preserved.
- Rooms slice 2 independent review `83d03fa7` COMPLETE: **APPROVE with
  non-blocking findings** at `27b613fe` (`review/rooms-27b613fe` clean
  detached). Report `/tmp/opencode/rooms-review-20270101/review.md`:
  126/126 uncached gate on own DB pair + port 8950; integrations live/tls/
  scaling phases 1/2/2.5/3/3b + restart ok (phase 2 RSS 14 MB peak, fds
  24→12); standalone scaling rerun ok; native postgres 37/37; scoped
  `scaling_tests` 7/7 with 5 substantive new tests; reviewer rebuild sha
  `4e5ee5d3…` vs writer `4d654f5e…` non-blocking F3 (no path embedding, tree
  gate green); limitations retained (channel/reconnect, missed-leave stale
  shadow, no TTL/persistence, oversize reduction); teardown clean.
  Findings: F1 low non-blocking no-op leave-room redundant refresh frame;
  F2/F4 informational. Rooms slice 2 merge awaits user approval.
- In flight (no poll): org-schema review `ff356c6e`; schemaops slice 3 + F1
  `ed330cca`; auth-lifecycle slice 1 `81285d20`.
- Open: org review verdict; schemaops slices 4–8; auth slice 1 result then
  wrong/expired code mapping; throttling blocked on #24; dashboard session
  tokens + CLI ticket store + route slices; #13/#14 landing + CEL PR await
  user merge approval.

### 19:04 UTC — supervisor checkpoint; org gate discrepancy attribution; overlap check

- Supervisor checkpoint 19:04 UTC ACKed/recorded: cadence 15 min, healthy
  streak 0, no user decision, ledger `74bd3a7d` verified on origin. No
  duplicate writers or idle stall. No landing/deployment/schedule action.
- Rooms slice 2 `27b613fe` confirmed independently APPROVED by `83d03fa7`
  (ledger 18:56). Limitations retained: missed-leave/no TTL, redundant
  no-op leave refresh note, writer/reviewer fingerprint difference.
- Org-schema `25270187` NOT verified: independent repeat gate 151/154 with 3
  migrated-schema StorageErrors; fresh/upgrade/refusal positive; cold serial
  passes, parallel race reproduces. Existing reviewer `ff356c6e` steered to
  compare parent `a0b6671d` vs candidate cold parallel starts on isolated
  migrated fixtures + sequential controls, capture actual Postgres error,
  give go/no-go, recommend fix owner only if branch-specific. Dashboard route
  gates must not base on `25270187` until attributed.
- Schemaops slice 3 + F1 `ed330cca` diagnosing native collision/rollback
  StorageError on fresh fixture; uncommitted edits, binary check built; no
  publish/slice-3 pass. Auth slice 1 `81285d20` has seam/consume-expiry
  changes + 9/9 focused tests, preparing commits; full gate/review open.
- Freed rooms review slot: read-only combined-head dependency/overlap check
  `2eb75ab6` launched at detached worktree `review/combined-overlap-20270101`
  (`66360a5f`), report `/tmp/opencode/combined-overlap-20270101/report.md`;
  must name next base, exclusions and verification order.
- Open: org attribution go/no-go; schemaops slice 3 pass then slices 4–8;
  auth slice 1 commits/full gate/review; combined overlap report; dashboard
  session tokens + CLI ticket store + route slices; #13/#14 landing + CEL PR
  await user merge approval; full composed multi-server/compatibility/load.

### 19:10 UTC — auth slice 1 published (`daec073c`), review dispatched; org/schemaops still in flight

- Auth-lifecycle slice 1 `81285d20` COMPLETE: pushed
  `origin/feat/blood-auth-lifecycle` at `daec073c` (2 commits, 6 files
  +489/−16 over `66360a5f`), no PR. MagicCodeMail seam (LogOnly default,
  Memory fake), send route redacted (`{"sent":true}`), hash-only at rest,
  `consume_magic_code` delete-on-attempt, 3 new tests; writer gate 150/150
  uncached + live/restart; binary 2,859,200 B sha256 `6aa6ab3e…`; teardown
  clean. Throttling blocked on #24; runtime/OAuth excluded.
- Independent auth review `b587249a` dispatched (detached
  `review/authslice-daec073c`, port 8950, own DBs, must adjudicate
  `/admin/magic_code` plaintext parity vs redaction requirement).
- In flight: org review `ff356c6e` (cold-parallel attribution steer),
  schemaops slice 3 + F1 `ed330cca`, combined overlap `2eb75ab6`.
- Open: auth review verdict; org go/no-go; schemaops slice 3 pass then 4–8;
  overlap report; dashboard prerequisites; #13/#14 landing + CEL PR await
  user approval.

### 19:28 UTC — auth slice 1 APPROVE; org-schema REJECT (40P01); slice 3 `b26d732c`; overlap report; 3 launches

- Supervisor checkpoint 19:19 UTC recorded (cadence 15 min, healthy streak 0,
  no user decision; origin ledger `46bd913b` verified). No landing,
  deployment or schedule action; no PR merged; Blood 0.0.26 preserved.
- **Auth-lifecycle slice 1 `daec073c` independently APPROVED** (`b587249a`,
  non-blocking F1–F5): 150/150 uncached + live/restart, repo-wide native
  postgres 65/65, focused 4/4, binary 2,859,200 B sha `6aa6ab3e…`
  three-way match, teardown clean. Diff 6 files +489/−16, 2 linear commits,
  no PR. F1: `/admin/magic_code` plaintext is pre-existing/admin-gated/
  upstream-admin parity and outside send-route redaction scope (decision
  record); F2 sender constants differ from upstream defaults (future
  provider layer); F3 `LIMIT 1` parity; F4 dispatch env var
  (`INSTANT_BLOOD_DB_URL`) + stale 39 count corrected; F5 failed send keeps
  stored code (upstream parity). #24 throttling genuine exclusion; runtime/
  OAuth/guest/wrong-expired mapping remain.
- **Org-schema `25270187` independently REJECTED / NO-GO** (`ff356c6e`):
  reproducible PostgreSQL 40P01 bootstrap deadlock on pre-org/migrated DBs
  from the two `ALTER TABLE apps` statements at `storage_schema.blood:581-582`
  (commit `60f77513`: filler holds advisory lock 742019385113 and wants
  AccessExclusiveLock on `apps`; waiters hold AccessShareLock on `apps` from
  readiness `EXISTS (SELECT 1 FROM apps …)` and wait on advisory lock).
  Reviewer cold gate 152/154 and 151/154 (3 migrated-schema StorageErrors).
  Attribution: parent `a0b6671d` cold parallel 5/5 PASS + serial 2/2;
  candidate cold parallel 3/3 FAIL + serial 2/2; candidate minus
  `storage_schema.blood:581-582` cold parallel 3/3 PASS. All other work
  verified correct (79/80 parity, authz fail-closed, org restore
  exactly-one-of, freshness/upgrade/refusal/survival, 26-condition
  orgs_ready, binary sha `68c9cbaa…` matches). Finding 2 wording
  (early-return claim, stray `orgs_ready` table) + `validate_restore` error
  nit. Teardown clean (7 fixtures dropped, port 8952 free). Dashboard route
  gates stay OFF this head. **Fix owner `2203dcb4`** (original slice writer,
  `feat/blood-org-schema`, port 8950 / `instant_blood_gate_orgfix_*`) with
  parallel cold-open regression and positive concurrent cold-open evidence
  both for already-shaped migrated DBs and genuinely old Blood DBs needing
  the ALTERs; fresh independent recheck after publish.
- **Schemaops slice 3 + F1/F4 `b26d732c`** published by `ed330cca` on
  `feat/blood-schema-ops-slice3` (2 commits off `6dcc26fa`, 6 files +669/−51,
  no PR): 159/159 uncached + live/restart, focused in-memory 5/5, native
  postgres 2/2, binary 2,878,464 B sha `83e13f6e…`, teardown clean. Restore-
  attr (`model.blood:336/349/377`, `transact.blood:485/173-179`), F1
  tombstone load (`storage.blood:155-156`, `admin.blood:248` live gate), F4
  ident self-pair (`model.blood:450-455`). Slices 4–8 + F3 not implemented.
  **Independent review dispatched `2d5d9d53`** (detached
  `review/slice3-b26d732c`, port 8948 / `instant_blood_gate_slice3review_*`)
  — not eligible for composition until verdict.
- **Combined-head overlap check `2eb75ab6`** report
  `/tmp/opencode/combined-overlap-20270101/report.md`: named base `66360a5f`;
  next stack org `25270187` → sops `6dcc26fa` (both clean vs base and each
  other; org contains `43c9379c`); exclusions rooms/scaling/TLS/rate-limit/
  streams/sync/dash-authz; optional auth `daec073c` 4th; verification order
  ports 8940/8946/8947, DBs `instant_blood_gate_{test,mig_test}`; GATE_PLAN
  stale vs ledger; port drift 8948–8952. 19:19 guidance: do not follow
  org-first order until deadlock fix independently verified; rooms writer
  completed (report's active-writer claim stale).
- **Schemaops slice 4 required-validation writer `5ac745aa`** launched on new
  branch `feat/blood-schema-ops-slice4` (worktree
  `feat/blood-schema-ops-slice4` off `b26d732c`, port 8954 /
  `instant_blood_gate_slice4_*`): commit-time required validation + 5 exact
  in-memory tests + `schema_ops_postgres_required_commit_rollback_keeps_tx_id`;
  slices 5–8/F3 out of scope; no PR/merge.
- **19:34 UTC supervisor checkpoint observed**; launched independent
  auth-lifecycle stock/isolation/RSS verifier `3ae2ff8b` (test-only, async,
  target `opencode/aistack/coding-pro`) in detached clean worktree
  `review/authverify-daec073c` at `daec073c`, binary sha `6aa6ab3e…`
  (2,859,200 B), fence ports 8952/8956/8958 + DBs
  `instant_blood_gate_verifyauth_*`, evidence
  `/tmp/opencode/verify-authlifecycle-daec073c/`; no source edits. Result
  pending.
- **Schemaops slice 3 + F1/F4 independent review `2d5d9d53` COMPLETE:
  APPROVE at `b26d732c`** (zero blockers; report
  `/tmp/opencode/slice3-review-20270101/review.md`). Independent gate
  159/159 uncached + live/restart, focused 5/5 in-memory, native 2/2,
  repo-wide native sweep 64/64, binary 2,878,464 B sha `83e13f6e…`
  byte-identical to writer (prior F2 resolved), E2E adversarial probe
  12+ scenarios (F1/F4/restore/schema-doc) all correct, teardown clean.
  Non-blocking: F3 deferred, N1–N4 cosmetic/pre-existing. Slice 3
  `b26d732c` eligible for composition; slices 4–8 still open.
- In flight (no poll): org fix `2203dcb4`, slice-4 writer `5ac745aa`,
  auth verifier `3ae2ff8b`.
- Open: org fix + re-review; slice-3 verdict; slices 4–8; next composition
  dispatch after org fix verified + slice-3 review; auth remaining
  (throttling blocked on #24, runtime/OAuth); dashboard prerequisites
  (session tokens, CLI ticket store, routes); #13/#14/#28 and CEL PR landing
  await user merge approval; full composed multi-server/compat/load.

### 19:45 UTC — auth-lifecycle verifier `3ae2ff8b` COMPLETE: Suite 1 FAIL (deliberate 500), Suites 2/3 PASS

- **Auth-lifecycle `daec073c` stock/isolation/RSS verifier `3ae2ff8b`
  COMPLETE** at `daec073c` (binary sha `6aa6ab3e…`, 2,859,200 B; report
  `/tmp/opencode/verify-authlifecycle-daec073c/summary.md`). **Suite 1 stock
  `compare-magic.mjs` FAIL** on dispatched `failed:false` criterion: exit 1,
  30 rows, 29/30 identical to `66360a5f`, sole differing row index 13
  `send_magic_code sendMagicCode via SDK` HTTP 500 `failed to send magic
  code` (`ok:false` 13 vs 12). Root cause: `873242bc` routes send through
  `MagicCodeMail.LogOnly` default (no I/O, reports failure → static 500,
  `server.blood:1133-1142`, `auth.blood:533-671`); documented deliberate in
  `PROGRESS.md:474-475`/`specs/auth.md:103` (code-free send shape, stored
  code retained, no leak). Not a harness error; stock expectation/reference
  is stale if deliberate 500 is accepted. **Suite 2 isolation PASS** 68/68
  (IDs identical to reference `2027-01-01T16-41-12`, magic-code 10/10,
  cap-framing 4/4, 0 cross-tenant, 0 conns after cleanup, RSS peak/end 5.0
  MiB). **Suite 3 memory PASS** via documented seed-only copy: 480 updates/
  40 rounds, slope 0.0 KB/round, PG conns 1/1 (unmodified `memory.mjs`
  exit 1 task-F staleness, unchanged). Teardown clean (0 verifyauth DBs,
  ports 8952/8956/8958/8948 free, still-binary sha unchanged, worktree clean
  at `daec073c`).
- **Adjudication open**: `daec073c` left untouched (no auth edits/harness/
  reference changes). Slice owner to decide harness/reference update vs
  code change. Auth slice 1 remains APPROVED but NOT fully green on stock
  gate; optional 4th composition merge gated on this decision.
- In flight (no poll): org fix `2203dcb4` (dirty in `feat/blood-org-schema`),
  slice-4 writer `5ac745aa` (dirty in `feat/blood-schema-ops-slice4`).
- Open: org fix + independent recheck; slice-3 verdict complete (APPROVE);
  slice 4 review after publish; slices 5–8 + F3; next composition dispatch
  after org fix verified; auth adjudication + remaining auth (throttling
  blocked on #24, runtime/OAuth); dashboard prerequisites; #13/#14/#28 and
  CEL PR landing await user merge approval; full composed multi-server/
  compat/load.
