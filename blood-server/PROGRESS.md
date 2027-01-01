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
| 1 | Durable Postgres storage, backups and restore | `specs/storage.md` | storage subagent | complete; merged in PR #2 (`57a490e4`) |
| 2 | Remaining InstaQL and transactions (`$fields`, cursors, aggregates, ordering, cascade deletes, schema changes, indexing) | `specs/instaql-tx.md` | TBD | partial on main (query options PR #3, tx modes #6, lookup refs #8, deep merge #9, cursors #10); aggregate `count` in open PR #12; cascade deletes, schema changes, indexing missing |
| 3 | Auth (magic codes, guests, OAuth, refresh tokens) | `specs/auth.md` | TBD | partial on main (refresh-token `init` PR #5); admin tokens in open PRs #13/#15; magic codes, guests, OAuth, revocation missing |
| 4 | CEL permission rules on every query/write | `specs/permissions.md` | TBD | implementation only on pushed branch `feat/blood-cel-permissions` (`4d8879d4`), no PR, queued on #13/#14; main has no rule enforcement |
| 5 | Admin HTTP API and dashboard routes | `specs/admin-api.md` | TBD | `/admin/*` in open PR #13 (perm checks default-allow until CEL); `/dash/*` and backup/restore routes missing |
| 6 | File storage, presence, rooms, streams, sync tables | `specs/realtime-files.md` | TBD | rooms/presence merged PR #4; file storage open PR #14; sync tables open PR #15; streams missing; no S3/sweeper/`$files.url` |
| 7 | TLS, multi-app isolation, rate limits, multi-core handling | `specs/ops-hardening.md` | TBD | TLS open PR #16; scaling slice 1 spec-only on local unpushed `feat/blood-scaling` (`d37a2d85`); rate limits, `/ready`, multi-core missing |

All seven area specs are in `blood-server/specs/`. Implementation order: M1 first;
then M2/M3/M6 in parallel; M4 after M3; M5 after M1+M3; M7 last.

## Parity coordination snapshot (2027-01-01)

Detailed done / in-open-PR / missing inventory and test counts live in
[`PARITY.md`](PARITY.md). Baseline `origin/main` `788e7963`; Blood pinned `0.0.26`.

Merged into `main` (PRs #1–#10): core rewrite `e510b3e0`; M1 storage/backup/restore
`57a490e4`; query options `fa6b88f4`; rooms/presence `f6cf2374`; refresh-token
`init` `788e7963`; tx modes `85af2ec2`; lookup-ref tx `2fa81c23`; deep merge
`a9f0299f`; query cursors `346125c6`.

Open PRs against `main` (not merged; never count as available):

| PR | Branch `@` head | Scope | Spec |
|---|---|---|---|
| #11 | `docs/blood-phase3-progress@be95b280` | Docs only: merged-PR ledger, checkoffs | — |
| #12 | `feat/blood-server-rewrite@7f90f41e` | InstaQL `aggregate: "count"`, admin-only | `specs/phase3-aggregates-count.md` |
| #13 | `feat/blood-admin-api@938320c2` | `/admin/*` routes, `app_admin_tokens` | `specs/phase3-admin-api.md` |
| #14 | `feat/blood-file-storage@0a92ce05` | `$files` catalog, `/storage/*`, Postgres blobs | `specs/phase3-file-storage.md` |
| #15 | `feat/blood-sync-tables@c7f57285` | Sync tables ops, admin sessions via `__admin-token` | `specs/phase3-sync-tables.md` |
| #16 | `feat/blood-tls@7eebfa1b` | TLS listener on `SSL_PORT`, `integration/tls.mjs` | `specs/phase3-tls.md` |
| #17 | `docs/blood-load-evidence@e65451a2` | Docs only: independent sustained-load evidence | `LOAD_EVIDENCE.md` |
| #18 | `docs/blood-pr-review@606ebd41` | Docs only: phase 3 PR review and blockers | `reviews/phase3-pr-review.md` |
| #19 | `docs/blood-parity-inventory@7e83dd8e` | Docs only: parity inventory, progress ledger | `PARITY.md` |
| #20 | `feat/blood-cascades@13268221` | `on-delete` cascades, ref-aware attr schema, backup/restore cascade policy preservation | `specs/instaql-tx.md` |
| #21 | `docs/blood-dashboard-contract@73f146a9` | Docs only: dashboard route/client contract | `DASHBOARD_CONTRACT.md` |
| #22 | `docs/blood-combined-gate@05d6216b` | Docs only: combined-head integrated gate plan | `GATE_PLAN.md` |
| #23 | `docs/blood-schema-ops-spec@ce8050c4` | Docs only: schema ops + indexing contract | `specs/phase3-schema-ops.md` |

Branches without a PR: `feat/blood-cel-permissions@4d8879d4` (pushed, no PR,
tasks A–G plus local merges of #13/#14, queued on both merging);
`feat/blood-scaling@d37a2d85` (local only, stacked on TLS, unpushed, adds only
`specs/phase3-scaling.md`); empty local branches at `main`: `feat/blood-auth-parity`,
`feat/blood-rate-limit`, `feat/blood-query-parity`, `feat/blood-streams`,
`feat/blood-aggregates-count`, `docs/blood-pr-review`.

### Active parallel streams and dependency gates

| Stream | Branch / base | Task / delegate | Status and dependency |
|---|---|---|---|
| Parity inventory | `docs/blood-parity-inventory` (PR #19) | `b409f1f6` (completed `64f47362`) | Open PR #19, docs only |
| Load evidence | `docs/blood-load-evidence` (PR #17) | completed `e65451a2` | Open PR #17, docs only |
| PR review | `docs/blood-pr-review` (PR #18) | `a222a4fb` (completed `606ebd41`) | Open PR #18; blockers assigned to fix delegates below; independent re-review required on corrected heads |
| PR #13 fix (admin auth, impersonation, body cap) | `feat/blood-admin-api` (PR #13) | `8ccbef21` | Active; **first merge gate** passed on exact head `0032b9e8` (gate 123/123, integration + restart ok, port 8922, DBs `instant_blood_admin_verify_test`/`_mig_test`); token required on all `/admin/*` routes, impersonation fail-closed until CEL. Remaining scope: bounded admin JSON body cap (`INSTANT_BLOOD_MAX_HTTP_BODY_BYTES`), non-empty POST `/admin/schema`, stock admin tx step translation (`update`/`create`/`delete`/`link`); focused tests + full gate on new head, then independent re-review |
| PR #14 fix (storage body cap, delete tx history) | `feat/blood-file-storage` (PR #14) | `21356d6a` (fresh owner; replaces cancelled `37269c80`) | Active; shares `INSTANT_BLOOD_MAX_HTTP_BODY_BYTES` semantics with #13 and ops `958f4de5`; body cap before buffering (final cap = min env cap, `FILE_STORAGE_MAX_BODY` 16 MiB), Content-Length/duplicate/invalid pre-checks, inbound cap, `$files` delete via tx/plan path with tx history/refresh/response tx id, `sf_has_column` comment check, TWO focused postgres tests; port 8923 DBs `instant_blood_storage_fix_*`; then re-review |
| PR #15 fix (bounded sync lifecycle/history) | `feat/blood-sync-tables` (PR #15) | `a3b458e5` (fresh owner; replaces cancelled `4c419010`) | Active; bounded `sync_subs` per app/session/global + deterministic rejection, bounded per-app `tx_log` via `INSTANT_BLOOD_MAX_TX_LOG_ENTRIES` with oldest-trim + earliest-retained + resync-required, remove session subs on disconnect, fix push scope comment + same-app cross-session test, ONE focused postgres test; port 8924 DBs `instant_blood_sync_fix_*`; then re-review |
| Scaling (NOTIFY refresh) | `feat/blood-scaling` stacked on `feat/blood-tls` | `575c560b` (cancelled, spec only `d37a2d85`) → `18ac6cf4` (fresh owner) | Active; implementation slice 1 only; rooms/presence cross-process fan-out is next task after slice 1 |
| Auth parity (magic codes) | `feat/blood-auth-parity` from `main` | `7bd263ef` (cancelled, no diff) → `75aee323` (fresh owner) | Active; magic-code send/verify slice first; OAuth, admin tokens, revocation queued after |
| Streams (`StreamStore`) | `feat/blood-streams` from `main` | `c1b33c8f` (cancelled, no diff) → `9a3e0ece` (fresh owner) | Active; bounded `StreamStore` + lifecycle first |
| Ops hardening (rate limits + `/ready`) | `feat/blood-rate-limit` from `main` | `958f4de5` (limiter), `4211809e` (wiring; replaced failed `1b2e08fa`) | Active; owns `INSTANT_BLOOD_MAX_HTTP_BODY_BYTES` global default coordinated with #13/#14 fixes; limiter committed `09da085c` |
| M2 cascades + ref-aware attrs | `feat/blood-cascades` (PR #20) | `748e8c59` (completed `6efd94aa`); independent gate 123/123 passed; review `e8844bfc` (`b657bea6`, approve with nits, tied to `6efd94aa`) | Open PR #20; head `13268221` is reviewed and tested on its published head (review `2567a270` approve, gate 124/124 port 8927) and remains **open** for user merge; original approval stays tied to `6efd94aa`; migration-enum restore round-trip coverage is an explicit follow-up |
| Cascade backup/restore recovery | `feat/blood-cascades` (PR #20 head `13268221`, from `6efd94aa`) | `57c2caa1` (completed `13268221`); new-head review `2567a270` (completed `5de0c2ae`, approve) | PR #20 head `13268221` (`fix(blood): preserve cascade policies in backup restore`, +196-line postgres round-trip regression); independent gate on exact head 124/124 (port 8927); review file `reviews/pr20-cascades-recovery-review.md` on `docs/review-pr20-cascades-recovery`; review comment posted |
| Schema/indexing contract | `docs/blood-schema-ops-spec` (PR #23) from `main` | `62194093` (completed `ce8050c4`) | Open docs PR #23; implementation depends on contract + merged #13/#14 |
| Combined-head gate plan | `docs/blood-combined-gate` (PR #22) from `main` | `661cad0c` (completed `2f4d9e2c`); orchestration reconcile `5526725a` | Open docs PR #22 (`GATE_PLAN.md`); §8 current state, §10 CEL tracking + owners |
| CEL permissions | `feat/blood-cel-permissions@4d8879d4` | completed, no PR | Blocked on user merging PRs #13/#14 |
| Dashboard contract inventory | `docs/blood-dashboard-contract` (PR #21) | `01db54f9` (completed `73f146a9`) | Open docs PR #21, read-only route/client contract doc while #13 is fixed |
| Dashboard implementation | none | unowned | Wire parity only for now; `/dash/*` routes not started |
| App isolation / integrated testing | combined-head gate | orchestration stream | Covered by `GATE_PLAN.md` gate matrix; runs after stream PRs land |

### Parity gap matrix (M1–M7)

| Milestone | On main | In open PR / branch | Still missing | Suggested next slice |
|---|---|---|---|---|
| M1 storage/backup/restore | complete as scoped (PR #2) | — | full migration chain, WAL, production triggers, backup workers, RDS clone, live upstream differential | hardening items belong with M7 |
| M2 InstaQL/tx | options/`last`, cursors, tx modes, lookup refs, deep merge | count aggregate (#12, admin-only); cascade `on-delete` + ref-aware attrs (#20, approved with nits) | cascade backup/restore recovery (in progress); schema ops (`update-attr`, soft-delete/restore-attr, required validation); indexing jobs (`IndexState`); contract PR #23 | finish cascade backup/restore round-trip; then schema ops; then indexing jobs |
| M3 auth | refresh-token `init` (#5) | admin token verify (#13 HTTP, #15 `init`) | magic codes, signup, guests, OAuth, token management | auth parity slice on `feat/blood-auth-parity` (magic codes + guests + signup) |
| M4 CEL rules | none (session `AuthContext` placeholder only) | `feat/blood-cel-permissions` branch, no PR (queued on #13/#14) | merged rules enforcement; `ref`, `rateLimit`, `matches`, rule-wheres pushdown, `rule_versions`, `/dash` rules, tx rule params | merge #13/#14, rebase CEL onto `main`, open PR |
| M5 admin API/dashboard | none (`/health`, WS only) | `/admin/*` (#13, perm checks default-allow) | `/dash/*` routes, backup/restore HTTP surface, merged admin API | land #13 then add `/dash/*` backed by existing modules |
| M6 files/rooms/streams/sync | rooms/presence (#4) | file storage (#14), sync tables (#15) | streams, `$files.url` query injection, S3 backend, sweeper, merges | land #14/#15; then `StreamStore`; then presign + sweeper |
| M7 TLS/isolation/limits/scaling | single-threaded app-scoped storage; `/health` | TLS (#16); scaling slice 1 spec only (local `feat/blood-scaling`) | rate limits, `/ready`, multi-core workers, cross-process refresh impl, clustering | land #16; push scaling and implement slice 1; rate limits; `/ready` |

### Test inventory and verification gaps

- `main`: 116 unit tests (33 Postgres-tagged) across 12 `*_tests.blood` files;
  `scripts/test.sh` runs all 124 upstream migrations on the migration DB, `blood
  test`, release build, in-memory `integration/live.mjs`, then Postgres
  `integration/restart.mjs`.
- Per-branch totals (relative to `main`, unmerged): #12 119; #13 122; #14 120;
  #15 120; #16 119 (plus `integration/tls.mjs`); CEL branch 139; scaling branch
  none (spec only). Full table in `PARITY.md`.
- `integration/memory.mjs` is not run by `scripts/test.sh`; README reports 0.0
  KB/round slope with mimalloc preload (8+32 rounds), and PR #17's
  `LOAD_EVIDENCE.md` reports 3.28 KB/round without mimalloc (8+48 rounds), max 1
  Postgres connection in both.
- Gaps: no live upstream Clojure/Aurora differential harness; no load evidence for
  TLS, admin/storage routes, sync tables, CEL, multi-core, or scaling/NOTIFY; no
  integration coverage on main for streams, sync, files, rate limits, or scaling.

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
  Merged in PR #3 (`fa6b88f4`). Cursors (`after`/`before`/`afterInclusive`/
  `beforeInclusive`) merged in PR #10 (`346125c6`); aggregates remain unsupported
  on `main` (only `aggregate: "count"` in open PR #12 `7f90f41e`, admin-only).
  Unknown-option and nested-offset validation match upstream messages.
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

- [x] **Transaction create/update modes** (done: PR #6 merged at `85af2ec2`; spec
  `blood-server/specs/transaction-modes.md`) — validate create/update modes before
  writes in `transact.blood`.
- [x] **Lookup-ref transactions** (done: PR #8 merged at `2fa81c23`; spec `blood-server/specs/lookup-ref-tx.md`) — queued after PR #6 merges because both touch
  `blood-server/transact.blood`. On `main`, a client lookup-ref create fails with
  `storage error: StorageError.Codec { message: invalid uuid length }`, and a
  lookup-ref update reports success but rewrites the entity's id value to the
  lookup array. Fix lookup-ref create/update resolution and persistence, and add
  unmodified `@instantdb/core` regression coverage.
- [x] **Recursive deep merge** (done: PR #9 merged at `a9f0299f`; spec
  `blood-server/specs/deep-merge.md`) — recursive object merge in
  `deep-merge-triple`.
- [x] **InstaQL query cursors** (done: PR #10 merged at `346125c6`; spec
  `blood-server/specs/phase2-query-cursors.md`) — `before`/`after` cursors and
  cursor-aware `pageInfo`.
- [ ] **Open PRs #12–#17** — aggregate `count` (`7f90f41e`), admin API
  (`938320c2`), file storage (`0a92ce05`), sync tables (`c7f57285`), TLS
  (`7eebfa1b`), load evidence (`e65451a2`). Not merged; see `PARITY.md`.
- [ ] **CEL permissions** — pushed branch `feat/blood-cel-permissions@4d8879d4`,
  no PR, queued on #13/#14 merging. Not merged.
- [ ] **Scaling slice 1** — spec only on local unpushed `feat/blood-scaling@d37a2d85`
  (stacked on TLS). No code or tests.
- [x] cascade `on-delete` + ref-aware attrs + backup/restore policy round-trip (PR #20 head `13268221`, independently reviewed `2567a270` approve); [ ] schema migrations, indexing jobs (contract PR #23, implementation unowned)
  (`feat/blood-auth-parity`, `feat/blood-streams`, `feat/blood-rate-limit`,
  `feat/blood-query-parity` are empty local branches); `/dash/*` routes; streams;
  frame remaining missing gaps from the M1–M7 matrix above.
