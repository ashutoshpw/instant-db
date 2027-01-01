# Combined-head gate results

Results are appended per GATE_PLAN.md §7/§10. Do not overwrite baseline figures
in `LOAD_EVIDENCE.md`; this file holds combined-head and cross-client evidence.

## Exact-head fix gates (2026-01-01)

| PR | Head | Branch | Gate | Result | DBs / port |
| --- | --- | --- | --- | --- | --- |
| #13 | `0032b9e8` | `feat/blood-admin-api` | `scripts/test.sh` full | pass 123/123, integration + restart ok | `instant_blood_admin_verify_test`/`_mig_test`, 8922 |
| #20 | `13268221` | `feat/blood-cascades` | `scripts/test.sh` full (×2) | pass 124/124 each | `instant_blood_cascade_*`, 8926/8927 |

#13 `0032b9e8` is not the final fix head: remaining bounded admin body cap,
non-empty POST `/admin/schema`, and stock admin tx step translation are in
progress; re-review follows the corrected head.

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
