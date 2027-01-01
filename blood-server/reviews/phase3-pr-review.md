# Blood Phase 3 PR review (read-only)

Base: `origin/main` `788e7963`. Reviewed snapshots of PR heads #11–#16 and pending
`feat/blood-cel-permissions` `4d8879d4`. Line references are to each branch's files.
Nothing was built or run here; items marked **unverified** are from static reading only.

## 1. PR overview

| PR | Base → head branch | Head | Files | Scope |
|----|--------------------|------|-------|-------|
| #11 | main → `docs/blood-phase3-progress` | `be95b280` | 1 | `PROGRESS.md` only; records merged Phase 2 PRs (#1–#10) |
| #12 | main → `feat/blood-server-rewrite` | `7f90f41e` | 6 | InstaQL `aggregate: "count"` (admin-only) in query/model/protocol + spec |
| #13 | main → `feat/blood-admin-api` | `938320c2` | 5 | Admin HTTP API (`admin.blood` new), routes + body framing in `server.blood`, `app_admin_tokens` schema, tests, spec |
| #14 | main → `feat/blood-file-storage` | `0a92ce05` | 9 | Storage HTTP API (`storage_files.blood` new, `blood_file_blobs`), routes, schema, tests, spec |
| #15 | main → `feat/blood-sync-tables` | `c7f57285` | 9 | SyncTable wire protocol (start-sync/resync-table/remove-sync, in-memory `sync_subs` + `tx_log`), tests, spec |
| #16 | main → `feat/blood-tls` | `7eebfa1b` | 9 | TLS listener on `SSL_PORT` (`INSTANT_BLOOD_TLS_*`), hermetic tests, `integration/tls.mjs`, test cert/key |

Not a PR yet: `feat/blood-cel-permissions` `4d8879d4` (tasks A–G: rules storage/endpoints, CEL lexer/parser/evaluator,
rules resolution, WS query/tx perm enforcement, `$files` policy seam + admin perms-checks). It contains merge commits
for #13 (`ebc90259`) and #14 (`18722f28`).

## 2. Risks per PR

### #12 aggregates
- **Admin gating:** `aggregate` requires the session admin flag in `collect_form`
  (`query.blood:785-787`), enforced for both `add-query` and `refresh` via the session flag threaded from protocol.
  In-memory `handle_message` defaults `admin: false`, so aggregates are rejected there (consistent, but means only the
  Postgres/admin-token path can use the feature).
- **Semantics:** count is `paged.len()` (`query.blood:793`) — it counts after `apply_page` (limit/offset/cursors).
  Spec (`specs/phase3-aggregates-count.md:19`) says counts honor pagination bounds, so this is intentional; flag as
  **unverified** against upstream Clojure semantics for clients that expect total count alongside a limit.
- **Protocol compat:** emits `aggregate: {"<root>":{"count":N}}` next to `datalog-result` with no client changes;
  error strings match the spec. No auth/session or SQL code touched.

### #13 admin API
- **Token-less admin routes (see Blocker 1):** `admin_requires_token` returns `false` whenever `as-token` or
  `as-guest` is present (`admin.blood:433-452`). `admin_handle_query`/`transact`/`query_perms_check`/`transact_perms_check`
  skip `verify_admin_token` when it is false (`admin.blood:79,144,550,669`); `resolve_impersonation`
  (`admin.blood:492-517`) accepts any `as-guest` value and resolves `as-token` from a refresh token alone.
  `admin_tests.blood:473-510` explicitly asserts these token-less calls succeed. This mirrors upstream Clojure
  `get-perms!` (`server/src/instant/admin/routes.clj:79-110`), so it may be deliberate parity — but the PR body's
  "require admin token whenever as-email is present" understates it: anyone holding a refresh token for any app
  can call `/admin/query` and `/admin/transact` without the app admin token.
- **Impersonation ignored on real routes (Blocker 2):** `principal` is resolved (`admin.blood:94,159`) and then
  dropped: `admin_run_query(mut s, app_id_v, q)` (`admin.blood:110,781`) and `admin_run_transact(mut s, app_id_v, steps)`
  (`admin.blood:175,798`) take no principal. Per-entity checks on `/admin/query_perms_check` are hardcoded `true`
  (`admin.blood:629`), and perms-check runs default-allow (`admin.blood:597-646,716-760`) — documented as a gap.
  Combined with Blocker 1, any `as-token` caller gets full-app read/write via the admin API as if admin.
