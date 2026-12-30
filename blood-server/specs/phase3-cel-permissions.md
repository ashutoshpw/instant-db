# Phase 3: Blood CEL permission rules

## Goal

Implement upstream-compatible permission rules for the Blood rewrite: rules stored per app in the upstream `rules` table shape, resolved with the exact upstream fallback chain, evaluated over a documented CEL subset, and enforced on WebSocket queries (`view`), WebSocket transactions (`create`/`update`/`delete`/`link`/`unlink` + attrs admin-only), the storage policy seam (`$files`), and the admin perms-check routes. Unmodified `@instantdb/core` / `@instantdb/admin` remain compatible; Blood stays pinned at 0.0.26.

Out of scope (documented gaps, see tail): CEL `ref(...)` traversal, `rateLimit` buckets, `matches`, rule-wheres pushdown into SQL (upstream optimization; Blood evaluates per returned entity), rule version history table (`rule_versions`), the dashboard `/dash/apps/:app_id/rules` surface, tx `:rule-params` ops.

All `.clj` excerpts below are orchestrator-verified upstream contract; tasks must never open `.clj` files or `client/` sources.

## Rules storage (upstream shape)

Upstream migrations 04 + 102 define:

```sql
CREATE TABLE rules (
  app_id uuid PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,
  code jsonb NOT NULL
);
-- migration 102 adds:
ALTER TABLE rules ADD COLUMN version integer not null default 0;
```

Blood bootstrap DDL (fresh databases) creates the table with all three columns in one guarded `CREATE TABLE IF NOT EXISTS` following the `storage_schema.blood` conventions. On migrated databases the table already exists; missing-table is the only case Blood creates (no column patching). No system-catalog attrs are involved.

Semantics (upstream `rule-model/put!`, exact):

```sql
INSERT INTO rules (app_id, code) VALUES (?::uuid, ?::jsonb)
  ON CONFLICT (app_id) DO UPDATE SET code = excluded.code, version = rules.version + 1
  WHERE rules.code IS DISTINCT FROM excluded.code
```

- Rules are **replaced wholesale** on put; `version` bumps only when the code actually changed.
- A missing `rules` row means no rules exist. Rules loading is per-app with a process-local in-memory cache invalidated on put (same conventions as the subscription registry).
- Reading `code` is `jsonb` → parse to Blood JSON value (object) at load; store as compact JSON text on put.

## Rules code shape (client `@instantdb/core` `rulesTypes.ts` is the wire source of truth)

```jsonc
{
  "<etype>": {
    "bind": ["name", "expr", ...] | {"name": "expr", ...},
    "allow": { "$default": "...", "view": "...", "create": "...", "update": "...", "delete": "...", "link": {"<label>": "...", "$default": "..."}, "unlink": {"<label>": "...", "$default": "..."} },
    "fields": { "<attr-label>": "expr" }
  },
  "attrs": { "bind"?: ..., "allow": { "$default"?, "view"?, "create"?, "update"?, "delete"? } },
  "$default": { "bind"?: ..., "allow": { ...same as allow block... } },
  "$rateLimits": { ... }   // unsupported in Blood; rejected at put with a clear message
}
```

- `allow.view/create/update/delete` values are CEL strings or JSON booleans (`true`/`false` must be stringified to `"true"`/`"false"` before compiling — upstream `patch-code`).
- `link`/`unlink` allow values are maps keyed by the ref attr's forward label with a `"$default"` catch-all.
- `fields` maps attr labels (never `"id"` — that is a put-time validation error: "You cannot set field rules for `id`. Use <etype> -> allow -> view instead") to view-time CEL strings.

## Resolution chain (upstream `rule-model/get-program!`, exact path order)

For etype `E`, action `A` (one of view/create/update/delete/link/unlink), with binds applied to every candidate expression (see Binds):

1. `code[E].allow[A]` — for link/unlink, `A` is looked up per-label first: `code[E].allow.link[<fwd-label>]`, then `code[E].allow.link["$default"]` (same on the reverse side with the reverse label).
2. `code[E].allow["$default"]`
3. `code["$default"].allow[A]` (per-label link/unlink lookup does **not** fall through to `$default` blocks in upstream's two-arity call; only steps 1's per-label/`$default` pair applies for link/unlink)
4. `code["$default"].allow["$default"]`
5. Fallback, only for system etypes — the upstream system etype set is exactly: `$users`, `$magicCodes`, `$userRefreshTokens`, `$oauthProviders`, `$oauthUserLinks`, `$oauthClients`, `$oauthCodes`, `$oauthRedirects`, `$files`, `$streams`:
   - `$users` + `create` → `"true"`
   - `$users` + `view` or `update` → `"auth.id == data.id || (data.linkedPrimaryUser != null && auth.id == data.linkedPrimaryUser)"`
   - `$files` + `view`/`create`/`update`/`delete` → `"false"`
   - any other system etype + any action → `"false"`
   - non-system etype → **no program**.

