# CEL permissions milestone: upstream contract and Blood plan

Status: research/specification only. This document describes the upstream Instant behavior found in this checkout and the Blood interfaces needed to reproduce it. The current Blood milestone explicitly treats every session as admin and has no auth, permissions, storage, presence, or admin HTTP API.

## 1. Stored rule shape and defaults

* Rules are persisted per app in the `rules` table as JSONB (`app_id`, `code`, `version`; writes increment version only when code changes). The model caches compiled rules per app and evicts around writes.
* The JSON top level is namespace/entity type (`todos`, `$users`, `$files`, etc.) plus `attrs`; each entity rule may contain `allow`, `fields`, and `bind`. `attrs.allow.create` governs creation of new attribute types; upstream currently uses this special namespace for attr creation (and internal attr operations use the corresponding attr checks).
* `allow` supports `view`, `create`, `update`, `delete`; relation-specific `link` and `unlink` rules are also compiled and enforced. Field-level rules are under `fields` and are applied while returning fields. Missing rules are permissive (`true`) unless overridden.
* `$default` can be an action default inside a namespace, a namespace-level default containing `allow`, or the ultimate default (`{"$default":{"allow":{"$default":"false"}}}`). Specific namespace/action rules override the applicable default.
* `$files` uses the same rule model but storage is deny-by-default when the action program is absent. `create` controls upload/upload-URL creation, `view` controls download URLs, and `delete` controls deletion. The `$files` entity itself also participates in normal link/update semantics: linking/unlinking requires `$files.view` plus forward-entity update as documented upstream.
* `ruleParams` are per-query/per-transaction entity parameters, carried by `rule-params` tx steps and merged through link cascades. They are not stored as entity data.

## 2. CEL environment and compilation

Each rule is compiled once to a CEL AST/program and cached by app/action/entity. Compilers differ by action:

* `view`/`delete`: `data`, `auth`, `ruleParams`, `request`, `rateLimit`.
* `create`/`update`: above plus `newData`.
* `link`: above plus `newData`, `linkedData`, `actions`; `unlink`: above plus `newData`, `linkedData`.

Runtime bindings are:

* `auth`: authenticated user map, with `auth.id`, user fields, and `auth.ref(path)` relation lookup. Guest/no-user yields null identity; admin is a separate context flag, not a CEL value that should be trusted as a user.
* `data`: saved entity map; `newData`: proposed/resulting entity for create/update; `linkedData`: opposite endpoint for relation actions; `actions` describes whether each side is being created/updated.
* `ruleParams`: caller-supplied map. `request` includes `time`, browser `origin`, source `ip`, and `modifiedFields`; update/create modified fields are derived from tx steps (excluding `id`).
* Custom `ref(path)` works on `data` and `auth` and returns relation results as CEL lists. `get-time`/timestamp helpers, standard CEL macros, string/math libraries, `bind`, and rate-limit functions are enabled. `size`, comparisons, boolean operators, list membership, `.all`/other standard macros are used by documented rules. `rateLimit.limit(...)` consumes configured `$rateLimits` buckets and should be last in an `&&` chain because CEL short-circuits.
* `bind` expressions combine `$default` and namespace binds; upstream topologically sorts dependencies and rejects odd bind arrays/cycles. Validation compiles each action and reports CEL validation errors before persistence.
* Evaluation can return unknown for missing refs. Upstream records missing ref data, prefetches it, and reruns programs; unresolved unknowns become a permission-evaluation failure, not an allow. Null CEL results are treated as nil/false by the permission assertion.

## 3. Enforcement points and ordering

### Queries and subscriptions

`permissioned-query` loads rules/attrs and applies view rules to every returned entity and field. It can compile CEL view expressions into rule-wheres, push supported predicates into the datalog query, then performs per-entity checks for correctness. Relation rule-wheres are propagated along nested links; rule params are part of the context. A query must never expose an entity/field merely because the query predicate matched.