- **SQL/quoting:** all lookups parameterized (`admin.blood:480` email lookup, `admin.blood:64` token check uses
  `$1::uuid/$2::uuid`), identifier SQL is compile-time constants. No injection found.
- **Error shapes:** `as-token` non-UUID returns `malformed-param` `"The as-token header must be a UUID."`
  (`admin.blood:461-463`); upstream throws `throw-malformed-param! [:asUser :token]`, so the message/params differ
  from upstream (shape matches, text may diverge — **unverified**).
- **Unbounded HTTP body buffering (Blocker 3):** see §5.

### #14 file storage
- **Auth/policy:** Bearer refresh token required (`storage_files.blood:222-229, 653-661`); policy is
  `storage_files_policy` = any non-guest user (`storage_files.blood:65-75`), no per-app or per-path ownership rule
  (upstream default-allow parity; CEL branch replaces this seam). Guests/anonymous get 403. App existence checked
  before auth (matches upstream `wrap-app-id` 404).
- **Tenant isolation:** every query scopes `app_id=$1::uuid`; download resolves entity by `location_id` within the
  app (`storage_files.blood:254`); delete resolves entity by path within the app (`storage_files.blood:673-680`).
  Blob row keyed by `(app_id, location_id)`. OK.
- **SQL/quoting:** parameterized throughout; dynamic fragments (`triple_deletion`, `attr_deletion`) are selected by
  `sf_has_column` introspection (`storage_files.blood:569-585`), which fails **open** (`catch { _ => return true }`
  and parse failure → `true`). Fail-open means a transient introspection failure includes `deletion = false` /
  `deletion_marked_at IS NULL`, which can only narrow results, not widen them — low risk, but the comment says
  "fail closed" while the code fail-opens (**Nit**).
- **Delete consistency (Should-fix):** upload inserts a `transactions` row and stamps triples with its tx id
  (`storage_files.blood:365-379`), but delete hard-deletes triples in a bare `conn.tx` (`storage_files.blood:693-697`)
  without inserting a `transactions` row or bumping the app tx id, so sync/poll clients and transaction history
  never learn of the deletion (and `$files` delete returns `{"data":{"id":...}}` without a tx id). Upstream's delete
  goes through the transaction system; this is a protocol/consistency divergence (also relevant to #15 sync tables).
- **Body cap:** `FILE_STORAGE_MAX_BODY` 16 MiB is enforced on Content-Length at `server.blood:264,331`, but see
  Blocker 3: the shared connection buffer can grow past it before the route check runs, and the route check happens
  only after the full body wait in `try_http`.
- **Boundary coverage:** CR/LF/NUL upload header rejection is tested (`storage_files_tests.blood:331`); boundary-size
  and duplicate-path race are not (`~unverified`).
- **Header smuggling:** stored `content-type`/`content-disposition` sanitized at upload and serve — good.

### #15 sync tables
- **Auth:** `start-sync`/`remove-sync` are admin-only (`protocol.blood:922-930`, `1233-1241`); `init` admin token is
  resolved against `app_admin_tokens` by token **and** `app_id` (`protocol.blood:269`), fail-closed. `resync-table`
  validates sub id + token + session app (`protocol.blood:1180-1187`).
- **Unbounded memory/state (Blocker 4):** `store.sync_subs` is an in-memory map (`model.blood:61-74`) with no cap
  on subscription count. Every committed transact on an app appends a `SyncTxUpdate` to each matching sub's
  `tx_log` (`protocol.blood:356-380`) and `tx_log` is never trimmed except by resync/replacement; a long-lived
  subscription grows without bound. Subscriptions are only removed by `remove-sync` (`protocol.blood:1271`); there
  is no connection-close cleanup (`~unverified` whether `handle_conn_close` touches `sync_subs` — grep shows no
  removal outside `handle_remove_sync`), so a reconnecting client leaks subs and their logs.
- **Push scope:** comment at `protocol.blood:352-354` says pushes go "to the subscribing session only", but the
  filter only checks `sub.app_id == session.app_id` (`protocol.blood:360`) and `sync_pushes` targets
  `sub.session_id` — cross-session within the same app is intended by the sub's `session_id`, but any session on
  that app that commits fans out to every subscriber, and the comment is misleading. No cross-session isolation test.
- **Protocol compat:** `start-sync` rejects `where`/link and non-admin with exact upstream-style messages; snapshot
  ordering, watermark replay and error matrix are tested. `storage_tx.blood` adds original `created-at` to
  `TripleKey` for deletes — shared with #12/#14 paths, so rebase risk.
- **Dependency:** requires `app_admin_tokens` from #13 (schema at `storage_schema.blood:424`), so it must merge
  after #13. Its schema hunk adds the same table as #13 — a duplicate `CREATE TABLE` conflict if both apply.

### #16 TLS
- **Config/fail-fast:** both envs unset → plain-only; any set but missing/invalid → `tls_identity` fails startup
  (`server.blood:74`). TLS 1.3 only via `pkg/tls` `tls.io`; 10s handshake timeout. No DB/auth code touched.
- **State/loop:** TLS sockets share the poll loop and conn table; `sides` is index-aligned with `conns` via `push`
  on accept (`server.blood:285,349`). Conn vector entries are never removed/swapped in the loop (closed entries are
  reused/marked), so index alignment holds today, but any future compaction must also compact `sides` (**Nit**).
- **Test material:** committed self-signed RSA-2048 `testdata/tls/key.pem` is a fixture only; it is a private key in
  the repo and may trip secret scanners (**Nit**); ensure it is never used outside tests.
- **Dependencies:** `package.blood`/`package.lock` add direct `tls`/`tls.io` at rev `5e39bf1d`; lockfile
  consistency was not verified by building here (**unverified**).

### Pending CEL branch (context)
- Depends on #13 (admin tokens/rules endpoints) and #14 (`storage_files_policy` now takes
  `app_id/action/user/path/request_ip/origin` and `fails`, `cel-permissions/storage_files.blood:79`). It also
  modifies `protocol.blood`, `admin.blood`, `server.blood`, `query.blood` paths that #12/#15/#16 touch. Needs
  rebase after those merge; task G's 6 `@tag("postgres")` checks cover files policy deny/allow, rule failure
  message, perms-check rules override, stored rules + `request.ip`, dry-run transact, and plain admin routes
  ignoring rules-override (`cel_perms_check_tests.blood:201-540`).

