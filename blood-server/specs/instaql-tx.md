# InstaQL + transaction milestone spec (Blood rewrite)

## Scope and evidence

This spec compares the current Blood implementation with the checked-in upstream Instant server. “Upstream” below means behavior evidenced by this checkout, not an assumed future API.

### Upstream source files inspected

- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/instaql.clj` — option coercion, forms, fields, pagination, aggregate validation, query planning.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/datalog.clj` — cursor comparisons, null handling, page-info and result execution.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/util/instaql.clj` — object-tree conversion and page-info/aggregate metadata.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/transaction.clj` — wire tx-step specs, coercion, validation, ordering, lookup resolution, cascades, writes.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/model/attr.clj` — attr schema, soft delete/restore, `is_indexed` and lifecycle fields.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/indexing_jobs.clj` — index/remove-index/data-type jobs and triple flags.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/src/instant/db/model/triple.clj` — triple index flags and null-triple behavior.
- `/home/ashutosh/.worktrees/instant-db/t3-03915191-29edc621ebcefe69/server/test/instant/db/instaql_test.clj` and `transaction_test.clj` — upstream edge-case coverage found by search.

Blood files inspected: `blood-server/query.blood`, `transact.blood`, `model.blood`, `protocol.blood`, plus their `*_tests.blood` files.

## Protocol messages and payloads

### Session wire messages

Blood currently handles `init`, `add-query`, `remove-query`, and `transact`; replies are `init-ok`, `add-query-ok`, `add-query-exists`, `remove-query-ok`, `transact-ok`, `refresh-ok`, or `error`. Existing fields include `client-event-id`, `q`, `result`, `processed-tx-id`, `tx-id`, `attrs`, and `computations` (`instaql-query`/`instaql-result`). Preserve these names and add metadata rather than inventing a second query protocol.

Required parity:

- `add-query-ok` and each `refresh-ok.computations[*]` must carry the selected query result plus page metadata (`page-info`) and aggregate metadata where present.
- `page-info` is keyed by query entity/form and includes `start-cursor`, `end-cursor`, `has-next-page?`, `has-previous-page?`; cursors are join rows `[entity-id, attr-id, value, created-at]` (or 3-item by-op cursors where applicable).
- `transact` consumes `tx-steps`; successful response is `transact-ok` with `tx-id` and event id. A transaction is atomic: do not publish a refresh until every step and required-attr validation succeeds.
- Upstream tx operations are `add-triple`, `deep-merge-triple`, `retract-triple`, `delete-entity [lookup etype?]`, `add-attr`, `update-attr`, `delete-attr`, `restore-attr`, and `rule-params` (the last is internal/rules-related). Blood currently lacks `update-attr`, `restore-attr`, and `rule-params` and should reject unsupported operations explicitly until implemented.

## Query feature contract

### `$fields` / `fields`

Upstream option is `:$ {:fields ["field", ...]}` (wire JSON uses `fields`, not `$fields`; treat `$fields` as a compatibility alias only if clients require it). If omitted, select all entity attributes. If supplied, select requested forward fields plus **always `id`**, and only cardinality-one fields are projected. Unknown fields must be a validation error, not silently ignored. `$files.url` has a special upstream dependency on `location-id` and strips `location-id` when it was not requested.

Blood currently returns every triple for every selected entity, has no projection, and therefore cannot implement fields safely. Needed API: `select_attr_ids(db, etype, fields)`, a projection-aware result builder, and a query result object that preserves requested fields while retaining id identity.

### Cursors, limits, and ordering interaction

Supported top-level options are `limit`, `first`, `last`, `offset`, `order`, `before`, `after`, `beforeInclusive`, and `afterInclusive`. `first`/`last` map to page limit; `last` reverses the scan direction and reverses collected rows back to the user-facing order. If a pagination option exists without `order`, default order is `serverCreatedAt asc` (the id attribute's creation timestamp).

A cursor must be a join row with 3 or 4 items and must match the ordered attribute. `after` means rows strictly after the cursor for ascending order (strictly before for descending); `before` is the inverse. Inclusive flags change the cursor comparison to `>=`/`<=` as appropriate, with entity id as a deterministic tie-breaker. Cursor and order attribute mismatch is an error. Null order values require explicit null-aware comparisons; upstream uses null placement consistent with direction (asc nulls first, desc nulls last in the page query).

Blood currently treats `first`/`last` as a plain prefix limit, ignores cursors and order, and has no page-info. Needed API: normalize options; extract/validate cursor; stable comparator `(ordered-value, entity-id)`; apply before/after inclusive bounds; reverse for `last`; return page-info and cursors.

### Aggregates

In this upstream checkout, the public InstaQL schema accepts **only `aggregate: "count"`**. It is admin-only and cannot be combined with child forms; aggregate response is metadata keyed by form/entity, not ordinary entity rows. Do not claim min/max/avg/sum/stddev are current upstream protocol features. If the milestone requires those names, define them as a Blood extension behind an explicit version/feature flag, with scalar and group forms specified before implementation. Candidate extension: `aggregate: {count|min|max|avg|sum|stddev, field: "price", group-by: ["status"]}`; response should be `{aggregate: ...}` and must not be mixed into entity triples without a versioned contract.

### Order

Current upstream validation accepts one key only: `order: {field: "asc"|"desc"}`. It validates field existence, cardinality-one, checked data type, indexing completion, and typed status. `serverCreatedAt` is the special default/id-backed order. Multi-key order, explicit nulls, and arbitrary direction arrays are not in the checked upstream InstaQL contract; Blood should not silently accept them. Internally, the comparator/API should nevertheless be designed as a list of `(attr, direction, nulls)` so a future extension does not require rewriting cursor logic. Use entity id as the final tie-breaker.

## Cascade deletes and attr schema

Reference attrs carry forward/reverse identities, `on-delete`, and `on-delete-reverse`. Upstream expands `delete-entity` recursively over ref edges whose relevant delete policy is `:cascade`: forward cascade follows reverse-owned references into children; reverse cascade follows forward references. It resolves lookup refs and missing etypes first, adds generated delete steps, and propagates `rule-params` to cascaded entities. Non-cascade references are not deleted merely because a target entity is removed (triple cleanup still follows the DB's deletion semantics).

Blood `delete_entity` removes outgoing triples and any incoming triple whose JSON value is the entity id, regardless of ref schema/policy; it does not recursively expand only cascade edges and cannot distinguish blob strings from refs. Needed API: `Attr.on_delete`, `Attr.on_delete_reverse`, ref-aware edge traversal, cycle-safe cascade expansion, explicit generated-step list, and policy-aware triple cleanup. Keep `value_type` authoritative.

Blood `Attr` already has `id`, value type, cardinality, forward/reverse identity, unique, index, required, and inferred types, but lacks on-delete fields and upstream lifecycle/type state: `checked-data-type`, `checking-data-type`, `indexing`, `setting-unique`, deletion marker, catalog, metadata, and reverse serialization parity. Add these fields or a separate job/state map.

## Schema changes and transaction semantics

- `add-attr`: validate full attr shape and identities; optimistic attrs must be visible to later steps in the same transaction.
- `update-attr`: update attr flags/identities/type metadata with validation; upstream validates required changes after triple writes. Changing index/unique/type is an asynchronous, staged operation, not an instant toggle.
- `delete-attr`: upstream is soft delete first: mark deletion, clear indexed/required, preserve a snapshot, and rename identities to avoid future uniqueness collisions. `restore-attr` restores identities but deliberately starts not indexed/not required. Hard deletion is custodian cleanup.
- `required`: after all writes/deletes, validate every affected entity has a value for each required attr; attr updates changing required are checked too.
- `unique`: enforce no conflicting values for unique attrs, including lookup resolution and concurrent transaction behavior.
- `index`: `index?` is the desired/visible indexed state, but indexing in progress must be represented separately. Ordering requires indexed + checked/typed + non-indexing state.
- inferred types: adding values accumulates inferred types in Blood today, but upstream distinguishes inferred, checked data type, and data-type validation jobs. Do not use inferred types alone to permit ordering.
- operation order: upstream preserves the first-seen operation-group order while grouping writes by op. Blood currently executes list order directly; either preserve list order exactly or document the compatibility grouping. Transactions create one tx record, write all grouped operations, then validate required attrs and publish invalidation.

Blood currently supports add/retract/deep-merge/delete attr/entity, but `deep-merge` is shallow, `create` mode is not enforced, and delete-attr immediately removes all triples. Required and index semantics are only partially enforced.

## Indexing jobs/tables

Upstream stores `attrs.is_indexed` plus `indexing`, checked-type flags and uniqueness state. Index jobs update attr state, batch-update `triples.ave`, and insert null triples for missing values so indexed/null queries can use the same path. Remove-index batches `ave=false`. Triple rows have logical flags/indexes including `ea`, `eav`, `av`, `ave`, and `vae`; PostgreSQL physical indexes include `triples_pkey` and `triples_created_at_idx` (the exact DDL is outside this inspection). Blood has only an in-memory `index: bool` and scans `Vec<Triple>`; it has no index tables, job queue, null triples, or background state.

Needed Blood API: `IndexState` per attr; `enqueue_index_job`, `run_index_batch(cursor, batch_size)`, `run_remove_index_batch`, `check_data_type`, `insert_missing_nulls`, and `await_attr_ready_for_order`. For an in-memory milestone, implement deterministic maps keyed by `(attr,value)` and `(entity,attr)` first, expose the same readiness flags, and make sustained-load memory bounded by avoiding per-query full-store copies.

## Edge cases and compatibility rules

- Empty/malformed query must produce the existing `error` envelope; unknown options and invalid cursor shape must be validation errors.
- `where` supports upstream operators `$in`/`in`, `$not`, `$ne`, `$isNull`, `$gt`, `$gte`, `$lt`, `$lte`, `$like`, `$ilike`, and `$entityId`/prefix forms; Blood currently uses several `$$` spellings and should normalize aliases deliberately.
- Missing attrs in a form must follow upstream missing-attr behavior, not infer an entity type from an arbitrary child label.
- Cardinality-one replaces prior value; cardinality-many preserves distinct values.
- Nulls, mixed JSON types, duplicate values, duplicate join rows, cycles in cascades, lookup references to missing entities, and cursor reuse with a changed order must all have tests.
- Never expose an aggregate alongside child entity rows unless the protocol explicitly supports it.

## Proposed Blood interfaces

1. `normalize_query(q) -> QueryPlan` with selected attrs, normalized where, one-key order, pagination, aggregate, and validation errors.
2. `eval_query(db, plan) -> QueryResult { triples, rows, page_info, aggregate }` plus `render_query_result` for the existing wire envelope.
3. `apply_tx_steps(db, steps, now) -> TxReceipt { tx_id, changed_entities, changed_attrs, generated_steps }`, transactional copy-on-write or rollback on failure.
4. `expand_delete_cascade(db, delete_steps)`, `validate_required`, `validate_unique`, and `apply_attr_change`.
5. `IndexState`/job APIs above, with refresh invalidation only after committed state.

## Test plan

1. Build a shared fixture generator (attrs, refs, nullable values, duplicate timestamps, mixed types, required/unique/indexed attrs) and send identical logical queries/tx payloads to upstream and Blood.
2. Compare normalized JSON for default fields, explicit fields/id inclusion, where operators, nested refs, one/many cardinality, order, null placement, first/last, offset, before/after inclusive behavior, cursor/order mismatch errors, and count aggregate/page metadata.
3. Compare transaction outcomes and errors for every tx op, lookup create/update modes, uniqueness/cardinality, deep merge, required validation, update/delete/restore attr, cascade/reverse-cascade cycles, and atomic rollback.
4. Add protocol golden tests for `init-ok`, `add-query-ok`, `transact-ok`, `refresh-ok`, error envelopes, `processed-tx-id`, `tx-id`, attrs, computations, page-info, and aggregate fields.
5. Add property tests for stable ordering/cursor round trips: concatenate pages and assert equality with the unpaged ordered result.
6. Run a sustained-load benchmark (at least 100k entities / 1M triples, mixed query+write workload, 10–30 minutes): record RSS/heap before, peak, after GC, query latency p50/p95, tx latency, index-job backlog, and retained `Session.queries`; fail if memory grows linearly after completed work or refreshes.
7. Run the same benchmark against upstream's equivalent dataset where practical; report response mismatches separately from performance/memory differences.
