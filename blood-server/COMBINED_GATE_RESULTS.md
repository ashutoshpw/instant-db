# Combined-head gate results

Results are appended per GATE_PLAN.md §7/§10. Do not overwrite baseline figures
in `LOAD_EVIDENCE.md`; this file holds combined-head and cross-client evidence.

## Exact-head fix gates (2026-01-01)

| PR | Head | Branch | Gate | Result | DBs / port |
| --- | --- | --- | --- | --- | --- |
| #13 | `0032b9e8` | `feat/blood-admin-api` | `scripts/test.sh` full | pass 123/123, integration + restart ok | `instant_blood_admin_verify_test`/`_mig_test`, 8922 |
| #20 | `13268221` | `feat/blood-cascades` | `scripts/test.sh` full (×2) | pass 124/124 each | `instant_blood_cascade_*`, 8926/8927 |
| #15 | `7860e8e5` | `feat/blood-sync-tables` | `scripts/test.sh` full | pass 121/121, integration + restart ok | `instant_blood_gate15`/`_mig` (fresh), 8924 |
| #15 | `8bf29a33` | `feat/blood-sync-tables` | `scripts/test.sh` full | pass 121/121, integration + restart ok (owner + independent) | `instant_blood_gate15`/`_mig` (dropped + recreated), 8924 |
| #14 | `542a8086` | `feat/blood-file-storage` | focused file + live 413 check | pass 5/5 focused; live `PUT` over-cap CL → 413 | `instant_blood_storage_gate`/`_mig`, 8923 |
| #14 | `1fd7a330` | `feat/blood-file-storage` | `scripts/test.sh` full | pass 122/122, integration + restart ok (owner + independent) | `instant_blood_gate14`/`_mig` (dropped + recreated), 8923 |
| #25 | `1a5d47ef` | `feat/blood-scaling` | `scripts/test.sh` full | pass 120/120, integration + TLS + restart ok (independent) | `instant_blood_scaling_test`/`_mig_test` (dropped + recreated), 8913 |
| #25 | `bdf382d8` | `feat/blood-scaling` | `scripts/test.sh` full | pass 121/121, two-server scaling integration (phase 1/2/3) + TLS + restart ok (independent; re-review pending) | `instant_blood_scaling_test`/`_mig_test` (dropped + recreated), 8913 |
| #26 | `41b80367` | `feat/blood-streams` | `scripts/test.sh` full | pass 127/127, integration + restart ok (independent; first run had 1 unrelated pre-existing flake passing in isolation); re-review APPROVE (0 blockers) | `instant_blood_streams_test`/`_mig_test` (dropped + recreated), 8916 |
| #27 | `43c9379c` | `feat/blood-dash-authz` | `scripts/test.sh` full | pass 118/118, integration + restart ok (independent) | `instant_blood_dashauthz_test`/`_mig_test` (dropped + recreated), 8915 |
| #24 | `1a93fcb4` | `feat/blood-rate-limit` | `scripts/test.sh` full | pass 129/129, live + restart integration ok (independent); re-review APPROVE (0 blockers) | `instant_blood_rate_limit_test`/`_mig_test` (dropped + recreated), 8917 |

#13 `0032b9e8` is not the final fix head: remaining bounded admin body cap,
non-empty POST `/admin/schema`, and stock admin tx step translation are in
progress; re-review follows the corrected head.

