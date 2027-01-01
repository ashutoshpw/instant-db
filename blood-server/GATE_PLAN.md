# Blood Phase 3 combined-head gate plan

Status: plan only (no merges, no gate run). Base: `origin/main` `788e7963`.
Scope: docs-only; source/tests untouched. Reconciled 2027-01-01 with open PRs #19–#21
and in-flight PR #13–#15 fix delegates; §8 is the current-state table.

## 1. Purpose and scope

One integrated combined-head gate after all Phase 3 Blood streams land, proving the
union on one fresh Postgres DB set with unmodified `@instantdb/core`/`@instantdb/admin`.
Streams, heads at first inspection (current state and PR links in §8):

| Stream | Branch | Head | Contribution |
| --- | --- | --- | --- |
| #11 docs | `docs/blood-phase3-progress` | `be95b280` | `PROGRESS.md` ledger |
| #12 aggregates | `feat/blood-server-rewrite` | `7f90f41e` | `aggregate: "count"` (admin-only) |
| #13 admin API | `feat/blood-admin-api` | `938320c2` | `/admin/*`, `admin.blood`, `app_admin_tokens`, body framing |
| #14 storage | `feat/blood-file-storage` | `0a92ce05` | `$files`, `/storage/*`, blobs |
| #15 sync | `feat/blood-sync-tables` | `c7f57285` | `start-sync`/`resync-table`/`remove-sync`, `sync_subs`/`tx_log` |
| #16 TLS | `feat/blood-tls` | `7eebfa1b` | `SSL_PORT`, `INSTANT_BLOOD_TLS_*`, `tls.mjs` |
| #17 load docs | `docs/blood-load-evidence` | `e65451a2` | `LOAD_EVIDENCE.md` |
| #18 review docs | `docs/blood-pr-review` | `606ebd41` | `phase3-pr-review.md` blockers/order |
| #19 parity docs | `docs/blood-parity-inventory` | `7e83dd8e` | `PARITY.md`, README/PROGRESS |
| #20 cascades | `feat/blood-cascades` | `13268221` | `on-delete` cascades, ref-aware attr schema, backup/restore cascade policy preservation |
| #21 dashboard contract | `docs/blood-dashboard-contract` | `73f146a9` | `DASHBOARD_CONTRACT.md` inventory (docs only) |
| Pending CEL | `feat/blood-cel-permissions` | `4d8879d4` | CEL rules storage/endpoints/enforcement, `$files` seam |
| Scaling | `feat/blood-scaling` (on TLS) | `d37a2d85` | Spec only; NOTIFY fan-out slice, rooms slice 2 later |
| Auth parity | `feat/blood-auth-parity` | `788e7963` (empty) | Magic codes, guests, signup, OAuth later, revocation |
| Streams | `feat/blood-streams` | `788e7963` (empty) | Consumer streams |
| Ops | `feat/blood-rate-limit` | `788e7963` (empty) | 429/`Retry-After`, `GET /ready` |
| Cascades | `feat/blood-cascades` | `788e7963` (empty) | `on-delete` cascades |

## 2. Integration sequence and conflicts

Recommended merge order: **#11 → #12 → #13 → #14 → #15 → #16**, with #20 cascades and
#21 doc and the other independent streams (auth parity, streams, rate-limit) rebased
on main and merged as they land; CEL after #13/#14 merge and rebase; scaling rebases
on TLS/main when slices land. #12→#15 overlap protocol/model; #13→#15 share
`app_admin_tokens` DDL; CEL depends on #13/#14; #16 lands last to avoid rebasing the
largest `server.blood` change. Docs merge any time; reconcile `PROGRESS.md`/`README.md`
last. #13/#14/#15 corrected heads must carry focused regression tests and pass an
independent re-review before any merge recommendation. CEL local composition on the
corrected #13/#14 heads may be prepared on a separate branch but is tracked separately
from landing approval (see §10).