Reactive subscription add-query and refresh both run the permissioned query path. Refresh recomputes each subscribed query and sends `refresh-ok` computations; a permissions change must invalidate/recompute affected subscribers. The upstream reactive store also handles tx invalidation/ISN ordering; Blood should at minimum reevaluate on every refresh and never reuse an unfiltered cached result.

### Transactions

Upstream transaction flow is intentionally two phase:

1. preprocess/coerce/reorder tx steps, load existing entity maps, resolve lookup refs, compute proposed maps and collect rule params;
2. pre-check existing entity updates/deletes, attr updates/deletes/restores, and relation link/unlink checks;
3. write in the same DB transaction;
4. resolve newly created lookup refs and run post-create checks (create rules run after the write so `data.ref(...)` can see the new relation); rollback/fail the whole transaction if any check fails.

For ordinary refs without explicit link/unlink rules, adding/retracting a link checks forward update and reverse view as appropriate. Explicit link/unlink rules replace that fallback. Admin transactions bypass permission checks, but still need structural/type validation and system-column protections. Non-admin checks assert a boolean result and throw on the first denied check.

### Presence / rooms

Upstream session handlers authenticate `join-room`, require app read access, require room membership for set-presence and client broadcast, and use ephemeral room state. The inspected presence implementation does not evaluate CEL entity rules for presence payloads; Blood should implement auth/app access and room membership separately, not accidentally expose presence as database data. `refresh-presence`/`patch-presence` are protocol operations, not query permission checks.

### Files/storage

Storage coordinator explicitly loads the app rules and evaluates `$files` with `data.path`, current user, attrs, and a read datalog resolver. Missing `$files` action programs deny. Upload URL creation and direct upload check create; download checks view; delete checks delete. Consuming a previously authorized upload URL skips the second permission check, so the URL must be short-lived/one-use. Admin/internal callers may set `skip-perms-check?`; Blood should expose this only to authenticated admin code, never to client messages.

## 4. Auth and admin bypass

The permission context requires `app-id`, `current-user` (possibly nil), attrs, rules, a data resolver, and request metadata. Unauthenticated users are not implicitly admins: rules commonly test `auth.id != null`. The upstream admin token/session sets `admin?`, causing permissioned transactions and admin query APIs to bypass rules. Admin SDK calls can query/transact unrestricted, while an SDK can explicitly impersonate a user to respect that user’s rules. Blood must add a session auth state (`guest`, user, admin), validate the app/token before `init`/operations, and keep admin bypass server-side only.

## 5. Errors and edge cases

* Denial is an error with type `permission-denied`, message shaped like `Permission denied: not <permission>`, and a hint containing the input and expected permission. A transaction is atomic: no partial writes or success reply.
* CEL runtime/type/unknown failures are `permission-evaluation-failed`, with rule `[etype, action]`; detailed CEL cause is hidden unless debug/show-CEL-errors is enabled. Rate-limit failures are surfaced as rate-limit errors, not generic denial.
* Invalid rules are rejected on push (JSON shape, CEL compile/validation, unknown variables, invalid bind dependency/cycle). Bad refs/lookups, missing entities, unsupported attr operations, and malformed tx steps remain validation/model errors, even for admin where applicable.
* Field checks must prevent leakage even when namespace view is allowed. `data.ref` is a list even for one-to-one relations. `$files` has no implicit permissive default. Create rules see final/new data; update rules see both old (`data`) and proposed (`newData`); modified field lists must include every changed field so an allowed field cannot hide a disallowed companion update.

## 6. Wire protocol and rule-management endpoints

The runtime WebSocket protocol keeps the existing client message shapes: `init`/`init-ok` (auth and attrs), `add-query`/`add-query-ok`, `remove-query`, `transact`/`transact-ok`, `refresh-ok`, and `error` (status, type, message, hint, original event). Permission denial/evaluation failures must use `error` with the original `client-event-id`; failed transactions must not emit `transact-ok`. Presence adds `join-room`, `leave-room`, `set-presence`, `refresh-presence`/`patch-presence`; storage uses HTTP routes rather than runtime WS.