#15 review cycle (2026-01-01): exact-head review of `7860e8e5` requested
changes (focused test missing `@tag("postgres")`; missing/invalid `tx-id`
bypassed the resync-required check). Corrected head `8bf29a33` (+13/−1) adds
the tag, rejects stale watermarks and absent `tx-id` on trimmed subs
(`earliest_retained_tx > 0 && client_tx < earliest_retained_tx`), and extends
the focused test with the absent-`tx-id` path. Re-review verdict: approve.
Independent gate on `8bf29a33`: 121/121, exit 0, restart persistence ok.
Evidence posted on the PR; awaiting maintainer merge decision (merge order
per GATE_PLAN remains #11→#12→#13→#14→#15→#16).

#14 review cycle (2026-01-01): `542a8086` delivered the shared body-cap
contract (`INSTANT_BLOOD_MAX_HTTP_BODY_BYTES` default 1048576/ceiling 16 MiB,
invalid env exit 1, bounded pre-parse buffering cap + 64 KiB slack, strict
centralized Content-Length parsing with 411/400/413 matrix) plus focused
regression test 1. `1fd7a330` (+100/−9) reroutes storage file deletes through
`Storage.commit_plan` (delete-only plan from stored triples, atomic + durable
`transactions` row, loud post-commit count check on md5 round-trip mismatch)
and lands focused test 2 (exact upload/delete bodies, tx 1→2, triples 7→0,
idempotent repeat adds no row). Re-review verdict: approve (plan complete and
delete-only, atomicity relied on, cap contract untouched). Independent gate
on `1fd7a330`: 122/122, exit 0, restart persistence ok. Evidence posted on
the PR; awaiting maintainer merge decision.

#25 scaling lane (2026-01-01): `1a5d47ef` on `feat/blood-scaling` adds
`scaling.blood` (+214: Postgres LISTEN/NOTIFY refresh fan-out with
self-origin suppression) and `scaling_tests.blood` (+254: one focused
`@tag("postgres")` two-process regression). Focused run passed=1 failed=0
(port 8913); independent exact-head full gate passed 120/120, exit 0, with
fresh dropped/recreated DBs (`instant_blood_scaling_test`/`_mig_test`, port
8913); integration, TLS, and restart blocks green. Diff touches only the two
new files. Evidence comment posted on PR #25. Exact-head review delegate
`65f79ac1` returned **APPROVE** at `1a5d47ef` (0 blockers); verdict comment
posted on PR #25 (`issuecomment-8280298390`). Non-blocking follow-ups for the
wiring slice: fan-out is not yet wired to live server commits (`server.blood`
still calls in-process `broadcast_refresh` only), `NotifyConn` has no
reconnect, and duplicate `INSTANT_BLOOD_PROCESS_ID` silently suppresses
refreshes. Rooms/presence cross-process replication remains deferred to Task B.

#26 streams lane (2026-01-01): `ff6a169a` on `feat/blood-streams` carries the
bounded StreamStore lifecycle (`streams.blood`), full protocol wiring
(`start/append/subscribe/unsubscribe-stream` in `protocol.blood` + `model.blood`),
server disconnect cleanup and periodic file persistence (`server.blood`), and a
`poll_stream` fix so a reader is marked finished on any done/abort batch and the
terminal delivery is sent exactly once. Independent exact-head full gate passed
126/126, exit 0, on fresh dropped/recreated DBs (`instant_blood_streams_test`/
`_mig_test`, port 8916); integration and restart blocks green. Evidence comment
posted on PR #26; exact-head review delegate `40b14891` returned
**REQUEST_CHANGES** at `ff6a169a` with 1 blocker: `streams.blood:794-813`
marks a reader `finished` on any batch carrying done/abort while `reader_batch`
caps windows at 16 chunks, so a >16-chunk backlog at done time drops chunks
17..N (untested; wire test used 3 chunks). Fix (mark finished only when the
window is drained) + >16-chunk wire regression requested from owner `9a3e0ece`
(run ordinal 3); corrected head + re-gate (8916) + re-review to follow.

#27 dash-authz lane (2026-01-01): `43c9379c` on `feat/blood-dash-authz` adds
`authz.blood` (+369: pure dashboard authz decision core — token kinds, role
model owner/admin/collaborator/none, `resolve_app_role` grounded in
`apps.creator_id`, contract s4 matrix decisions, scope gates, admin-token
binding with `admin-token-mismatch` envelope) and `authz_tests.blood` (+272:
pure matrix test + focused `@tag("postgres")` test). New files only; diff vs
main is exactly the two files. Independent exact-head full gate passed 118/118,
exit 0, on fresh dropped/recreated DBs (`instant_blood_dashauthz_test`/
`_mig_test`, port 8915); integration + restart green. PR #27 opened + linked;
evidence comment posted; exact-head review delegate `3ad24865` returned
**APPROVE** at `43c9379c` (0 blockers; 0 edits to shared files). Non-blocking
notes recorded on PR #27: `decide_superadmin_route` gates by token-kind+scope
only (org-member "no" cell needs membership context at handler layer),
postgres-test cleanup leaks collaborator user row, `has_scope`/data-storage
scope consts unconsumed in this slice. Scope stays the assigned core slice;
dashboard/superadmin routes and stock auth wiring remain outstanding.

#26 streams lane correction (2026-01-01): owner `9a3e0ece` pushed `41b80367`
"Deliver full stream backlog before terminal done or abort" on
`feat/blood-streams` (parent `ff6a169a`), diff = `protocol.blood` (+34 net),
`protocol_tests.blood` (+52), `streams.blood` (+74/-29 net): `reader_batch`
carries done/abort only on the window that drains the backlog; `poll_stream`
flags finished only on that batch; wire regression covers 20-chunk done:true
in two windows. Owner focused 16/16; full gate 127/127. Independent gate at
`41b80367` on fresh dropped/recreated DBs (`instant_blood_streams_test`/
`_mig_test`, port 8916) passed **127/127**, exit 0 (a first run failed one
unrelated existing `migrations_compat_tests.blood` test; it passed 1/1 in
isolation and the clean rerun was 127/127); integration + restart green.
Evidence comment posted on PR #26; exact-head re-review delegate `fdbdab3e`
returned **APPROVE** at `41b80367` (0 blockers; blocker fixed — `reader_batch`
gates done/abort on `final_window = unread_chunk_count(meta, cursor) <=
r.max_inflight`, `poll_stream` flags finished only on draining window, finished
readers skipped, multi-window drain ordered/offset-correct/bounded, abort
reason once on final window, 20-chunk wire regression genuine; diff scope 3
files vs `ff6a169a` / 6 vs main). Verdict comment posted on PR #26.
Non-blocking nit: dotted `mut store.streams` argument at
`protocol_tests.blood:1017`; normalize when convenient.

#24 ops lane (2026-01-01): corrected head `1a93fcb4` (parent `80df8065`) on
`feat/blood-rate-limit` addresses the four request-changes blockers: identity
buckets (`app`/`user` on WS ops, `auth` on `init`) wired at the WS message
seam, `peer_ip == "unknown"` no-op for ip/ws-conn/ws-msg with real peers still
limited, malformed/negative `Content-Length` -> 400 JSON and pre-parse head
accumulation bounded at body limit + 64 KiB -> 413, and `Storage.ping`
reconnect (new backend pid regression) or `None` -> 503. Owner reports
`blood check` ok, focused reconnect test 1/1, full gate 129/129 exit 0 on port
8917. Independent exact-head gate passed **129/129**, exit 0, on fresh
dropped/recreated DBs (`instant_blood_rate_limit_test`/`_mig_test`, port 8917),
startup limits line present, live + restart integration green; evidence comment
posted on PR #24; independent re-review delegate `62c7e5ad` returned
**APPROVE** at `1a93fcb4` (0 blockers; all four blockers verified fixed —
identity buckets enforced at WS message seam with 4429 close on retry, unknown
peer no-op not forgeable, malformed/negative Content-Length → 400 JSON and
pre-parse head cap + 64 KiB → 413, Storage.ping reconnect with new-pid
regression; 5 files vs main; rate_keys cap with TTL + FIFO eviction). Verdict
comment posted on PR #24. Non-blocking nits: 413 body is text/plain vs JSON
400/429; no direct unit tests for the two new seam helpers.

#25 stack-base reconciliation (2026-01-01): PR #25 base retargeted from `main`
to `feat/blood-tls` because `feat/blood-scaling` head includes the #16 TLS
commits (diff main..scaling = 12 files; diff TLS..scaling = exactly
`scaling.blood`, `scaling_tests.blood`, `specs/phase3-scaling.md`). PR
retitled/described as a **tested module slice (wiring pending)** — no
production caller, no reconnect, no two-running-server proof yet. Explicit
owner for live wiring + recovery + two-server gate assigned: new delegate
`21d9cff5` on `feat/blood-scaling` (port 8913), scope = spec lines 136-186
(live emit/drain in `server.blood`, reconnect with capped backoff,
`integration/scaling.mjs` spawning two binaries on one Postgres DB). PR #25
must not merge to `main` ahead of PR #16.

## Stock-client pre-check (2026-01-01, informational)

Harness: `/tmp/opencode/blood-gate-stock-harness` with unmodified
`@instantdb/admin@1.0.67`, `@instantdb/core@1.0.67`, `fake-indexeddb@6.0.0`
installed `--no-save` (no edits to `blood-server/integration/package.json` or
lock or package sources). Script: `/tmp/opencode/blood-gate-stock-harness/compare.mjs`.

- Server binary: PR #13 head `0032b9e8` build (`/tmp/opencode/instant-blood-admin-0032b9e8`),
  Postgres DB `instant_blood_gate_stock_test`, port `8940`, app
  `11111111-1111-4111-8111-111111111111`, admin token
  `22222222-2222-4222-8222-222222222222`.
- Stock `db.transact([db.tx.goals[id].update({...})])` sends
  `["update","goals",id,{...}]` to `/admin/transact`; Blood returned 400
  `unsupported tx op` because `admin.blood` only accepted internal ops
  (`add-attr`/`add-triple`/...). All user-facing ops (`update`/`create`/`delete`/
  `link`, including `$attrs` updates) fail. Tracked under the #13 fix scope.
- `db.asUser({guest:true}).query(...)` returned 403
  `Permission enforcement for impersonated admin requests is not available yet.`
  (expected fail-closed until CEL composition).
- `db.asUser({email:...}).query(...)` with unknown email returned 400
  `The impersonation target could not be resolved: no matching user was found.`
  (expected).
- `db.asUser({guest:true}).debugQuery(...)` returned 200; `/admin/query` and
  `/admin/schema` direct curl calls returned 200 with valid JSON.
- No-adminToken client call threw the stock client-side
  `Admin token required...` error before reaching the server (expected).
- `/admin/magic_code` and `/admin/send_magic_code` returned 404 `not found`
  (auth parity stream in progress); `db.auth.listUsers` is not a function in
  stock admin 1.0.67 (stock surface uses `/admin/users` directly).
- `throw-on-missing-attrs?` test failed earlier in the cascade because the
  `$attrs` update step is rejected (same root cause as above).

Status: pre-check only; full stock-client comparison re-runs after corrected
#13/#14 heads land.

### Blood-only smoke with assertions (script v2, 2026-01-01 10:21 UTC)

`compare.mjs` now asserts expected status/throw and exits nonzero on unexpected
drift; `INSTANT_BLOOD_API_URI` lets the same fixture run against an isolated
upstream lane (not started yet because tomcat/Clojure is unavailable on this
host). Result files: `/tmp/opencode/stock-compare-8940.json` and
`/tmp/opencode/stock-compare-8940.out` (exit 1: expected while #13 tx-step
translation is pending).

- PASS `/health`, `/admin/schema` (blobs present), `db.query({goals:{}})`,
  `db.asUser({guest:true}).debugQuery`, impersonation `as-email` unknown -> 400,
  `as-token` invalid -> 400, no-adminToken client-side throw.
- FAIL (tracked #13 scope): stock `/admin/transact` `update` steps (including
  `$attrs`) return 400 `unsupported tx op`; `db.asUser({guest:true}).query`
  returns 403 fail-closed (expected until CEL composition, asserted as expected
  status and isolated from drift).
- Body cap probe: 20 KB body to `/admin/query` returned 200 with no cap configured
  (env not yet wired); `INSTANT_BLOOD_TEST_BODY_CAP=1` lane is ready to run once
  #13/#14 body cap lands with a test-only low cap.
- Stock admin impersonation contract captured: headers `as-email` (400 unknown
  user), `as-token` (400 unresolved), `as-guest` (403 fail-closed for query),
  `debugQuery` for guest returns 200 with `checkResults`.

## Upstream stock lane (2026-01-01, informational)

The same asserted harness ran against an isolated upstream InstantDB lane for a
drift reference; baseline is the Blood #13 `0032b9e8` run at 10:21 UTC above.

- Server image `ghcr.io/instantdb/server@sha256:214bd0859834fd18242b9440f81969b81c9a6596a13c9af9036de16209563bc2`
  (image ID `sha256:d688614f877201ef0daa1088996b109c965c55e197c45fef60b3e4a042d0e849`;
  no OCI revision label on the image; extracted `instant-standalone.jar` zip
  entry timestamps read `11-05-2026 06:29`). Disposable Compose project
  `blood-upstream-compare` in `/tmp/opencode/upstream-lane` (not committed):
  server `127.0.0.1:8961`, postgres
  `ghcr.io/instantdb/postgresql@sha256:45916a14c2312decb54881a054b346f3a088c5a0ade13089716c970da70572a5`
  `:8962`, s3 `:8963/:8964` — MinIO images unavailable on this host, so
  `adobe/s3mock@sha256:ab01a6946750f451ca215a47e91030695b260e4003b8a5a6201d25029b8fca92`
  served the bucket (initial bucket `instant-bucket` via env). Host ports bound
  to 127.0.0.1, outside the 8940–8959 band; same fixture app/token as the Blood
  lane.
- Fixture seeding: server bootstrap seeds users (incl. `testuser@instantdb.com`,
  user id `f487bef2-59f7-4176-9ad2-9f05c0c5db26`); the fixture app and admin
  token were then inserted by direct SQL (`INSERT INTO apps ...`,
  `INSERT INTO app_admin_tokens ...`) via `docker exec psql` — no dashboard/CLI.
- Run (10:48 UTC): `INSTANT_BLOOD_API_URI=http://127.0.0.1:8961
  INSTANT_BLOOD_LANE=upstream INSTANT_BLOOD_RESULT_FILE=/tmp/opencode/stock-compare-upstream.json
  node compare.mjs` → exit 1, `failed:true` on two unexpected rows (below).

| Harness step | Upstream stock (10:48 UTC) | Blood #13 `0032b9e8` (10:21 UTC) | Verdict |
| --- | --- | --- | --- |
| `/health` | 200, empty body | 200, body `ok` | body drift |
| GET `/admin/schema` | 200, blobs present | 200, blobs present | same |
| `/admin/query` (`db.query`) | 200 `{goals:[]}` | 200 `{goals:[]}` | same |
| transact `$attrs` update (add-attr) | 400 `validation-failed` `$ is reserved for system tables` | 400 `param-missing` `unsupported tx op` | both fail; stock validates the attr, Blood lacks the op |
| transact create + query | 200 `["stock-title"]` | 400 `unsupported tx op` | Blood gap (stock works) |
| transact delete / link | 200 `tx-id` 4 / 5 | 400 `unsupported tx op` | Blood gap (stock works) |
| as-guest `query` | 200 `{goals:[]}` | 403 fail-closed `permission-denied` | drift; harness asserts 403 |
| as-email unknown | 400 `record-not-found` `Record not found: app-user` | 400 `param-missing` `impersonation target could not be resolved…` | both 400; type/message drift |
| as-token invalid UUID | 400 `record-not-found` (non-UUID header → 400 `param-malformed`) | 400 `param-missing` | both 400; type/message drift |
| as-guest `debugQuery` | 200 with `checkResults` | 200 with `checkResults` | same |
| no-adminToken | stock client-side throw | stock client-side throw | same |

Extra curl probes on the upstream lane (not asserted by the harness):
POST `/admin/schema` → 200 empty body (Blood: 404 `not found`);
POST `/admin/magic_code` and POST `/admin/send_magic_code` → 200
`{"code":"<6 digits>"}` (Blood: 404); unmatched routes (`/nope`, `/admin/nope`,
and POST `/admin/schema`) → HTTP 200 empty body with no server-side exception
logged; GET `/health/system` → 200 `{"wal":"ok"}`; `as-token` set to a
well-formed but unknown UUID → 400 `record-not-found` `Record not found:
app-user`.

Reading: the stock admin client works end-to-end against upstream
(create/delete/link/query), so Blood's remaining gaps are user-op translation
and two semantic differences — upstream serves impersonated guest queries with
200 (Blood fail-closes with 403 until CEL composition) and upstream rejects
`$attrs` writes with validation (the harness asserted success, so this row is
`unexpected`, a stock-behavior finding, not a harness bug). Result files:
`/tmp/opencode/stock-compare-upstream.json`, `/tmp/opencode/stock-compare-upstream.out`.
Lane torn down after capture (`docker compose -p blood-upstream-compare down -v`).


#25 wiring slice + #13/#14 CEL local composition (2026-01-01, afternoon)

## #25 scaling wiring slice at `bdf382d8`

Owner delegate `21d9cff5` pushed three commits on `feat/blood-scaling`
(`ef379fb9` live emit/tick drain/recovery/reconnect with capped 100 ms..5 s
backoff, `6cd99777` two-server integration gate + `scaling_notify_open_for_serve`
helper, `bdf382d8` PROGRESS docs). Delta vs approved module head `1a5d47ef` =
6 files (+789/-23): `PROGRESS.md`, `integration/scaling.mjs` (+419),
`scaling.blood` (+155), `scaling_tests.blood` (+139), `scripts/test.sh` (+3),
`server.blood` (+73). Independent full gate on fresh dropped/recreated DBs
(`instant_blood_scaling_test`/`_mig_test`, port 8913): **executed=121 passed=121
failed=0**, exit 0, log `/tmp/opencode/gate-scaling-bdf382d8.log`. Two-server
integration output: `phase 1 ok: transact on A reached B via the notify
channel`; `phase 2 ok: 12 readers + 8 rounds; rss peak 14MB, growth 0MB, fds
24->12`; `phase 3 ok: unset channel keeps processes isolated (no cross-process
refresh)`; `scaling integration ok`; restart integration ok. New focused
`@tag("postgres")` test `postgres notify tick live path emits reloads replays
and reconnects` covers emit -> tick -> reload/replay, self-echo suppression,
and forced-close re-LISTEN recovery. PR #25 title/body updated to the full
wiring state; exact-head re-review delegated at `bdf382d8` (`77c8244a`).
Already-recorded non-blockers remain: duplicate `INSTANT_BLOOD_PROCESS_ID`
hazard, rooms/presence deferred. PR #25 still stacks on `feat/blood-tls` and
must not merge ahead of PR #16.

## CEL local composition branch `feat/blood-cel-compose`

Purpose (GATE_PLAN §10): prove #13 + #14 + CEL permissions compose locally on
an isolated branch built from corrected published heads, without merging
anything and without opening a CEL PR yet (CEL PR waits on user merging #13 and
#14). Branch built from `origin/feat/blood-cel-permissions` `4d8879d4`, merged
`#14` `1fd7a330` (merge `fe8b22cd`) and `#13` `0032b9e8` (merge `506d9298`),
plus `16ae7745` carrying `std.sys.Clock` into the merged storage
upload/delete handler needs.

First gate on `16ae7745` (fresh DBs `instant_blood_gate_cel_test`/`_mig_test`,
port 8948): 142 executed, 138 passed, 4 failed — all composition mismatches
between the independently-developed heads, not CEL program bugs:

1-3. `cel_perms_check_tests.blood:316/:412/:462` returned 400 instead of 200:
 after merging #13 (`0032b9e8` "Require admin token on all admin routes") the
 admin perm-check handlers require the admin token in the `token` parameter;
 the CEL tests passed `Option.None<str>`. Fixed in composition commit
 `f3cb6edc` by authenticating the 12 `admin_handle_query_perms_check` /
 `admin_handle_transact_perms_check` calls with the seeded admin token
 (`Option.Some(token.clone())`).
4. `storage_files_tests.blood:548` "postgres storage delete records a durable
 transaction row with exact upstream bodies" returned 403 on upload: under CEL
 task G the `$files` permission defaults to deny-by-default (`false`) when an
 app has no rules row, and #14's delete-tx test uploads without installing
 rules. Fixed in `f3cb6edc` by installing `{"$files":{"allow":{"create":"true",
 "delete":"true"}}}` via #14's `sft_put_rules` helper at the start of that
 test (recorded as a #14 x CEL composition deviation, not a #14 defect).

`f3cb6edc` re-gate on fresh `instant_blood_gate_cel_test`/`_mig_test` (port
8948): **executed=142 passed=142 failed=0**, exit 0, integration + restart ok
(log `/tmp/opencode/gate-cel-compose.log`). Branch pushed as
`origin/feat/blood-cel-compose` `f3cb6edc`; no PR opened. This run records the
composition result and deviations only — it does NOT approve landing CEL or
#13/#14, and CEL's fail-closed `$files` default stays a documented deviation to
reconcile when #13/#14 merge. Next: re-run the stock comparison harness against
the corrected #13/#14 heads (via composition branch for now, then `main` after
merges).

### #25 wiring APPROVE verdict (2026-01-01)

Exact-head re-review of `bdf382d8` (`77c8244a-82d0-4138-a87e-cd136044400b`)
returned **APPROVE** for PR #25 (`feat/blood-scaling`, base `feat/blood-tls`):
R1–R10 all pass; non-blocking notes recorded (mid-drain error still processes
already-collected payloads, redundant `alive=true` flag, time-bound 2 s phase-3
control, Linux-only `/proc` sampling, duplicate `INSTANT_BLOOD_PROCESS_ID`
hazard). Verdict comment posted on PR #25 (`issuecomment-8280856593`). Gate on
fresh DBs port 8913 = 121/121 (above). #25 remains stacked on #16 and must not
merge to `main` ahead of PR #16.

## Stock-client comparison against CEL composition `f3cb6edc` (informational)

- Binary rebuilt from `feat/blood-cel-compose` `f3cb6edc`
  (`/tmp/opencode/instant-blood-cel-f3cb6edc`), fresh recreated DB
  `instant_blood_gate_stock_test` (upstream migrations + seeded `apps`/`app_admin_tokens`),
  port 8940; harness `/tmp/opencode/blood-gate-stock-harness/compare.mjs`
  (`@instantdb/admin@1.0.67`, unmodified), result files
  `/tmp/opencode/stock-compare-cel-f3cb6edc.json`/`.out`, server log
  `/tmp/opencode/stock-server-8940-cel.log`. Exit 1 (expected drift).
- PASS: `/health` ok; `/admin/schema` 200 `hasBlobs:true`; admin query
  `{goals:0}`; `as-guest debugQuery` 200 with checkResults.
- FAIL (real gaps, unchanged by CEL composition because it is built from #13
  `0032b9e8` and #14 `1fd7a330`): all four stock tx ops (`$attrs` update,
  create+query, delete, link) return **400 `unsupported tx op`**; stock
  `as-guest query` returns **403** `Permission enforcement for impersonated
  admin requests is not available yet.` (`admin.blood:476`) vs upstream 200
  `{goals:[]}`.
- Parity rows: `as-email` unknown 400 and `as-token` invalid 400 (message text
  differs from upstream `Record not found: app-user`, status matches);
  no-admin-token is a stock client-side throw.
- CEL composition's contribution is runtime CEL permission enforcement, not
  stock tx-op or impersonation parity. Next: rebuild/re-run against next #13
  head after the stock tx-step fix lands.

### Cap-run raw-socket probes on `f3cb6edc` (port 8940, cap 1024)

- Server started with `INSTANT_BLOOD_MAX_HTTP_BODY_BYTES=1024` and
  `INSTANT_BLOOD_TEST_BODY_CAP=1`; startup log
  (`/tmp/opencode/stock-server-8940-cel-cap.log`) confirms
  `instant-blood request body cap: 1024 bytes (INSTANT_BLOOD_MAX_HTTP_BODY_BYTES, ceiling 16777216)`.
  Harness result `/tmp/opencode/stock-compare-cel-f3cb6edc-cap.json`: oversized
  check "expected 413 got 200"; invalid content-length check failed client-side
  (`fetch failed` — Node `fetch` refuses to send an invalid `content-length`: no
  response, not a server status).
- Raw-socket probe `/tmp/opencode/cap-raw-probe.py` against `POST /admin/query`
  with valid JSON body (captures transport-level statuses):
  - small body + correct `Content-Length` -> `200 {"goals":[]}`
  - oversized 2048 body + correct `Content-Length` -> **`200 {"goals":[]}`**
    (cap not enforced on `/admin/query`)
  - malformed `Content-Length: not-a-number` -> `400` invalid-JSON body
  - missing `Content-Length` -> `400` invalid-JSON body
  - duplicate `Content-Length` (same value) -> `200`
  - conflicting `Content-Length` -> `200`
- Triage: shared body cap (`542a8086`, in CEL via `fe8b22cd`) bounds inbound
  accumulation before header parse (`server.blood` ~203-213) and enforces strict
  `Content-Length` on `/storage/upload` (`server.blood:507`, 411), but admin
  POST dispatch (`server.blood:344-477`) uses `content_length_or_zero` with no
  cap/precheck. **Admin body-cap enforcement is a separate integration
  requirement** (expected 413 for oversized; 400/411 for malformed/missing CL;
  also reject duplicate/conflicting CL on admin routes). It is separate from the
  stock guest-impersonation requirement and does not block recording either
  evidence set. Source on the exact head passes `max_body` to storage handlers
  and bounds header accumulation, but the admin dispatch has no per-body
  precheck.

## 13:15–13:30 UTC 2026-01-01: #13 stock-tx, #28 auth magic-code, CEL recomposition

### Gate and review outcomes (2026-01-01)

| PR | Head | Branch | Gate | Result | DBs / port |
| --- | --- | --- | --- | --- | --- |
| #13 | `8a093514` | `feat/blood-admin-api` | `scripts/test.sh` full (owner) | pass 124/124, integration + restart ok | fresh `instant_blood_gate_admin_*`/`instant_blood_admin_*`, 8922 |
| #13 | `8a093514` | `feat/blood-admin-api` | independent exact-head review + full gate | **APPROVE**; gate 124/124, integration + restart ok | fresh `instant_blood_gate_review13_{test,mig}_test`, 8922 |
| #28 | `2337e790` | `feat/blood-auth-parity` | `scripts/test.sh` full (owner) | pass 117/117, integration + restart ok | `instant_blood_gate_auth*`/`instant_blood_auth*`, 8914 |
| #28 | `2337e790` | `feat/blood-auth-parity` | independent exact-head review + full gate | **REQUEST CHANGES** (medium: `app_id` query fallback missing; minor: existing-email guest link); gate 117/117 | fresh `instant_blood_gate_reviewauth_{test,mig}_test`, 8914 |
| CEL | `4d3d73ac` | `feat/blood-cel-compose` | `scripts/test.sh` full | pass 143/143, integration + restart ok | fresh `instant_blood_gate_cel_test`/`_mig_test`, 8948/8949 |

- #13 `8a093514` (commits `85200342`, `8a093514`) maps stock `@instantdb/admin`
  tx steps to internal ops in `transact.blood` (`stock_tx_steps_to_internal`),
  both admin tx paths (`admin.blood:731`, `:805`) map once before
  `apply_tx_steps`, one focused `@tag("postgres")` test in `admin_tests.blood`.
  Independent review `review-pr13-8a093514`: APPROVE, no edits; nits: stock
  `create` on existing eid upserts (upstream may reject), 2-element array value
  could parse as internal lookup ref, ref-target values not validated as uuids;
  documented deviations (throw-on-missing-attrs? ignored, link attrs without
  reverse identity, POST `/admin/schema` non-empty -> 400) accepted as recorded.
- #28 opened (PR #28, head `2337e790`, commits `b7e0e3b5`, `47983772`, `2337e790`):
  magic-code system catalog attrs + client hiding, `/admin/magic_code`,
  `/admin/send_magic_code`, `/admin/verify_magic_code` with app admin-token auth,
  attr-count expectations 8/9 -> 11/12, one focused postgres test.
  Independent review `review-auth-2337e790`: REQUEST CHANGES -
  - **MEDIUM**: `app_id` query-param fallback missing; upstream
    `req->app-id-untrusted!` (`admin/routes.clj:53-58`) accepts header `app-id`
    OR query `app_id` (header first); Blood reads only the header and
    `path_only()` drops `?app_id=...`.
  - **MINOR**: existing-email guest linking; upstream `verify!` calls
    `link-guest` when an email user already exists
    (`app_user.clj:281`, `magic_code_auth.clj:306`), Blood ignores the guest
    refresh token when the email user exists.
  - Non-blocking nits: wrong/expired code 400 vs upstream 404/410;
    `/admin/send_magic_code` creates code without email delivery; no route
    rate limiting; `valid_email` shape check.
  - Confirmed solid: app-scoped fail-closed admin-token lookup, single-use
    atomic delete, SHA-256 at rest, 1440-min expiry, hiding covers
    attrs/triples/query, bootstrap counts idempotent.
- CEL composition `4d3d73ac` merges corrected #13 `8a093514` into
  `feat/blood-cel-compose` (parent chain includes `fe8b22cd` #14 `1fd7a330`,
  `8a093514`); pushed; gate 143/143 (log
  `/tmp/opencode/gate-cel-compose-4d3d73ac.log`). CEL PR still blocked on user
  merging #13/#14.

### Stock harness divergence classification + reruns (2026-01-01)

Harness `/tmp/opencode/blood-gate-stock-harness/compare.mjs` updated so known
divergences are reported separately and never counted as stock user-tx success:
- `admin $attrs update` row is classified `countsAsStockUserTx:false` with
  `classification: "upstream rejects $attrs steps 400; Blood accepts (recorded
  divergence)"`. Upstream baseline (`/tmp/opencode/stock-compare-upstream.json`)
  rejects `$attrs` update with 400 validation ("$ is reserved for system
  tables"); Blood acceptance is a divergence, not a stock user-transaction
  success. `INSTANT_BLOOD_EXPECT_ATTRS_REJECT=1` asserts the upstream 400 for
  the upstream lane.
- `impersonation as-guest query` row: Blood expected 403 (fail-closed
  requirement remains separate, CEL-scope); `INSTANT_BLOOD_EXPECT_GUEST_200=1`
  asserts upstream 200 `{goals:[]}`. Upstream guest query success is recorded
  as a deviation in Blood, not a Blood pass.

Reruns on exact heads (fresh recreated `instant_blood_gate_stock_test`, upstream
migrations + seeded app/token, port 8940):
- #13 `8a093514` binary `/tmp/opencode/instant-blood-pr13-8a093514`:
  `/tmp/opencode/stock-compare-pr13-8a093514.json` (pre-classification run):
  PASS stock user tx ops create+query `{titles:["stock-title"]}`, delete,
  link; admin query; schema get; as-guest debugQuery; `$attrs` accepted
  (divergence). Guest query 403 fail-closed, as-email/as-token unknown 400
  match upstream status. Each stock op row closed from prior 400
  `unsupported tx op`.
- CEL `4d3d73ac` binary `/tmp/opencode/instant-blood-cel-4d3d73ac`:
  `/tmp/opencode/stock-compare-cel-4d3d73ac.json` and cap run
  `/tmp/opencode/stock-compare-cel-4d3d73ac-cap.json`; same results as #13
  (create+query/delete/link PASS, `$attrs` divergence, guest query 403, as-email/
  as-token status parity). Raw-socket cap probe at cap 1024 still shows admin
  body cap unenforced (oversized `/admin/query` -> 200; malformed/missing CL ->
  400 invalid-JSON; duplicate/conflicting CL -> 200); reserved admin cap
  regression now launched as single owner on `feat/blood-admin-api`.

### Active owners after 13:19 UTC supervisor checkpoint

- `admin-cap-regression-20270101-1322` on `feat/blood-admin-api` (single writer,
  port 8922 fresh `instant_blood_gate_admincap_*`): enforce shared
  `INSTANT_BLOOD_MAX_HTTP_BODY_BYTES` cap on admin POST routes (413 oversized,
  411 missing CL, 400 malformed/dup/conflicting CL, bounded pre-head buffering,
  startup cap validation/log, one focused postgres test); pushed incrementally.
- `auth-review-fix-20270101-1322` on `feat/blood-auth-parity` (single writer,
  port 8914 fresh `instant_blood_gate_authfix_*`): fix PR #28 medium (`app_id`
  query fallback with header precedence + tenant binding regression) and minor
  (existing-email guest link parity using upstream `link-guest` semantics), one
  focused postgres test extended; exact-head re-review to follow.
- Separate CEL guest-impersonation requirement preserved (no conflation with
  admin body cap or admin stock tx ops).
- Classified harness run on CEL `4d3d73ac` (post-edit, fresh stock DB, port
  8940): `/tmp/opencode/stock-compare-cel-4d3d73ac-classified.json`; stock user
  tx ops create+query/delete/link PASS (`countsAsStockUserTx:true`); `$attrs`
  update row reported with `countsAsStockUserTx:false` and divergence
  classification (not gating stock user-tx success); guest query remains the
  separate Blood 403 fail-closed CEL requirement; as-email/as-token status
  parity holds.

### #28 auth-review-fix owner completion `311346a8` (13:36 UTC)

- `auth-review-fix-20270101-1322` pushed `311346a8` to
  `origin/feat/blood-auth-parity` (PR #28; parent `2337e790`, hooks ran, clean).
  - `server.blood`: `query_param`/`url_decode` (first-occurrence-wins duplicates,
    %XX/`+` decoding, malformed escapes -> absent) and header-first `app_id`
    resolution in `handle_http_route_with_storage`; missing/non-UUID gives same
    `400 {"message":"missing app id"}` shape; `?app_id=` no longer stripped.
  - `auth.blood`: `link_guest` writes upstream `$users.linkedPrimaryUser` ref
    triple (guest -> primary) when email user already exists; create path still
    upgrades in place. New seeded `linkedPrimaryUser`/`linkedGuestUsers` catalog
    attrs (catalog counts 10->11 / 11->12, both seed lists); reported as catalog
    `"system"`. Documented simplification: `ON CONFLICT DO NOTHING` keeps first
    link on re-verify (upstream replaces).
  - `auth_tests.blood`: same single focused `@tag("postgres")` test extended
    with query-only acceptance, header-over-query precedence, tenant binding
    (app A token rejected when id resolves to app B via header or query),
    non-UUID error shapes, `query_param` decode/duplicate/absence, guest-link
    assertions.
  - `protocol_tests.blood`: hidden-attrs expectation 4->5 (keeps leak assertion).
- Owner gate: fresh DBs, `./scripts/test.sh` exit 0, **117/117 passed, 0 failed,
  0 refused**, release build ok, integration + restart integration ok.
- Independent exact-head re-review `review-auth-311346a8-20270101-1340` launched
  against `311346a8` (read-only, fresh DBs, port 8914).

### #13 admin-cap writer state (13:34 UTC checkpoint)

- Published `2fc60e09` (fix(admin): enforce shared HTTP body cap contract on
  admin routes); working tree has `admin_tests.blood` raw-TCP framing test and
  `scripts/test.sh` reorder (live server started before `blood test`) plus
  `server.blood` cap changes. Latest working-tree gate 124/125: declared
  oversized expected 413 got 400; focused transport diagnosis ongoing. Owner
  instructed to retain transport assertions and push only when gate green;
  independent re-review will be tied to the actual published SHA. Prior delta
  `8a093514` remains approved 124/124.

### #13 admin-cap owner completion `57fd838d` (13:38 UTC)

- `admin-cap-regression-20270101-1322` pushed `57fd838d` to
  `origin/feat/blood-admin-api` (PR #13; commits `2fc60e09` fix(admin): enforce
  shared HTTP body cap contract on admin routes, `57fd838d` test(admin): raw-TCP
  body-cap framing matrix against the live server; delta `8a093514..57fd838d`
  3 files +337/-57: `server.blood`, `admin_tests.blood`, `scripts/test.sh`;
  hooks ran, clean, HEAD == origin).
  - Framing checks before auth on all 5 admin POST routes: CL > cap -> 413 JSON
    "Payload Too Large"; missing CL -> 411 "Length Required"; malformed/negative/
    duplicate/conflicting CL -> 400 "Bad Request" (never first-match);
    `INSTANT_BLOOD_MAX_HTTP_BODY_BYTES` default 1 MiB, ceiling 16 MiB, invalid
    env -> stderr + exit 1; `#14` startup log line retained; pre-upgrade
    buffering bounded at cap + 65_536 (+4), enforced both pre-read and on
    incomplete-head dispatch (bound-flood 413 without needing EOF);
    `queue_http`/`queue_http_json` canonical reason phrases
    (400/401/403/404/411/413/500/503).
  - `scripts/test.sh`: live server starts (rebuilt from tree) before `blood
    test` so the raw-TCP postgres test exercises the real HTTP surface.
  - Startup-error env test skipped as infeasible in-process (no spawn API in
    Blood); manual stderr verification recorded.
  - Owner gate: fresh DBs `instant_blood_gate_admincap_test`/`_mig_test`, port
    8922, exit 0, **125/125 passed, 0 failed, 0 refused**, node live.mjs green.
    Raw-socket sanity: bound-flood 413, huge-CL 413, no-CL 411, malformed/neg/
    dup-same/dup-conf 400, small body reaches handler, health 200.
- Independent exact-head re-review `review-pr13-57fd838d-20270101-1340` launched
  against published `57fd838d` (read-only, fresh DBs, port 8922, raw cap probe +
  full gate).

### #28 re-review APPROVE at `311346a8` (13:41 UTC)

- Independent exact-head re-review `review-auth-311346a8` on published
  `311346a8` (worktree clean, HEAD == origin/feat/blood-auth-parity): **APPROVE**.
  - MEDIUM fixed: `query_param`/`url_decode` (`server.blood:632-699`) +
    header-first resolution (`server.blood:511-520`) mirror upstream
    `req->app-id-untrusted!`; tests cover query fallback, header-over-query
    precedence (code lands A never B), tenant binding both directions (403),
    non-UUID from either source -> 400 `missing app id`.
  - MINOR fixed: `link_guest` (`auth.blood:406`) called under upstream's exact
    condition (`server.blood:575-584` vs `magic_code_auth.clj:303-308`);
    `linkedPrimaryUser`/`linkedGuestUsers` attr faithful to
    `system_catalog.clj:166-169`; both query-visible with `"catalog":"system"`
    (not hidden), matching upstream; protocol secrecy assertions intact 4->5;
    exactly one focused postgres test.
  - Independent gate at exact head: fresh
    `instant_blood_gate_reviewauth2_{test,mig}_test`, **117/117 passed**,
    integration + restart ok.
  - Non-blocking nits: duplicate query keys first-wins vs ring last-wins; blank
    `app-id` header falls to query vs upstream error; malformed escapes drop
    value (stricter); persistent: 400 shape vs upstream param-malformed, no
    verify rate-limit, upstream re-points prior link while blood keeps first
    (`ON CONFLICT DO NOTHING`, documented).
- Stock fixture scope note: PR #28 (`feat/blood-auth-parity`) is based on
  `main` `788e7963` and adds only the magic-code catalog attrs/routes; it does
  not carry `/admin/schema`, `/admin/query`, or `/admin/transact` (those arrive
  with #13/#14). Running the stock harness standalone against
  `/tmp/opencode/instant-blood-auth-311346a8` therefore yields 404 on all
  admin-CRUD rows (`/tmp/opencode/stock-compare-auth-311346a8.json`, exit 1) —
  expected standalone scope, not a regression; the harness is gated on #13 or
  the composed CEL candidate.

### CEL composition reconciled at `bd94a725` (13:57 UTC)

- Single composition writer resolved the shared HTTP framing conflict in
  `blood-server/server.blood` on `feat/blood-cel-compose` (merge of published #13
  `57fd838d` over #14 `1fd7a330`; commit `bd94a725`, parents `4d3d73ac` +
  `57fd838d`, pushed to `origin/feat/blood-cel-compose`, clean, hooks ran).
  - Kept one shared body cap: default `HTTP_BODY_DEFAULT_MAX` 1 MiB, ceiling
    `FILE_STORAGE_MAX_BODY` 16 MiB (alias of `HTTP_BODY_CEILING_MAX`), WS frame
    bound `WS_FRAME_MAX` 8 MiB, head slack `HTTP_HEAD_MAX` 65_536; invalid env
    -> stderr + exit 1; startup log line `instant-blood request body cap:
    <n> bytes (INSTANT_BLOOD_MAX_HTTP_BODY_BYTES, ceiling 16777216)`.
  - Kept binary-safe `http_head_split`/HEAD/`text` split from #14 storage, and
    #13 framing guard `admin_body_ready` before auth/dispatch on all admin POST
    routes (`/admin/query`, `/admin/transact`, `/admin/query_perms_check`,
    `/admin/transact_perms_check`, `/admin/schema`, plus `/admin/rules` POST now
    routed through the same guard; GET unchanged). Kept `recv_upto` bound
    cap + 65_536 + 4 with pre-read and incomplete-head 413 JSON guards,
    canonical `http_reason` phrases, single `queue_http_json`.
- Fresh composed gate: fresh DBs `instant_blood_gate_cel_test`/`_mig_test`,
  port 8948, `./scripts/test.sh` exit 0, **144/144 passed, 0 failed, 0
  refused**, integration (connect/write/query/live update/pagination/lookups/
  merge) and restart integration green; log
  `/tmp/opencode/cel-bd94a725-gate.log`.
- Rebuilt `/tmp/opencode/instant-blood-cel-bd94a725`. Raw-TCP cap probe
  (`INSTANT_BLOOD_MAX_HTTP_BODY_BYTES=1024`, port 8940): small valid body 200
  `{"goals":[]}`; 2048-byte valid CL 413 `Payload Too Large`; malformed CL 400
  `Malformed parameter: [:content-length]`; missing CL 411 `Content-Length is
  required.`; duplicate same CL 400; conflicting CL 400
  (`/tmp/opencode/cap-raw-probe-cel-bd94a725.out`).
- Classified stock harness on composed `bd94a725` (fresh
  `instant_blood_gate_stock_test`, upstream migrations + seeded app/admin token,
  port 8940): exit 0, `failed:false`; stock user-tx rows pass create+query,
  delete, link; `$attrs` update accepted and classified as divergence
  (`countsAsStockUserTx:false`); as-guest query still 403 permission-denied
  (CEL-scope fail-closed); unknown as-email 400
  (`/tmp/opencode/stock-compare-cel-bd94a725.json`).
- CEL PR remains blocked until user merges #13/#14. Auth-parity capture requires
  a candidate including #28 (`311346a8`); composed candidate does not yet carry
  #28.

### #13 `57fd838d` classified stock harness rerun (13:58 UTC)

- Rebuilt `/tmp/opencode/instant-blood-pr13-57fd838d` from approved #13 head
  `57fd838d`; fresh `instant_blood_gate_stock_test` with upstream migrations +
  seeded app/admin token, port 8940. Classified stock harness
  `/tmp/opencode/blood-gate-stock-harness/compare.mjs`: exit 0, `failed:false`;
  stock create+query, delete, link pass; `$attrs` update accepted and classified
  divergence (`countsAsStockUserTx:false`); as-guest query 403 fail-closed;
  unknown as-email/as-token 400; as-guest debugQuery 200; no-admin-token client
  error expected. Result `/tmp/opencode/stock-compare-pr13-57fd838d.json`;
  matches the composed `bd94a725` result on the shared rows.

### Auth-inclusive composition `40a82439` (owner completed 14:53 UTC; ledger update 15:19 UTC)

- `feat/blood-cel-compose` published head `40a82439` (clean == origin; commits
  `899eb500` merge of #28 `311346a8` over `bd94a725`, `cf88e27f` composed
  catalog fix, `40a82439` magic-code expiry type fix). Candidate contains
  composed CEL + #13 `57fd838d` framing/cap + #14 `1fd7a330` storage + #28
  `311346a8` auth. NOT a PR and NOT landed; CEL PR remains blocked on the user
  merging #13/#14.
- Verified scope on `40a82439` (fresh DBs, isolated ports):
  - Composed catalog: 19 shared attrs (5 users + 3 refresh + 8 files + 3
    magic), 6 hidden, init-ok visible 13; per-app shared 19. Bootstrap issues
    fixed on the way: duplicate `CREATE TABLE app_admin_tokens` DDL and two
    missing `),` parens at `$files` attr/ident rows.
  - Expiry correction `40a82439`: `auth_triples_created_at_ms()` probes
    `information_schema` for `triples.created_at` `data_type='bigint'`;
    `consume_magic_code` uses bigint-ms floor when upstream-migrated schema,
    timestamptz floor otherwise (`MAGIC_CODE_EXPIRY_MINUTES = 1440`).
  - Full gate fresh `instant_blood_gate_celauth_test`/`_mig_test`, port 8950,
    `./scripts/test.sh` exit 0, **145/145 passed, 0 failed, 0 refused**,
    integration + restart integration green (`/tmp/opencode/celauth-40a82439-gate.log`).
  - Release binary `/tmp/opencode/instant-blood-celauth-40a82439`. Raw-TCP cap
    probe (`INSTANT_BLOOD_MAX_HTTP_BODY_BYTES=1024`, `/tmp/opencode/cap-raw-probe-celauth-40a82439.out`):
    200 small / 413 oversized / 400 malformed / 411 missing / 400 duplicate-same
    / 400 conflicting.
  - Classified stock fixture `/tmp/opencode/stock-compare-celauth-cf88e27f.json`
    (30 rows, `failed:false`, 0 unexpected): magic-code rows green
    (`generateMagicCode` header app_id, `sendMagicCode`, `verifyMagicCode`
    fresh code returns user + refreshToken, deprecated shim, wrong code 400,
    missing bearer 401); guest query 403 fail-closed / as-guest debugQuery 200 /
    unknown impersonation 400 as classified.
  - Integrated isolation fixture `/tmp/opencode/isolation-fixture/2027-01-01T14-51-52-results.json`
    on `40a82439` (DB `instant_blood_gate_iso_1798815112342`, port 8932):
    **68 passed / 0 failed / 68** in 96.8s; zero cross-tenant violations under
    load; magic-code tenant binding 10/10 and admin cap framing 4/4 green.
    Kept separate from the prior `bd94a725` 54/54 baseline
    (`14-46-42`) and earlier partial baselines.
  - RSS absolute: boot idle 3.7 MiB -> after-connect 856.2 MiB (delta 852.6 MiB
    / 48 sessions ~= **16.7 MiB/conn**, soft-flagged) -> load-start 856.2 MiB ->
    peak 889.1 MiB (+32.9 MiB over 60s) -> cleanup-settle 23.3 MiB (97.4% of
    peak returned) -> end 40.3 MiB. Message flow 60s/48 WS: tenant-A sent 1575 /
    received 4351; tenant-B sent 1610 / received 4520; 540 admin tx OK;
    established-after-cleanup 0; teardown killed pid, dropped DB, ports
    8932-8934 free.
- Open deviations carried (not silent passes):
  - Normal guest query still 403 fail-closed (`admin_impersonation_unavailable_response`);
    guest-CEL owner dispatched 15:19 UTC.
  - Same-app admin impersonation on perm-checks fail-open: 200 `{result,check-results}`
    vs spec/upstream 400 `Cannot test perms as admin`.
  - Admin tx does NOT push `refresh-ok` to subscribed WS sessions (WS tx does).
  - ~16.7 MiB per connected WS session setup RSS cost; connected-RSS diagnosis
    fixture dispatched 15:19 UTC against the 8 MiB `WS_FRAME_MAX` + 64 KiB
    head allowance hypothesis.
  - Blood admin handlers require admin Bearer token on as-token/as-guest routes
    while upstream `optional-admin-token-test` passes with null token.
  - #28 PR head `311346a8` still lacks the `40a82439` expiry correction and
    migrated-schema regression; expiry follow-up owner dispatched 15:19 UTC on
    `feat/blood-auth-parity`.

### 15:19 UTC supervisor checkpoint — three owners launched

- `auth-expiry-fix-20270101-1519` (PR #28 follow-up, `feat/blood-auth-parity`,
  port 8919, DBs `instant_blood_gate_authexpiry_{test,mig_test}`): port
  `auth_triples_created_at_ms` + bigint-ms expiry, one focused migrated-schema
  postgres test, full gate, push.
- `guest-cel-parity-20270101-1519` (single writer, `feat/blood-cel-compose`,
  port 8952, DBs `instant_blood_gate_guestcel_{test,mig_test}`): upstream
  `get-perms!` `.Guest`/`.Entity` enforcement through task-E/F CEL paths on
  `/admin/query` + `/admin/transact`, remove guest 403 placeholder, keep 400
  `Cannot test perms as admin`, cross-app containment, one focused postgres
  test update.
- `rss-diagnosis-20270101-1519` (read-only, writes only
  `/tmp/opencode/rss-fixture/`, port 8935, DB `instant_blood_gate_rss_test`):
  staged `/proc` VmRSS at 0/1/8/24/48 connections (boot, idle-open,
  idle-upgraded, first frame, traffic, large frame, cleanup-settle) to separate
  connection setup from traffic and test the 8 MiB allowance hypothesis on
  `/tmp/opencode/instant-blood-celauth-40a82439`.
- Launch IDs are in the supervisor thread ACK (message after 15:19 checkpoint);
  one writer per worktree preserved (no overlap with #13/#14/#15/#24-#28).

### PR #28 expiry follow-up at `5107f952` — exact-head re-review APPROVE

- Owner `auth-expiry-fix-20270101-1519` pushed `5107f952` to
  `feat/blood-auth-parity` (owner gate fresh `instant_blood_gate_authexpiry_*`,
  port 8919: 118/118 exit 0).
- Independent exact-head re-review (`review-auth-expiry-5107f952-20270101-1545`):
  **APPROVE**. auth.blood hunks byte-identical to verified `40a82439`; new test
  `postgres migrated bigint created_at verifies fresh and rejects expired magic
  codes` asserts bigint column, fresh ms code consumes, 1441-min-backdated code
  rejected; reviewer reproduced that pre-fix SQL errors on the migrated bigint
  schema (non-tautological). Fresh reviewer gate
  `instant_blood_gate_reviewauth3_{test,mig_test}` port 8928: exit 0, 118/118,
  integration + restart ok. PR #28 comment `issuecomment-8284446465`.
- PR #28 now carries the integrated `40a82439` expiry correction. Not merged;
  merge decision remains with the user.

### Connected-RSS diagnosis fixture (read-only, completed 15:34 UTC; owner `rss-diagnosis-20270101-1519`)

- Fixture: `/tmp/opencode/rss-fixture/rss-2027-01-01T15-33-47-results.json`
  (+ `-run.log`), binary `/tmp/opencode/instant-blood-celauth-40a82439`
  (from `40a82439`), fresh DB `instant_blood_gate_rss_test`, port 8935, no repo
  edits; teardown killed server, dropped DB, port free.
- Staged `/proc` VmRSS (MiB, cumulative N=1 / 8 / 24 / 48):
  - a boot idle (N=0): 3.74
  - b raw TCP accept only: ~0 marginal (fresh accepts never added RSS; batch
    values carry prior-batch carry-over)
  - c WS upgraded, 0 frames, 5s settle: 6.04 / 38.04 / 143.95 / 465.07
    (~3.8 MiB/conn average, noisy 0.9-7.7, no clean ~8 MiB step)
  - d first small frame (init -> init-ok): 22.06 / 102.19 / 337.44 / 676.14
    (marginal 8.8-16.0 MiB/conn — dominant cost)
  - e +20 small msgs/socket: 22.06 / 139.32 / 412.99 / 783.29
  - f 64 KiB -> 1 MiB frame/socket: 22.06 / 129.78 / 372.77 / 821.44 (net
    <=2.3 MiB/conn, mostly allocator churn)
  - g all closed + 10s: 175.35 retained (not back to boot)
- **Verdict: 8 MiB `WS_FRAME_MAX` + 64 KiB pre-decode allowance hypothesis
  REJECTED.** Growth is per-session runtime initialized at first frame
  (init/session setup plus traffic), ~17.0 MiB/conn matches the isolation
  run's 16.7 MiB/conn. No memory pass claimed; bounded remediation slice to be
  named (session init machinery, not the buffer allowance). Rooms/presence
  fan-out, schema/indexing, final load/isolation remain open.

### Guest-CEL parity at `318cde48` — owner + independent re-review APPROVE

- Owner `guest-cel-parity-20270101-1519` pushed `318cde48` to
  `feat/blood-cel-compose` (delta `40a82439..318cde48`: 2 files,
  `blood-server/admin.blood` +174 and `blood-server/admin_tests.blood` +165):
  new `admin_run_impersonated_query` / `admin_run_impersonated_transact`
  (`admin.blood:1122+`, `1194+`) run the same task-E/F CEL enforcement as the
  ws paths (Session `admin=false`, guest user `None`, entity user resolved to
  an app-scoped id), stored rules via `rules_get`, no-rules default-allow;
  denied tx returns `ImpersonatedTxOutcome.Denied` at `admin.blood:1227` before
  `Storage.commit_plan`; admin routes (`admin_run_query` / `admin_run_transact`)
  unchanged; perm-check routes untouched; placeholder
  `admin_impersonation_unavailable_response` deleted with no refs; as-token /
  malformed / unresolved / cross-app preserved; fail-closed on
  storage/eval error. Renamed single postgres test `postgres admin routes
  require admin token and impersonated query/transact enforce stored rules`
  (8 `@tag("postgres")` tests in `admin_tests.blood` before and after, no
  duplicates; gate count stays 145).
- Owner gate fresh `instant_blood_gate_guestcel_{test,mig_test}` port 8952:
  145/145 passed exit 0, integration + restart ok.
- Independent exact-head review `review-guestcel-318cde48-20270101-1555`:
  **APPROVE**. Head `318cde48` == origin, clean, worktree untouched;
  independent gate fresh DB pair port 8953 (`/tmp/opencode/guestcel-review-gate.log`):
  `listed=0 picked=145 executed=145 passed=145 failed=0 skipped=0 refused=0`,
  `GATE_EXIT=0`, integration + restart ok. Live fixture
  (`/tmp/opencode/guestcel-review-live.sh`, `-results.txt`, seed
  `guestcel-review-seed.sql`, binary
  `/tmp/opencode/instant-blood-guestcel-review-318cde48`, port 8954, DB
  `instant_blood_gate_reviewguest_live_test`):
  - (i) guest query with no rules 200 full data;
  - (ii) guest transact no rules 200 `{"tx-id":2}`, G3 persisted via admin query;
  - (iii) deny rules via `/admin/rules`: guest query 200 `{"goal":[]}`, guest
    transact 403 permission-denied, G4 absent;
  - (iv) `as-email` owner 200 with data, other user 200 `{"goal":[]}`; denied
    tx 403 with nothing committed;
  - (v) `as-token` owner 200 with data, other-user refresh token 200
    `{"goal":[]}` (tokens seeded hashed per `hash_token`);
  - (vi) app-B token against app A 400 `param-missing`;
  - (vii) `/admin/query_perms_check` + `/admin/transact_perms_check` as admin
    400 `{"type":"bad-request","message":"Cannot test perms as admin"}`;
  - (viii) admin query/transact unchanged (200 / `{"tx-id":3}`) with rules
    installed.
  Teardown: reviewer server killed, all 3 reviewer DBs dropped, ports
  8953/8954 free.
- Accepted residuals (non-blocking): denied-tx message generic
  (`"Permission denied: not permitted by this app's permission rules."`) vs
  upstream per-action `"Permission denied: not <perm>"` (status/type match);
  CEL-eval failure surfaces as 400 `param-missing` via existing
  `admin_param_response` (fail-closed, consistent); Entity session hardcodes
  `type:"email"` (only `user.id` binds auth).
- Not yet opened as a PR: CEL PR stays gated on the user merging #13/#14.
  `318cde48` remains the approved guest-CEL reference while the next
  composed lineage is verified.

### 16:19 UTC checkpoint + 16:34 UTC launches (test-only #28 composition; bounded session-RSS slice)

- Supervisor checkpoint 16:19 UTC (main pos 11566/11567) asked for the clean
  test-only composition of `318cde48` + `#28 5107f952` now with one writer,
  gate on the actual published SHA, then the stock fixture rerun with guest
  success/deny controls and isolation; and either dispatch of the first-init
  memory remediation or the exact launch blocker.
- Coordinator reply (main pos reply + supervisor ACK 16:34 UTC, supervisor run
  ordinal 44): coordinator re-verified the non-checkout merge preview
  `git merge-tree --write-tree 318cde48 origin/feat/blood-auth-parity` = tree
  `2174423447bbf6cabf5b2127a5c3e4d4369f084a`; `git diff --stat 318cde48 <tree>`
  shows only `blood-server/migrations_compat_tests.blood | 51 +` and
  `auth.blood` is byte-identical between the two heads; composed branch is
  clean at `318cde48` and `feat/blood-session-rss` was prepared at `318cde48`
  with its upstream unset (local branch only).
- Two independent owners launched 16:34 UTC, one writer each, distinct
  worktrees / ports / DBs, no overlap:
  - `compose28-5107f952-20270101-1634` (implementation,
    `opencode`/`aistack/coding-go`, worktree `feat/blood-cel-compose`):
    `git merge --no-edit origin/feat/blood-auth-parity`, confirm diff vs
    `318cde48` is exactly the 51-line test addition, commit + push, fresh gate
    DBs `instant_blood_gate_compose28_{test,mig_test}` port 8955 (expect
    146/146: composed lineage 145 plus the migrated-schema expiry test), build
    release binary `/tmp/opencode/instant-blood-compose28-<sha>`. No fixture
    runs. Task ID
    `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Acompose28-5107f952-20270101-1634`
    (run ordinal 1).
  - `session-rss-20270101-1634` (implementation,
    `opencode`/`aistack/coding-go`, prepared worktree `feat/blood-session-rss`
    at `318cde48`, local branch only): copied staging fixture under
    `/tmp/opencode/session-rss-fixture/` (DB
    `instant_blood_gate_sessionrss_test`, port 8936; never edits
    `/tmp/opencode/rss-fixture/`), baseline staged VmRSS on a fresh release
    binary, bounded first-frame/session allocation fix (8 MiB `WS_FRAME_MAX`
    hypothesis stays rejected; no memory-pass claim until measured), exactly
    one new `@tag("postgres")` regression test (never tx-id adjacency),
    commit + `push -u origin feat/blood-session-rss`, fresh gate DBs
    `instant_blood_gate_sessionrss_{test,mig_test}` port 8937 (expect
    146/146), after-build + identical staging rerun, teardown. Task ID
    `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Asession-rss-20270101-1634`
    (run ordinal 1).
- Next after the compose owner publishes the new SHA and its gate passes:
  separate exact-head independent review, then the existing stock harness rerun
  on the new candidate with `INSTANT_BLOOD_EXPECT_GUEST_200=1` +
  `INSTANT_BLOOD_EXPECT_ATTRS_REJECT=1` plus guest success/deny and negative
  controls, then the isolation fixture repeat (`ISO_BINARY`/`ISO_PORT`/
  `ISO_DB_PREFIX`) on the new candidate. `318cde48` evidence stays preserved.
- Still explicitly open with owners/dependencies: rooms/presence fan-out (owner
  unassigned; dependency `feat/blood-rooms-presence` `9a39af75` /
  composition); schema/indexing (blocked on single-owner overlap with
  `transact.blood` and the #13 admin stream); dashboard routes (unowned; #27
  `43c9379c` approved, #13 contract alignment pending). No landing approval
  requested.

### Composed candidate `8c09e53b` (318cde48 + #28 5107f952) — test-only composition gate 146/146 + isolation 68/68

- Owner `compose28-5107f952-20270101-1634` merged `origin/feat/blood-auth-parity`
  (`5107f952`) into `feat/blood-cel-compose` and pushed
  `8c09e53b891d68c25a745f130142e7d349347e64` (HEAD == origin, worktree clean).
  `git diff --stat 318cde48 8c09e53b` is exactly
  `blood-server/migrations_compat_tests.blood | 51 +` — the verified
  migrated-schema bigint-ms magic-code expiry regression test — with zero
  production-code delta; `auth.blood` already byte-identical to `5107f952`.
- Owner fresh gate `instant_blood_gate_compose28_{test,mig_test}` port 8955
  (`/tmp/opencode/compose28-gate.log`): exit 0,
  `listed=0 picked=146 executed=146 passed=146 failed=0 skipped=0 refused=0`,
  integration + restart ok. Release binary
  `/tmp/opencode/instant-blood-compose28-8c09e53b`. Both gate DBs dropped, port
  8955 free.
- Isolation fixture repeat (`iso-compose28-8c09e53b-20270101-1640`,
  binary `/tmp/opencode/instant-blood-compose28-8c09e53b`, port 8932, DB
  `instant_blood_gate_iso_comp28_1798821672946`): **68 passed / 0 failed / 68**
  — results `/tmp/opencode/isolation-fixture/2027-01-01T16-41-12-results.json`,
  log `compose28-8c09e53b-run.log`. Zero cross-tenant violations under load;
  magic-code tenant suite 10/10; admin cap-framing probes 4/4; message flow
  all PASS. RSS: boot 2.7 MiB → loadStart 863.9 MiB → peak 884.0 MiB →
  cleanup 23.4 MiB (0.974 of peak returned) → end 41.5 MiB; hard bound PASS,
  soft flag ~16.8 MiB/connection setup cost persists (covered by the bounded
  `feat/blood-session-rss` slice). OBSERVE lines carried forward (upstream
  admin perm-check fail-open baseline; admin tx no WS `refresh-ok`).
  Teardown: server pid 733192 terminated, DB dropped, port 8932 free.
- Pending at docs time: independent exact-head review + stock/live fixture
  verification of `8c09e53b` (`review-compose28-8c09e53b-20270101-1640`,
  running) and bounded session-RSS remediation
  (`session-rss-20270101-1634`, running on `feat/blood-session-rss`).

### Independent exact-head review `review-compose28-8c09e53b-20270101-1640` — APPROVE

- Head `8c09e53b891d68c25a745f130142e7d349347e64` == `origin/feat/blood-cel-compose`,
  detached review checkout clean; diff vs `318cde48` exactly the 51-line
  `migrations_compat_tests.blood` expiry regression test; `auth.blood` blob
  `9981eb34…` identical across `5107f952`/`8c09e53b`/`318cde48`; zero
  production-code delta.
- Independent gate fresh DBs port 8938 (`/tmp/opencode/compose28-review/review-gate.log`):
  exit 0, `picked=146 executed=146 passed=146 failed=0 skipped=0 refused=0`,
  integration + restart ok; the new test name fired (targeted run picked=1
  passed=1).
- Stock harness on port 8939 with `INSTANT_BLOOD_EXPECT_GUEST_200=1` +
  `INSTANT_BLOOD_EXPECT_ATTRS_REJECT=1`
  (`/tmp/opencode/compose28-review/stock-compose28.json`): exit 0,
  `failed:false`, 30 rows, zero unclassified-unexpected (sole `unexpected`
  field is the classified `$attrs` divergence); `as-guest query` 200 success
  control; magic-code/tenant rows green.
- Live guest success/deny controls (i)–(viii) all pass on port 8941
  (`/tmp/opencode/compose28-review/live-results.txt`): no-rules guest query 200
  full data, guest tx 200 persisted; deny rules → query 200 `{"goal":[]}`, tx
  403 with G4 absent; as-email/as-token owner vs other split; cross-app token
  400 `param-missing`; admin perms-check 400 `Cannot test perms as admin`;
  admin query/transact unchanged.
- Negative controls (`negative-controls.txt`): unknown as-email 400, invalid
  as-token 400, missing bearer 401 on magic-code routes (400 record-not-found
  on `/admin/query`, documented upstream shape), app-B token on app A **403**
  magic-code / 400 query (brief's "401" matches no route on this head; same as
  base behavior, not candidate-introduced), missing app_id 400.
- Teardown: 0 review processes, ports 8938/8939/8941 free, all 4 review DBs
  dropped; repo/worktree untouched (detached review checkout removed by
  coordinator).
- Composed candidate `8c09e53b` is now independently verified end-to-end;
  `318cde48` remains preserved as the prior approved guest-CEL evidence.

### 17:15 UTC checkpoint — session-RSS remediation complete `a2d074ee`; rooms/presence fan-out contract + #23 schema/indexing slice 1 launched

- `session-rss-20270101-1634` (child thread
  `...delegate-task%3Asession-rss-20270101-1634`, `feat/blood-session-rss`):
  COMPLETE. Published head `a2d074eefae01ec896e84f759465b0ee0b7e5ba2` ==
  `origin/feat/blood-session-rss`, worktree clean, diff vs `318cde48` =
  `server.blood` (+49) and `server_storage_tests.blood` (+175, one
  `@tag("postgres")` test "postgres live ws first frame spanning multiple recv
  chunks still inits"); no wire/auth/CEL change.
  - Gate (fresh `instant_blood_gate_sessionrss_{test,mig_test}`, port 8937,
    `/tmp/opencode/sessionrss-gate.log`): exit 0,
    `listed=0 picked=146 executed=146 passed=146 failed=0 skipped=0 refused=0`,
    integration + restart ok. Release binary
    `/tmp/opencode/instant-blood-sessionrss-a2d074ee`.
  - Staged fixture same DB `instant_blood_gate_sessionrss_test` / port 8936:
    baseline `318cde48` `/tmp/opencode/instant-blood-sessionrss-base`
    (`rss-2027-01-01T16-40-49-results.json`): init at n=48 715.03 MiB, max
    781.83 MiB, total 13.181 MiB/conn through 1 MiB traffic (marginal tcp
    5.96 MiB/conn). After `a2d074ee` binary
    (`rss-2027-01-01T17-12-44-results.json`): ~4 MiB at initial connection
    (init frame 1), **45.42 MiB at init frame 48** (corrected 17:49 — see
    correction entry below; independent reviewer measured 43.56 MiB at 48),
    `f2-large-1m` n=48 77.9 MiB peak, total 1.415 MiB/conn (only real 1 MiB
    payload traffic), post-close 10/15 s 17.3 MiB; verdict string REJECTED
    applies only to the obsolete eager-allowance hypothesis, dominant stage
    now `tcp-accept` 0.866 MiB/conn. Residual: allocator retains peak high
    water; real in-flight frame payload still scales bounded by existing
    8 MiB `WS_FRAME_MAX` (pre-existing).
  - Teardown: no instant-blood processes, gate/fixture/probe DBs dropped,
    ports 8936/8937 free.
- New launches this cycle (one writer each, isolated, `opencode` /
  `aistack/coding-go`):
  - `rooms-fanout-20270101-1715` (read-only contract/verification owner,
    taskId `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Ab38f85ec-84c7-4ddf-ad52-5141f22dbf1c`,
    child thread `thread:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Ab38f85ec-84c7-4ddf-ad52-5141f22dbf1c`):
    cross-process rooms/presence fan-out slice-2 contract grounded in
    `rooms.blood` (in main via PR #4, `9a39af75` ancestor of `7f90f41e`/`8c09e53b`)
    and scaling slice 1 `bdf382d8`; outputs under
    `/tmp/opencode/rooms-fanout-20270101-1715/`; no worktree edits, no ports
    8936-8959.
  - `schemaops-slice12-20270101-1715` (#23 schema/indexing implementation
    owner, taskId `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A60d1d579-4acf-4664-bfb2-d21e69e7d4d6`,
    child thread `thread:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A60d1d579-4acf-4664-bfb2-d21e69e7d4d6`):
    first #23 owner; slices 1–2 (update-attr partial patch/type+cardinality
    validation + soft delete-attr with `deletion_marked_at`/tombstones/index
    exclusion) from contract PR #23 `ce8050c4`; fresh isolated worktree
    `feat/blood-schema-ops` based on composed `8c09e53b` (has #13 admin
    transact helpers; no active `transact.blood` writer; #13 writer inactive),
    gate DBs `instant_blood_gate_schemaops_{test,mig_test}` port 8956 /
    restart 8957.
- Note: `feat/blood-aggregates-count` remains a verified duplicate of #12
  `7f90f41e` (no unique work; worktree left intact).

### 17:19/17:35 UTC cycle — RSS fix `a2d074ee` reviewed APPROVE + independently rerun; composed `66360a5f` gated 147/147

- `review-rss-a2d074ee-20270101-1732` (taskId
  `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A4f2f034d-f9e8-4e70-a643-01cd8538f45a`):
  COMPLETE — exact head `a2d074ee` == `origin/feat/blood-session-rss`,
  clean, parent `318cde48`, diff exactly `server.blood` 47+/2− and
  `server_storage_tests.blood` +175. Verdict **APPROVE**, no blocking
  defects (3 nits: no deterministic 64 KiB boundary-frame test, inline
  payload-length parse duplication, `srv_live_port` fallback). Independent
  fresh gate (own DBs `instant_blood_gate_rssreview_{test,mig_test}`, port
  8933): exit 0, `picked=146 executed=146 passed=146 failed=0 skipped=0
  refused=0`, integration + restart ok; targeted native `-k "recv chunks"`
  run `picked=1 executed=1 passed=1 refused=0`. Independent same-workload
  staged rerun (copied `run-rss.mjs`, DB
  `instant_blood_gate_rssreview_fixture`, port 8935, exact-head binary
  sha256 `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`): exit 0, 0 errors, 0 socket errors, 118.8 s,
  51.13 MiB sent / 2160 msgs identical to owner; init `d-init-frame`@48
  **43.56 MiB** (flat 3.94→43.56; baseline 715.03), peak **75.78** (owner
  77.90, baseline 781.83), per-conn **1.375 MiB** (owner 1.415, baseline
  13.181), post-close +10 s **5.59 MiB** (owner 17.30, baseline 21.31).
  Teardown verified: all `instant_blood_gate_rssreview_*` DBs dropped,
  ports 8933/8935 free, zero instant-blood processes, review worktree
  clean at `a2d074ee`. Evidence
  `/tmp/opencode/rss-review-20270101-1732/`.
- `compose-rss-20270101-1732` (taskId
  `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Aca32c619-e3f3-49c5-8dd4-df053fce00b5`):
  COMPLETE. `feat/blood-compose-rss` published
  `66360a5fb009429522624125de5bfdc884383529` == origin, clean; parents
  `8c09e53b` × `a2d074ee`; tree `6d86c0d91471…` == approved merge-preview
  tree; diff vs `8c09e53b` exactly `server.blood` (+47/−2) +
  `server_storage_tests.blood` (+175), zero conflict markers. Fresh gate
  (DBs `instant_blood_gate_compose_rss_{test,mig_test}`, port 8955): exit
  0, `listed=0 picked=147 executed=147 passed=147 failed=0 skipped=0
  refused=0`, integration ok + restart integration ok
  (`/tmp/opencode/compose-rss-gate.log`). Release binary
  `/tmp/opencode/instant-blood-compose-rss-66360a5fb009` sha256
  `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`
  (full 64-char digest; earlier shortened/truncated values superseded);
  compose_rss DBs dropped, port 8955 free, no processes. Compose writer ran
  no stock/isolation/memory fixtures (as scoped).
- Separate verification owner dispatched (after review APPROVE + compose
  gate, verification only, no source edits): `verify-compose-rss-66360a5f`,
  taskId
  `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A3c3154f5-6b65-4e78-9eba-838da7cde5a7`,
  child thread
  `thread:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A3c3154f5-6b65-4e78-9eba-838da7cde5a7`.
  Scope: stock harness `compare-magic.mjs` (`INSTANT_BLOOD_EXPECT_GUEST_200=1`,
  `INSTANT_BLOOD_EXPECT_ATTRS_REJECT=1`, port 8942, DB
  `instant_blood_gate_verify_stock`), isolation/restart fixture `run.mjs`
  (`ISO_PORT=8944`, `ISO_DB_PREFIX=instant_blood_gate_verify_iso_`),
  sustained-load/RSS `memory.mjs` (port 8947, DB
  `instant_blood_gate_verify_memory`) against exact-head binary
  `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b` on `66360a5f`; owns only ports 8942/8944/8947 and DBs
  `instant_blood_gate_verify_*`; evidence
  `/tmp/opencode/verify-compose-rss-66360a5f/`. (First `delegate_task`
  call was rejected for invalid role/isolation/mode enums; retried with
  valid `role:"test"`, `isolation:"shared"`, `mode:"async"` — the taskId
  above is the valid dispatch.)
- Rooms/presence slice 2: contract stays authoritative
  (`/tmp/opencode/rooms-fanout-20270101-1715/{contract.md,prerequisites.md,verification.md}`,
  including missed-leave divergence and shadow cleanup limits); writer
  `aff714a9` active in `feat/blood-rooms-fanout` from `bdf382d8`
  (2 files in progress: `rooms.blood` +121, `scaling.blood` +347/−3 at
  17:49 recon), owns port 8924 + DBs
  `instant_blood_roomsfan_{test,mig_test}`.
- #23 schema/indexing slices 1–2: writer `60d1d579` COMPLETE (see next
  entry); slices 3–8 remain blocked on independent review of 1–2.
- Dashboard routes prerequisite record (`DASHBOARD_CONTRACT.md`
  `73f146a9`): composed `66360a5f` has no `/dash/*` or `/superadmin/*`
  routes; #27 authz core `43c9379c` (`authz.blood`/`authz_tests.blood`,
  118/118) clean-merges with `66360a5f` (tree `f495d276…`) but is not
  composed. Prerequisites before a route-owner slice: compose authz core;
  orgs/members/invites/roles schema; dashboard session token
  issuance/acceptance (`Authorization: Bearer <instant_user_refresh_tokens id>`)
  on `/dash`; CLI ticket store (`/dash/cli/auth/register|check|claim|void`);
  then disjoint route slices (`/dash` auth+me, `/dash` apps CRUD,
  schema/perms pull/push, `/superadmin` SDK surface +
  `/platform/oauth/token-info`). Route owner / prerequisite slice to be
  named at the next ownership pass.
- Auth lifecycle coverage remains open: mail delivery, route throttling,
  wrong/expired code mapping; #13/#14 landing + CEL PR await user merge
  approval. No PR merges, no deployment, no docker, no browser QA.

### 17:47 UTC — #23 schema/indexing slices 1–2 written `6dcc26fa`; independent exact-head review dispatched

- `schemaops-slice12-20270101-1715` (taskId
  `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A60d1d579-4acf-4664-bfb2-d21e69e7d4d6`):
  COMPLETE. `feat/blood-schema-ops` committed + pushed
  `6dcc26faa76cfaf4590ced8eed67e9d859641b7c` == origin, clean; diff vs
  `8c09e53b` = 16 files +1183/−59 (`model.blood` +178, `transact.blood`
  +324, `storage_tx.blood` +87, `storage.blood` +66, `admin.blood`,
  `protocol.blood`, `storage_files.blood`, `restore.blood` + 8 test files).
  Owner fresh gate (DBs `instant_blood_gate_schemaops_{test,mig_test}`,
  port 8956 / restart 8957, `/tmp/opencode/schemaops-gate.log`): exit 0,
  `listed=0 picked=153 executed=153 passed=153 failed=0 skipped=0
  refused=0`, integration ok + restart integration ok. Release binary
  `/tmp/opencode/instant-blood-schemaops-6dcc26fa` sha256
  `2d355eb95560ac1d83c30bb8b1908f2c97f5aa7414cdb0a67d5f7924f80186ad`.
  Gate DBs and scratch DB dropped; ports 8956/8957 free.
  Acceptance tests added (all present once): `update_attr_partial_patch_preserves_unset_fields`,
  `update_attr_rejects_invalid_value_type_and_cardinality`,
  `update_attr_many_to_one_rejects_multi_value`,
  `delete_attr_soft_deletes_without_removing_triples`,
  `delete_attr_excludes_soft_deleted_attr_from_queries_and_indexes`,
  `delete_attr_then_add_attr_same_label_gets_new_id`, and
  `@tag("postgres") schema_ops_postgres_soft_delete_partial_index_excluded`
  (partial-index exclusion, `load_app` exclusion, tombstone idents).
  Writer notes: (a) existing server-storage "storage failure leaves cache
  untouched" fixture now duplicates an ident uuid instead of ident name
  (add-attr model now checks ident names, spec gap 10) with same rollback
  assertions; (b) a mid-gate `on-delete` serialization edit was reverted
  and committed tree is stated byte-identical to gated tree; (c) local
  postgres-tag runs need a fresh DB because shared `instant_blood_test`
  drifted. No merges/deploys; Blood 0.0.26 unchanged; docs branch untouched
  by writer.
- Independent exact-head review dispatched: `review-schemaops-6dcc26fa`,
  taskId
  `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Addcf8896-f1bb-4279-8920-4f0046aa5a39`,
  child thread
  `thread:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3Addcf8896-f1bb-4279-8920-4f0046aa5a39`.
  Review-only: spec `ce8050c4` slices 1–2 semantics (update-attr partial
  patch/strict enums/many→one/ident availability; delete-attr soft delete,
  tombstone format, triples preserved invisible to query/count/lookup/index/
  partial PG index/same-tx optimistic resolution), the 7 acceptance tests,
  the modified storage-failure fixture, native postgres test execution,
  fresh gate on own DBs `instant_blood_gate_schemaopsreview_*` and own ports
  8948/8949 (8940–8959 pair free), evidence
  `/tmp/opencode/schemaops-review-20270101/`; own PIDs only; teardown proof
  required. Slices 3–8 must be absent.

### 17:49 UTC supervisor corrections — full binary digest, owner init-at-48 measurement, org-schema prerequisite launch

- **Corrected full binary SHA-256** for the published composed head
  `66360a5fb009429522624125de5bfdc884383529` (`feat/blood-compose-rss`):
  `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`
  (64 hex chars). This supersedes the earlier shortened/truncated
  `a0affd71…` / 60-char values in the 17:47 entries above (they are struck
  as historical; every citation now uses the full digest). Supervisor
  reproduced it across the gate worktree executable, the copied release
  binary `/tmp/opencode/instant-blood-compose-rss-66360a5fb009`, and both
  durable reports; verifier `3c3154f5` independently recomputed and recorded
  the exact match in `/tmp/opencode/verify-compose-rss-66360a5f/binary-sha.txt`.
- **Corrected RSS init measurement**: the owner's "~4 MiB" was taken at
  initial connection (init frame 1), not at init frame 48. At init frame 48
  the owner measured **45.42 MiB** and the independent reviewer measured
  **43.56 MiB**, against baseline `318cde48` **715.03 MiB**. Peak after 1 MiB
  traffic: owner 77.90 / reviewer 75.78 / baseline 781.83 MiB; post-close +10 s
  reviewer 5.59 MiB (owner 17.30, baseline 21.31). The corrected figures are
  now also inline in the `a2d074ee` entries above and `PROGRESS.md`.
- **Integrated verification against exact published head `66360a5f`** is
  owned by `verify-compose-rss-66360a5f` (taskId
  `…delegate-task%3A3c3154f5-6b65-4e78-9eba-838da7cde5a7`), ports
  8942/8944/8947, DBs `instant_blood_gate_verify_*`, evidence
  `/tmp/opencode/verify-compose-rss-66360a5f/`. In progress at 18:01 UTC:
  binary identity CONFIRMED (full-digest match); stock harness output
  `stock-66360a5f.json` / `stock-run.log` present; isolation console
  `iso-run-console.log` shows PASS lines; `memory-run.log` (17:55) records
  `memory test failed: InstantError: Permission denied: not perms-pass?`
  from `Reactor._finishTransaction` — cause not yet diagnosed (candidate:
  fixture/perms setup vs regression); no final verdict or teardown proof yet.
  Interpretation waits on the verifier's completion report.
- **#23 schemaops exact-head review** `review-schemaops-6dcc26fa`
  (`…delegate-task%3Addcf8896-f1bb-4279-8920-4f0046aa5a39`) in progress:
  evidence `/tmp/opencode/schemaops-review-20270101/` at 18:02 has
  `diffstat.txt`/`full.diff`, compiled binaries, `gate-test-full.log`
  (`ok listed=0 picked=153 executed=153 passed=153 failed=0 skipped=0
  refused=0`), live server logs; owns ports 8948/8949 + DBs
  `instant_blood_gate_schemaopsreview_*`; no verdict yet.
- **Rooms/presence slice 2**: writer `aff714a9` committed
  `b3094942 feat(blood): cross-process rooms/presence fan-out over NOTIFY
  (slice 2 core)` on `feat/blood-rooms-fanout` (parent `bdf382d8`; files
  `protocol.blood` +76, `rooms.blood` +121, `scaling.blood` +345,
  `server.blood` +36), with a fresh uncommitted edit to
  `scaling_tests.blood` at 18:01 — still in progress; branch local-only
  (not yet pushed; `origin/feat/blood-rooms-fanout` absent). Contract
  (`/tmp/opencode/rooms-fanout-20270101-1715/`) unchanged, including
  missed-leave divergence and shadow cleanup limits; owns port 8924 + DBs
  `instant_blood_roomsfan_*`.
- **One-owner decision for the clean #27 composition + org-schema
  prerequisite: YES, launched.** Worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-org-schema`
  (branch `feat/blood-org-schema`, local-only at launch) at HEAD `a0b6671d`
  = merge of `43c9379c` (authz core) onto `66360a5f`; tree
  `f495d276edeebef8e2674eec169621703cf42f04` equals the clean merge preview;
  diff = only `authz.blood`/`authz_tests.blood` (+641). Owner task
  `orgschema-authz-20270101-1805`, taskId
  `node:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A6847130f-705e-4fd5-b472-d9c0081ee52e`,
  child thread
  `thread:delegated-task:command%3Amcp%3A9655c808-2e6c-4deb-83d4-d0135bef6b15%3Adelegate-task%3A6847130f-705e-4fd5-b472-d9c0081ee52e`.
  Scope: mirror upstream `79_add_orgs` (`orgs`, `org_members`,
  `apps.org_id`+index, `apps.creator_id` nullable; no `instant_subscriptions`
  in Blood), `80_org-invites` (`org_member_invites`), decide/document
  `17_add_teams` deferral, update bootstrap readiness checks for fresh +
  upstream-migrated DBs, storage/model + restore `org_id` acceptance
  (replace `.UnsupportedOrg`), authz grounding on real org rows, tests incl.
  native `@tag("postgres")`; owns ports 8950/8951 + DBs
  `instant_blood_gate_orgschema_*`; evidence under
  `/tmp/opencode/orgschema-gate-20270101/`; single writer, no PR
  merge/deploy/docker/browser QA/`--no-verify`.
- **Remaining dashboard prerequisites after this owner**: dashboard session
  token issuance/acceptance (`Authorization: Bearer <instant_user_refresh_tokens id>`),
  CLI ticket store (`/dash/cli/auth/register|check|claim|void`), then
  disjoint `/dash` + `/superadmin` route slices (per
  `DASHBOARD_CONTRACT.md`). Auth lifecycle coverage remains open (mail
  delivery, route throttling, wrong/expired code mapping). No landing
  decision or cadence change requested; no PR merged/deployed.

### 18:09 UTC — integrated verification PASS + schemaops live-fixture sequencing

- **Integrated verification `verify-compose-rss-66360a5f` (`3c3154f5`)
  COMPLETE — PASS all three suites on exact `66360a5f`.** Binary full
  sha256 `a0affd7191cba66c4627828d7154e7a6a5c488f79bac326587978944ef8e468b`
  matched independently (`binary-sha.txt`). Report
  `/tmp/opencode/verify-compose-rss-66360a5f/summary.md`.
  - Suite 1 stock `compare-magic.mjs`: exit 0, `failed:false`, 30 rows,
    0 unclassified/unexpected; row names/order and classified `$attrs`
    divergence byte-identical to the compose28 reference.
  - Suite 2 isolation `run.mjs`: exit 0, 68/68 checks (check-ID set
    byte-identical to compose28 reference), magic-code 10/10, cap-framing
    4/4, 0 cross-tenant violations, 0 connections after cleanup; RSS peak
    5.0 MiB / end 5.0 MiB (pre-fix `8c09e53b` reference 884 MiB peak;
    per-connection setup ~17.6 MB → ~14.8 KB).
  - Suite 3 sustained-load: unmodified worktree `memory.mjs` FAILED
    (`InstantError: Permission denied: not perms-pass?`), root-caused as
    pre-existing harness staleness (memory.mjs predates CEL task F commit
    `94cea25c`; non-admin ws add-attr is admin-only on any recent
    Postgres-backed head; prior successful reports exist only from pre-task-F
    heads/saved names `memory-smoke.json`, `memory-full.json` (2026-12-29) and
    `memory-postgres-48.json` (2027-01-01 08:32, slope 3.28 KB/round), not
    from this head). Passing run used copied `memory-verify.mjs` with only a seeding block
    modeled on `restart.mjs` `bootstrapAppSchema` (app row + admin token
    via psql, `goals.id`/`goals.title` via POST `/admin/transact`);
    measurement logic untouched, worktree file unchanged, earlier failed
    logs `memory-run{,2,3}.log` kept. Result: 480 updates / 40 rounds,
    RSS flat 4440→4440 KB (slope 0.0 KB/round), PG connections max 1 /
    settled 1. This steady-state fixture differs from the independent
    large-frame peak 75.78 MiB; **retain both workloads**.
  - Teardown: all `instant_blood_gate_verify_*` DBs dropped (0 rows),
    ports 8942/8944/8947 free, own PIDs gone; only schemaops reviewer
    pid left untouched.
- **#23 schemaops exact-head review (`ddcf8896`) live-fixture permutation
  identified as reviewer sequencing, not a regression yet.** Reviewer's
  separately seeded live fixture hit `Permission denied: not perms-pass?`
  because its first ws touch cached an empty app (`attrs: []` in init);
  POST `/admin/transact` does not refresh a stale cached `AppDb`. Clean
  rerun on fresh server + fresh mig DB with seeding as first touch
  reproduced the exact writer success line (`gate-live.log` 18:06) and
  restart persistence (`gate-restart.log` 18:06); `gate-test-full.log`
  153/153. Reviewer is now probing same-tx step-order behavior via admin
  API; verdict pending. Coordinator comparison to confirm the stale-cache
  behavior is pre-existing on both `8c09e53b` and `6dcc26fa` is planned
  on own fresh fixtures (ports 8952/8953, DBs
  `instant_blood_gate_schemaopscompare_*`) before any slices 3–8
  advance.
- **Rooms/presence slice 2 (`aff714a9`)**: parser issue root-caused to a
  stray paren in `shadow_set_presence` and fixed; two runtime assertion
  failures remain under probe-test investigation; uncommitted
  `scaling_tests.blood` edit; branch still local-only.
- **Org-schema/authz owner (`6847130f`)**: active reading authz core,
  restore/model references, and upstream org role strings; worktree
  `a0b6671d`, no evidence dir or commit yet.
- **First disjoint auth-lifecycle slice**: owner to be named at next
  capacity pass after the schemaops review verdict frees a slot; exact
  dependency = independent schemaops verdict; slice will base on
  `66360a5f` in its own worktree (inheriting #28 `5107f952` and #24
  `1a93fcb4`). No new delegate dispatched this checkpoint.

### 18:15 UTC — coordinator writer-vs-reviewer bootstrap comparison (resolves live permission attribution)

- Ran coordinator-owned 4-case comparison `/tmp/opencode/schemaops-compare-20270101/run-compare.sh`
  (summary `/tmp/opencode/schemaops-compare-20270101/summary.md`), fresh
  migrated DB per case (`instant_blood_gate_schemaopscompare_*`), ports
  8952 (`8c09e53b`, sha `f2f97aa7…`) and 8953 (`6dcc26fa`, sha `2d355eb9…`).
  - **Writer ordering (seed before any ws touch)**: both `8c09e53b` and
    `6dcc26fa` → `seed ok tx-id 1`, `live.mjs` `integration ok: …` exit 0.
  - **Reviewer ordering (ws `subscribeQuery` touch first, then same seed)**:
    both `8c09e53b` and `6dcc26fa` → `empty-ws-touch {"data":{"goals":[]}}`,
    then `InstantError: Permission denied: not perms-pass?` exit 1.
  - Verdict: the reviewer's live denial is a pre-existing fixture-sequencing
    artifact (server `Store.apps` caches an empty `AppDb` on first ws touch;
    `admin/transact` does not refresh a stale cached `AppDb`) present on the
    pre-schemaops baseline, cleared on both heads with the writer's
    seed-first bootstrap; not introduced by `6dcc26fa`.
  - Teardown: all 4 compare DBs dropped (0 rows), ports 8952/8953 free, no
    compare server PIDs. Reviewer port 8948 / pid 2863954 untouched.
- Independent schemaops review verdict (`ddcf8896`) still pending (probing
  same-tx step order / update tombstone / `$`-ident behavior on 8948); slices
  3–8 remain gated on that verdict.
- Verifier `3c3154f5` summary corrected: prior successful `memory.mjs`
  reports do exist under other names (`memory-smoke.json`, `memory-full.json`,
  `memory-postgres-48.json`); ledger corrected above. On this head the
  unmodified harness still fails deterministically (pre-task-F staleness),
  and the passing run is flatter (slope 0.0 vs 3.28 KB/round, growth 0 vs
  172 KB).
- Rooms (`aff714a9`): added probe `room_probe.blood` + `scaling_tests.blood`
  edit, still chasing two runtime assertion failures; not pushed. Org-schema
  (`6847130f`): started `storage_schema.blood` edit, extracted
  `bootstrap_extract.sql`, evidence dir created 18:13; no commit yet.

### 18:50 UTC — supervisor checkpoints 18:19/18:34/18:49 ACKed; schemaops review APPROVE; rooms + org-schema published; four owners launched

- **Supervisor checkpoints ACKed** (main thread `51ca8591-06f4-4b22-97ff-dd670aef2625`):
  18:19 UTC (`pos 1143`/`1145`) and 18:34 UTC (`pos 1167`/`1169`) ACKed
  ~18:50 UTC; 18:49 UTC (`pos 1188`, run 55, item 1190) acknowledged this
  cycle. Cadence
  remains 15 min, healthy streak 0; no landing approval requested, no PR
  merged/deployed, Blood 0.0.26 preserved.
- **#23 schemaops slices 1–2 independent exact-head review `ddcf8896`
  COMPLETE — APPROVE with non-blocking findings** (`6dcc26fa`, report
  `/tmp/opencode/schemaops-review-20270101/review.md`): fresh independent gate
  `picked=153 executed=153 passed=153 failed=0 skipped=0 refused=0` on own
  fresh DBs `instant_blood_gate_schemaopsreview_{test,mig_test}`, ports
  8948/8949, `BLOOD_NO_VERDICT_CACHE=1`; native postgres slice test 1/1
  refused=0, all 6 slice tests 6/6; live + restart integration ok;
  same-tx/deletion matrix 17/17 incl. atomic-rollback receipts; scope
  containment confirmed (no slices 3–8). Findings:
  - **F1 (follow-up required, non-blocking)**: tombstoned-ident collisions
    (`<uuid>_deleted$<name>`) surface as a PG storage error (400
    `record-not-found` admin body) instead of `BadAttr` on PG-backed servers
    because `Storage.load_app` filters `deletion_marked_at IS NULL`; model
    check cannot see tombstone idents. Uniqueness never violated (PG pair
    constraint, atomic, DB-verified 0 rows); control live-pair collision is
    correct `BadAttr`. Follow-up owner: schemaops slice 3 writer `ed330cca`
    (sole owner) making validation tombstone-aware (consult `idents` incl.
    `_deleted$`) + PG test
    `schema_ops_postgres_restore_attr_ident_collision_rolls_back`.
  - **F2 (note)**: reviewer could not reproduce writer's gate binary
    (`2d355eb9…`, 2,949,504 B) from committed tree (`f264ad29…`, 2,873,728 B)
    across dev/opt2/opt3/lto; binary-fingerprint identity unverified, but
    worktree clean at `6dcc26fa` (`git write-tree` `7d4576e0…`), reviewer's
    fresh gate over committed tree green, writer gate log internally
    consistent. Non-blocking toolchain variance.
  - **F3 (minor cosmetic, pre-existing family)**: `attr_label` can leak
    `<uuid>_deleted$<name>` into cursor-error messages; out of scope, polish.
  - **F4 (minor)**: forward-identity equal to attr's own reverse pair caught
    only by PG layer (same storage-failure surface as F1); same follow-up
    bucket, implement at same validation layer if feasible.
  - Reviewer teardown clean: own ports 8948/8949 freed, own DBs dropped,
    evidence copies removed, worktree clean at `6dcc26fa`; other owners' DBs
    untouched.
- **Coordinator writer-vs-reviewer bootstrap comparison** resolved the live
  permission question: pre-existing stale-`AppDb`-cache fixture artifact on
  both `8c09e53b` and `6dcc26fa`; **retained as existing parity gap** (first
  ws touch caches empty app; POST `/admin/transact` does not refresh stale
  cached `AppDb`).
- **Rooms/presence slice 2 writer `aff714a9` COMPLETE** at
  `27b613fe7d7792e16855ef8a759a81e976814419` on `feat/blood-rooms-fanout`
  (pushed to origin; no PR opened). Diff base `bdf382d8`→head 9 files
  +1904/−25 (core `b3094942` 4 files +564/−14; tests/integration/spec
  `27b613fe` 5 files +1340/−11). Gate exit 0:
  `picked=126 executed=44 passed=126 failed=0 skipped=0 refused=0 cached=82`
  (44 fresh + 82 cached; baseline 121 + 5 new); integrations live, tls,
  restart, scaling phases 1/2/2.5/3/3b all ok (phase 2 RSS peak 14 MB, growth
  0 MB, fds 24→12; phase 2.5 rooms join/broadcast/disconnect crossed servers
  via notify tick; phase 3b unset channel keeps room presence and broadcasts
  isolated). Binary `/tmp/opencode/instant-blood-roomsfan-27b613fe`
  2,487,616 B sha256
  `4d654f5eb0a87dc1145135cc419b8ba2061f0d8ae7a87822220db351f6359eb66`
  (server sources identical between `b3094942` and `27b613fe`; test/docs-only
  delta). Hermetic-only vm rerun 82/82 + 7 refused (baseline host-effect
  refuses); scoped native postgres 4/4. Teardown: own `roomsfan` DBs dropped
  (0 rows), port 8924/8925 free, no own PIDs; stray URL-shaped debris
  directory removed. Limitations retained: channel/reconnect semantics and
  missed-leave divergence + shadow-cleanup limits per
  `specs/phase3-rooms-fanout.md`.
- **Org-schema/authz writer `6847130f` COMPLETE and published** at
  `252701870157fa4d963f94ec6b214f9ced5062ad` on `feat/blood-org-schema`
  (pushed to origin; no PR opened). Base `a0b6671d` (= merge of authz core
  `43c9379c` onto `66360a5f`); diff 8 files +1104/−13 (`orgs.blood` +400,
  `storage_schema.blood` +179, `orgs_tests.blood` +236, `authz_tests.blood`
  +68, `restore.blood` +69, `restore_tests.blood` +50, migrations compat
  +55, PROGRESS +60; stat aggregates 1104 insertions / 13 deletions); commits `60f77513` impl + `25270187` progress.
  Gate exit 0 (uncached): `picked=154 executed=154 passed=154 failed=0
  skipped=0 refused=0` (baseline 149 + 5 new; restore validation extended for
  creator/org exclusivity), live + restart integration ok, release binary
  sha256
  `68c9cbaa61d76b7b9f1fd0c2a26397cfd40cae7742a1aef428e949fe84111108`.
  Five focused native postgres cases all passed (schema shape, storage
  round-trip, authz org grounding, org-owned restore with null creator,
  migrated-schema org compat) in `native-*.log`. Bootstrap verified fresh
  (BOOTSTRAP_OK + idempotent second run), upstream-migrated 124-mig DB
  (early return, second run identical), pre-org upgrade in place. Upstream
  `79_add_orgs`/`80_org-invites` mirrored (audit 79/80) with explicit
  deferrals recorded (incl. `17_add_teams`, deferred last-owner triggers,
  `app_members`/`subscriptions`/restore-job FK parity); restore
  accepts exactly-one creator/org and null creator/org_id job. Evidence
  `/tmp/opencode/orgschema-gate-20270101/`; teardown clean (all
  `instant_blood_gate_orgschema*` DBs dropped, ports 8950/8951 free, own PIDs
  gone, other owners' DBs untouched). Owner gate does **not** establish
  deferred last-owner triggers, creator/org constraint parity, app_members,
  subscriptions, restore-job FK parity, or dashboard routes.
- **Four disjoint owners/tasks launched** (all active in registry, status
  `running`, provider opencode / `aistack/coding-go`; none completed at
  18:50 UTC):
  1. **Rooms slice 2 independent review** `83d03fa7-4930-4c8a-ae6c-6d77336fe33f`
     (`review-rooms-27b613fe`), worktree
     `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/rooms-27b613fe`
     detached at `27b613fe`; evidence `/tmp/opencode/rooms-review-20270101/`;
     owns port 8950 + DBs `instant_blood_gate_roomsreview_{test,mig_test}`;
     must verify 126/126 gate with verdict cache disabled, phase 2.5/3b
     integration, binary sha `4d654f5e…`, retained channel/reconnect and
     missed-leave limitations, teardown. In progress (diff patches written
     18:50; no verdict yet); port 8950 currently not listening.
  2. **Org-schema independent review** `ff356c6e-c782-413c-bbc8-1e7d207520e2`
     (`review-orgschema-25270187`), worktree
     `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/orgschema-25270187`
     detached at `25270187`; evidence `/tmp/opencode/orgreview-20270101/`;
     owns port 8952 + DBs `instant_blood_gate_orgreview_*`; must audit 79/80
     mirror + deferrals, authz grounding, restore exactly-one creator/org +
     NULL creator/org_id job, fresh/upgrade/restore preservation, 154/154
     gate, 5 native cases, teardown. In progress (diffstat + storage_schema
     diff written 18:50; no verdict yet); port 8952 not listening.
  3. **Schemaops slice 3 + F1 writer** `ed330cca-1ed5-4a55-afd7-edd54f795d95`,
     worktree `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-schema-ops-slice3`
     branch `feat/blood-schema-ops-slice3` from `6dcc26fa`; owns port 8954 +
     DBs `instant_blood_gate_slice3_{test,mig_test}`; evidence
     `/tmp/opencode/schemaops-slice3-20270101/`; scope = slice 3 restore-attr
     + exact 4 tests + native PG collision test, F1 tombstone-aware validation
     consulting `idents` incl. `_deleted$`, F4 at same validation layer if
     feasible; must not implement slices 4–8; push branch, no PR.
     Evidence dir empty at 18:50, branch local-only.
  4. **First disjoint auth-lifecycle slice** `81285d20-c862-4ce3-92d7-1ab40101a1fb`,
     worktree `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-auth-lifecycle`
     branch `feat/blood-auth-lifecycle` from `66360a5f`; owns port 8956 +
     DBs `instant_blood_gate_authslice_{test,mig_test}`; evidence
     `/tmp/opencode/auth-lifecycle-slice1-20270101/`; scope = injectable
     email-delivery interface/fake sender for magic-code send (auth spec §64),
     code hash-only storage/no plaintext in responses or logs with redaction,
     deterministic tests; **explicitly excludes #24 throttling (`1a93fcb4` NOT
     in `66360a5f`), OAuth, and #24-dependent runtime routes**; push branch,
     no PR. Evidence dir empty at 18:50, branch local-only.
- **Auth dependency confirmed**: `1a93fcb4` (rate limit, #24) and `43c9379c`
  (authz core, #27) are NOT ancestors of `66360a5f`; `5107f952`, `318cde48`,
  `a2d074ee` are. Route throttling remains blocked on #24 integration;
  magic-code send/verify runtime routes remain open until justified.
- **Dashboard prerequisites remain open/unowned**: dashboard session token
  issuance/acceptance (`Authorization: Bearer <instant_user_refresh_tokens id>`),
  CLI ticket store (`/dash/cli/auth/register|check|claim|void`), then
  disjoint `/dash` + `/superadmin` route slices.
- **Worktrees verified clean/disjoint at 18:51 UTC**: review/rooms-27b613fe
  `27b613fe` detached clean; review/orgschema-25270187 `25270187` detached
  clean; feat/blood-schema-ops-slice3 `6dcc26fa` clean; feat/blood-auth-lifecycle
  `66360a5f` clean; parent worktrees rooms `27b613fe`, org `25270187`,
  schemaops `6dcc26fa`, compose `66360a5f` clean. No listeners in
  `8940–8959` at 18:42/18:51 UTC; no `instant-blood` owner PIDs.

### Rooms slice 2 independent review — APPROVE (`27b613fe`, 2027-01-01 ~18:56 UTC)

- Review task `83d03fa7-4930-4c8a-ae6c-6d77336fe33f` COMPLETE at
  `27b613fe7d7792e16855ef8a759a81e976814419` (detached worktree
  `review/rooms-27b613fe`, clean before/after); report
  `/tmp/opencode/rooms-review-20270101/review.md`. Verdict: **APPROVE with
  non-blocking findings** (F1 no-op leave-room still emits an envelope → one
  redundant unchanged refresh frame, no divergence and heals stale shadows;
  F2 documented at-most-once emit drop consistent with slice 1; F3 reviewer
  rebuild bytes differ from writer — no path embedding, tree gate green;
  F4 2s negative-control window informational). No blocking findings.
- Independent evidence: diff base `bdf382d8`→head 9 files +1904/−25, no merge
  commits, no PR (`gh pr list` empty). Full gate on fresh own DB pair
  `instant_blood_gate_roomsreview_{test,mig_test}` + port 8950, cache
  disabled: exit 0 `picked=126 executed=126 passed=126 failed=0 skipped=0
  refused=0`; integrations live, tls (8951), scaling phases 1/2/2.5/3/3b ok
  (phase 2 RSS peak 14 MB, growth 0, fds 24→12), restart ok; standalone
  `integration/scaling.mjs` rerun exit 0 with same phase 2.5/3b metrics.
- Native `@tag("postgres")` repo-wide: `picked=37 executed=37 passed=37
  failed=0 refused=0`; scoped `scaling_tests.blood` 7/7 with all 5 new tests
  present and substantive (canonical wire order, idempotent shadow, app
  isolation, oversize marker token, malformed drop, disconnect enumeration,
  mixed-kind channel dispatch).
- Binary: reviewer rebuild from exact head (2,406,464 B) sha256
  `4e5ee5d327ce3f8b72e0f08a913bdda8edff2c70d096c1753202784d1fe00ead`
  differs from writer `/tmp/opencode/instant-blood-roomsfan-27b613fe`
  (2,487,616 B) sha256 `4d654f5eb0a87dc1145135cc419b8ba2061f0d8ae7a87822220db351f6359eb66`;
  non-blocking (F3), server sources identical (test/docs-only delta), tree
  gate green on rebuild.
- Limitations retained and verified: channel/reconnect semantics; missed
  `leave-room`/`disconnect` leaves stale shadow member until matching
  envelope or restart (no persistence/TTL sweep); oversize presence reduction
  documented; slice-1 reconnect test still passing. Slice-2 merge awaits
  user approval (no merge performed).
- Teardown clean: own PIDs gone, ports 8950/8951 free, own DBs dropped
  `WITH (FORCE)`, no DBs outside `roomsreview` touched; diff patches + logs
  in `/tmp/opencode/rooms-review-20270101/`.

### 19:04 UTC supervisor checkpoint — org gate discrepancy under attribution; combined overlap check dispatched

- Supervisor checkpoint 19:04 UTC recorded (cadence 15 min, healthy streak 0,
  no user decision; ledger `74bd3a7d` verified on origin). No duplicate
  writers or idle stall. No landing, deployment or schedule action.
- **Org-schema review `ff356c6e` in progress — org head NOT verified.**
  Owner gate 154/154 at `25270187`; independent reviewer's repeat full gate
  returned `151/154` with `StorageError` on 3 migrated-schema cases
  (`migrated schema resolves Instant-format refresh token on init`,
  `migrated schema supports org relations and org-owned apps`,
  `upstream migrations schema supports commit_plan and restore_app with
  bigint created_at`); fresh/upgrade/refusal checks positive. Reviewer's
  scratch repro shows cold serial pass, 4-test parallel race reproduces 3
  failures; actual Postgres error text still being captured. Preserve
  failures; do not treat `25270187` as verified or base a dashboard route
  gate on it.
- **Org review extended by steer** (message
  `891567cf-7fd9-415c-a28d-9b4e647ef669`, same reviewer `ff356c6e`): compare
  cold parallel starts of parent `a0b6671d` vs candidate `25270187` on
  isolated equivalent migrated fixtures alongside sequential positive
  controls, record actual Postgres error text + commands/SQL/log paths under
  `/tmp/opencode/orgreview-20270101/`, give go/no-go, and if branch-specific
  identify failing delta/hunk and recommend one fix owner after review (no
  fixes in review worktree, own DBs/port 8952, teardown clean).
- **Schemaops slice 3 + F1 `ed330cca` in progress (no poll, not published)**:
  uncommitted edits in `admin.blood`, `model.blood`, `storage.blood`,
  `storage_tx_tests.blood`, `transact.blood`, `transact_tests.blood` on
  `feat/blood-schema-ops-slice3` (base `6dcc26fa`); evidence dir holds built
  binary `instant-blood-check` (2,878,464 B, 19:00 UTC). Supervisor reports
  focused native collision/rollback test returns `StorageError` on its fresh
  fixture; writer diagnosing; no publish or slice-3 pass yet. Slice 4–8
  remain unstarted; keep single writer.
- **Auth-lifecycle slice 1 `81285d20` in progress (no poll, not published)**:
  uncommitted edits in `auth.blood`, `auth_tests.blood`, `main.blood`,
  `server.blood`, `specs/auth.md` on `feat/blood-auth-lifecycle` (base
  `66360a5f`); supervisor reports send-route/delivery seam + consume-expiry
  changes with 9/9 focused tests, preparing commits. Full gate, review and
  delivery/runtime parity remain open; #24 throttling and remaining
  auth/OAuth coverage outside this slice.
- **Freed rooms review slot used for read-only combined-head dependency /
  overlap check**: task `2eb75ab6-ca46-46fc-8d21-8752c2dc7d99` (role research)
  with detached worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/combined-overlap-20270101`
  at `66360a5f`; report `/tmp/opencode/combined-overlap-20270101/report.md`;
  must name next composition base, exclusions, per-candidate ancestry/file
  overlaps/conflict-likely hunks, owner sequencing and verification order
  against GATE_PLAN §3. No edits/builds/DBs/ports by this task.
- Active fixture DBs observed at 19:05 UTC include `orgreview_*`, `slice3_*`
  and `authslice_*` (owned by their tasks); no listeners in `8940–8959`.

### Auth-lifecycle slice 1 writer `81285d20` COMPLETE (`daec073c`); independent review dispatched

- Task `81285d20-c862-4ce3-92d7-1ab40101a1fb` COMPLETE. Branch
  `feat/blood-auth-lifecycle` pushed to `origin` at
  `daec073c4b19e76ce117c5ce32f54aa35b1e1be6` (docs) ← `873242bc` (code+tests)
  ← base `66360a5f`; no PR, no merge, worktree clean at `daec073c`. Diff
  `66360a5f..daec073c`: 6 files +489/−16 (`auth.blood` +197,
  `auth_tests.blood` +255, `server.blood` +37/−, `main.blood` ±1,
  `specs/auth.md` +6/−, `PROGRESS.md` +8).
- Scope delivered: `MagicCodeMail` service in `auth.blood` (default
  `LogOnly` — no network I/O, redacted stderr notice, reports failure;
  deterministic `Memory` fake + `MemoryControl`); `send_magic_code` renders
  upstream default email and delivers through the seam; only SHA-256
  `codeHash` at rest; `/admin/send_magic_code` returns upstream runtime
  `{"sent":true}` instead of upstream admin `{:code}` (deliberate deviation so
  plaintext never leaves server; failure keeps stored code, static 500);
  `/admin/magic_code` keeps upstream admin parity (`{"code":...}`);
  `consume_magic_code` fixed to delete-on-attempt order (expired codes now
  actually deleted); 3 new tests (send→fake→verify with redaction/cross-app/
  replay, expired code reject/consume-once, log-layer determinism/redaction).
- Explicitly NOT implemented (blocked/out of slice): per-`(app-id,email)`
  throttling needs #24 `1a93fcb4` (not ancestor of `66360a5f`); runtime
  `/runtime/auth/*` route parity, guest signup, OAuth. Documented in
  `specs/auth.md` + `PROGRESS.md`.
- Writer gate: full uncached `./scripts/test.sh`, cache disabled, port 8956,
  own DB pair — exit 0 `picked=150 executed=150 passed=150 failed=0
  skipped=0 refused=0` (baseline 147 + 3 new; writer reports 9 focused auth
  tests in earlier run); `live.mjs` ok, `restart.mjs` ok. Binary
  `blood-server/instant-blood` 2,859,200 B sha256
  `6aa6ab3e79870f94fc37246a5ed348556cfda2fbb1be947aa7d07830af2ec5b6`.
  Teardown: both `instant_blood_gate_authslice_*` DBs dropped WITH (FORCE),
  port 8956 zero listeners, no instant-blood processes.
- **Independent review dispatched `b587249a-e48e-4c88-8c2d-b685e80196cc`**
  (role review) at detached worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/authslice-daec073c`
  (clean, `daec073c`), fence port 8950 + own DB pair
  `instant_blood_gate_authreview_{test,mig_test}`, evidence
  `/tmp/opencode/authslice-review-20270101/`. Must verify scope/#24 exclusion,
  full uncached gate, native postgres, binary sha, teardown, and adjudicate
  the redaction tension: `/admin/send_magic_code` is code-free while
  `/admin/magic_code` retains plaintext for upstream admin parity.
- In flight (no poll): org-schema review `ff356c6e` (steered: parent vs
  candidate cold-parallel attribution), schemaops slice 3 + F1 `ed330cca`,
  auth review `b587249a`, combined-head overlap check `2eb75ab6`.

### Auth-lifecycle slice 1 independent review `b587249a` COMPLETE: APPROVE (non-blocking F1–F5) at `daec073c`

- Task `b587249a-e48e-4c88-8c2d-b685e80196cc` COMPLETE. Verdict **APPROVE
  WITH NON-BLOCKING FINDINGS** on `daec073c4b19e76ce117c5ce32f54aa35b1e1be6`
  (`feat/blood-auth-lifecycle`, clean detached worktree
  `review/authslice-daec073c`). Report
  `/tmp/opencode/authslice-review-20270101/review.md`; evidence
  `/tmp/opencode/authslice-review-20270101/` (diff patches, gate/native/
  focused logs).
- Independent evidence (own fresh DBs `instant_blood_gate_authreview_{test,
  mig_test}` @5433, port 8950, cache disabled): full `./scripts/test.sh`
  exit 0 `picked=150 executed=150 passed=150 failed=0 skipped=0 refused=0`
  (baseline 147 + 3 new), `live.mjs` + `restart.mjs` ok; repo-wide native
  `@tag("postgres")` **65/65** exit 0 (actual count at this head is 65, not
  the dispatch's stale 39); focused magic-code tests 4/4; rebuilt release
  binary 2,859,200 B sha256
  `6aa6ab3e79870f94fc37246a5ed348556cfda2fbb1be947aa7d07830af2ec5b6`
  three-way match (writer reported hash, writer binary on branch, reviewer
  rebuild). Diff `66360a5f..daec073c` exactly 6 files +489/−16, two linear
  commits (`873242bc` code, `daec073c` docs), zero merges, no PR open/closed,
  confined to declared scope.
- Verified: `consume_magic_code` single-statement CTE atomic, delete-before-
  expiry (claimed base bug real vs upstream `consume!`); wrong code/email/
  cross-app attempts burn nothing; expired codes deleted+rejected; soft-
  delete filtered; zero-row safe; admin auth 401/403 precedes all three
  routes; no new routes/env holes; only stderr write in auth path is
  LogOnly's static redacted notice; all error responses static; no test-only
  production behavior; #24 exclusion genuine (`1a93fcb4` not ancestor of
  base/head, no throttling code added); exclusions documented in
  `specs/auth.md` + `PROGRESS.md`.
- Findings (all non-blocking): **F1 decision record** — `/admin/magic_code`
  retaining plaintext `{"code":...}` is pre-existing at base, admin-token-
  gated, hash-only-at-rest preserved, faithful to upstream admin parity, and
  outside the dispatch's send-route redaction scope; adjudicated not a
  dispatch violation (forward-looking recommendation recorded). **F2 low** —
  sender constants `noreply@instantdb.com`/"Instant" differ from upstream
  defaults (`verify@auth-pm.instantdb.com`, env-driven name); matters once a
  real provider layer lands. **F3 info** — `LIMIT 1` without `ORDER BY`
  mirrors upstream, only reachable on code collision. **F4 info** — dispatch
  named nonexistent env var `INSTANT_BLOOD_TEST_DB_URL` (repo uses
  `INSTANT_BLOOD_DB_URL`) and a stale test count. **F5 info** — failed send
  leaves stored-but-undelivered code (upstream parity).
- Teardown clean: both `instant_blood_gate_authreview_*` DBs dropped `WITH
  (FORCE)`, port 8950 free, no instant-blood processes, reviewed worktree
  clean detached at `daec073c`, no other owners' DBs/ports touched.
- Auth slice 1 is recorded as APPROVED at `daec073c`; optional 4th merge in a
  future composition only (PROGRESS.md append conflict vs org is trivial,
  clean vs sops). Remaining auth work: route throttling blocked on #24
  `1a93fcb4`; runtime `/runtime/auth/*` parity, guest signup, OAuth, and
  wrong/expired code mapping open.

### Org-schema independent review `ff356c6e` COMPLETE: REJECT (NO-GO) at `25270187`

- Task `ff356c6e-c782-413c-bbc8-1e7d207520e2` COMPLETE. Verdict **REJECT
  (NO-GO)** on `252701870157fa4d963f94ec6b214f9ced5062ad`
  (`feat/blood-org-schema`); reviewed worktree `review/orgschema-25270187`
  kept pristine. Report `/tmp/opencode/orgreview-20270101/review.md`; raw
  error `/tmp/opencode/orgreview-20270101/full_deadlock_text.txt`; matrix
  `/tmp/opencode/orgreview-20270101/attribution/matrix.txt`.
- **Finding 1 (BLOCKER)** — branch-specific reproducible PostgreSQL **40P01
  deadlock** in the bootstrap fill branch on pre-org/migrated DBs. Cause:
  commit `60f77513` added two `ALTER TABLE apps` statements at
  `blood-server/storage_schema.blood:581-582`
  (`ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES orgs(id)`;
  `ALTER COLUMN creator_id DROP NOT NULL`). Filler holds bootstrap advisory
  lock 742019385113 and wants AccessExclusiveLock on `apps`; concurrent
  bootstrappers hold AccessShareLock on `apps` from readiness
  `EXISTS (SELECT 1 FROM apps …)` and wait for the advisory lock. Raw text:
  `ERROR 40P01 deadlock detected; Process 264690 waits for ExclusiveLock on
  advisory lock [666281,172,3285010201,1]; blocked by process 264687.
  Process 264687 waits for AccessExclusiveLock on relation 666327 of
  database 666281; blocked by process 264690.` (`666327::regclass` = `apps`).
  Reviewer cold gate runs `152/154` and `151/154` with 3 migrated-schema
  `StorageError` failures; integration phases never reached.
- Attribution matrix (isolated equivalent migrated fixtures, cache disabled):
  parent `a0b6671d` cold parallel **5/5 PASS** + serial 2/2 PASS; candidate
  `25270187` cold parallel **3/3 FAIL** + serial 2/2 PASS; candidate minus
  `storage_schema.blood:581-582` cold parallel **3/3 PASS** (hunk-pinned).
  Parent bootstrap has zero `ALTER TABLE` statements; the two ALTERs are the
  only ALTERs in candidate bootstrap.
- Everything else verified correct (NOT blocking): schema parity 79/80 with
  recorded deferrals; authz fail-closed; org-aware restore exactly-one-of;
  fresh/upgrade/refusal/survival reproduced at SQL level; 26-condition
  `orgs_ready` audit; fresh bootstrap silent 2 runs; upstream-migrated 124
  migrations replayed; fill idempotent (runs once); upgrade preserves
  creator-owned app with creator intact; 5 new native postgres tests
  substantive; release binary 2,877,760 B sha256 `68c9cbaa…` byte-identical
  to writer; diff 8 files +1104/−13; no merges, no PR.
- **Finding 2 (non-blocking)** — evidence wording: EVIDENCE.md claims
  migrated-DB bootstrap "early-returns silently" and attributes fill NOTICEs
  to a stray `orgs_ready` debug table; on a clean cold pure-replay DB the
  first run actually fills non-destructively and only subsequent runs are
  silent. Trivial nit: `validate_restore` app_id-missing error still reads
  "app and creator are required".
- **Fix**: confined to fill branch of `storage_schema.blood` + parallel
  cold-open regression in `migrations_compat_tests.blood`. One fix owner =
  writer of slice `60f77513` (`6847130f`), dispatched as new task
  `2203dcb4-1247-4be5-93a7-e82d443f8a43` (see below); requires positive
  concurrent cold-open evidence both on already-shaped migrated DBs and
  genuinely old Blood DBs that still need the ALTERs.
- **Status**: `25270187` REJECTED/NOT verified; dashboard route gates remain
  OFF this head and its unfixed branch. Full 154/154 gate, `live.mjs`,
  `restart.mjs`, native sweep and org-schema re-review blocked until fix
  independently rechecked.
- Teardown clean: all 7 `instant_blood_gate_orgreview_*` fixtures dropped,
  no processes, port 8952 free, reviewed worktree pristine at exact head.

### Schemaops slice 3 + F1/F4 writer `ed330cca` COMPLETE (`b26d732c`); independent review dispatched

- Task `ed330cca-1ed5-4a55-afd7-edd54f795d95` COMPLETE. Branch
  `feat/blood-schema-ops-slice3` pushed to `origin` at
  `b26d732c414dca53a394c0e4975dcb31381638ca` (tests) ← `6810cb38` (code) ←
  base `6dcc26fa`; no PR, no merge; worktree clean. Diff `6dcc26fa..b26d732c`
  6 files +669/−51 (`admin.blood`, `model.blood`, `storage.blood`,
  `storage_tx_tests.blood`, `transact.blood`, `transact_tests.blood`;
  second commit alone tests +524/−6). Report
  `/tmp/opencode/schemaops-slice3-20270101/report.md`.
- Implementation map: `model.blood:336` `untombstone_ident_name`:349
  `restored_attr_snapshot`:377 `AppDb.restore_attr`; `transact.blood:485`
  restore-attr step; `transact.blood:173-179` optimistic restore tracking;
  F1 `storage.blood:155-156` `load_app` loads deletion-marked attrs with
  `deletion_ms_expr`; `admin.blood:248` `admin_schema_attr_visible` live gate;
  F4 `model.blood:450-455` `check_attr_ident_names_available` self-pair
  `BadAttr` check shared by add/update/restore.
- Writer gate (own fresh DBs `instant_blood_gate_slice3_{test,mig_test}`,
  port 8954, uncached): exit 0 `picked=159 executed=159 passed=159 failed=0
  skipped=0 refused=0` (153 baseline + 6 new; postgres native); `live.mjs` +
  `restart.mjs` ok; focused in-memory 5/5 (`restore_attr_*` 4 + F4
  `add_attr_rejects_forward_equal_reverse_ident_pair`); focused native
  postgres 2/2 (`schema_ops_postgres_restore_attr_ident_collision_rolls_back`,
  `schema_ops_postgres_soft_delete_partial_index_excluded`); release binary
  2,878,464 B sha256
  `83e13f6e8c095e7abe7d082be85d10cb22c4615f93fd6688f41866456844bcdf`.
  Writer corrected original fixture/assertions; independent review must
  reproduce. Teardown clean (port 8954 free, both gate DBs dropped).
- Slices 4–8 and optional F3 NOT implemented. Slice 3 is NOT yet eligible
  for composition until independent review completes.
- **Independent review dispatched `2d5d9d53-9e8f-420e-accd-c150446fccbe`**
  (role review) in new detached worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/slice3-b26d732c`
  (clean, `b26d732c`), fence port 8948 + own DB pair
  `instant_blood_gate_slice3review_*`, evidence
  `/tmp/opencode/slice3-review-20270101/`, report
  `/tmp/opencode/slice3-review-20270101/review.md`. Must reproduce gate,
  focused/native counts, binary, F1/F4 correctness, tombstone-load leak
  audit, and teardown.

### Combined-head overlap check `2eb75ab6` COMPLETE (read-only)

- Task `2eb75ab6-ca46-46fc-8d21-8752c2dc7d99` COMPLETE. Report
  `/tmp/opencode/combined-overlap-20260101/report.md` (actual path
  `/tmp/opencode/combined-overlap-20270101/report.md`), evidence `data/`.
  Run read-only in detached worktree `review/combined-overlap-20270101` at
  `66360a5f`; no refs/worktrees modified.
- **Named base `66360a5f` (`feat/blood-compose-rss`); next candidate stack
  org-schema `25270187` → schema-ops `6dcc26fa`** (suggested branch
  `feat/blood-compose-org-schemaops`, fresh detached integration worktree,
  single writer). Both merge-tree clean vs base (previews `bfbf00cc` /
  `14424a0d`) and clean with each other (`14424a0d`); org carries
  dash-authz `43c9379c` fully contained (do not compose separately); zero
  patch-id duplicates.
- Exclusions: **rooms `27b613fe`** (server.blood conflict; approved on
  `bdf382d8` TLS+scaling stack not in base; needs explicit merge/cherry
  dispatch after server.blood dispatch reconciliation; note overlap report's
  "rooms writer still active" claim is STALE — writer `aff714a9` completed,
  registry confirms); **scaling `bdf382d8` / TLS `7eebfa1b`** (contained in
  rooms, never standalone); **rate-limit `1a93fcb4`** (conflicts
  storage.blood `StorageError` ~mb:10–24 and `Storage.open` ~mb:48–54,
  `server_storage_tests.blood` ~mb:294–328, server.blood); **streams
  `41b80367`** (server.blood); **sync `8bf29a33`** (protocol/
  protocol_tests/server/storage_schema trigger ~mb:421–427); streams×sync
  conflict each other on `model.blood` (~mb:46, ~mb:59) + server.blood — all
  three must rebase onto the composed base (rlim after sops) with mutual
  reconciliation first. Auth-lifecycle `daec073c` optional 4th merge (only
  trivial PROGRESS.md append conflict vs org, clean vs sops) only after
  review recorded.
- Verification order: (1) merge org → focused native `orgs_tests`/
  `authz_tests`/`restore_tests`/`migrations_compat_tests`; (2) merge sops →
  focused `admin_tests`, `model_tests`, `storage_tx_tests`, `transact_tests`,
  `query_tests`, `backup_tests`, `server_storage_tests` + re-run compat/
  restore + native postgres partial-index exclusion; (3) full
  `scripts/test.sh` ports 8940/8946, DBs `instant_blood_gate_{test,
  mig_test}` @5433 fresh DROP/CREATE, no TLS envs; (4) `live.mjs` +
  `restart.mjs`, optional `memory.mjs` 8947; (5) record SHA/env in
  `COMBINED_GATE_RESULTS.md`, teardown clean.
- GATE_PLAN cross-check: GATE_PLAN.md is stale (declares base `788e7963`,
  §8 recorded heads superseded, unaware of `66360a5f`/org/sops/rooms/auth-
  lifecycle); ledger `PROGRESS.md`/`COMBINED_GATE_RESULTS.md` authoritative.
  Port drift: lanes used 8948–8952 beyond plan's named 8949 — inside fence.
- **19:19 supervisor guidance applied**: keep `66360a5f` as verified anchor
  and account for approved descendant `daec073c`; do NOT follow overlap
  report's org-first order until deadlock fix independently verified; wait
  for `b26d732c` review before treating it as eligible; recheck current
  heads/ancestry; `#27` already contained in org; reserve separate conflict
  reconciliation for TLS/scaling/rooms, #24, sync/streams; record launch IDs.

### 19:19 UTC supervisor checkpoint — three launches (org fix, slice-3 review, slice-4 writer)

- Supervisor checkpoint 19:19 UTC observed (cadence 15 min, healthy streak 0,
  no user decision; supervisor verified origin ledger `46bd913b`, org NO-GO
  matrix, overlap report). No landing, deployment or schedule action.
- Launch IDs recorded (all target `opencode/aistack/coding-go`, async):
  1. **Org bootstrap fix owner `2203dcb4-1247-4be5-93a7-e82d443f8a43`**
     (implementation) — worktree `feat/blood-org-schema` (branch
     `feat/blood-org-schema` @ `25270187`, original slice writer), fence
     port 8950 + DB prefix `instant_blood_gate_orgfix_*`, evidence
     `/tmp/opencode/orgfix-20270101/`. Brief: eliminate 40P01 for both
     already-shaped migrated DBs and genuinely old Blood DBs that still need
     the ALTERs; add parallel cold-open regression in
     `migrations_compat_tests.blood`; Finding 2 wording corrections; full
     uncached gate + native sweep + binary sha + positive concurrent
     cold-open evidence for both cases + negative control; push
     `feat/blood-org-schema`, no PR/merge; fresh independent recheck after
     publication.
  2. **Slice-3 independent review `2d5d9d53-9e8f-420e-accd-c150446fccbe`**
     (review) — detached worktree `review/slice3-b26d732c`, fence port 8948
     + DB prefix `instant_blood_gate_slice3review_*`, evidence/report
     `/tmp/opencode/slice3-review-20270101/`.
  3. **Schemaops slice 4 required-validation writer
     `5ac745aa-46a5-49db-8cba-367621cc2ada`** (implementation) — new branch
     `feat/blood-schema-ops-slice4` in worktree
     `feat/blood-schema-ops-slice4` off `b26d732c`, fence port 8954 + DB
     prefix `instant_blood_gate_slice4_*`, evidence/report
     `/tmp/opencode/schemaops-slice4-20270101/`. Scope = commit-time required
     validation + exact 5 in-memory tests + `schema_ops_postgres_required_
     commit_rollback_keeps_tx_id`; slices 5–8 and F3 explicitly out of scope;
     push new branch, no PR/merge.
- Rooms slice 2 merge, org-schema merge (after fix + recheck), approved auth
  slice 1, schemaops slices 1–3, `66360a5f`, #13/#14/#28 and the CEL PR all
  still await explicit user merge approval; no PR merged, no deploy.

### 19:34 UTC supervisor checkpoint — auth-lifecycle stock/isolation/RSS verifier launched

- Supervisor checkpoint 19:34 UTC observed (cadence 15 min, healthy streak 0,
  no user decision; supervisor confirmed slice-3 reviewer reproduced 159/159
  live/restart, native 64/64 and focused 5/5 + 2/2 on `b26d732c` with a
  fixture-only follow-up probe correction pending; slice-4 writer adding
  acceptance tests; org fix owner scoped guards + parallel fixture). No
  landing, deployment or schedule action.
- **Auth-lifecycle `daec073c` stock/isolation/RSS verifier launched**
  `3ae2ff8b-7820-4a43-92a4-76f1549424ea` (test/verification-only, async,
  target `opencode/aistack/coding-pro`, inherited variant high — dispatched
  via `delegate_task` per supervisor suggestion to use the free auth reviewer
  slot; model recorded here explicitly) — read-only detached worktree
  `review/authverify-daec073c` at `daec073c` (clean), evidence
  `/tmp/opencode/verify-authlifecycle-daec073c/`, exact-head binary copy
  sha256 `6aa6ab3e79870f94fc37246a5ed348556cfda2fbb1be947aa7d07830af2ec5b6`
  (2,859,200 B); exclusive fence ports 8952 (stock) / 8956 (isolation) / 8958
  (steady-state) + DBs `instant_blood_gate_verifyauth_*`; replicates the
  three 66360a5f PASS suites (stock `compare-magic.mjs` 30 rows incl. the one
  classified `$attrs` divergence, isolation/restart 68/68 + magic-code 10/10
  + cap-framing 4/4, memory.mjs unmodified then documented seed-only patch),
  comparing against `/tmp/opencode/verify-compose-rss-66360a5f/`. Verifies
  exact approved head; no source edits/commits/merges; teardown proof
  required. Result pending.
- In flight at 19:34 (no poll): org fix `2203dcb4`, slice-3 review
  `2d5d9d53`, slice-4 writer `5ac745aa`, auth verifier `3ae2ff8b`.

### Schemaops slice 3 + F1/F4 independent review `2d5d9d53` COMPLETE: APPROVE at `b26d732c`

- **Verdict APPROVE, zero blocking findings** at head
  `b26d732c414dca53a394c0e4975dcb31381638ca` (`feat/blood-schema-ops-slice3`,
  diff `6dcc26fa..b26d732c` 6 files +669/−51, two linear commits, no PR;
  report `/tmp/opencode/slice3-review-20270101/review.md`, evidence
  `evidence/`). Reviewer verified in read-only detached worktree
  `review/slice3-b26d732c` and gated/built from a byte-identical `git archive`
  scratch copy, fence port 8948 + DBs `instant_blood_gate_slice3review_{test,
  mig_test}` @5433, no TLS envs.
- **Independent reproduction**: full uncached gate exit 0
  `picked=159 executed=159 passed=159 refused=0` + live.mjs + restart.mjs;
  focused in-memory 5/5 (4 restore + F4); focused native PG 2/2; repo-wide
  native `@tag("postgres")` sweep **64/64** (actual count 64; one initial
  env-only failure of raw-TCP body-cap test without a live server, passes with
  server as in `scripts/test.sh`); release binary rebuilt **2,878,464 B sha256
  `83e13f6e8c095e7abe7d082be85d10cb22c4615f93fd6688f41866456844bcdf`**
  byte-identical to writer's claim and evidence binary (prior-review F2
  resolved for this head). End-to-end adversarial probe (PG-backed server,
  real admin API, 12+ scenarios incl. F1-A/F1-B/F4 add+update, restore
  collision/happy/second/cross-app, restore→delete net state, schema-doc
  leak check): all as specified.
- **Spec conformance**: `restore_attr`/`restored_attr_snapshot`/
  `untombstone_ident_name` (`model.blood:336/349/377`), apply branch
  (`transact.blood:485`), optimistic restore (`transact.blood:173-179`);
  F1 tombstone load (`storage.blood:155-156`) all consumers live-gated
  (verified `/admin/schema` hides tombstones, exact tombstoned-pair add/update
  → 400 "already used" BadAttr); F4 self-pair (`model.blood:450-455`) shared
  by add/update/restore; 7 required tests present, substantive, deterministic;
  updated PG soft-delete test strengthened not weakened; scope clean (no
  slices 4–8 artifacts, F3 deferred).
- **Non-blocking**: prior F1/F2 RESOLVED; F3 (cursor-label tombstone leak,
  cosmetic) deferred; N1 `entities_of` fallback (pre-existing slices-1–2
  corner, no visible leak); N2 dead catch in `untombstone_ident_name`; N3
  restore→delete commits fresh tx row with empty plan (spec-consistent); N4
  epoch-0 mark maps None (negligible). Declared debt slices 4–8 + F3.
- **Teardown clean**: both review DBs dropped `WITH (FORCE)` (0 rows),
  port 8948 free, no stray processes, reviewed worktree pristine at
  `b26d732c`; other lanes untouched.
- **Slice 3 `b26d732c` now eligible** for composition (pending org deadlock
  fix + independent recheck and composition dispatch); slice 4 remains
  dependent on `b26d732c` — writer `5ac745aa` should rebase/carry slice-3
  review corrections if any (none blocking; no source change requested).
- Still in flight (no poll): org fix `2203dcb4`, slice-4 writer `5ac745aa`,
  auth verifier `3ae2ff8b`.

### Auth-lifecycle stock/isolation/RSS verifier `3ae2ff8b` COMPLETE at `daec073c`: Suite 1 FAIL, Suites 2/3 PASS

- Task `3ae2ff8b-7820-4a43-92a4-76f1549424ea` COMPLETE (test/verification-only,
  target `opencode/aistack/coding-pro`). Report
  `/tmp/opencode/verify-authlifecycle-daec073c/summary.md`, evidence same dir
  (`stock-daec073c.json`, `stock-run.log`, `auth-delta-send-probe.txt`,
  `iso-results.json`, `iso-run.log`, `memory-report.json`, `memory-diff.txt`,
  `binary-sha.txt`). Worktree `review/authverify-daec073c` clean at
  `daec073c`; binary copy sha256
  `6aa6ab3e79870f94fc37246a5ed348556cfda2fbb1be947aa7d07830af2ec5b6`
  (2,859,200 B) matched expected.
- **Suite 1 (stock `compare-magic.mjs`) FAIL** vs dispatched `failed:false, 0
  unexpected` criterion: exit 1, `failed:true`, 30 rows, 29/30 identical to
  `/tmp/opencode/verify-compose-rss-66360a5f/stock-66360a5f.json` (row names/
  order, classified `$attrs` divergence row preserved, all other magic-code
  rows green), exactly one differing row (index 13): `send_magic_code
  sendMagicCode via SDK` now `ok:false` HTTP 500 `{"message":"failed to send
  magic code"}` vs `66360a5f` `ok:true {hasCode:true}`; `ok:false` 13 vs 12.
  Raw probe `auth-delta-send-probe.txt`: `/admin/send_magic_code` 500,
  `/admin/magic_code` 200 `{"code":"903286"}`, 2 stored rows, server log
  redacted notice only.
- **Suite 1 root cause (deliberate slice-1 behavior, not harness error)**:
  commit `873242bc` routes `/admin/send_magic_code` through `MagicCodeMail`
  whose production default `MagicCodeMail.LogOnly` performs no I/O and
  reports failure; route maps to static 500 (`server.blood:1133-1142`,
  `auth.blood:533-671`). Documented as intentional in
  `blood-server/PROGRESS.md:474-475` and `specs/auth.md:103` (send route
  returns code-free send shape instead of upstream admin `{:code}`; failed
  send keeps stored code and leaks neither recipient nor code). This is an
  auth-slice behavior delta vs `66360a5f`, not an approved-head regression;
  stock harness/reference expectation for that one row is now stale if the
  deliberate 500-without-delivery is accepted as the new default.
- **Suite 2 (isolation fixture) PASS**: 68/68 checks, check-ID set/order
  identical to reference `2027-01-01T16-41-12-results.json`, magic-code 10/10,
  cap-framing 4/4, 0 cross-tenant violations, 0 connections after cleanup,
  txCount 762, RSS peak/end 5.0 MiB (matches `66360a5f` shape), fixture
  self-teardown ok; new artifacts
  `2027-01-01T19-37-11-results.json`/`-run.log`.
- **Suite 3 (sustained-load/RSS) PASS with documented seed-only copy**:
  unmodified worktree `memory.mjs` exit 1 (`Permission denied:
  not perms-pass?`, known task-F staleness), patched copy
  `memory-verify.mjs` (insertion-only diff, 89 lines, no deletions; seeded app
  + admin token + `goals` attrs before clients) 480 updates / 40 rounds, RSS
  4536→4536 KB, slope 0.0 KB/round, PG connections max 1 / settled 1, 35
  samples; same shape as `66360a5f` report.
- **Teardown verified**: 0 DBs matching `instant_blood_gate_verifyauth_%`,
  ports 8952/8956/8958 free, 8948 free, no own server processes, evidence
  `node_modules` symlink removed, worktree clean at `daec073c`, worktree
  binary unchanged sha `6aa6ab3e…`. Other owners' resources untouched.
- **Unresolved adjudication (not silently changed)**: approved auth head
  `daec073c` left untouched; stock-gate mismatch recorded. Slice owner to
  decide whether the deliberate send-route 500 means the stock harness row/
  reference should be updated (new expected default) or a code change is
  warranted. Until adjudicated, auth slice 1 stays APPROVED for composition
  eligibility but is NOT recorded as fully green on the stock gate; optional
  4th merge in future composition remains gated on this decision. No auth
  edits, harness changes, or reference changes were made by this verifier.

### Schemaops slice 4 writer `5ac745aa` COMPLETE at `7d339e08`; independent review launched

- Task `5ac745aa-46a5-49db-8cba-367621cc2ada` COMPLETE (implementation, target
  `opencode/aistack/coding-go`) on branch `feat/blood-schema-ops-slice4`
  (base `b26d732c414dca53a394c0e4975dcb31381638ca`, two linear commits
  `e1140ed8` feat + `7d339e08` test, pushed to
  `origin/feat/blood-schema-ops-slice4`, no PR). Diff `b26d732c..7d339e08`
  4 files +398/−0 (`model.blood`, `transact.blood`, `transact_tests.blood`,
  `storage_tx_tests.blood`). Report
  `/tmp/opencode/schemaops-slice4-20270101/report.md`.
- Scope delivered: commit-time required validation in `apply_tx_steps`
  (`validate_required_at_commit` before `tx_id` bump / `commit_plan`),
  `ModelError.RequiredAttr { attr_id, entity_id }`, reserved-`$` required
  rule parity (`commit_rejects_reserved_required_attr` with catalog
  `$files` excluded), null triples/soft-deleted attrs invisible,
  delete-entity exempt, update-attr required over existing entities checked;
  writes `e1140ed8` + tests `7d339e08`.
- Writer receipts (not yet independently verified): focused in-memory 5/5
  new and 16/16 related; focused native PG 1/1; full uncached gate
  `picked=165 executed=165 passed=165` (159 baseline + 6) + live.mjs +
  restart.mjs exit 0 on port 8954 + `instant_blood_gate_slice4_{test,
  mig_test}`; release binary 2,883,648 B sha256
  `fc9467e86a252df9175df5415f9ffbffc68f65ab9f01e34654d6f269ddbf0d6f`;
  teardown claimed clean (port 8954 free, DBs dropped, worktree clean).
- **Independent slice-4 review launched `296a7f8c-4601-4404-ae3f-683d4e11789f`**
  (role review, async, target `opencode/aistack/coding-go`, inherited
  variant) in detached worktree `review/slice4-7d339e08` at `7d339e08`,
  fence port 8955 + DBs `instant_blood_gate_slice4review_*`, report/evidence
  `/tmp/opencode/slice4-review-20270101/`. Verdict pending; slice 4 not yet
  eligible.

### 19:46 UTC supervisor guidance applied — auth compatibility gap follow-up

- Supervisor (run ordinal 63, `message:provider:codex:native-item:
  msg_0b8ffc2750ee1398016b380283ae9087d1a7f9af81274edf0b`) verified ledger
  `fbf0fd20` and directed: keep the unmodified stock-client criterion and
  baseline intact; the SDK HTTP 500 on `send_magic_code` is a compatibility
  gap even though `LogOnly` deliberately performs no delivery; keep
  `daec073c` OUT of the compatibility candidate; preserve the 29/30 stock
  evidence; ask the auth owner for ONE bounded follow-up that establishes a
  real delivery path or a precise dependency, with deterministic local
  delivery verification and the unmodified stock harness rerun; no external
  send or deployment needed for local verification; preserve `66360a5f` and
  the isolation/RSS passes for their tested scope.
- **Bounded auth delivery follow-up launched `a9270e84-6001-4774-9d7c-e86f9bc89712`**
  (implementation, async, target `opencode/aistack/coding-go`, inherited
  variant) in worktree `feat/blood-auth-lifecycle-delivery`, new branch
  `feat/blood-auth-lifecycle-delivery` off `daec073c` (created from origin
  `feat/blood-auth-lifecycle`), fence port 8957 + DBs
  `instant_blood_gate_authlifecycle_*`, report/evidence
  `/tmp/opencode/authlifecycle-delivery-20270101/`. Brief: either real local
  delivery path (preferred) or precise dependency with proof; deterministic
  local delivery test; unmodified stock `compare-magic.mjs` rerun expecting
  `failed:false` 0 unexpected (row 13 `send_magic_code` ok:true); full
  uncached gate + native sweep + teardown; push branch, no PR. `daec073c`
  itself stays untouched (approved head, stock-gate mismatch recorded) and
  remains EXCLUDED from the compatibility candidate pending this follow-up
  and its independent verification.
- Still in flight (no poll): org fix `2203dcb4` (no published head yet),
  auth delivery follow-up `a9270e84`, slice-4 review `296a7f8c`. No PR
  merged/deployed, Blood 0.0.26 preserved, no schedule action.

### 19:49 UTC supervisor checkpoint — three streams advancing; org fix gate 156/156 and native 71/71

- Supervisor checkpoint 2027-01-01 19:49 UTC observed (cadence 15 min,
  healthy streak 0, no user decision; verified origin ledger `7fdd20c7`).
  All three assignments accounted for; no duplicate or idle stall.
- **Schemaops slice 4 `7d339e08`**: reviewer `296a7f8c` auditing
  required-validation semantics at exact head, no verdict yet. Slices 5–8
  remain. Keep owner `296a7f8c`.
- **Auth delivery follow-up `a9270e84`**: traced unchanged SDK and route;
  preparing deterministic local delivery path. Supervisor guidance: preserve
  the 30-row stock criterion, use real local transport acceptance to
  establish configured behavior, and document no-provider behavior and any
  production dependency separately. Runtime auth/OAuth and #24-dependent
  throttling remain. `daec073c` stays out of compatibility composition while
  its stock gate is red.
- **Org fix `2203dcb4`**: local fix verified positive focused cold-open
  2/2, old-head negative control captured 40P01; full local gate 156/156 +
  live/restart; repo-wide native `@tag("postgres")` sweep 71/71 with owned
  live server on 8950 (69/71 without it, the two raw-TCP IO tests need the
  server). No published fix head yet; `25270187` stays NO-GO and dashboard
  session/CLI-ticket/route gates wait for fresh independent recheck of both
  DB paths.
- **Next on org fix publication**: register a fresh exact-head independent
  reviewer for parallel-cold checks (both already-shaped migrated and
  genuinely old Blood DBs), native sweep, and integration/restart.
- M4: `66360a5f` remains verified (147/147, 30 stock rows, 68/68 isolation,
  480/40 flat RSS, large-frame peak 75.78 MiB). M5: #13/#27 open at 125/125
  and 118/118. M6: #4 merged; #14/#15/#26 open; rooms `27b613fe` approved.
  M7: #24/#25 open; #25 stacked on #16; 12-reader 14 MB peak FD 24→12.
- No landing, deployment or schedule action; all PR merges await user
  approval; Blood 0.0.26 preserved.

### 19:52 UTC — org fix published at `ca27f5a0`; fresh independent recheck registered

- Org fix `2203dcb4` COMPLETE and pushed fast-forward on
  `feat/blood-org-schema` (`25270187..ca27f5a0`, two linear commits
  `640fa45d` fix+tests, `ca27f5a0` restore message + PROGRESS, 5 files
  +295/−6, clean worktree, no PR/merge). Report
  `/tmp/opencode/orgfix-20270101/report.md`. Writer receipts (NOT yet
  independently accepted): fix gates both `catalog_ready` twins on
  `orgs_ready` and catalog-guards both `ALTER TABLE apps`; focused new
  tests 2/2 (old-head negative control fails both, raw-psql 40P01 5/6 and
  3/4); full uncached gate 156/156 + live/restart on port 8950; repo-wide
  native sweep 71/71 with owned live server; 4 repeat storms + serial
  control 2/2 each; binary 2,879,424 B sha256
  `9c761fd9429981a121904f692f004ed6534d6728c2244f15d2a5cd5dcfc23a93`;
  teardown clean. `25270187` remains NO-GO/rejected.
- **Fresh exact-head independent reviewer launched `69dc4340-8c85-4236-b5df-8d7a26522ef9`**
  (review, async, target `opencode/aistack/coding-go`), detached worktree
  `review/orgfix-ca27f5a0` at `ca27f5a0`, fence port 8956 + DB prefix
  `instant_blood_gate_orgfixreview_*`, report `/tmp/opencode/orgfix-review-20270101/`.
  Brief: own diff audit (cycle-freedom on both migrated and pre-org shapes,
  refusal checks intact, test quality), own uncached focused repeats +
  serial control, old-head negative control, full gate 156/156, native
  sweep 71/71 with owned live server, independent binary sha, teardown.
  Not relying on writer receipts. `25270187` stays NO-GO until verdict.
- Still in flight (no poll): org-fix recheck `69dc4340`, slice-4 review
  `296a7f8c`, auth delivery follow-up `a9270e84`. Composition of
  base `66360a5f` + org-fixed + sops `b26d732c` remains blocked pending
  this recheck. No PR merged/deployed, Blood 0.0.26 preserved, `daec073c`
  stays excluded while stock gate red, no schedule action.

### 20:01 UTC — org-fix independent recheck APPROVE at `ca27f5a0`; composition dispatched

- **Org-fix independent recheck `69dc4340-8c85-4236-b5df-8d7a26522ef9` COMPLETE: APPROVE at exact `ca27f5a033e61420b57d27b858ae53c1730a6e63`**
  (no blocking findings; detached worktree `review/orgfix-ca27f5a0`;
  report `/tmp/opencode/orgfix-review-20270101/review.md`, evidence
  `logs/` + `oldhead/`). Reviewer re-derived everything independently
  (writer receipts not trusted). Static audit: both `catalog_ready` twins
  gated on `base_ready AND orgs_ready`, both `ALTER TABLE apps`
  catalog-guarded, advisory lock position unchanged, refusal checks
  byte-identical to parent and still before fill, only `ALTER TABLE`s in
  source are those two; cycle-freedom holds for pre-org, already-shaped,
  and fresh-empty shapes; `Storage.open` sends exactly `BOOTSTRAP_SQL` so
  tests cover the production path. Tests audit: both shapes with hard
  setup assertions, 6 concurrent real-`BOOTSTRAP_SQL` psql children,
  exit-0 + 40P01-free stderr + end-state probes, self-cleaning, each test
  pins one half of the two-part fix (reverting either half alone is caught).
  Own uncached verification: 4 storm runs 2/2 each + `BLOOD_JOBS=1` serial
  2/2; independent old-head `25270187` negative control 5/6 deadlock on BOTH
  shapes (serial passes; documented AccessShare/advisory/AccessExclusive
  cycle captured), fixed head 0/6 both shapes; full gate 156/156 + live +
  restart (port 8956, fresh DB pair); repo-wide native sweep 71/71 with
  owned live server; release binary 2,879,424 B sha256
  `9c761fd9429981a121904f692f004ed6534d6728c2244f15d2a5cd5dcfc23a93`
  matches PROGRESS.md. Non-blocking: tests are probabilistic detectors of
  the old race (reliable at width 6); `orgfix_scalar` returns last row
  (harmless for scalar probes). Teardown clean (gate + fixture DBs absent,
  port 8956 free, no temp SQL, worktree clean, other lanes untouched).
  **`ca27f5a0` now eligible for composition; `25270187` remains NO-GO.**
- **Composition writer launched `8259ca1c-a5f7-42ed-a9fb-5d1a5ae962fd`**
  (implementation, async, target `opencode/aistack/coding-go`), new
  worktree/branch `feat/blood-compose-org-schemaops` at `66360a5f`
  (created clean). Brief: merge `ca27f5a0` then `b26d732c` (both expected
  clean; org contains dash-authz `43c9379c`); append PROGRESS composition
  record; fence port 8940 + restart 8946, DB prefix
  `instant_blood_gate_composeorgsops_*`; focused native org + sops suites,
  full uncached gate (expect ≥156), repo-wide native sweep with owned live
  server (expect ≥71), binary sha, teardown; push branch, no PR, no merge
  to main. Slice 4 `7d339e08` NOT included (review in flight). Exclusions:
  rooms, auth-lifecycle `daec073c`, rate-limit, streams, sync, TLS/scaling.
  Report `/tmp/opencode/compose-org-schemaops-20270101/report.md`.
- Still in flight (no poll): composition `8259ca1c`, slice-4 review
  `296a7f8c` (port 8955), auth delivery follow-up `a9270e84` (port 8957).
  No PR merged/deployed, Blood 0.0.26 preserved, `daec073c` stays excluded,
  no schedule action.

### 20:05 UTC — supervisor checkpoint ACK

- ACKed 20:04 UTC supervisor checkpoint (ledger `7b301c1e`). Owners unchanged:
  composition writer `8259ca1c` on `feat/blood-compose-org-schemaops` (local
  `c0cd3b38` = base `66360a5f` + `ca27f5a0` + `b26d732c`; no remote head yet;
  gate setup in progress); slice-4 review `296a7f8c` (port 8955; reproduced
  165/165 live/restart + 65/65 native with live server; E2E probe aborts in
  its admin seed before exercising required validation — guided to attribute
  via equivalent fresh fixture/order on parent `b26d732c` vs candidate
  `7d339e08`, not treat seed error as acceptance failure); auth delivery
  follow-up `a9270e84` (port 8957; local `3b1c327e` gate 152/152 +
  live/restart; native 64/66 with the two live TCP IO cases — must reach
  native green with assigned live server + dedicated fixture before
  claiming).
- Post-publication plan recorded: separate exact-head validation for stock
  client, restart/recovery, isolation, sustained load; then dashboard
  prerequisite ownership or concrete dependency recorded.
- `ca27f5a0` approved; `daec073c` stays excluded; `25270187` NO-GO; no
  duplicate writer, stall, landing, deployment or schedule action.

### 20:19 UTC — supervisor checkpoint ACK; composition `527c8d98` recorded; exact-head validation dispatched

- ACKed 20:19 UTC supervisor checkpoint (prior ledger `0c3b6201`).
  Cross-fixture kill guidance relayed to both active reviewers (`296a7f8c`
  slice-4 review on 8955, `7ecb134b` auth-delivery verifier on 8958): stop
  only recorded PIDs, clean only assigned DBs, no process-name-wide
  `instant-blood` kills. Auth isolation retry1 was mid-load (48 ws
  connected, 4.7 MiB) at 20:20 UTC; aborted first-run receipts (58/59
  reported, 9 missing checks) preserved; existing verifier repeats, no
  duplicate auth owner.
- **Composition writer `8259ca1c` COMPLETE at `527c8d98`** on
  `feat/blood-compose-org-schemaops` (pushed to origin; no PR, no merge to
  main). Base `66360a5f`; clean merges `09aee617` (org `ca27f5a0`,
  includes dashboard authz core `43c9379c`) and `c0cd3b38` (slice 3
  `b26d732c`), expected composed tree `a53bf5e4`, commit tree `925124d1`,
  diffstat vs base 23 files +3906/−75. Writer receipts (not yet
  independently accepted): org-focused native 18/18, sops-focused native
  98/98 + shared 14/14, full gate 169/169 + live + restart on 8946,
  repo-wide native sweep 73/73 with owned live server on 8940; binary
  2,894,656 B sha256
  `9b64e41435f8005bcec627ce73ebd56ad1dff4aa276b300d086516bfb594a9d0`;
  exclusions `7d339e08`, `27b613fe`, `daec073c`, `1a93fcb4`, `41b80367`,
  `8bf29a33`, `7eebfa1b`, `bdf382d8` verified absent; teardown clean.
  Report `/tmp/opencode/compose-org-schemaops-20270101/report.md`.
- **Dashboard prerequisite ownership/dependency (recorded)**: authz core
  `43c9379c` is now contained in composed `527c8d98`; `/dash/auth/*` and
  `/dash/cli/auth/*` (sessions, CLI ticket store) are not implemented in
  `527c8d98` or `3b1c327e` (spec only, `specs/admin-api.md:80`); #27
  `57fd838d` admin-api not composed. Dashboard session/CLI-ticket/route
  slices remain unowned and gated on independent acceptance of the composed
  head (org schema accepted at `ca27f5a0`; composition pending verification)
  plus delivery follow-up verdict; next ownership pass to name a route owner.
- **Exact-head validation of `527c8d98` dispatched `3355c7a8-98b2-42e1-ae5d-ed6e0ab6a710`**
  (review, async, target `opencode/aistack/coding-go`), detached worktree
  `review/composeorgsops-527c8d98`, evidence dir
  `/tmp/opencode/verify-composeorgsops-527c8d98/`, fence ports 8952
  (stock) / 8953 (restart) / 8954 (isolation) / 8959 (sustained load),
  DBs `instant_blood_gate_composeverify_{stock,restart,memory}` +
  `instant_blood_gate_composeverify_iso_*`. Suites: ancestry/exclusions
  audit; stock client 30 rows vs `66360a5f`; restart/recovery; isolation
  (expect 68/68); sustained load 480 updates/40 rounds flat RSS. Brief
  requires own binary sha, per-fixture cleanup only, and PASS/FAIL per
  suite in `summary.md`. (First dispatch `bf769355` inherited
  `coding-pro`; cancelled at 20:23 UTC before completion, its own stock-only
  DB `..._composeverify_stock` dropped and own evidence dir cleared, then
  re-dispatched with the approved target.)
- Still in flight (no poll): slice-4 review `296a7f8c` (port 8955),
  auth-delivery verifier `7ecb134b` (port 8958), composition verifier
  `3355c7a8`. `daec073c` stays excluded; `25270187` NO-GO; no PR merged or
  deployed, Blood 0.0.26 preserved, no schedule action.

### 20:26 UTC — Auth-delivery follow-up verifier `7ecb134b` COMPLETE at `3b1c327e`: PASS (daec073c compatibility gap resolved)

- Task `7ecb134b-01b2-413d-b153-b3410db6613f` COMPLETE (review/verification,
  target `opencode/aistack/coding-go`). Report
  `/tmp/opencode/verify-authdelivery-3b1c327e/summary.md`, evidence same dir
  (`diff-daec073c-3b1c327e.patch`, `stock-3b1c327e.json`,
  `stock-compare-vs-ref.txt`, `iso-results.json`, `iso-compare.txt`,
  `memory-report.json`, `binary-sha.txt`, `delivered-message.eml`,
  `stored-triples.txt`, `failure-*`, `teardown-db-count.txt`, plus preserved
  contended first-attempt receipts `iso-run-console.log` /
  `iso-results-contended-first-attempt.json`). Detached worktree
  `review/authdelivery-3b1c327e` clean at
  `3b1c327e9746ead30b32777b39e0e7f4325070b2`; one commit on approved
  `daec073c`, 4 files +228/−11; own release binary 2,890,176 B sha256
  `932e4ef30271b0901eb5642d054c52cdb4395f7f75a83bd00862c2a43597324c`
  matches writer claim. `daec073c` remains untouched and out of the
  compatibility candidate; lineage `3b1c327e` is the eligible candidate.
- **All 10 dispatched checks PASS**: static/diff audit (Spool default, atomic
  write, static 500 on failed write with stored code kept, LogOnly opt-out
  and Memory unchanged, redaction, TMPDIR fallback, docs consistent);
  focused auth_tests 11/11 uncached; full `scripts/test.sh` 152/152 + live +
  restart on 8958 (fresh `_gate`/`_mig`); postgres/native sweep 66/66 with
  owned live server; Suite 1 stock harness (unmodified, sha256 verified
  `310c3103…`) exit 0, `failed:false`, 30/30 rows, `ok:false` 12 == ref,
  **29/30 normalized-identical, sole delta 0-based index 13** (14th row,
  `send_magic_code sendMagicCode via SDK`) `ok:true` both with
  `value.hasCode` false vs true (Blood returns `{"sent":true}`; stock SDK
  reads `.code`) — the daec073c row-13 HTTP 500 blocker is resolved without
  touching harness or reference; Suite 2 isolation **68/68**, 0
  cross-tenant, magic-code 10/10, cap-framing 4/4, txCount 762 == anchor,
  check-ID+verdict set identical to reference artifact
  `2027-01-01T19-37-11-results.json`, RSS peak/end 5.0 MiB (5,246,976 B);
  Suite 3 memory steady state 480 updates/40 rounds, RSS slope 0.0 KB/round
  (4676→4676 KB), PG conns max 1 settled 1 (documented `memory-verify.mjs`
  insertion-only copy; unmodified copy reproduces known task-F staleness);
  deterministic local delivery (POST `/admin/send_magic_code` 200
  `{"sent":true}` → exactly one `.eml` in `/tmp/instant-magic-mail-outbox`,
  filename 12-hex == sha256(recipient)[0:12], no recipient/code; code →
  `/admin/verify_magic_code` 200 `created:true`; stored hash == sha256(code),
  0 plaintext at rest, 0 code/recipient in logs; failure path with blocked
  outbox → static 500 `{"message":"failed to send magic code"}`, stored code
  kept, default outbox unchanged, redacted notice); teardown clean.
- **Isolation contention note (per 20:19 guidance)**: first attempt exited 1
  at 58 pass / 1 fail / 59 checks (`iso-results-contended-first-attempt.json`
  byte-identical to fixture artifact `2027-01-01T20-17-15-results.json`,
  preserved): all security/isolation surfaces green with 0 cross-tenant
  violations; only load throughput floors missed and a post-load admin fetch
  threw under machine load — contention signature, not a code delta (commit
  touches magic-code delivery only). Existing verifier's retry1 finished
  exit 0, 68/68, tracked server PID `1923737`, fixture self-teardown ok;
  did not reproduce; compared against anchor on equivalent fixture (identical
  check IDs/verdicts, txCount 762). No duplicate auth owner launched.
- **Kill discipline addendum**: no name-wide kill ever run; exact-PID kills
  only against recorded PIDs (`1822266`, `1845001`) plus fixture tracked-PID
  teardown (`1871182`, `1923737`); one path-scoped `pkill -f` matched only
  verifier's own wrapper shell; zero `instant-blood` host-wide at that
  moment. All `instant_blood_gate_authdelivery_*` DBs dropped (count 0),
  port 8958 free, `/tmp/instant-magic-mail-outbox` removed; other lanes'
  DBs/artifacts untouched.
- **Non-blocking findings (2 + 1 note)**: constant-UUID fallback in
  `magic_mail_filename` on degenerate RNG failure (theoretical same-ns name
  reuse); delivered messages have no RFC-5322 `Date` header (documented,
  ordering via `X-Instant-Delivered-At-Ns` + mtime); isolation fixture
  load-throughput floors are machine-contention-sensitive. None
  gate-affecting. Open follow-ups remain: production/external SMTP transport
  dependency (local spool is the configured default), LogOnly has no runtime
  env seam by design, runtime `/runtime/auth/*` parity, guest signup, OAuth,
  wrong/expired code mapping, per-`(app-id,email)` throttling, F2 sender
  constants.
- **Composition implication**: `3b1c327e` lineage is now eligible to join the
  compatibility candidate alongside composed org+sops `527c8d98`. Merge-tree
  `527c8d98` + `3b1c327e` → tree `74474da7` with expected modify/modify
  conflict on `blood-server/PROGRESS.md` only (both append near EOF; trivial
  resolution). Inclusion deferred to next composition/ownership pass; no
  merge or PR created.

### 20:27 UTC — Coordinator launches: compose-compat writer, dashboard scoping analyst (read-only)

- **Auth-compatible composition writer `7181bab1-40cc-4a34-b037-060cf35e3662`**
  dispatched (implementation, `opencode/aistack/coding-go`) on its own new
  worktree/branch `feat/blood-compose-auth-delivery` at
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-compose-auth-delivery`
  (created from `527c8d98`, clean). Brief: merge independently PASSED
  `3b1c327e` onto `527c8d98` (`--no-ff`), resolve the expected single
  modify/modify `blood-server/PROGRESS.md` conflict keeping both records; stop
  on any other conflict; verify ancestry/exclusions; record composition;
  build + uncached full gate + focused auth + native postgres sweep + local
  delivery smoke + unmodified stock harness vs `66360a5f` baseline; teardown
  own DBs/PIDs only; push branch, no PR/merge. Lane fence: ports `8960`/`8961`,
  DBs `instant_blood_gate_composecompat_{gate,gate_mig,restart,stock,native}`,
  evidence `/tmp/opencode/compose-compat-20270101/`, own outbox under that dir
  (`BLOOD_MAGIC_MAIL_DIR`), no 8940–8959 use. Pending report.
- **Dashboard prerequisite ownership/scoping analyst `e4f6fa1b-35a4-4b1b-8dcc-d49763d32197`**
  dispatched (design, `opencode/aistack/coding-go`, read-only, no servers/tests)
  in detached `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/dash-scope-527c8d98`
  at `527c8d98`; output `/tmp/opencode/dash-ownership-20270101/scoping.md`.
  Scope: prerequisite inventory (authz core `43c9379c`, `/dash/auth/*` +
  `/dash/cli/auth/*` session/CLI-ticket routes absent in `527c8d98`/`3b1c327e`/`57fd838d`,
  #27 admin-api `57fd838d` overlap/merge-tree with `527c8d98`/`3b1c327e`),
  minimal slice breakdown with acceptance criteria/tests/order, ONE writer-owner
  recommendation for the first dashboard prerequisite slice, and risks with
  file:line evidence. Read-only; no code changes. Pending report.
- In flight at 20:28 UTC: composition verifier `3355c7a8` (evidence shows stock
  30/30 `failed:false` byte-identical to `66360a5f` baseline incl. `$attrs`
  row, restart ok on 8953, isolation 68/68 exit 0 tracked PID `2086898`
  self-dropped DB, memory 480/40 rounds flat 4524→4524 KB; summary pending);
  slice-4 reviewer `296a7f8c` (own E2E probe 23/25; attribution pending).

### 20:30 UTC — Composition verifier `3355c7a8` COMPLETE at `527c8d98`: PASS (all four suites green; exact-head acceptance)

- Task `3355c7a8-98b2-42e1-ae5d-ed6e0ab6a710` COMPLETE (review, target
  `opencode/aistack/coding-go`). Report
  `/tmp/opencode/verify-composeorgsops-527c8d98/summary.md`, evidence same dir
  (`binary-sha.txt`, `build.log`, `instant-blood-527c8d98`, `stock-harness/`,
  `stock-527c8d98.json`, `stock-run.log`, `restart-run.log`, `iso-run-console.log`,
  `iso-checkids-{mine,ref}.txt`, `iso-fixture-{before,after}.txt`,
  `memory-verify.mjs`, `memory-run-{unmodified,pass}.log`, `memory-report.json`).
  Worktree `review/composeorgsops-527c8d98` clean at
  `527c8d980736fdc31cdf4fb324d041a7d05c2c18` before and after; writer receipts
  NOT trusted — binary rebuilt from source, all suites re-run.
- **Binary identity CONFIRMED**: independently built 2,894,656 B, sha256
  `9b64e41435f8005bcec627ce73ebd56ad1dff4aa276b300d086516bfb594a9d0`, matches
  writer report exactly.
- **Ancestry / scope audit PASS**: `66360a5f` (base), `ca27f5a0` (org fix incl.
  `43c9379c` authz core), `b26d732c` (slice 3) are ancestors; all eight
  exclusions (`7d339e08` slice 4, `27b613fe` rooms, `daec073c` auth-fail,
  `1a93fcb4` rate-limit, `41b80367` streams, `8bf29a33` sync, `7eebfa1b` TLS,
  `bdf382d8` scaling) confirmed NOT ancestors.
- **Suite 1 stock client (unmodified `compare-magic.mjs`) PASS**: exit 0,
  `failed:false`, 30 rows, **0 row-by-row deltas vs `66360a5f` baseline**
  (`stock-66360a5f.json`); sole `unexpected` row is the classified `$attrs`
  divergence, identical to reference; 12 expected `ok:false` rows match.
  Stock server pid 2039338 (own, recorded) killed; port 8952 free; DB dropped.
- **Suite 2 restart/recovery PASS**: exit 0, goal
  `bf6515c9-476c-45a9-bbc4-5765ae296815` persisted across server restart (port
  8953), no leftover pid, port free.
- **Suite 3 isolation fixture PASS**: exit 0, **68/68** (http-admin 16/16, ws
  16/16, storage 11/11, magic-code 10/10, cap-framing 4/4, load 11/11), 0
  cross-tenant violations, check-ID set byte-identical to reference
  `2027-01-01T17-53-48-results.json`; RSS bootIdle 2.7 MiB → loadStart 4.7 MiB
  → peak 5.0 MiB → end 5.0 MiB. Own fixture artifacts
  `/tmp/opencode/isolation-fixture/2027-01-01T20-26-01-results.json` +
  `-run.log`; fixture tracked pid `2086898`, self-dropped DB; 8954 free.
- **Suite 4 sustained load/RSS PASS**: exit 0, 480 updates/40 rounds, RSS
  4524→4524 KB, slope **0.0 KB/round**, PG conns max 1 settled 1. Unmodified
  `memory.mjs` independently reproduced to fail (`Permission denied:
  not perms-pass?`, pre-existing CEL task-F harness staleness inherited from
  base); documented override copy verified 73 insertions/0 deletions and
  identical to reference `memory-verify.mjs`; worktree file untouched.
- **Teardown clean**: all `instant_blood_gate_composeverify_*` DBs dropped
  (count 0), ports 8952/8953/8954/8959 free, only recorded PID killed (no
  name-wide kill), slice-4 (`instant_blood_gate_slice4review_*`) and
  auth-delivery resources untouched, shared fixture dir only two own files
  added.
- **Blocking findings: none.** Overall verdict: **PASS at exact `527c8d98`**.
  Composed head `527c8d98` (base + org-schema `ca27f5a0` + schema-ops slice 3
  `b26d732c`) is independently accepted; its writer receipts 169/169 gate +
  73/73 native sweep + live/restart on 8946 are consistent. Auth-compatible
  candidate `feat/blood-compose-auth-delivery` (writer `7181bab1`, merging
  PASSED `3b1c327e`) is the next composition to validate at its exact head.

### 20:34 UTC — Dashboard prerequisite scoping `e4f6fa1b` COMPLETE (read-only): prerequisites already composed, first slice D1 on compose-compat

- Task `e4f6fa1b-35a4-4b1b-8dcc-d49763d32197` COMPLETE (design, target
  `opencode/aistack/coding-go`, read-only in detached
  `review/dash-scope-527c8d98` at `527c8d98`; no servers/tests/edits).
  Report `/tmp/opencode/dash-ownership-20270101/scoping.md` (161 lines).
- **Prerequisite inventory (verified against git):**
  - Authz core `43c9379c` (pure decision core `blood-server/authz.blood` +
    `authz_tests.blood`) **already in `527c8d98`** via base `66360a5f`;
    confirmed `merge-base --is-ancestor 43c9379c 527c8d98` = yes. Gap: pure-only,
    no HTTP Bearer→`Caller` resolver exists in any branch.
  - **#27 admin-api `57fd838d` is already an ancestor of `66360a5f`/`527c8d98`
    and of `3b1c327e`** (`merge-base --is-ancestor 57fd838d 527c8d98` yes,
    `57fd838d` ancestor of `66360a5f` yes; merge-trees
    `527c8d98`×`57fd838d` clean tree `925124d1`, `3b1c327e`×`57fd838d` clean
    tree `70456b17`). **Correction to earlier ledger notes:** "missing
    `/admin/schema` or admin tx-step translation" was STALE — `/admin/schema`
    is at `server.blood:504` and stock `@instantdb/admin` tx-step mapping
    (commit `85200342`) is in via `57fd838d`. **No admin-api composition is
    needed and #27 must NOT be composed first.**
  - `/dash/auth/*`, `/dash/cli/auth/*`, HTTP dashboard session store and CLI
    ticket store exist in **no branch** (swept all local branches incl.
    `57fd838d`, `3b1c327e`, `527c8d98`, `feat/blood-admin-api`,
    `feat/blood-auth-lifecycle-delivery`, `feat/blood-cel-compose`): zero code
    hits, spec-only (`specs/admin-api.md:80`, `specs/auth.md:33`). Primitives
    that do exist: app-scoped refresh tokens `auth.blood:155/:185`,
    `new_refresh_token_for_user:466`, hashed magic codes `:283/:323`; the
    `MagicCodeMail` service + Spool file sink on `3b1c327e`; org/member storage
    in `orgs.blood` (in `527c8d98`).
  - Composition conflict scope re-confirmed: only
    `blood-server/PROGRESS.md` (content) in `527c8d98`×`3b1c327e`; all
    `*.blood` auto-merge clean. Semantic note: merged `POST /admin/send_magic_code`
    takes `3b1c327e`'s redacted `{"sent":true}` + Spool delivery (not the base's
    plaintext `{:code ...}`); stock harness row 13 must be re-verified on the
    compose-compat head (writer `7181bab1` briefed to do exactly this).
- **Slice breakdown (order after compose-compat lands):**
  - **D1 (FIRST, writer-owned):** dashboard session issue/verify +
    `POST /dash/auth/send_magic_code`, `POST /dash/auth/verify_magic_code`,
    `GET /dash`, `GET /dash/me`; files `auth.blood` (or new module),
    `server.blood`, `auth_tests.blood`/`dash_tests.blood`, maybe
    `storage_schema.blood`; acceptance per `DASHBOARD_CONTRACT.md:12-14,75-77`
    and `specs/auth.md:66`; hermetic Memory-fake unit tests + one
    `@tag("postgres")` send→spool→verify→me round trip; size M. **Real design
    decision:** Blood refresh tokens are app-scoped app-user rows
    (`auth.blood:155-185`) vs upstream instant-user-level dash Bearer — D1
    must pick global session table vs documented mapping (affects `/dash/me`
    and CLI check).
  - **D2:** HTTP Bearer→`Caller` resolution + route authz glue over
    `authz.blood` `decide_*`; depends on D1; size M.
  - **D3:** CLI ticket store + `/dash/cli/auth/register|check|claim|void`;
    depends on D1's session issuer only (parallel with D2); size S/M.
  - **D4:** `/dash` apps + org CRUD routes on `orgs.blood`; depends on D2;
    out of first ownership.
- **Recommended ownership (concrete dependency/owner per 19:49 guidance):**
  writer-owner for **D1**, base = compose-compat merge commit (the
  `527c8d98`×`3b1c327e` merge produced by writer `7181bab1`, expected tree
  `74474da7`; **not** raw `527c8d98` or it loses the delivery seam), suggested
  branch `feat/blood-dash-auth-session` at
  `~/.worktrees/ashutoshpw/instant-db/feat/blood-dash-auth-session`. Blocked-on:
  D1 ← compose-compat independent exact-head gate; D2/D3 ← D1; D4 ← D2.
  Nothing waits on `57fd838d`. **Not yet dispatched** — kept gated on
  compose-compat independent acceptance (and a concrete owner task must be
  dispatched after that verdict).
- **Risks (file:line):** R1 WS `__admin-token` ignored (`protocol.blood:361,375`,
  `admin?` always false, zero grep hits) — fail-closed but not parity; R2
  `/admin/*` accepts only `app_admin_tokens` (`admin.blood`, `server.blood:1052-1058`)
  vs authz.blood PAT/OAuth/session model (`specs/admin-api.md:11`) — D2 must
  implement resolver or document divergence; R3 session-token identity (above);
  R4 admin tx never pushes WS `refresh-ok` (`server.blood:450-462` vs `:812`);
  R5 org last-owner/exclusivity not DB-enforced (`PROGRESS.md:478-482,668-675`)
  — D4 must enforce in code.
- **Compose-compat writer `7181bab1` progress (20:34 UTC, in flight):** branch
  `feat/blood-compose-auth-delivery` already at `848a6c15` (`ac2a44a4` merge of
  `3b1c327e` onto `527c8d98`; `848a6c15` PROGRESS record). Writer receipts so
  far: gate exit 0, **174/174 passed** plus live integration + restart
  integration ok on port 8960. Stock harness vs `66360a5f`, focused auth, native
  postgres sweep, and delivery smoke still in flight; no report yet.

### 20:45 UTC — Compose-compat writer `7181bab1` COMPLETE SUCCESS at `848a6c15`; slice-4 verdict APPROVE WITH NON-BLOCKING FINDINGS at `7d339e08`; independent exact-head validation `711c1dff` dispatched

- **Compose-compat writer `7181bab1-40cc-4a34-b037-060cf35e3662` COMPLETE:
  SUCCESS at `848a6c153ec907648215b0000ace85ea34c1d1c1`** (implementation,
  target `opencode/aistack/coding-go`; report
  `/tmp/opencode/compose-compat-20270101/report.md`, 73 lines).
  - Branch `feat/blood-compose-auth-delivery` pushed to origin (no PR), worktree
    clean; two commits on top of `527c8d98`: `ac2a44a4` = `git merge --no-ff
    3b1c327e` with parents `527c8d98` (`^1`) and `3b1c327e` (`^2`), and
    `848a6c15` = PROGRESS.md record only (+18).
  - Single predicted modify/modify conflict in `blood-server/PROGRESS.md`; both
    sides' records kept verbatim in chronological order (527c8d98 composition
    records then 3b1c327e auth records; only `###`→`##` heading-level alignment
    on the two auth record headings plus blank-line separators). `git diff --stat
    527c8d98..HEAD` = exactly the auth-delivery delta, 6 files +706/−16
    (`PROGRESS.md` +15, `auth.blood` +304, `auth_tests.blood` +358, `main.blood`
    2, `server.blood` 37, `specs/auth.md` 6); the five auth files are
    byte-identical to `3b1c327e` (`git diff HEAD 3b1c327e --` empty).
  - Ancestors verified: `ca27f5a0`, `b26d732c`, `3b1c327e`, `527c8d98`,
    `66360a5f`; `daec073c` is an ancestor via `3b1c327e` only (NOT a merge
    parent: `ac2a44a4^2 == 3b1c327e`). Exclusions confirmed absent:
    `7d339e08` (slice 4), `27b613fe` (rooms), `1a93fcb4` (rate limit),
    `41b80367` (streams), `8bf29a33` (sync), `7eebfa1b` (TLS), `bdf382d8`
    (scaling).
  - Writer receipts (not yet independently verified): gate `blood-server/scripts/test.sh`
    on fresh `…composecompat_gate` + `…_gate_mig` port 8960 **174/174 passed**,
    exit 0, live.mjs ok, restart.mjs ok (goal
    `8f8c4ea5-2c0c-43d4-a0bc-d1a12648710f` persisted across restart, port
    39317); focused auth **11/11**; native postgres sweep **76/76** exit 0 vs
    Blood-bootstrapped fresh `…_native` (attempt 1 ran against
    upstream-migrated DB → 59/76, harness mistake preserved as
    `sweep-postgres-native.attempt1-upstream-mig-DB.log`, `_native` recreated
    empty, rerun 76/76); release binary **2,944,256 B** sha256
    `abf657d8abb577e54c9f2ec64d3faf6c0d674233b1f23c620b46345888bbc626`.
  - Deterministic local delivery smoke (own outbox
    `/tmp/opencode/compose-compat-20270101/outbox`): `POST
    /admin/send_magic_code` → **200 `{"sent":true}`** (no plaintext code);
    exactly one `.eml` whose filename suffix `7d283fae594c` ==
    `sha256(recipient)[0:12]` (no recipient/code in filename), body has `To:`
    and 6-digit code; `POST /admin/verify_magic_code` → **200 `created:true`**;
    server log 0 occurrences of email or code (redacted notice only).
  - Unmodified stock harness (sha256
    `310c310398718f55db6807f2ef0b4c7306c0fb89dfa30d4edb811cc91c6b4ed1`): exit
    0, `failed:false`, 30/30 rows, 12 `ok:false` == ref; normalized row-by-row
    vs `stock-66360a5f.json` = **29/30 identical, sole delta 0-based index 13**
    (`send_magic_code sendMagicCode via SDK`: `value.hasCode:false`
    `{"sent":true}` vs ref `true`), exactly the documented delta.
  - Teardown: four recorded server PIDs (2303582, 2329187, 2356034, 2372632)
    killed and confirmed gone (no name-wide kill), all five reserved DBs
    dropped (`%composecompat%` count 0), outbox removed (proof `.eml` kept),
    shared `/tmp/instant-magic-mail-outbox` never created, port 8960 free,
    worktree `git status --porcelain` empty. No source/test/harness edits.
- **Slice-4 independent review `296a7f8c-4601-4404-ae3f-683d4e11789f` COMPLETE:
  APPROVE WITH NON-BLOCKING FINDINGS at exact
  `7d339e08e267be92fa716ed4670b0750485d96d5`** (review, target
  `opencode/aistack/coding-go`; report
  `/tmp/opencode/slice4-review-20270101/review.md`, 105 lines; evidence in
  `/tmp/opencode/slice4-review-20270101/evidence/`).
  - Reviewed diff 4 files +398/−0 (`transact.blood` +82, `model.blood` +2,
    `storage_tx_tests.blood` +113, `transact_tests.blood` +201); linear
    `7d339e08 → e1140ed8 → b26d732c`.
  - Independently reproduced: **165/165 gate** + live.mjs + restart.mjs exit 0;
    focused 5/5 + 16/16 + native-PG 1/1; **65/65 native sweep** with live
    server (framing-test failure proven pre-existing/env-only at baseline);
    rebuilt binary 2,883,648 B sha256
    `fc9467e86a252df9175df5415f9ffbffc68f65ab9f01e34654d6f269ddbf0d6f`
    matching writer.
  - **Seed-error attribution (20:04 checkpoint):** early "record-not-found /
    invalid-token" seed abort was a fixture bug — non-UUID entity ids →
    `.StorageFail` in `commit_plan` entity-id decode flattened by the
    pre-existing `.Invalid`/`.StorageFail` mapping (`admin.blood:149-150`,
    identical at baseline `b26d732c`, file not in slice-4 diff); fixed fixture
    (UUID ids + bootstrap rows) commits (`tx-id:1`). Final seed abort was a
    deliberate fixture effect (out-of-band incomplete `$files` entity), shown
    by a live two-sided attribution run on identical fresh fixtures: parent
    `b26d732c` (binary sha `83e13f6e…`) **committed 200 tx-id 1** over the
    incomplete entity, candidate `7d339e08` **blocked 400 `Missing required
    attribute $files.size`** consuming zero durable rows — candidate-specific
    true positive of the required-attr invariant, not a blocking finding
    (through-API paths never produce it; complete entities pass).
  - Non-blocking findings (file:line in report): (a) WS-path validation runs on
    the never-refreshed process-lifetime `store.apps` cache
    (`protocol.blood:225,250-256,316`) — pre-existing architecture, admin path
    enforces correctly (live-proven); (b) admin `.Invalid`/`.StorageFail`
    flattening hides root causes; (c) enforcement API-level only (no DB
    trigger); (d) `transactions.id` identity gap on mid-commit storage failure
    (pre-existing; validation failures don't burn ids); (e) empty-delta commits
    consume durable ids. Blocking findings: none.
  - **20:34 supervisor correction (PID discipline):** reviewer acknowledged that
    at 20:31:32 UTC it ran a process-name-wide `for p in $(pgrep -x
    instant-blood); do kill $p; done` loop, violating the 20:24 exact-PID rule;
    live work stopped, no servers/tests/probes/kills after 20:34, full PID
    accounting supplied, teardown verified (**0** `instant_blood_gate_slice4review_*`
    DBs remain, port 8955 free, review worktree clean at `7d339e08`, evidence
    preserved). Coordination failure, not a feature verdict; the single
    coordinator-authorized two-sided attribution run used exact recorded PIDs
    2479950/2480377 verified as listeners and killed by PID only.
- **Merge-tree checks (coordinator, read-only):** `848a6c15`×`7d339e08` clean
  tree `575162721354066da4d1c43effd6cce7be2ed8f1`; `527c8d98`×`7d339e08` clean
  tree `b45c3e2fd4222927ea33b2724c1dca4af01bbc3c`.
- **Independent exact-head validation of `848a6c15` DISPATCHED — task
  `711c1dff-ac06-4526-8a76-8be83c6a6958`** (review, target
  `opencode/aistack/coding-go`, async, shared): detached worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/compat-848a6c15` at
  `848a6c153ec907648215b0000ace85ea34c1d1c1`, evidence dir
  `/tmp/opencode/verify-compat-848a6c15/`, own lane ports 8962/8963/8964/8965,
  own DB prefix `instant_blood_gate_compatverify_*`, exact-PID-only cleanup.
  Scope: independent release rebuild vs writer sha `abf657d8…`, ancestry/merge
  audit, full gate 174/174, focused auth 11/11, native postgres sweep 76/76
  (Blood-bootstrapped DB), deterministic local delivery smoke, unmodified
  stock harness 30 rows vs `66360a5f` (expect 29/30 with sole delta index 13),
  restart/recovery, isolation 68/68 vs anchor, sustained load/RSS with
  documented `memory.mjs` override, teardown proof. Awaiting completion notice.
- **Still running:** slices 5–8 scoping analyst `4c390ce8-530b-4a8e-821f-efed88ddc9f6`
  (read-only detached `review/schemaops-scope5-8-7d339e08` at `7d339e08`),
  output `/tmp/opencode/schemaops-scope-5-8-20270101/scoping.md`; no report
  yet at 20:45 UTC.

### 20:47 UTC — Slices 5–8 scoping `4c390ce8` COMPLETE (read-only): 5a/5b split, base stays slice chain, 5a lane port moved to 8966+ (8962 taken by verifier `711c1dff`)

- Task `4c390ce8-530b-4a8e-821f-efed88ddc9f6` COMPLETE (design, target
  `opencode/aistack/coding-go`, read-only in detached
  `review/schemaops-scope5-8-7d339e08` at `7d339e08`; no repo changes,
  branches, worktrees, servers, DBs, or deploys). Report
  `/tmp/opencode/schemaops-scope-5-8-20270101/scoping.md` (164 lines).
- **Slice map (all `file:line` verified at `7d339e08`):**
  - **5a — index-job machinery (L, est. +600–900):** additive `model.blood`
    `Attr` fields (`index_desired`/`index_state` enum
    `NotIndexed/Indexing/Indexed/Removing`/`indexing`/`setting_unique`);
    `storage_schema.blood` fresh attrs DDL 17→20 columns (`indexing`,
    `checking_data_type`, `setting_unique` per upstream
    `36_checked_data_type.up.sql:3-5`, `38_uniqueing.up.sql:1`) + new
    `indexing_jobs` table converging on upstream final shape
    (`36:165-192` + `38` columns; job_status as text+CHECK in Blood DDL, gate
    checks names only) + readiness gate extended (refuse-path
    `storage_schema.blood:489-496` bricks stale pre-5a Blood DBs → fresh-DB
    per lane documented, no auto-ALTER); `TransactionPlan` gains `jobs_upsert`
    (`storage_tx.blood:8-19,136-206`) written inside the existing single
    `conn.tx` (`storage.blood:255+`); `load_app` capability-probes the new
    columns/jobs; bounded idempotent resumable `run_index_job_batch` (+ unique
    variant → conflict sets job errored, `setting_unique=false`); empty-attr
    completes synchronously in-tx; null-triple (`v=null`) read filtering at all
    read boundaries + unique skips nulls, landed in 5a (protects `$isNull`
    `query.blood:1090-1094`, 68-check fixture, required/unique semantics —
    R4); 4 in-memory acceptance tests + PG
    `schema_ops_postgres_index_job_resumes_and_backfills`.
  - **5b — planner fallback + order gate + harness migration (M, est.
    +250–400):** `query.blood:472-499` `resolve_order_specs` enforces
    `is_indexed && !indexing && !deletion_marked_at` with upstream error
    strings, `serverCreatedAt` exempt; PG equality/IN may prune on `ave` only
    when `is_indexed && !indexing` (unindexed fallback must not prune mid-
    backfill); **harness migration (dominant risk R1):** `query_tests.blood:159`
    `one_blob_attr` callers pass `index=false` (:262,:278, ~15 order/cursor tests
    :328-925) → helper constructs Indexed-state attrs; `integration/live.mjs`
    :131-354 orders `books.title` created via stock-client path that hard-codes
    `"index?":false` (`transact.blood:791`) → switch to `serverCreatedAt`
    order; 30-row stock baseline safe (harness never uses `order`, verified).
  - **6 — inferred vs checked types (M, est. +400–500):** `Attr`
    `checked_data_type`/`checking_data_type`; `load_app:189` loads them; accept
    `checked-data-type`/`checkedDataType` at attr-write time only (bootstrap
    catalog rows carry `'string'/'number'` while §6 says `"blob"|"ref"` —
    validate at write time never load); type-check is a second `job_type`;
    unknown name → `BadAttr`; 5 named acceptance tests + PG atomicity test.
    Order-gate typed leg (upstream `instaql.clj:962-965`) recommended **deferred
    to slice-6 PR decision** (R7).
  - **7 — tx ordering + jobs-in-tx atomicity (M, est. +300–400):** list order
    is canonical evaluation order (document in PR; `apply_tx_steps:5-27`);
    commit phases (1)–(6) mapped onto `protocol.blood:248-330`; PG acceptance
    `schema_ops_postgres_tx_attr_jobs_commit_atomically` is the point; 3
    in-memory tests incl. refresh suppression on validation failure.
  - **8 — gap closure (S, est. +100–150):** explicit named `BadStep` for
    `rule-params` (`transact.blood:580` currently generic unsupported tx op);
    cross-app id rejection explicit test (already structurally impossible,
    slice-3 probe P11); same-attr net-state consolidation test; delete-entity
    cascade expansion (:195-196, no named acceptance test) recommended scoped
    out as residual debt.
  - Dependency: linear `5a → 5b → 6 → 7 → 8`, each stacks on previous head.
  - **Risks R1–R8 recorded** (R1 order-gate harness break; R2 migration/refuse
    path; R3 worker lifecycle single-process bounded pump invoked post-commit
    after `broadcast_refresh` + from tests; R4 null-triple filtering belongs in
    5a; R5 `attr_to_json` key set **frozen** across slices 5–8; R6 planner
    mid-backfill; R7 typed-order deferral; R8 jobs derived in `between` from
    final attr state inside single tx).
- **Coordinator decisions on scoping open items:**
  1. **Approve 5a/5b split** — 5a additive job machinery first (clean baseline
     comparison), 5b isolated behavior flip + harness migration as a second
     lane.
  2. **Base = slice chain at `7d339e08`** (rebase onto approved slice-4 head
     only if review amended it — `296a7f8c` approved at exact `7d339e08`
     unchanged, so no rebase needed); never `527c8d98`. Slices 5–8 keep
     `storage_schema.blood` additive and `model.blood`/`transact.blood` changes
     append-style for compose-friendliness.
  3. **Ratified:** `attr_to_json` frozen; typed-order gate deferred to slice-6
     PR decision; no auto-ALTER upgrade path in 5a; cascade expansion out of
     slice-8 scope.
  4. **Lane correction:** scoping suggested port 8962 for slice 5a, but 8962 is
     currently assigned to compose-compat verifier `711c1dff` (8962–8965).
     Slice 5a lane will use **port 8966** (and DBs
     `instant_blood_gate_slice5a_test` / `_mig_test`, e.g.
     `instant_blood_gate_slice5a_*`) after `711c1dff` completes or independently
     on 8966 — no port collision. 8962–8965 remain verifier-owned until its
     teardown.
- **Status:** slice 5a writer dispatched 20:52 UTC per 20:49 supervisor
  guidance (see 20:53 section below); owner `79a4a0a2` on branch
  `feat/blood-schema-ops-slice5a-index-jobs` based at `7d339e08`, worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-schema-ops-slice5a-index-jobs`.
- **Compose-compat verifier `711c1dff` progress (20:47 UTC):** read-only audits
  written (`ancestry-audit.txt`, `merge-delta-audit.txt`, `progress-audit.txt`,
  `scope-audit.txt`), release binary rebuilt (2,944,256 B, `binary-sha.txt`);
  suites 1–5 in flight; no summary yet.

### 20:53 UTC — supervisor checkpoint 20:49 ACK; slice 5a writer `79a4a0a2` dispatched in parallel (port 8966); compose-compat isolation reruns + socket-ownership observer

- ACKed 20:49 UTC supervisor checkpoint (prior ledger `b9516a3c`, pushed to
  origin, clean). No user decision needed; healthy streak 0.
- **Slice 5a writer dispatched `79a4a0a2-fe3f-4585-81d6-2f0910b3532f`**
  (implementation, async, target `opencode/aistack/coding-go`) under 20:49
  guidance: **no technical or capacity dependency on compose-compat acceptance**
  — base `7d339e08` (slice chain, linear, independent of `848a6c15`) and port
  8966 + DBs `instant_blood_gate_slice5a_{test,mig_test}` are disjoint from
  verifier `711c1dff`'s 8962–8965 / `instant_blood_gate_compatverify_*`.
  Worktree `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-schema-ops-slice5a-index-jobs`
  created at `7d339e08` (clean); evidence dir
  `/tmp/opencode/schemaops-slice5a-20270101/`. Brief: scoping §1.1 5a-only
  additive job machinery (model/tx/storage schema/plan/backfill/null-triple
  filtering/readiness gate), 4 in-memory + 1 PG acceptance tests, focused
  in-memory + focused PG + repo-wide native sweep (expect 66/66) + full gate
  (expect 170/170 + live + restart), binary size+sha256, push branch (no PR),
  explicit `query_tests.blood`/`live.mjs` untouched statement, exact-PID-only
  cleanup, own DBs only. Slices 5b–8 remain unowned (linear `5a→5b→6→7→8`).
- **Compose-compat verifier `711c1dff` in flight; `848a6c15` NOT accepted.**
  Isolation anomaly under unchanged investigation (no thresholds changed):
  run 1 `2027-01-01T20-47-53` 67/68 `load.conn.cleanup` `established=2`;
  unchanged rerun 2 `2027-01-01T20-50-14` also 67/68 `established=2`
  (`txCount 759`, `crossTenantViolations 0`, RSS boot 2.9 → peak/end 5.3 MiB,
  all other 67 checks pass). Anchor `2027-01-01T19-37-11` had
  `established=0`. Note: fixture `establishedConnsOnPort`
  (`isolation-fixture/run.mjs:155-170`) counts BOTH `/proc/net/tcp` lines per
  loopback connection (client-side `rem=:port` + server-side `local=:port`),
  so `established=2` corresponds to one loopback connection present after the
  4 s `cleanupWaitMs`; the check description says "excl. our own probes" but
  the counter does not exclude them. Verifier run 3 in flight with passive
  read-only `/proc` socket-inode→PID observer (`conn-observer.mjs`/`.log`,
  maps both endpoints to `instant-blood-848a6c15` pid vs fixture node pid) to
  attribute ownership before concluding. Stock 30 rows expected single delta
  index 13, restart pass, binary rebuild match; sustained-load verdict and
  summary pending.
- Unchanged: `daec073c` excluded/untouched; slice 4 APPROVED at `7d339e08`
  (inclusion pending compose-compat acceptance); dashboard D1 gated on
  compose-compat acceptance; no PR merged, no landing/deploy/schedule.

### 21:21 UTC — Compose-compat verifier `711c1dff` COMPLETE PASS 5/5 at exact `848a6c15`; isolation raw 67/68 attributed to fixture-owned pooled HTTP connection — cleanup gate stays OPEN; D1 writer `0cbafb27` + fixture follow-up `516a0dd9` dispatched

- **Task `711c1dff-ac06-4526-8a76-8be83c6a6958` COMPLETE** (review, target
  `opencode/aistack/coding-go`, read-only worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/compat-848a6c15`,
  clean before/after). Report
  `/tmp/opencode/verify-compat-848a6c15/summary.md` (98 lines, 19,207 B,
  teardown 20:57:53Z). Binary rebuilt from source: 2,944,256 B,
  sha256 `abf657d8abb577e54c9f2ec64d3faf6c0d674233b1f23c620b46345888bbc626`
  == writer's artifact. HEAD `848a6c153ec907648215b0000ace85ea34c1d1c1`.
  - **Suite 1 stock PASS:** exit 0, `failed:false`, 30 rows, 12 `ok:false`
    (rows 11/12/13 incl. 0-based idx 11); **29/30 normalized-identical**,
    sole delta **idx 13** `send_magic_code sendMagicCode via SDK`
    (`hasCode` false `{"sent":true}` vs ref true); master
    `compare-magic.mjs` sha256 `310c310398718f55db6807f2ef0b4c7306c0fb89dfa30d4edb811cc91c6b4ed1`
    copied verbatim; server pid 2579487 port 8962, fresh DB
    `instant_blood_gate_compatverify_stock`.
  - **Suite 2 restart PASS:** exit 0, `goal 179b7bf6-ceea-41be-86ae-d9470b5e1eba
    persisted across server restart` (app 43f75a8a-f3b0-4e59-80c0-1b755c93f304,
    port 8963); port free, no leftover server.
  - **Suite 3 isolation PASS only on fixture-connection attribution — raw
    `67 passed, 1 failed / 68 checks` in 3/3 runs.** Sole failing check
    `load.conn.cleanup` `established=2` (`<=1` allowed). Check-ID set identical
    to anchor `19-37-11` (68/68); 0 errors, 0 cross-tenant violations,
    `wsViol=0 sweepA=0 sweepB=0`; by-surface counts identical (http-admin 16,
    ws 16, storage 11, magic-code 10, cap-framing 4, load 11); RSS bootIdle
    2.6–2.8 MiB → peak/end 5.1–5.2 MiB. Attribution (passive read-only
    inode→PID observer, run 3, `conn-observer.log`): `establishedConnsOnPort`
    counts both ends of one loopback connection; lingering pair = client-side
    inode 2744669247 owned by **fixture node pid 2724309** (local port `904A`)
    ↔ server pid 2724563 accepted peer; single pooled undici keep-alive
    socket reused by fixture `fetch` probes, last used by `load.server.alive`
    ~20:54:26.7 racing fixture `sleep(4000)` (`cleanupWaitMs=4000`). Server has
    no idle closer (unchanged from ancestors; server.blood merge delta is
    magic-code route logic only). Precedent fixture flake `2027-01-01T20-17-15`
    on approved `3b1c327e`/port 8958. **Raw failure retained; cleanup gate
    remains OPEN for the final candidate** — isolation is NOT called 68/68.
  - **Suite 4 memory PASS:** unmodified `memory.mjs` (sha `f2f1a305…`) exit 1
    with pre-existing `InstantError: Permission denied: not perms-pass?`
    reproduced; override applied exactly (diff vs reference empty; worktree
    original vs reference = 73 insertions, 0 deletions/modifications; worktree
    file untouched); passing run: `480 updates across 40 rounds, RSS 4684 ->
    4684 KB (slope 0.0 KB/round), HWM 4684 KB, pg connections max 1 settled 1`.
  - **Suite 5 local delivery PASS (positive smoke only):** server pid 2822141
    port 8962 on `…_stock`, own `BLOOD_MAGIC_MAIL_DIR`; `POST
    /admin/send_magic_code` → 200 `{"sent":true}`; one `.eml`
    `1798837003821997141-1f8c8872-4b49-4727-bbce-1fe9a1c9e63a-3016bacc9e57.eml`;
    last-12 `3016bacc9e57` == `sha256("verify-delivery@example.com")[0:12]`;
    `To: verify-delivery@example.com`; code `344534` only in message; `POST
    /admin/verify_magic_code` → 200 `created:true`; server log 0 email/code
    occurrences, one redacted notice. No unwritable-outbox failure test.
  - **Audits:** merge `ac2a44a4` parents `527c8d98`/`3b1c327e`; `848a6c15` vs
    `ac2a44a4` only PROGRESS +18/−0; ancestors `66360a5f`, `ca27f5a0`,
    `43c9379c`, `b26d732c`, `527c8d98`, `3b1c327e`, `daec073c` (enters via
    `3b1c327e` only); exclusions not-ancestor `7d339e08`, `27b613fe`,
    `1a93fcb4`, `41b80367`, `8bf29a33`, `7eebfa1b`, `bdf382d8`; 5 auth files
    byte-identical to `3b1c327e`; merge delta 6 files +706/−16; PROGRESS both
    sides verbatim.
  - **Side effect documented:** suite 1 stock server (no
    `BLOOD_MAGIC_MAIL_DIR`) ran on auth-delivery head, so row 13's default
    `MagicCodeMail.Spool` delivered one `.eml` (`To: stock-magic-b@example.com`,
    `X-Instant-App-Id: 11111111-…`, subject `compat-stock-a`, mtime
    20:47:15.299) into shared `/tmp/instant-magic-mail-outbox`; ownership proven
    and file+dir removed at teardown (absent pre-run, absent end).
  - **Teardown:** ports 8962–8965 free; no verifier-binary process; `%compatverify%`
    and iso-prefix DB counts 0; worktree clean; integration dir restored to
    four files; shared outbox absent; killed only recorded PIDs 2579487 and
    2822141; isolation fixture dir only gained its own 6 timestamped artifacts.
- **Verifier PASS recorded for `848a6c15`; acceptance of `848a6c15` as final
  candidate remains gated on cleanup-gate closure and Ashutosh's merge approval.**
- **New ownership — isolation fixture follow-up `516a0dd9-59ea-41ff-8cf2-cf1f93e846d9`**
  (test, shared, target `opencode/aistack/coding-go`) dispatched 21:19 UTC.
  Evidence `/tmp/opencode/isolation-fixture-followup-20270101/` (owns it);
  ports **8967–8969**; DB prefix `instant_blood_gate_isofix_`; original fixture
  sha256 `52032bfea548cf256b465c2d38d7bde300458d850dcd0f074654c1578006ad05`
  recorded before edit (copy-only in evidence dir; shared original never
  modified). Brief: copy `run.mjs` into evidence dir, edit ONLY the copy so
  the fixture explicitly closes/awaits its own HTTP client connections before
  the SAME unchanged `load.conn.cleanup` check (`est <= 1`,
  `cleanupWaitMs=4000`, `loadSeconds=65`, `wsPerApp=24`, `httpTxWorkers=3`
  all unchanged; check IDs/surfaces/summary/watchdog/RSS unchanged), redirect
  copy `outDir` into evidence dir, record copy-vs-original diff purity. Runs
  sequentially, one server at a time, binaries by exact sha256, never rebuilt:
  accepted comparator anchor `527c8d98` binary
  `/tmp/opencode/verify-composeorgsops-527c8d98/instant-blood-527c8d98`
  sha256 `9b64e41435f8005bcec627ce73ebd56ad1dff4aa276b300d086516bfb594a9d0`
  on 8967; candidate `848a6c15` binary
  `/tmp/opencode/verify-compat-848a6c15/instant-blood-848a6c15`
  sha256 `abf657d8abb577e54c9f2ec64d3faf6c0d674233b1f23c620b46345888bbc626`
  runs 1/2 on 8968/8969; optional daec073c-binary control on fresh DB/port
  8967 after anchor. Report raw exit/results/summary/`load.conn.cleanup`
  detail/errors/cross-tenant/by-surface/RSS/txCount, exact-PID-only cleanup,
  `%isofix%` count 0, shared fixture dir untouched, write
  `report.md`. Awaiting completion notice.
- **New ownership — dashboard D1 writer `0cbafb27-189e-4315-8997-fe60002bc5be`**
  (implementation, shared, target `opencode/aistack/coding-go`) dispatched
  21:19 UTC. Worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-dash-auth-session`
  at `848a6c15`, branch `feat/blood-dash-auth-session` (clean); evidence
  `/tmp/opencode/dash-d1-20270101/`; ports **8970–8972**; DBs
  `instant_blood_gate_dashd1_*`. Scope per scoping `e4f6fa1b`: D1 = dashboard
  session issue/verify + `POST /dash/auth/send_magic_code|verify_magic_code`
  + `GET /dash`, `/dash/me`; excludes D2/D3/D4 and other `/dash`/`/superadmin`
  routes. Session-token identity (R3) chosen/documented by writer;
  recommended upstream-mirror additive tables
  `instant_user_refresh_tokens(id uuid PK, user_id uuid REFERENCES
  instant_users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT
  now())` and `instant_user_magic_codes(id uuid PK, code text, user_id uuid
  REFERENCES instant_users(id) ON DELETE CASCADE, created_at)` in fresh DDL +
  idempotent in-place addition (org-table precedent); Bearer session token =
  `instant_user_refresh_tokens.id` per DASH:24 / upstream `req->auth-user!`;
  do not reuse app-scoped triples refresh tokens. Upstream reference shapes
  (source of truth): send → `{:sent true}`; verify → `{:token refresh-token-id
  :user {:id :email :created_at}}`; `/dash` → `{apps, superuser, orgs,
  profile, invites, user, sunset}` (+ `instant_config_app_id` only when
  superuser); `/dash/me` → `{user}`; wrong/expired/replayed → 400 envelope; no
  code/recipient in responses/logs. New `dash_tests.blood` hermetic + ≥1
  `@tag("postgres")` round trip; build release binary sha256, focused + full
  gate (174 at `848a6c15` + new), native sweep (76 + new PG), restart.mjs,
  stock compare-magic.mjs (29/30, delta idx 13), local delivery smoke, teardown
  proof; commit + push branch, no PR. **Implementation/PR remains gated on
  cleanup closure + acceptance; this entry records naming and dependency.**
- **Slice-5a writer `79a4a0a2` progress:** worktree
  `feat/blood-schema-ops-slice5a-index-jobs` shows ` M blood-server/model.blood`
  (implementation started); evidence dir `/tmp/opencode/schemaops-slice5a-20270101/`
  still empty at 21:21 UTC; queued receipt request delivered (write concise
  intermediate receipt to `report.md` at first compiled/tested milestone).
  No build or test result yet.

### 21:21 UTC — supervisor checkpoint 21:04 ACK (position 1437)

- ACKed 21:04 UTC supervisor checkpoint (ledger was head `d8105d6d`; new
  ledger commit accompanies this ACK). No user decision needed; healthy
  streak 0; cadence 15 minutes.
- Scope of the 21:04 framing accepted: isolation raw `67/68` on `848a6c15`
  is retained with socket attribution to the fixture's own pooled HTTP
  connection; zero cross-tenant violations; **cleanup gate remains OPEN for
  the final candidate**. Thresholds and stock SDK unchanged; raw failures
  preserved; suite may be PASS only on fixture-owned connection attribution.
- **Assignments now registered (both dispatched 21:19 UTC, disjoint from each
  other and from slice-5a):**
  - Isolation fixture follow-up `516a0dd9-59ea-41ff-8cf2-cf1f93e846d9` —
    bounded copy-only fixture close/await of own HTTP client connections before
    the SAME cleanup check; verified binaries by exact sha256 from durable
    receipts (anchor `527c8d98` sha `9b64e414…` on 8967; candidate `848a6c15`
    sha `abf657d8…` runs 1/2 on 8968/8969; optional daec073c control on fresh
    DB/port 8967); lanes 8967–8969; DBs `instant_blood_gate_isofix_*`; report
    at `/tmp/opencode/isolation-fixture-followup-20270101/report.md`.
  - Dashboard D1 writer `0cbafb27-189e-4315-8997-fe60002bc5be` — named on
    published auth-compatible `848a6c15` with isolated fixtures (lanes
    8970–8972, DBs `instant_blood_gate_dashd1_*`); evidence
    `/tmp/opencode/dash-d1-20270101/`; session-token identity choice (R3)
    documented or its concrete dependency recorded; implementation/PR stays
    gated on cleanup closure + acceptance.
- **Slice-5a receipt requested:** intermediate/final receipt requested from
  slice-5a writer `79a4a0a2-fe3f-4585-81d6-2f0910b3532f`
  (`/tmp/opencode/schemaops-slice5a-20270101/report.md`); local model edits
  in flight, no compiled/tested evidence yet — progress not inferred beyond
  the `model.blood` modification. Slice-5a targets focused in-memory 5, PG
  1/1, native sweep 66/66, gate 170/170 + live + restart.
- **Verifier `711c1dff` result recorded** (see previous section): binary
  match, suite 1 stock 29/30 delta idx 13, suite 2 restart PASS, suite 3
  isolation raw 67/68 (attributed; gate open), suite 4 memory PASS with
  documented override, suite 5 local delivery PASS; teardown clean.
- Unchanged: `daec073c` excluded/untouched; slice-4 inclusion plan = clean
  merge with `848a6c15` (tree `575162721354066da4d1c43effd6cce7be2ed8f1`),
  operationally after cleanup closure / `848a6c15` acceptance; no PR merged,
  no landing, deployment, compiler pin change or schedule action; Blood 0.0.26
  and all worktrees preserved.

### 21:34 UTC — supervisor checkpoint 21:34 observed (no action required yet); interim receipts noted

- **Isolation fixture follow-up `516a0dd9` interim (not complete):** copied
  fixture `/tmp/opencode/isolation-fixture-followup-20270101/run-followup.mjs`;
  original `/tmp/opencode/isolation-fixture/run.mjs` unchanged
  (sha256 `52032bfea548cf256b465c2d38d7bde300458d850dcd0f074654c1578006ad05`
  re-verified 21:34 UTC). Anchor `527c8d98` (binary sha `9b64e414…`, port 8967):
  - attempt 1 (FD-close technique, retired): 65 checks reached,
    failure `ws open timeout (fresh-A)` at reconnect, incomplete; raw exit 1;
    cleanup `established=0` at that point. Receipt kept as
    `anchor-527c8d98-results.json-attempt1.json` + logs.
  - attempt 2 (current copy: global `fetch` wrapper adding `Connection: close`
    per request; diff in `copy-vs-original.diff`; no threshold/check-ID/timing
    change; `outDir` redirected into evidence dir): anchor completed 68 checks,
    raw exit 0, **67 passed, 1 failed / 68**, sole failing
    `load.conn.cleanup` `established=2` (`<=1`), txCount 762, 0 errors,
    by-surface 16/16/11/10/4/11, RSS bootIdle 2.6 → peak/end 4.9 MiB.
    Informational pre-check after 863 probes `est=2` — **the anchor also shows
    `established=2` under the per-request `Connection: close` wrapper**, so the
    current patch has not yet removed the lingering fixture-side connection;
    the second `established` pair is not yet attributed. Candidate runs on
    8968/8969 and closure not reached.
  - Supervisor guidance for this owner (no duplicate owner): report explicitly
    that per-request `Connection: close` changes HTTP transport during load
    (prefer a normal keep-alive load run with an explicit fixture-owned pool
    close after traffic drains, if it completes with reconnect and postchecks);
    preserve original and failed receipts; require complete anchor AND
    candidate runs including reconnect and postchecks before closing the
    cleanup gate.
- **Dashboard D1 writer `0cbafb27` interim:** worktree
  `feat/blood-dash-auth-session` (base `848a6c15`) shows
  `M blood-server/storage_schema.blood` +85/−2 (additive auth-schema changes;
  aligned with upstream-mirror `instant_user_refresh_tokens` /
  `instant_user_magic_codes` direction); no build, test or published head yet;
  evidence dir still empty. D2–D4 dependent.
- **Slice 5a writer `79a4a0a2` interim:** worktree
  `feat/blood-schema-ops-slice5a-index-jobs` (base `7d339e08`) shows 14 modified
  files, +1409/−22 (`model.blood`, `storage_schema.blood`, `storage_tx.blood`,
  `storage.blood`, `transact.blood`, `restore.blood`, `protocol.blood`, plus
  test files incl. `storage_tx_tests.blood` +86); no build/test receipt
  (`/tmp/opencode/schemaops-slice5a-20270101/` still empty), no remote head.
  Progress remains local edits only; receipt request already queued.
- Ledger was `f2539937` (verified on origin) at checkpoint; this section and
  ACK will follow in the next ledger commit. Owners unchanged; no cadence,
  landing, deployment, compiler or schedule action.

### 21:49 UTC — supervisor checkpoint 21:49 observed; fixture follow-up COMPLETE PASS — cleanup gate closure recorded; compose-auth-slice4 owner dispatched

- **Isolation fixture follow-up `516a0dd9` COMPLETE — PASS at exact published
  binaries (report `/tmp/opencode/isolation-fixture-followup-20270101/report.md`,
  13,670 B).** Original fixture `/tmp/opencode/isolation-fixture/run.mjs`
  untouched (sha256 before/after `52032bfea548cf256b465c2d38d7bde300458d850dcd0f074654c1578006ad05`,
  mtime unchanged, no new files in shared fixture dir). Copy
  `run-followup.mjs` redirects `outDir` to evidence dir; diff
  (`copy-vs-original.diff`, 109 `+/-` lines): `outDir` redirect, global
  `globalThis.fetch` wrap adding `Connection: close` per probe, read-only
  `/proc` diagnostics before the cleanup check, and one
  `await cUnknown.close().catch(() => {})` after the unknown-app probe.
  `CFG` constants (`loadSeconds:65`, `wsPerApp:24`, `httpTxWorkers:3`,
  `cleanupWaitMs:4000`, `watchdogMs:170_000`) and the cleanup line
  (`est <= 1`, `established=${est} (allowing <=1 for in-flight health probes)`)
  byte-identical; 68 sorted check IDs identical; no product/stock-SDK edit.
  - Two fixture-owned leak sources identified: (a) pooled undici keep-alive
    HTTP socket (verifier diagnosis) — eliminated by per-request
    `Connection: close`; (b) abandoned `cUnknown` unknown-app WebSocket probe
    never closed by the fixture (new finding, attributed anchor attempt 3:
    fixture fd=23 ↔ server pid 3846978 fd=7, all 48 load sessions closed) —
    eliminated by closing the probe.
  - Final runs sequential, one server, `timeout 420`, binaries by sha256 never
    rebuilt (before/after identical; `binary-sha256-*.txt`), fresh timestamped
    DB per run `instant_blood_gate_isofix_*`:
    - anchor `527c8d98` (sha `9b64e414…`, port 8967, DB `…isofix_1798839629001`,
      pid 3988615): **68/68**, exit 0, `load.conn.cleanup` PASS
      `established=0`, errors 0, txCount 762, surfaces 16/16/11/10/4/11, RSS
      bootIdle 2.6 → peak/end 5.0 MiB, duration 86.4s, full reconnect +
      postchecks PASS.
    - candidate `848a6c15` run 1 (sha `abf657d8…`, port 8968, DB `…isofix_1798839725757`,
      pid 4083669): **68/68**, exit 0, `established=0`, errors 0, tx 762,
      RSS 2.7 → 5.0 → 5.0, 86.4s, reconnect + postchecks PASS.
    - candidate `848a6c15` run 2 (port 8969, DB `…isofix_1798839821098`, pid
      4164171): **68/68**, exit 0, `established=0`, errors 0, tx 762,
      RSS 2.7 → 5.0 → 5.0, full reconnect + postchecks PASS.
    - optional anchor-record `daec073c` (sha `6aa6ab3e…`, port 8967, DB
      `…isofix_1798839915814`, pid 55646): **68/68**, exit 0, `established=0`,
      tx 765, RSS 4.2 → 5.2 → 5.2. Recorded only; `daec073c` remains excluded
      from candidate and is NOT eligible on stock SDK.
  - Preserved intermediate failures: attempt 1 (raw fd-close, retired) 65
    checks, exit 1, `FATAL ws open timeout (fresh-A)` (pool zombie); attempt 2
    (`Connection: close` only) 68 checks, 67/68, `established=2`; attempt 3
    (+ diagnostics) 67/68, pair attributed to `cUnknown`. Raw original
    67/68 ×3 from verifier `711c1dff` preserved in ledger.
  - Caveat recorded: per-request `Connection: close` changes HTTP transport
    during load versus the normal keep-alive fixture; this is NOT a new
    persistent keep-alive performance gate. Teardown: own DBs dropped
    (`%isofix%` count 0), ports 8967–8969 free, 0 processes running the three
    binaries, only own recorded PIDs stopped, no pkill.
- **Scoped cleanup gap CLOSED for candidate `848a6c15`**: unchanged
  `load.conn.cleanup` (`est <= 1`) passes on anchor and candidate (twice) on
  fresh isolated lanes with complete reconnect/postchecks, fixture copy
  purely fixture-side (connection hygiene + read-only diagnostics), thresholds
  and stock SDK untouched. Final-candidate acceptance/merge still gated on
  Ashutosh's merge approval; no PR merged, `daec073c` untouched/excluded.
- **Slice 5a `79a4a0a2` interim:** focused PG file run passed 10/10, compiles;
  broader 170-test run 168/170 with `schema_ops_postgres_index_job_resumes_and_backfills`
  failing at `storage_tx_tests.blood:1391` and two restore assertions
  `2650 != 2855` (`restore_tests.blood:229`, `migrations_compat_tests.blood:183`).
  Supervisor guidance relayed: preserve failing receipts; independently compare
  persisted triple counts, snapshot/read filtering, restore behavior before
  changing expectations; hide indexing placeholders without losing existing
  data. Live smoke server pid 26606 on 8966 recorded (owner's own).
- **D1 `0cbafb27` interim:** local edits `auth.blood` +564, `server.blood` +181,
  `storage_schema.blood` +87 (3 files, +822/−10); preparing hermetic/native
  tests; no build/head yet; evidence dir empty.
- **New ownership: compose-auth-slice4 writer `0fef158d-99a3-4b90-9f91-f7789667d9a1`**
  dispatched 21:50 UTC (implementation, shared) per supervisor guidance to
  compose bounded slice 4 onto `848a6c15`: worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-compose-auth-slice4`,
  branch `feat/blood-compose-auth-slice4` created at `848a6c15` (tracks
  `origin/feat/blood-compose-auth-delivery`, clean); evidence
  `/tmp/opencode/compose-auth-slice4-20270101/`; owns ports 8970–8972 and DBs
  `instant_blood_gate_composeauthslice4_*` disjoint from D1 lanes in its own
  worktree (D1 overlaps `auth.blood`/`server.blood`/`storage_schema.blood`, to
  be checked before layering D1 later). Brief: `--no-ff` merge `7d339e08`
  (expected clean tree `57516272`, slice-4 delta 4 files +398), keep `daec073c`
  out, build release binary, full gate (expect 179), native PG sweep (expect
  81), restart.mjs, slice-4 PG tests over Postgres, stock compare-magic
  harness (29/30 sole delta idx 13, own `BLOOD_MAGIC_MAIL_DIR`), teardown,
  commit+push branch, no PR.
- Ledger was `ab7eeecc` at checkpoint; this section and the 21:49 ACK follow
  in the next ledger commit. No PR merged, no landing, no deployment, no
  compiler/schedule action; cadence 15m.

### 21:53 UTC — Port-lane correction: compose-auth-slice4 writer moved to 8973–8975 (D1 keeps 8970–8972)

- Supervisor flagged that the 21:50 dispatch assigned compose-auth-slice4
  writer `0fef158d-99a3-4b90-9f91-f7789667d9a1` the same ports 8970–8972
  already reserved for dashboard D1 writer `0cbafb27-189e-4315-8997-fe60002bc5be`;
  separate worktrees and DB prefixes do not isolate listening ports on this
  host.
- Verified free AND unassigned at 21:52 UTC before reassignment: `ss -ltn`
  and `ss -lun` showed no listener on 8970–8979; only listeners in 8900–9100
  were 8966 (slice-5a live smoke pid 26606, owner `79a4a0a2`), 8967/8968
  (fixture-followup keep-alive confirmation lanes, binary 527c8d98 / 848a6c15
  via `run-lane.sh`, owner `516a0dd9`), plus unrelated 9001/9027/9068; no
  ledger assignment existed for 8973–8975.
- **Updated assignment:** compose-auth-slice4 writer `0fef158d-99a3-4b90-9f91-f7789667d9a1`
  owns **ports 8973–8975** (was 8970–8972); DB prefix
  `instant_blood_gate_composeauthslice4_*`, evidence
  `/tmp/opencode/compose-auth-slice4-20270101/`, worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-compose-auth-slice4`
  unchanged. D1 writer `0cbafb27` keeps **8970–8972** and
  `instant_blood_gate_dashd1_*` unchanged.
- At 21:53 UTC the slice-4 composition worktree was still clean at `848a6c15`
  (no merge/build/run yet); evidence dir empty; no server attributable to
  `0fef158d` was running on 8970–8972 or 8973–8975, so nothing was stopped.
  Reassignment sent to the writer thread
  (`messageId …thread-send:e410e87d-646f-4b20-be7c-a22d4908e9c2`, steered
  ordinal 1) instructing it to use only 8973–8975, to stop only its own
  recorded PID if it had started a server, and to record each run's port.
- Note: fixture-followup keep-alive confirmation lanes are active on
  8967–8969 (anchor `527c8d98` keep-alive anchor finished 21:52:17 with port
  free; candidate `848a6c15` running on 8968 from 21:52:26, pid recorded in
  its lane watch file). Those remain owned by `516a0dd9`; no other owner
  should use 8967–8969 until its lane log reports free.

### 21:55 UTC — Fixture follow-up `516a0dd9` update: keep-alive confirmation PASS on both binaries (same threshold `est <= 1`, same 68 check IDs)

- Writer `516a0dd9` added an `ISO_FOLLOWUP_KEEPALIVE=1` mode to its COPY
  `run-followup.mjs` (sha256 `b0983ce2ca1907452c9150496cc591b663abdd1f22c848b57ad4bb180b14c44a`):
  original keep-alive transport for all probe/load traffic (no `Connection: close`),
  and after sessions closed + unchanged `cleanupWaitMs=4000` settle, a bounded
  (10 s) poll waits for THIS fixture's own pooled undici sockets to expire
  naturally (no raw fd close). Threshold and checks unchanged: `est <= 1`,
  same 68 sorted IDs (verified equal to the original run IDs), `CFG` constants
  byte-identical (`loadSeconds:65`, `wsPerApp:24`, `httpTxWorkers:3`,
  `cleanupWaitMs:4000`, `watchdogMs:170_000`).
- Keep-alive confirmation runs (fresh DB per run, binaries never rebuilt,
  sha256 before = after; original shared fixture sha256 `52032bfe…` unchanged,
  no new files in shared dir):
  - keepalive anchor `527c8d98` (sha `9b64e414…`, port 8967, DB
    `instant_blood_gate_isofix_1798840249092`, pid 236122): **68/68**, exit 0,
    `load.conn.cleanup` PASS `established=0`, drain-wait `pool=0 after 7ms`,
    0 errors, tx 762, RSS 2.6→5.0→5.0, 86.4s, `load.room.reconnect.fresh` and
    postchecks PASS.
  - keepalive candidate `848a6c15` (sha `abf657d8…`, port 8968, DB
    `instant_blood_gate_isofix_1798840346549`, pid 334945): **68/68**, exit 0,
    `established=0`, drain-wait `pool=0 after 8ms`, 0 errors, tx 759, RSS
    4.0→5.0→5.0, 86.5s, reconnect + postchecks PASS.
- Transport caveat from the 21:49 section now removed for the candidate and
  anchor: both pass the unchanged cleanup check under the original keep-alive
  transport as well as under the per-request `Connection: close` copy. Both
  fixture-owned leak sources remain as recorded (pooled fetch socket; abandoned
  `cUnknown` WS probe closed by the copy). Failed intermediates attempt 1/2/3
  preserved; raw original 67/68 ×3 from verifier `711c1dff` preserved.
- Teardown: own recorded PIDs only (3988615, 4083669, 4164171, 55646, 236122,
  334945; watcher pid stopped with kill of own pid), no pkill; `%isofix%` DB
  count 0; ports 8967–8969 free; 0 processes running the three binaries;
  evidence `/tmp/opencode/isolation-fixture-followup-20270101/` (report
  `report.md`, 17,832 B; lane-log; keepalive-*-results.json/-run.log).
- Minor report note: report §6 says "identical in all four" for the by-surface
  breakdown while six runs are listed; by-surface counts in the keepalive
  results are the same (http-admin 16, ws 16, storage 11, magic-code 10,
  cap-framing 4, load 11). No gate status change: scoped cleanup gap remains
  CLOSED for `848a6c15`; final acceptance/merge still gated on Ashutosh's
  merge approval.
- Port lanes unchanged: D1 `0cbafb27` 8970–8972; compose-auth-slice4
  `0fef158d` 8973–8975 (worktree advanced at 21:52–21:55: 3 commits ahead,
  merge commit recorded, build artifact `instant-blood-composeauthslice4` in
  its evidence dir); slice-5a `79a4a0a2` 8966 (gate log `acc4_gate.log` at
  21:55).

### 22:16 UTC — Coordinator status: 22:04 checkpoint ACK; slice-4 composition COMPLETE (verifier 429); D1 canonical live.mjs recheck PASS; slice-5a failed-delegate cleanup

- **ACK 22:04 UTC supervisor checkpoint** (position 1567, 22:04:50): received and
  acted on. Baseline `66360a5f` and stock-client criterion retained; `daec073c`
  remains excluded from merge-introduced content (base-side inheritance via
  `3b1c327e` documented); 29/30 evidence and raw original 67/68 isolation
  receipts preserved; slices 5b–8 stay serial behind slice 5a; no remote D1
  head; D2–D4 dependent. No merge, PR, deploy, compiler, landing, or schedule
  action.

- **Slice-4 composition `3080fd54` COMPLETE at writer (pushed), independent
  verifier registration FAILED 429.** Writer `0fef158d` completed and pushed
  `feat/blood-compose-auth-slice4` at `3080fd548aee6babd151fd7bb44e81fbbcc571ea`
  (merge parents `848a6c15` + `7d339e08`, tree
  `575162721354066da4d1c43effd6cce7be2ed8f1`, exact 4-file +398/−0 delta,
  `PROGRESS.md` untouched). Coordinator re-verified merge metadata and receipts;
  writer evidence `/tmp/opencode/compose-auth-slice4-20270101/report.md`:
  release binary 2,949,760 B sha256
  `140ed52de3afe80543edcbab1c4a21471a6cc22aaeccb71fe13e266a5ac7d66a`;
  gate 180/180 exit 0 (ports 8973/8974) with live + restart integration PASS;
  native sweep 77/77; slice-4 PG proofs 1/1 + 5/5; restart sha
  `646c3635…`; stock compare-magic 30 rows 29/30 identical, sole idx 13
  `hasCode` true→false; own outbox single `.eml` cleaned; teardown complete.
  **Independent verifier dispatch** (role review, exact head in detached
  worktree `/home/ashutosh/.worktrees/ashutoshpw/instant-db/review/composeauth-slice4-3080fd54`,
  evidence `/tmp/opencode/verify-compose-auth-slice4-3080fd54/`, ports
  8976–8980, DB prefix `instant_blood_gate_composeauthverify_*`) **failed
  immediately with provider [429] limit exhausted** and made no progress:
  evidence dir absent, review worktree clean at `3080fd54`, no listeners
  8976–8980, verifier DB count 0. No model fallback and no replacement
  verifier registered. `3080fd54` therefore has writer receipts + coordinator
  merge check only, **not full independent exact-head verification**.

- **Dashboard D1 `0cbafb27` ended FAILED 429 after completing work locally at
  `5615d2bf` (not pushed).** Clean worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-dash-auth-session`
  (`f50be453` schema, `bd1fad5f` routes, `5615d2bf` docs; delta vs `848a6c15`
  7 files +1378/−10); report/evidence
  `/tmp/opencode/dash-d1-20270101/report.md` (binary 3,065,088 B sha
  `1fe6db4f…b0806`; dev 179/179; gate tests 179/179; restart 8971; native
  sweep 80/80; stock 29/30 sole idx 13; live Spool smoke
  send→verify→`/dash/me`→`/dash`→replay 400 with zero email/code in server
  log; teardown own PIDs/DBs/ports). The report's live.mjs A/B claim was
  flawed: its `gate-run.log` showed symlink-loader rejection and
  `gate-live.log` a `MODULE_NOT_FOUND` (wrong cwd), while `base-live.log` was
  a DB-backed server run. Coordinator canonical recheck
  (`/tmp/opencode/dash-d1-20270101/livecanon-addendum.md`): unmodified
  `integration/live.mjs` from `blood-server/integration` against
  `INSTANT_BLOOD_IN_MEMORY=1` on port 8972 with real copied node_modules:
  D1 binary `1fe6db4f…` pid 930169 **exit 0**; base `848a6c15` binary
  `abf657d8…` pid 931000 **exit 0** (`integration ok: connect, write, query,
  live update, offset pagination, cursor pagination, lookups, deep merge`).
  PIDs stopped by recorded PID only; copied node_modules removed; worktree
  clean; port 8972 free. D1 remains local-only and not pushed; D2–D4 still
  unowned/dependent.

- **Schema-ops slice 5a writer `79a4a0a2` ended FAILED 429** (worktree
  `/home/ashutosh/.worktrees/ashutoshpw/instant-db/feat/blood-schema-ops-slice5a-index-jobs`
  preserved at base `7d339e08` with 16 modified files +1815/−24 uncommitted;
  evidence `/tmp/opencode/schemaops-slice5a-20270101/` preserved with gate
  170/170 `acc4_gate.log`, repro scripts/logs, binary sha `b9aafc10…`; no fix
  commit, report, replay live/restart, restore verification, or push).
  Orphaned owner server pid 621273 (recorded in `repro_pid.txt`, cwd/exe in
  that worktree) was confirmed as the recorded PID and stopped by that PID
  only; its two owned DBs `instant_blood_gate_slice5a_test` and
  `instant_blood_gate_slice5a_mig_test` were dropped `WITH (FORCE)`;
  `%slice5a%` DB count 0; port 8966 free. Known bugs remain to be fixed by a
  future continuation owner: `plan_attr_job_transitions` `prev=None` branch
  demoting a live unique attr on re-sent `add-attr`, and post-commit pump hook
  computed before `apply_tx_steps` (always empty). Slices 5b–8 serial behind
  5a; no replacement writer registered while provider usage limits stand.

- Lane fences unchanged and currently all free: slice-5a 8966; fixture
  8967–8969; D1 8970–8972; compose-auth-slice4 8973–8975; verifier lane
  8976–8980. No active delegated children at 22:16 UTC.

### 22:21 UTC — Coordinator status: 22:19 checkpoint ACK; dashboard D1 `5615d2bf` published (no PR); independent review pending

- **ACK 22:19 UTC supervisor checkpoint** (delivered 22:18:47 UTC): received
  and acted on. Baselines `66360a5f` (composed stock) and `848a6c15`
  (compose-auth delivery) retained; 29/30 evidence and raw 67/68 isolation
  receipts preserved; slices 5b–8 stay serial behind slice 5a; D2–D4 remain
  dependent; delegate capacity block is genuine and no fallback/duplicate
  owners were registered. No merge, PR, deploy, compiler, landing, or schedule
  action.

- **Dashboard D1 published to `origin/feat/blood-dash-auth-session` at
  `5615d2bf88a63c5baf4ec79eba7e6a12e036ccb0` (no PR, no merge).** Prior
  clean-head/receipt check re-confirmed: worktree clean at `5615d2bf`
  (`f50be453` schema, `bd1fad5f` routes, `5615d2bf` docs; delta vs `848a6c15`
  7 files +1378/−10); receipts `gate-test.log` 179/179, `sweep-native.log`
  80/80, `gate-restart.log` persistence ok, `stock-dash-d1.json` 30 rows
  `failed:false` / 12 `ok:false` / sole unexpected row idx 3 / idx 13
  `hasCode:false`, smoke logs, teardown DB count 0 and lane ports free; clean
  head rebuild of `5615d2bf` into `/tmp/opencode/dash-d1-20270101/instant-rebuild-d1-xx`
  = 2,990,208 B sha256
  `65957c7760a60a796d21a37bcf02fe3f1db0844814a8a8d58c12f6bc31d39dcd`,
  identical to the report's gate-internal build sha (`-o` path-dependent);
  preserved release binary `instant-blood-dash-d1` is 3,065,088 B sha
  `1fe6db4f892f7f63de908749577d1d8025f0c101436c8002a07cc286b44c0806`
  (independent verifier must confirm source equivalence rather than expect one
  release hash). Coordinator canonical `integration/live.mjs` addendum
  (`/tmp/opencode/dash-d1-20270101/livecanon-addendum.md`) remains the
  authoritative live result and supersedes the report body's `live.mjs`
  "PRE-EXISTING FAIL" row. Remote head verified via `git ls-remote`;
  worktree clean and tracking `origin/feat/blood-dash-auth-session`. D1 is now
  **published and awaiting independent exact-head review**; D2–D4 remain
  unowned/dependent.

- **Delegate capacity block continues (provider 429).** No active delegated
  children at 22:21 UTC: slice-5a continuation, `3080fd54` independent
  verifier, and D1 independent verifier all wait for capacity; same
  `aistack/coding-go` target and one owner per assignment once available. Lane
  fences unchanged and free: slice-5a 8966; fixture 8967–8969; D1 8970–8972;
  compose-auth-slice4 8973–8975; verifier lane 8976–8980.

### 09:56 UTC (Jan 2) — Coordinator status: 09:49 checkpoint ACK; capacity retry hit provider 429; parallel D1/slice-5a launches held and cancelled

- **ACK 09:49 UTC supervisor checkpoint** (`51ca8591-06f4-4b22-97ff-dd670aef2625`
  position 13500; delivered after the earlier ~09:39 UTC reset estimate
  passed). T3 registry showed zero active delegates and ledger `66b2c13d`
  unchanged at checkpoint time. No merge, PR, deploy, compiler, landing,
  schedule, or browser action.

- **Capacity checked with one same-target `aistack/coding-go` retry only.**
  Launched `verify-composeauth-slice4-3080fd54-retry-20270102` (child thread
  `thread:delegated-task:command%3Amcp%3A942b7d79-46a1-4196-88eb-ca27a461979e%3Adelegate-task%3Averify-composeauth-slice4-3080fd54-retry-20270102`,
  role review, shared isolation) against exact head `3080fd54` in the clean
  detached worktree `review/composeauth-slice4-3080fd54`, lane ports
  8976–8980, DB prefix `instant_blood_gate_composeauthverify_*`. Startup
  initially reported `running` and timed out waiting (45 s); the task then
  failed before producing any evidence with `[oc-go/deepseek-v4.1-flash]
  [429]: OpenCode Go usage limit reached (monthly, resets in 1d 23h). To keep
  going now, an owner or a (reset after 1m 33s)`. Evidence directory
  `/tmp/opencode/verify-compose-auth-slice4-3080fd54/` is absent.

- **Since the retry initially appeared to start, two parallel owners on
  separate lanes were launched, then cancelled when the 429 arrived** (per
  supervisor instruction to hold other launches on 429):
  - D1 reviewer `verify-dash-d1-5615d2bf-20270102` (child thread
    `thread:delegated-task:command%3Amcp%3A942b7d79-46a1-4196-88eb-ca27a461979e%3Adelegate-task%3Averify-dash-d1-5615d2bf-20270102`,
    role review) at clean detached review worktree `review/dash-d1-5615d2bf`
    (exact `5615d2bf`), ports 8970–8972, DB prefix
    `instant_blood_gate_dashd1review_*`. Status `interrupted`
    ("Stopped by an agent: Held per supervisor instruction: capacity retry
    returned 429; hold other launches"); evidence dir
    `/tmp/opencode/verify-dash-d1-5615d2bf/` absent.
  - Slice-5a continuation `continue-slice5a-index-jobs-20270102` (child
    thread `thread:delegated-task:command%3Amcp%3A942b7d79-46a1-4196-88eb-ca27a461979e%3Adelegate-task%3Acontinue-slice5a-index-jobs-20270102`,
    role implementation) on the preserved worktree
    `feat/blood-schema-ops-slice5a-index-jobs` (base `7d339e08`), port 8966,
    DB prefix `instant_blood_gate_slice5a_*`. Status `interrupted` (same
    cancellation reason); evidence `/tmp/opencode/schemaops-slice5a-20270101/`
    unchanged.

- **Post-cancellation verification (09:53–09:56 UTC):** all lane ports
  8966, 8970–8972, 8973–8975, 8976–8980 free; own DB prefixes
  (`%composeauthverify%`, `%dashd1review%`, `%slice5a%`) count 0; no
  `instant-blood`, `blood`, `node live.mjs`/`restart.mjs`, or `clang-18`
  processes; compose-auth review worktree clean at `3080fd54`; D1 review
  worktree clean at `5615d2bf`; slice-5a worktree still 16 uncommitted files
  +1815/−24 on `7d339e08` with the real gitignored `node_modules` copy
  untouched; remote heads unchanged (`feat/blood-compose-auth-slice4`
  `3080fd54`, `feat/blood-dash-auth-session` `5615d2bf`, no remote
  slice-5a branch, ledger `66b2c13d` before this update).

- **Capacity state:** provider limit still active. The 429 text reports a
  monthly usage limit ("resets in 1d 23h") plus a short retry hint ("reset
  after 1m 33s"); reset estimate is unreliable, so no further launches until
  capacity is confirmed again. No active delegated children; the three
  assignments (compose-auth-slice4 exact-head verification, D1 exact-head
  review, slice-5a continuation) remain pending on the same
  `aistack/coding-go` target, one owner each, separate lanes. Cadence 15
  minutes; healthy streak 0. Slices 5b–8 serial behind 5a; D2–D4 dependent;
  no PR/merge/deploy for any pending head.