## 3. Test coverage vs PR claims

| PR | Claimed | Actual (tests present) | Gap / unbacked claim |
|----|---------|------------------------|----------------------|
| #11 | docs only | none needed | file will go stale as #12–#16 merge (**Nit**) |
| #12 | 3 focused aggregate tests, 119 full | `query_tests.blood:580` (admin counts/filters/pagination), `:642` (validation/non-admin/child), `protocol_tests.blood:571` (protocol payload) | non-admin rejection and validation are covered; protocol test tag (`@tag("postgres")`) was not re-inspected (**unverified**); full-suite count not run here |
| #13 | 122/122 | 5 `@tag("postgres")` tests `admin_tests.blood:134,201,248,354,415` + in-memory error-body test `:128` | token-less `as-token`/`as-guest` flows are asserted as *success* (`:473-510`); no oversized-body test; no negative test of the token-less threat model; no test that `as-token` cannot write app data without admin token |
| #14 | 120/120 | 4 postgres `storage_files_tests.blood:49,144,232,332`; `server_storage_tests` 3 postgres + 1 in-memory | no 16 MiB boundary test; no delete/tx-history test (gap above); duplicate-path race unverified; no guest download/delete test (only guest upload 403) |
| #15 | 120/120 | 4 postgres `sync_tests.blood:79,232,339,552` | no memory-bound/tx_log growth test; no disconnect-cleanup test; no same-app cross-session test; claims "120/120" not reproduced |
| #16 | 119/119 | 3 hermetic `tls_tests.blood:174,217,256` (ALPN, no-ALPN client, mismatched key) + `integration/tls.mjs` via `scripts/test.sh` (plaintext dropped, GET /health, 70 KB wss round trip) | no suite test for partial env set / encrypted-key rejection (PR body says rejected) — **unbacked** unless integration covers it; lockfile parity unverified |