**No program ⇒ allow.** This is upstream behavior (`instaql` assigns `{result: true}` when no program resolves). Consequences to preserve exactly:

- No rules row at all: everything is allowed **except** `$files` and the other system etypes (their fallbacks still apply), and `$users` keeps its create/view/update fallbacks.
- As soon as an app has any rules, the deny-by-default flip is expressed in the stored code itself (the dashboard always saves a `"$default": {"allow": {"$default": "false"}}` entry; rules set through Blood's admin endpoint store exactly what the caller sends, like upstream).

## CEL subset (Blood evaluator in new `cel.blood`)

Pure Blood implementation, no external CEL library. Two error kinds, both surfaced as failed evaluation (never silent):

- **compile error** — rejected at rules-put validation time (400) and at resolve time if reached via override.
- **eval error** — a compiled expression that throws at evaluation time maps to the upstream evaluation-failure error (see Error contracts).

Grammar/semantics (supported in v1):

- Literals: `null`, `true`, `false`, integers, doubles, single-quoted strings with `\'` and `\\` escapes, lists `[a, b]`, maps `{k: v, "k2": v2}`.
- Member access `m.f` and `m["f"]`: missing key on an existing map → `null`; field access on a null value → eval error; index `list[i]` out of bounds or non-integer → eval error.
- `has(m.f)` → key present and value non-null, never an error on maps.
- Logic `&& || !`, ternary `c ? a : b` (condition must be bool, else eval error), comparisons `== != < <= > >=`, `in` (list membership; string key in map), arithmetic `+ - * / %` (`+` concatenates strings; numeric otherwise), unary `-`.
- Equality is structural across null/bool/num/string/list/map; ordering comparisons only on numbers and timestamps.
- Strings: `contains`, `startsWith`, `endsWith`, and global `size(x)` (string/list/map length).
- `timestamp("<RFC3339>")` → timestamp value; `x.getTime()` member on a string value parses it as RFC3339 or epoch-millis integer and returns a timestamp; timestamps order-compare with each other. `request.time` binds to the current server time as a timestamp.
- `cel.bind(name, expr, body)` evaluated lexically; name shadows innermost.
- Unsupported in v1 — referencing these is a **compile error** naming the feature: `ref(...)`, `rateLimit` (and `$rateLimits` config), `matches`, `string()`/`bytes()` conversions, macros has-with-non-field-argument, any unknown identifier/function.

Variables bound per action at compile and eval time (upstream compilers):

| action | variables |
| --- | --- |
| view, delete | `data`, `auth`, `ruleParams`, `request` |
| create, update | `data`, `newData`, `auth`, `ruleParams`, `request` |
| link | `data`, `newData`, `linkedData`, `actions`, `auth`, `ruleParams`, `request` |
| unlink | `data`, `newData`, `linkedData`, `auth`, `ruleParams`, `request` |

Binding semantics:

- `data` — the entity's full attribute map (current state; label → JSON value).
- `newData` — the planned/post-write entity map (create: the created map; update: merged map). Absent for view/delete.
- `linkedData` — the counterpart entity map on the other side of a link/unlink; `actions` — map like `{"data": "update"|"create", "linkedData": "update"|"create"|"none"}` describing both sides' existence semantics (upstream builds this per step; derive from before/after existence).
- `auth` — the authenticated `$users` map (materialized lazily per PR #13 conventions) or `{}` for guests. Guest `auth.id` is therefore `null` (missing key), so `auth.id != null` is false for guests, and `auth != null` is true (map), matching upstream object semantics.
- `ruleParams` — the `$$ruleParams` top-level key of the query body (object), `{}` when absent. Tx paths bind `{}` (tx rule-params ops out of scope).
- `request` — map with `time` (timestamp), `ip` and `origin` (strings; present when the request supplies them, e.g. perms-check `ip-override`/`origin-override`, else `null`).
- `data`/`newData`/`linkedData`/`auth` are null-tolerant at the top: the variable itself is never null; only their field accesses can error.

## Binds (upstream `with-binds` + `sort-binds`)

- Sources: `code["$default"].bind` then `code[E].bind`, in that order; array form is flat k/v pairs, object form is the map; odd-length array → compile error "bind should have an even number of elements".
- Only binds referenced (directly or transitively through other binds) by the final expression are applied; each referenced bind wraps the expression as `cel.bind(<name>, <bind expr>, <body>)` with dependency order (a bind used by another bind is bound outermost-first); cyclic bind references → compile error naming the cycle.
- Binds apply to `allow` and `fields` expressions alike.

## Where rules hook in

### WebSocket queries (`protocol.blood` handle_query), non-admin sessions

1. Strip the `$$ruleParams` top-level key from the query before normal evaluation; bind it as `ruleParams`.
2. Evaluate the query normally (unchanged path), then filter results per returned entity: resolve the view program for its etype (chain above; none ⇒ allowed) and evaluate with `data` = full entity map, `auth`, `ruleParams`, `request`. Denied entities are removed from results.
3. Child nodes whose join-rows become empty are dropped (upstream `permissioned-node` recursion).
4. Pagination: cursor rows are filtered the same way; `hasNextPage`/`hasPreviousPage` stay as computed by the unfiltered query (documented upstream caveat).
5. `fields` rules: for each etype with field programs, remove denied attrs from returned entity maps (view-time, per attr label).
6. Admin sessions bypass rules entirely (upstream `permissioned-query`: admin ⇒ plain query).

### WebSocket transactions (`protocol.blood` handle_transact path), non-admin sessions

Upstream order is: load entities → pre-checks (update/delete/attr/link/unlink) → transact → post-create-checks. Blood's plan-based design evaluates all checks against the built plan **before** `Storage.commit_plan`, so a denial leaves the DB untouched (equivalent semantics; document in code comment):

- Every write step on etype `E` (non-ref add-triple creating a new entity; non-ref delete-triple; attr value updates) requires the entity-level check: `create` when the entity does not exist before the step (bindings: `data` = planned map, `newData` = planned map), `update` when it exists (`data` = current, `newData` = planned).
- Ref add-triple (link): resolve the **link program per label** for both sides — forward `[E, "link", <fwd-label>]`/`[E, "link", "$default"]`, reverse `[R, "link", <rev-label>]`/`[R, "link", "$default"]` — a side is checked only when its program exists (upstream: "if link is defined on at least one side"); bindings per side: `data` = that entity (current), `newData` = planned, `linkedData` = counterpart entity, `linkedEtype`, `actions` = both sides' create/update classification. If **neither** side defines a link program, fall through to the plain update checks on both entities.
- Ref delete-triple (unlink): same shape with unlink programs.
- Schema ops (add/update/delete attr definitions on the `attrs` etype): admin-only; non-admin → permission denied (matches upstream `{result admin?}` attr checks).
- `$users`/`$files`/system-etype writes go through the same chain (fallbacks apply).

### Storage policy seam (`storage_files.blood`)

Replace the PR #14 deny-by-default `StoragePolicy` seam with `$files` rules evaluation through the same chain (actions `create`/`delete`/`view`; update unused). Behavior change vs PR #14, to be documented in the PR: `$files` is deny-by-default unless rules explicitly allow (upstream fallback `"false"`), including apps with no rules at all. Admin tokens never appear on storage routes (refresh-token auth only), so there is no admin bypass there — matching upstream.

### Admin routes (`admin.blood`)

- New `POST /admin/rules` and `GET /admin/rules` (admin-token auth identical to the existing admin routes; `app-id` header/param; unknown app 404). Body mirrors the upstream dashboard contract: `{"rules": {"code": <code object>}}`; response `{"rules": {"app_id": ..., "code": ..., "version": <n>}}` (`GET` returns `{"rules": null}` when absent). Put-time validation (Task D) returns 400 with a descriptive message naming the failing expression.
- `admin_handle_query_perms_check` (~line 530) and `admin_handle_transact_perms_check` (~line 642) replace their hardcoded `["view", <etype>, true]` stubs with real checks: rules come from the body's `rules-override` (wrapped as `{"app_id": app-id, "code": override}`) or the stored rules; run the query/tx checks as the impersonated principal (same impersonation precedence as now) and return:
  - query: `{"result": <permission-filtered result>, "check-results": [{"id", "entity", "label", "record", "program": {"code", "display-code", "etype", "action"}, "check"}]}` — the admin SDK `debugQuery` reads `check-results`; `record` is the full entity map.
  - transact: existing response shape with real per-step `check-results`, `all-checks-ok?` computed, `committed?` staying `false` (dry-run).
- `rules-override` on plain `/admin/query` and `/admin/transact` stays accepted-but-ignored (those are admin sessions; upstream admin bypasses rules).

## Error contracts (exact upstream strings)

- Denied tx/query check: error message **"Permission denied: not perms-pass?"** (upstream `assert-permitted! :perms-pass?`). Route through Blood's existing ws error JSON path keyed by `client-event-id`.
- Evaluation failure: message **"Could not evaluate permission rule for `<etype>.<action>`. You may have a typo. Debug this in the sandbox and then update your permission rules."** (upstream builds it as `Could not evaluate permission rule for \`E.A\`. <cause>. Debug this...` where `<cause>` is "You may have a typo" unless cel errors are shown; Blood uses the fixed "You may have a typo" variant).
- Put-time validation failure: 400 via the admin routes' existing error convention, message naming the offending expression and the compile error.
- Invalid stored rules discovered at resolve time (only possible via direct DB edits): treat as eval error with the same evaluation-failure message; never crash the connection.

## Known gaps (documented, follow-up candidates)

- No `ref(...)`: rules cannot traverse linked entities; such rules fail compile with a clear message.
- No `rateLimit`/`$rateLimits`, no `matches`, no string/bytes conversion builtins.
- No rule-wheres pushdown: filtering happens after the query (upstream treats pushdown as an optimization; per-entity evaluation yields the same view semantics with the pagination caveat above).
- `version` is stored/bumped but no version history table.
- No `/dash/*` rules surface; Blood exposes `GET/POST /admin/rules` instead (no client SDK consumer depends on either).

## Tasks (strictly sequential on `feat/blood-cel-permissions`; one focused `@tag("postgres")` test each; full gate before each commit+push)

Branch base note: this stream's branch integrates the open `feat/blood-admin-api` (PR #13) and `feat/blood-file-storage` (PR #14) branches via local merge commits, because tasks A/D/G extend the admin API and the storage policy seam. Once those PRs merge to `main`, the orchestrator rebases this branch onto `main` before opening this stream's PR.

- **A — rules storage + admin endpoints**: guarded DDL (fresh DBs), per-app cache, `rules_put`/`rules_get` with upstream upsert semantics, `POST/GET /admin/rules` (validation limited to "code is a JSON object" until Task D). Gate DBs `instant_blood_cel_a_*`, port 8902.
- **B — CEL lexer/parser**: new `cel.blood`: tokenizer, Pratt parser to an AST, unsupported-feature compile errors, string/list/map literals. Gate DBs `instant_blood_cel_b_*`, port 8903.
- **C — CEL evaluator**: evaluation semantics per the table above, bindings injection, custom fns (`timestamp`, `getTime`, `cel.bind`), error kinds. Gate DBs `instant_blood_cel_c_*`, port 8904.
- **D — resolution + binds + put validation**: chain (incl. per-label link/unlink + fallbacks), bind normalization/topo/wrapping, boolean stringify, put-time validation wired into `rules_put`/admin route (400s), `fields` validation incl. `id` rejection. Gate DBs `instant_blood_cel_d_*`, port 8905.
- **E — ws query enforcement**: view filtering + child-node pruning + fields programs + `$$ruleParams` + admin bypass. Gate DBs `instant_blood_cel_e_*`, port 8906.
- **F — ws tx enforcement**: create/update/delete/link/unlink checks pre-commit, attrs admin-only, exact error strings, actions/linkedData bindings. Gate DBs `instant_blood_cel_f_*`, port 8907.
- **G — storage seam + perms-checks**: `$files` seam switch, `query_perms_check`/`transact_perms_check` real results with `rules-override`. Gate DBs `instant_blood_cel_g_*`, port 8908.

## Testing conventions

- Full gate per task: `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 INSTANT_BLOOD_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/<DB> INSTANT_BLOOD_MIG_DB_URL=.../<MIGDB> INSTANT_BLOOD_PORT=<port> ./scripts/test.sh` from `blood-server/`; fresh DBs created as needed; migrations applied to the mig DB only; stale schema → DROP AND RECREATE.
- Wire expectations use the in-repo client sources only as the orchestrator's reference; delegates verify against this spec and existing Blood tests (`*_tests.blood`).
- Compare test counts within the branch only: measure this branch's own full-gate count before adding each task's test, and compare only within the branch.