Upstream superadmin endpoints:

* `GET /superadmin/apps/:app_id/perms` -> `{perms: code}`.
* `POST /superadmin/apps/:app_id/perms`, body `{code: <rules JSON>}` -> validates and persists rules, returns `{rules: ...}`.
* App creation accepts optional `perms`; app list/details can include `perms` with `include=perms`; schema endpoints are adjacent (`/schema`, `/schema/push/plan`, `/schema/push/apply`). These require platform bearer scopes/roles (`apps/read` or `apps/write`, collaborator where shown).

Blood needs an authenticated admin HTTP surface equivalent to GET/POST perms (and ideally schema+perms app bootstrap), rule validation/compile before swap, atomic replacement, per-app versioning, and a refresh/invalidation signal for subscribed sessions. Runtime `init` should return auth state and attrs, never hard-code `admin?: true`.

## 7. Blood implementation interfaces

Proposed minimal interfaces, matching current `AppDb`/`Store` ownership:

```text
PermissionSet { code: JSON, version: i64, compiled: Map<RuleKey, Program> }
AppDb { ..., permissions: PermissionSet, auth_config: ... }
AuthContext { app_id, user: Option<User>, admin: bool, origin, ip, now }
RuleInput { action, etype, data, new_data?, old_data?, linked_data?, actions?, rule_params, modified_fields }
check_rule(ctx, rule_input) -> Result<bool, PermissionError>
permissioned_query(ctx, query) -> Result<QueryResult, PermissionError>
permissioned_transact(ctx, tx_steps) -> Result<TxId, PermissionError> // clone/stage, precheck, commit, postcheck
set_rules_admin(app_id, code, credentials) -> Result<PermissionSet, AdminError>
```

Prefer a staged clone of `AppDb` for transactions so post-create checks can inspect final state while denial discards all mutations. Keep compiled programs in the app, not per request; bound cache/memory and invalidate only the changed app. Implement a small CEL-compatible evaluator or isolate a CEL runtime behind the interfaces; do not silently approximate unsupported expressions as true.

## 8. Test and comparison plan

1. Build a golden corpus of upstream and Blood cases: empty/default rules, `$default` overrides, `attrs`, fields, all four CRUD actions, explicit/fallback link/unlink, `$users`, `$files`, guest/user/admin, rule params, refs (including one-to-many), bind dependencies/cycles, `newData`, old-vs-new field changes, request time/origin/ip/modifiedFields, rate limits, malformed/unknown rules, and atomic multi-step failures.
2. Run each corpus case against upstream Instant using the same schema, rules, auth, request metadata, query, and tx; compare result triples/fields, tx success/failure, error type/message/hints, and WebSocket frames. Include add-query and refresh after permission changes.
3. Add Blood unit tests for compiler/environment bindings, unknown-ref prefetch behavior, staged transaction rollback, admin bypass, auth dependency, and storage/path rules; protocol tests for `error` correlation and no success frame on denial; admin endpoint auth/validation/version tests.
4. Add integration tests for presence membership/auth and storage upload/download/delete once those APIs exist, including one-use upload URLs and no client-controlled bypass.
5. Sustained-load benchmark: many apps/rules, concurrent sessions/subscriptions, repeated refreshes, link-heavy queries, denied transactions, and rule swaps. Record RSS/heap before, during, and after load; count compiled-program cache entries and per-session query/rule state; run long enough to expose retention. Compare Blood against upstream behavior and report throughput, p50/p95 latency, and memory growth.

## Upstream source files inspected

* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/cel.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/permissioned_transaction.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/instaql.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/model/rule.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/session.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/reactive/ephemeral.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/storage/coordinator.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/superadmin/routes.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/util/exception.clj`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/client/www/app/docs/permissions/page.md`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/model.blood`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/query.blood`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/transact.blood`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/protocol.blood`
* `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/blood-server/README.md`