All PR bodies claim "unmodified @instantdb/core / @instantdb/admin compatible"; none of the branches change client
packages, but no branch adds a `@instantdb/core` regression test in this repo (aggregates and admin/sync protocols
are tested at Blood's JSON layer only).

## 4. Merge order and file overlap

Overlap matrix (files touched by more than one branch):
- `server.blood`: #13 (admin body wait/routes), #14 (+206 TLS-free storage routes), #15 (+4), #16 (TLS loop/listener,
  +593). All four edit `handle_conn_event`/`try_http`/`read_conn`; #16 has the largest and last changes.
- `storage_schema.blood`: #13 (`app_admin_tokens` + validation), #14 (`blood_file_blobs` + validation), #15 (one line,
  same `app_admin_tokens` table as #13 — direct conflict with #13), #12 none.
- `protocol.blood`/`model.blood`/`protocol_tests.blood`: #12 (aggregate plumbing) and #15 (+624 protocol, sync subs)
  overlap heavily; #12 should land first and #15 rebase.
- `storage_tx.blood`/`storage_tx_tests.blood`: #15 (`TripleKey.t`) and CEL branch.
- `admin.blood`/`admin_tests.blood`/`storage_files.blood`: #13/#14 create them; CEL branch edits both heavily.
- `query.blood`: #12 only (CEL branch touches query enforcement paths in CEL files/protocol, check after rebase).
- #11 `PROGRESS.md`, #16 `package.*`, `scripts/test.sh`, `testdata/tls`, `integration/tls.mjs`, spec: no overlap
  except `server.blood`.

Recommended order: **#11 → #12 → #13 → #14 → #15 → #16**, then rebase `feat/blood-cel-permissions` onto main and open
its PR. Rationale: #12→#15 is the protocol/model overlap; #13→#15 is a hard dependency (`app_admin_tokens`);
#13/#14→CEL are hard dependencies (CEL merges both and extends their files); #16 last avoids rebasing the largest
`server.blood` change over the others. #13 must not merge before Blockers 1–3 are resolved. If #15 merges before #14,
its schema hunk duplicates #13's table and must be dropped; verify #15's tests against the merged schema.

## 5. Ranked findings

### Blocker 1 — Admin query/transact accept a refresh token (or arbitrary `as-guest`) without the admin token (#13)
Evidence: `admin.blood:433-452` (`admin_requires_token` false for `as-token`/`as-guest`), `:79,144,550,669` (token
check skipped), `:492-517` (`as-guest` returns `Guest` with no check; `as-token` resolves any valid refresh token),
tests codify it (`admin_tests.blood:473-510`). `admin_handle_schema` (`admin.blood:373-390`) still requires the admin
token, so the inconsistency is only on the four query/transact routes.
Minimal fix: require `verify_admin_token` on all `/admin/*` routes regardless of impersonation headers (or, if
parity is mandatory, restrict to explicit weak-auth config + rate limiting and document the threat model). If kept,
at minimum require the admin token for `as-token` when the token is not the app admin's, and reject arbitrary
`as-guest` values (must be `"true"`).

### Blocker 2 — Impersonated principal is ignored by `/admin/query` and `/admin/transact` (#13)
Evidence: `admin.blood:110,175` drop `principal`; `admin_run_query` (`:781-794`) calls `eval_query_with_page_info`
and `admin_run_transact` (`:798-820`) commits via `Storage.commit_plan` with no rule/permission evaluation, so an
`as-token` user can read and write every entity in the app through the admin API. Perms-check endpoints are
default-allow and report hardcoded `true` (`:629`, `:716-760`). PR body documents perms as a known gap, but not that
admin query/transact are unauthenticated w.r.t. app permissions.
Minimal fix: gate `/admin/query` and `/admin/transact` on admin token (Blocker 1) until the CEL branch lands; when
CEL lands, thread `principal` into rules evaluation (CEL branch already touches `admin_run_perms_*`, verify it also
covers `admin_run_query`/`admin_run_transact`).

### Blocker 3 — Unbounded HTTP body buffering on admin and storage routes (#13, #14)
Evidence: `try_http` waits for `content_len` with no upper bound and returns to the poll loop while
`inbuf` keeps accumulating (`admin-api/server.blood:210-217,231-238,252-259,273-280`; `content_length_or_zero`
`:512-515` treats missing/overflowing Content-Length as 0); `conns[idx].inbuf` grows on every recv
(`admin-api/server.blood:135`). Storage routes reject `> FILE_STORAGE_MAX_BODY` only after `try_http` has already
buffered the full body (`file-storage/server.blood:264,331`; `FILE_STORAGE_MAX_BODY` at
`storage_files.blood:26`), and only for `PUT /storage/upload`/`DELETE` — `/admin/*` has no cap at all.
Minimal fix: enforce a single max body (e.g. 16 MiB for storage, a small cap for admin JSON) in `try_http` before
buffering: reject with 413 when `Content-Length` exceeds cap, and drop/close the connection when `inbuf` length
exceeds cap + header limit; also reject invalid/negative/duplicate Content-Length instead of treating as 0.