Combined-head assembly (orchestrator only, not executed here): create one integration
branch from the then-current `origin/main`, merge each PR head in the order above
keeping all features (CEL after #13/#14), rebase scaling onto the combined TLS/main
head and auth/streams/rate-limit/cascades once non-empty, then run this gate once.
Individual PRs stay unmerged until it passes (see §9).

Expected cross-stream conflicts:

- `server.blood`: dispatch for `/admin/*` (#13), `/storage/*` (#14), `/ready`/rate
  limit, `/admin/rules` + CEL hooks, TLS (#16), sync frames (#15).
- `protocol.blood`: `HandleResult`, `handle_message_with_storage`, `handle_init`
  admin token/sync (#15), CEL, streams, aggregates (#12).
- `storage.blood`/`storage_tx.blood`: attr columns, `TripleKey.t`, rule checks.
- `model.blood`: `Attr` fields, `Store` maps (`sync_subs`, `tx_log`, CEL caches).
- `storage_schema.blood`: duplicate `app_admin_tokens` DDL (#13/#15), `$files`/
  blobs (#14), `rules` (CEL), bootstrap/migration order.
- `admin.blood`/`storage_files.blood`: CEL edits #13/#14 files.
- `scripts/test.sh`: TLS port/env vs rate-limit/stream/scaling wiring;
  `package.blood`/lock: TLS deps, regenerate lock; docs reconcile last.

## 3. Gate matrix and exact commands

Allocated ports (no overlap with defaults 8888/8889, test 8899, load 8918, per-PR
8893/8904/8913/8919): **8940–8959** — primary HTTP `8940`, TLS `8941`, scaling A
`8942`/TLS `8943`, scaling B `8944`/TLS `8945`, restart `8946`, memory `8947`.
DBs: `instant_blood_gate_{test,mig_test,memory,scaling,scaling_mig_test}`; restore
reuses `gate_test`. Postgres connection:
`postgres://instant_blood:instant_blood@127.0.0.1:5433`.

Environment block (fresh shell):

```sh
cd blood-server
export PATH="$HOME/.blood:$HOME/.blood/bin:$PATH"
export BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18
export PG=postgres://instant_blood:instant_blood@127.0.0.1:5433
export INSTANT_BLOOD_DB_URL="$PG/instant_blood_gate_test?sslmode=disable"
export INSTANT_BLOOD_MIG_DB_URL="$PG/instant_blood_gate_mig_test?sslmode=disable"
export INSTANT_BLOOD_PORT=8940
# SSL_PORT=8941 inline per server/test.sh; never export TLS envs (leak into restart.mjs).
```

1. **Fresh DBs** (`test.sh` also drops/recreates the migration DB from
   `INSTANT_BLOOD_MIG_DB_URL` and replays `../server/resources/migrations/*.up.sql`):

```sh
for db in instant_blood_gate_test instant_blood_gate_mig_test instant_blood_gate_memory instant_blood_gate_scaling instant_blood_gate_scaling_mig_test; do
  psql "$PG/postgres" -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS $db WITH (FORCE)" -c "CREATE DATABASE $db"
done
```

2. **Unit + release build + baseline integration** (`scripts/test.sh`: `blood test`,
   `blood build --release -o instant-blood`, in-memory server on
   `$INSTANT_BLOOD_PORT` with TLS on `$SSL_PORT`, `live.mjs`, `tls.mjs`, then
   `restart.mjs` against Postgres; `@tag("postgres")` tests need migrated DB):

```sh
INSTANT_BLOOD_RESTART_PORT=8946 ./scripts/test.sh
```

   Pass: `blood test` 0 failed/refused; `tls.mjs` and `restart.mjs` exit 0.

3. **Postgres-backed integration sequence** (do NOT set `INSTANT_BLOOD_IN_MEMORY`;
   start release binary with TLS envs, wait for `/health` on `8940` and `/ready`):

```sh
INSTANT_BLOOD_PORT=8940 SSL_PORT=8941 \
  INSTANT_BLOOD_TLS_CERT="$PWD/testdata/tls/cert.pem" \
  INSTANT_BLOOD_TLS_KEY="$PWD/testdata/tls/key.pem" ./instant-blood &
# wait: curl -sf http://127.0.0.1:8940/health && curl -sf http://127.0.0.1:8940/ready
cd integration
INSTANT_BLOOD_PORT=8940 node live.mjs
SSL_PORT=8941 node tls.mjs
INSTANT_BLOOD_RESTART_PORT=8946 node restart.mjs    # writes, restarts gate_test
INSTANT_BLOOD_DB_URL="$PG/instant_blood_gate_memory?sslmode=disable" \
  INSTANT_BLOOD_MEMORY_PORT=8947 INSTANT_BLOOD_MEMORY_WARMUP=8 \
  INSTANT_BLOOD_MEMORY_ROUNDS=48 INSTANT_BLOOD_MEMORY_GOALS=12 \
  INSTANT_BLOOD_MEMORY_REPORT=/tmp/opencode/gate-memory-report.json \
  node memory.mjs
```

   New-stream checks: rate-limit burst returns 429 + `Retry-After` and `/ready`
   stays 2xx; stream subscribe/receive/close; cascade delete removes children
   (no orphans); auth magic-code/guest/signup/refresh; CEL denies non-admin
   query/transact with upstream errors, admin bypasses; `/admin/query` aggregate
   count; sync `start-sync`→updates→`resync-table`→`remove-sync`.

## 4. Unmodified upstream packages

Never patch/fork/vendor-edit `@instantdb/core` or `@instantdb/admin`.
`integration/package.json` pins only `@instantdb/core@1.0.67` and
`fake-indexeddb@6.0.0` (`@instantdb/admin` absent). Install the stock matching
version into the harness/temp dir without editing package sources:

```sh
cd blood-server/integration
npm install --no-save @instantdb/admin@<matching-version>
node -e "console.log(require('./node_modules/@instantdb/core/package.json').version)"
git -C ../.. status --porcelain -- blood-server/integration/package.json blood-server/integration/package-lock.json
```

| Check | How (stock behavior, no package edits) | Pass |
| --- | --- | --- |
| init/refresh auth | `live.mjs`, auth-parity flow; core `init` with refresh token | init-ok, refresh, query |
| transact/query/deep-merge/pagination | `live.mjs` | exit 0 |
| aggregates count | admin session + core query `aggregate: "count"` | count matches; non-admin denied |
| sync tables | stock core `_syncTableExperimental` + admin token | snapshot, updates, resync, stop |
| storage upload/download | stock core upload + `/storage/*` signed URL/consume | round trip; 403/413/503 |
| admin API | stock `@instantdb/admin` query/transact/schema; `asEmail`/`asToken`/`asGuest` headers | routes work, auth required, impersonation enforced |
| CEL perms | stock core non-admin query/transact against rules | per-rule allow/deny; admin bypass |
| TLS | `tls.mjs` (`NODE_TLS_REJECT_UNAUTHORIZED=0`), wss round trip | exit 0, plaintext dropped |
| restart persistence | `restart.mjs` | goal persisted after restart |
| cascade/delete | stock core delete + query children | children removed per spec |

## 5. Restart/restore evidence

- `restart.mjs` goal persistence: write via unmodified core, kill server, restart
  same DB/port/app, verify query/live subscription. CEL branch seeds app/admin
  token/schema via psql + `/admin/transact`; run modified script, record goal id.
- Backup zip restore: `blood test` covers `migrations_compat_tests.blood`
  `restore_app` on `zeneca-backup.zip` plus `backup_tests`/`restore_tests`; all
  assertions pass (attrs, idents, triples, failure rollback, blobs).
- Cascade snapshot: restoring a pre-delete snapshot restores children with no
  dangling links; app isolation holds.
- Readiness/restart: poll `/ready` + `/health` on plain/TLS listeners (non-2xx
  until DB/migrations ready); same TLS cert/key/`SSL_PORT` reused, plaintext dropped.

## 6. Two-process scaling behavior

Start two release binaries sharing `instant_blood_gate_scaling` with Postgres
NOTIFY envs (in-memory + channel must fail startup):

```sh
# A: INSTANT_BLOOD_PORT=8942 SSL_PORT=8943
# B: INSTANT_BLOOD_PORT=8944 SSL_PORT=8945
# both: INSTANT_BLOOD_DB_URL="$PG/instant_blood_gate_scaling?sslmode=disable"
#       INSTANT_BLOOD_PG_NOTIFY_CHANNEL=blood_gate_notify
#       INSTANT_BLOOD_PROCESS_ID=<distinct per process>  (or random per startup)
```

Checks: subscriber on B gets `refresh-ok` after transact on A; same-app only;
self-echo suppressed via `INSTANT_BLOOD_PROCESS_ID`; malformed/oversized NOTIFY
ignored; pg connections/process = baseline + listener + per-request (no leak or
backoff loop); no cross-app/process talk. Rooms/presence/broadcast is slice 2.
Adapt `restart.mjs` spawn/probe in a copy; do not modify `restart.mjs`.

## 7. Per-milestone load/RSS evidence

Baseline (`LOAD_EVIDENCE.md`, `788e7963`): 8 warmup + 48 rounds, 12 goals/round,
672 writes; RSS start 3748 KB, peak/HWM 3920 KB, growth 172 KB, slope 3.28
KB/round, pg connections max 1. Thresholds: growth ≤12 MB (or 25% baseline),
slope <160 KB/round, pg max ≤ baseline+1, no connection leak, RSS settles after
clients close, `memory.mjs` exit 0. Labels follow this gate brief (not
`PARITY.md`'s M1–M7).

| Milestone / surface | Re-measure | Pass threshold |
| --- | --- | --- |
| M1 storage | memory.mjs baseline, combined binary | growth ≤12 MB, slope <160 KB/round, pg max ≤ baseline+1 |
| M3 InstaQL (#12) | memory.mjs + count query | same + query correctness |
| M4 sync/streams | memory.mjs + `sync_subs`/`tx_log` bound | same; bounded maps, disconnect cleanup |
| M5 auth/CEL | memory.mjs + rules cache/deny | same; no rules-cache leak |
| M6 admin/storage HTTP | memory.mjs + upload/download/delete burst | same; 16 MiB cap, no buffer growth |
| Scaling NOTIFY | two-process fan-out, RSS per process | same per process; pg connections bounded |
| Cascades | memory.mjs + cascade deletes | same; no orphan/leak growth |

Record in a `Combined-head` section of `LOAD_EVIDENCE.md` or new
`COMBINED_GATE_RESULTS.md`: env, SHA, binary, report path, RSS/slope/pg, exit
codes. Do not overwrite baseline figures.

## 8. Ownership and dependencies

Delegate IDs share prefix `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A`
(suffixes below); owners are orchestration streams. Gate entrance: fix #13 blockers
(admin auth bypass, impersonation ignored, unbounded body buffering), #14 blockers
(unbounded body buffering, `$files` delete bypasses tx history), and #15 blocker
(unbounded `sync_subs`/`tx_log` growth) first; document CEL deviations + dashboard/isolation gaps.
Fix delegates are named in the table and in `PROGRESS.md` (PR #19 table); corrected
heads need independent re-review (`e8844bfc` reviewed #20; separate reviewers for
corrected #13/#14/#15 heads are launched from new worktrees against exact heads).

| Workstream | Owner / delegate | Branch / head | Status | Dependency gate |
| --- | --- | --- | --- | --- |
| #11 docs | orchestration | `docs/blood-phase3-progress` `be95b280` | open PR | docs, reconcile last |
| #12 aggregates | orchestration | `feat/blood-server-rewrite` `7f90f41e` | open PR | first feature merge |
| #13 admin API | fix delegate `8ccbef21-...` (interrupted 12:35 UTC; no artifact) → fresh single writer `pr13-stock-tx-ops-20270101-1250` (launched 12:50 UTC), then independent re-review | `feat/blood-admin-api` `0032b9e8` (gate 123/123, port 8922) + stock tx-op regression + remaining body-cap/POST-schema steps | open PR, top blockers fixed; fresh owner active on stock create/update/delete/link mapping (one `@tag("postgres")` test, port 8922) | re-review exact head after remaining scope; auth+impersonation first gate; admin body-cap is a separate integration requirement (see below) |
| #14 storage | fresh fix delegate `21356d6a-...` (replaces cancelled `37269c80-...`), then independent re-review | `feat/blood-file-storage` `0a92ce05` + fix | open PR, fresh owner in progress (port 8923) | re-review exact head; after #13; shared body cap; delete tx history |
| #15 sync | fresh fix delegate `a3b458e5-...` (replaces cancelled `4c419010-...`), then independent re-review | `feat/blood-sync-tables` `c7f57285` + fix | open PR, fresh owner in progress (port 8924) | re-review exact head; after #13/#14; cap `sync_subs`/`tx_log` + cleanup first |
| #16 TLS | orchestration | `feat/blood-tls` `7eebfa1b` | open PR | last of #11–#16; scaling base |
| #17 load docs | orchestration | `docs/blood-load-evidence` `e65451a2` | open PR | docs, baseline ref |
| #18 review docs | delegate `a222a4fb-...` (done) | `docs/blood-pr-review` `606ebd41` | open PR | blockers source |
| Parity docs | delegate `b409f1f6-...` (done) | `docs/blood-parity-inventory` `7e83dd8e` | open PR #19 | parity/gaps/coordination |
| Dashboard contract | delegate `01db54f9-...` (done) | `docs/blood-dashboard-contract` `73f146a9` | open PR #21 | docs only; routes inventory |
| CEL | orchestration | `feat/blood-cel-permissions` `4d8879d4` | branch, no PR | after #13/#14; deviations documented (no `ref`, rateLimit, matches, pushdown, rule_versions, `/dash`) |
| Scaling | delegate `575c560b-...` (cancelled, spec-only `d37a2d85`) → fresh owner `18ac6cf4-...` | `feat/blood-scaling` `d37a2d85` | implementation slice 1 (NOTIFY refresh) in progress (port 8913) | rebase on TLS/main; slice 2 rooms later |
| Auth parity | delegate `7bd263ef-...` (cancelled, empty) → `75aee323-...` (interrupted 12:35 UTC; worktree preserved uncommitted magic-code catalog edits) → fresh single writer `auth-magic-code-routes-20270101-1250` (launched 12:50 UTC) | `feat/blood-auth-parity` `788e7963` + uncommitted `model.blood`/`query.blood`/`storage_schema.blood` | fresh owner active on `/admin/magic_code`, `/admin/send_magic_code`, `/admin/verify_magic_code` (one `@tag("postgres")` test, port 8914) | independent; OAuth/admin token/revocation residuals |
| Streams | delegate `c1b33c8f-...` (cancelled, empty) → fresh owner `9a3e0ece-...` | `feat/blood-streams` `788e7963` | `StreamStore` slice in progress (port 8916) | independent |
| Rate limit | delegate `4211809e-...` (wiring; replaces failed `1b2e08fa-...`), first pass `958f4de5-...` | `feat/blood-rate-limit` (`09da085c` limiter, wiring in progress, port 8917) | in progress | independent; gate needs `/ready` |
| Cascades | delegate `748e8c59-...` (done); review `e8844bfc-...` tied to `6efd94aa` | `feat/blood-cascades` `6efd94aa` | open PR #20; superseded by reviewed head `13268221` below; still open | independent; restore snapshot check |
| Cascade recovery | delegate `57c2caa1-...` (completed `13268221`, gate 124/124 on port 8926); new-head review `2567a270-...` (completed `5de0c2ae`, **approve**, gate 124/124 on port 8927) | `feat/blood-cascades` (PR #20 head `13268221`, pushed from `feat/blood-cascade-recovery`) | PR #20 reviewed and tested on published head `13268221`; **still open** for user merge | review `e8844bfc` stays tied to `6efd94aa`; recovery review file `blood-server/reviews/pr20-cascades-recovery-review.md` on `docs/review-pr20-cascades-recovery`; migration-enum restore round-trip coverage is an explicit follow-up |
| Schema/indexing contract | delegate `62194093-...` (completed `ce8050c4`) | `docs/blood-schema-ops-spec` (PR #23, from `788e7963`) | open docs PR #23 | non-overlapping docs slice; implementation depends on contract + merged #13/#14 (attr lifecycle/soft-delete) |
| Gate plan | delegate `661cad0c-...` (done) | `docs/blood-combined-gate` | this doc | none |
| Integrated testing | orchestrator | integration from main | not started | after all above + #13/#14/#15 fixes |
| Dashboard/isolation | orchestrator | — | gap/to verify | wire parity only; `/dash/*` out of gate; verify multi-app isolation all surfaces |

## 9. Exit criteria, failure handling, rollback

Exit criteria: unit tests pass (0 failed/refused/skipped beyond platform skips);
release build succeeds; `live`, `tls`, `restart`, `memory`, new-stream and two-process/
isolation checks exit 0; RSS thresholds met/recorded (§7); lockfile/stock versions
unchanged; `/ready` healthy after restart and TLS reuse; results recorded with SHA/env.

Failure handling: stop at first failing stage, capture exit code/log/RSS/psql state
and combined-head SHA; fix forward on integration/owning branch and rerun the full
gate from step 1 (no skipped stages, recreate DBs).

Rollback: individual PRs stay unmerged during the gate; on failure abandon/revert
the integration branch. If a head was merged to main, revert that merge commit
(never force-push) and redeploy previous main. Keep this plan and results for audit.

## 10. Tracking CEL composition separately, named owners

- **CEL local composition (not landing approval):** tracked on a separate branch
  composed from corrected #13/#14 heads (never from uncommitted work), with its own
  isolated gate port/DBs (`8948/8949`, `instant_blood_gate_cel_*`). It proves CEL
  composes on the corrected heads and records any deviations (six test fns,
  `display-code`==`code`, dropped stub `rule-wheres`, `$files` deny-by-default vs
  #14, `request.ip` Option.None, storage deny 403 shape). Passing this composition
  gate does NOT approve landing CEL or #13/#14; accelerator #13/#14 still require
  their own tests + independent re-review, and CEL PR opens only after you merge
  #13/#14.
- **Stock-client upstream comparisons:** orchestrator-owned via fresh delegate
  task(s) after corrected heads land, using unmodified `@instantdb/core` /
  matching `@instantdb/admin` installed with `--no-save` into a temp harness
  (never edit `integration/package.json`/lock or package sources); results appended
  to `COMBINED_GATE_RESULTS.md`.
- **Per-milestone memory gates:** orchestrator-owned, one delegate per milestone
  row in §7 on isolated DB/port (`instant_blood_gate_memory`/`8947`), each writing
  only its own result section; a single combined-head memory run is re-executed by
  the orchestrator before exit.
- **Separate integration requirements (do not conflate):**
  - *Admin route body-cap enforcement* (owner: #13 stream, after stock tx-op
    regression; depends on #13/#14 shared body cap): admin POST routes must reject
    oversized bodies with 413, and malformed/missing/duplicate/conflicting
    `Content-Length` with 400/411 per the shared cap contract. Captured on CEL
    composition `f3cb6edc` at cap 1024 (raw-socket probe): oversized `/admin/query`
    -> 200, malformed/missing CL -> 400 invalid-JSON, duplicate/conflicting CL ->
    200; no 413/411 on admin routes. Evidence in `COMBINED_GATE_RESULTS.md`.
  - *Stock guest impersonation* (owner: CEL composition lane; depends on #13
    impersonation contract + CEL permission enforcement): `as-guest` admin query
    must return 200 with rules applied instead of Blood's fail-closed 403
    `Permission enforcement for impersonated admin requests is not available yet.`
    (`admin.blood:476`). Tracked separately from admin body-cap.
  - *Schema/indexing implementation* (owner: TBD, not yet launched; contract PR #23
    `ce8050c4` on `docs/blood-schema-ops-spec`): attr lifecycle/soft-delete and
    indexing acceptance slices touch `transact.blood`, owned by #13; must wait for
    #13 owner hand-off or coordinate in `feat/blood-admin-api`—never two writers on
    one worktree. Also reconcile uncommitted edits in `feat/blood-aggregates-count`
    (`model.blood`, `protocol.blood`, `query.blood`, `specs/phase3-aggregates-count.md`)
    with #12 aggregates scope (`feat/blood-server-rewrite` `7f90f41e`) and clear a
    single owner for that worktree.
  - *Rooms/presence fan-out* (owner: TBD; scaling slice 2, depends on #25
    `bdf382d8` + #26 `41b80367` ordering): deferred, currently only disconnect
    cleanup in `server.blood`; multi-server presence fan-out not implemented.
  - *Long-duration integrated memory + whole-stack isolation gates*: orchestrator
    owned; pending combined-head integration (after #13/#14/#15 fixes), includes
    multi-app isolation checks on every surface and per-milestone memory runs.

### Owner sequencing (reserved actions, no second writer)

- **Admin cap regression (reserved):** sequenced after the active #13 owner
  (`pr13-stock-tx-ops-20270101-1250`) commits/pushes the stock tx-step fix on
  `feat/blood-admin-api`. It is a single-owner follow-up task or resumed thread
  action on the same worktree (`admin.blood`, `server.blood`, `admin_tests.blood`
  shared files), launched only after that head is published and gated; never a
  concurrent second writer. Scope: admin POST 413 on oversized body, 400/411 on
  malformed/missing `Content-Length`, reject duplicate/conflicting CL, one
  focused `@tag("postgres")` test, port 8922.
- **Stock/CEL harness rerun (orchestrator, read-only):** same fixture, DB
  `instant_blood_gate_stock_test`, port 8940, binary rebuilt from the corrected
  #13 head; records which stock rows (tx ops) close and leaves guest
  impersonation/admin cap rows as tracked requirements.
- **Auth routes:** active owner `auth-magic-code-routes-20270101-1250` stays on
  the focused magic-code route brief until its first runnable result; no scope
  expansion before then.
- **Checkpoint 13:04 UTC:** both owners verified single-writer and running
  (admin worktree local edits `admin.blood`/`admin_tests.blood`/`transact.blood`,
  focused stock test iterating; auth worktree local `b7e0e3b5` + in-progress
  `auth.blood`/`server.blood`/`storage_schema.blood`). #23 schema/indexing code
  and rooms/presence fan-out remain outstanding with the dependencies listed
  above.