### Blocker 4 — Unbounded sync subscription state and per-app `tx_log` (#15)
Evidence: `store.sync_subs` is an unbounded `Map` (`model.blood:61-74`); every commit appends a `SyncTxUpdate` to
each matching sub (`protocol.blood:356-380`); `tx_log` is only reset on replacement (`:1086`) and never trimmed;
removal only on `remove-sync` (`:1271`); no cleanup on disconnect (grep shows no other `sync_subs.remove`).
Minimal fix: cap subscriptions per app/session, cap `tx_log` entries (drop/resync when exceeded), and remove a
session's subscriptions when its connection closes; add tests for caps and disconnect cleanup.

### Should-fix 1 — Admin routes buffer bodies differently from storage routes and don't validate Content-Length (#13)
Related to Blocker 3: `POST /admin/schema` consumes a body but never passes it to the handler (`server.blood:296-310`),
and `admin_handle_schema` has no body parse; return 400 for a non-empty body or document it. Also confirm duplicate
`Content-Length` headers are rejected by `header_value`/parsing (**unverified**).

### Should-fix 2 — File delete bypasses the transaction log (#14)
Evidence: upload inserts `transactions` + stamps `t` (`storage_files.blood:365-379`); delete hard-deletes triples
without a `transactions` row (`:693-697`). This breaks tx-history/poll/sync-table consumers and means #15's sync
subscriptions never see file deletions. Minimal fix: perform delete through the same transaction/plan path (or
insert a transactions row and apply logical deletion / bump tx id consistently).

### Should-fix 3 — `sf_has_column` fail-open contradicts its comment (#14)
Evidence: `storage_files.blood:569-585` returns `true` on query error and any non-"t" result. It narrows queries
today, so it is not exploitable, but the comment promises fail-closed. Minimal fix: return `false` on error (or
explicitly document why fail-open is safe) so schema drift fails loudly.

### Should-fix 4 — Sync push comment vs scope and missing cross-session test (#15)
Evidence: `protocol.blood:352-360` checks only `sub.app_id == session.app_id` while the comment claims
"subscribing session only"; pushes target `sub.session_id` for all subs on that app. Verify intended upstream
fan-out, fix the comment or filter, and add a same-app two-session test.

### Thumbs-up / verified good
- All SQL observed uses `$n` parameters with `pg.Param.uuid/text`; no string-interpolated user input found.
- Storage download/delete scope entity lookups by `app_id` and `location_id`; tenant isolation holds.
- TLS fails startup on partial/invalid identity, plaintext is rejected on the TLS listener, and handshake timeout
  is present (`tls/blood-server/server.blood:74`, `tls_tests.blood`).
- `init` admin token lookup is scoped by token+app and fail-closed (`sync-tables/protocol.blood:252-270`).

### Nit 1 — Error-text parity for `as-token` malformed (#13)
`admin.blood:461-463` message differs from upstream `throw-malformed-param! [:asUser :token]`; tests only assert
`"type":"malformed-param"` (`admin_tests.blood:481-483`). Align message/params if clients parse them (**unverified**).

### Nit 2 — Committed private key fixture (#16)
`blood-server/testdata/tls/key.pem` is a test-only RSA key; add a README note or generate at test time if secret
scanners block it. `package.lock` should be regenerated from `package.blood` and checked in CI (**unverified**).

### Nit 3 — `#11` progress doc will be stale
`PROGRESS.md` records only merged PRs #1–#10; update after each Phase 3 merge (or merge #11 last). Not a blocker.

### Nit 4 — `#12` count semantics for limited queries
`query.blood:793` counts `paged.len()`; spec says counts honor pagination bounds, but verify against upstream
`aggregate: "count"` with `limit`/`offset` (**unverified**) and add a test asserting total vs page count.
