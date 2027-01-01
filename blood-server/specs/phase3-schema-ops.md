# Phase 3 spec: schema operations, validation, and indexing state (Blood 0.0.26, M2 residuals)

## Scope and evidence

This spec is the contract for the M2 schema/indexing residuals on Blood `0.0.26`. It builds on
`blood-server/specs/instaql-tx.md` (schema changes, required validation, indexing) and
`blood-server/specs/storage.md` (PostgreSQL schema, `deletion_marked_at`, partial indexes,
reserved `$` attrs).

Current Blood evidence inspected in this checkout (0.0.26 baseline at `788e7963`):

- `blood-server/model.blood`: `Attr { id, value_type, cardinality, forward, reverse, unique, index,
  required, inferred_types }`; `ValueType { Blob, Ref }`; `Cardinality { One, Many }`;
  `parse_attr` defaults `value_type` to `Blob` and `cardinality` to `One` for any unrecognized
  string (no strict coercion); `put_attr` inserts/replaces by id.
- `blood-server/transact.blood`: `apply_tx_steps` validates modes and lookup refs, applies steps in
  the given array order, then increments `tx_id`. `add-attr` parses and `put_attr`s. `delete-attr`
  removes the attr from `db.attrs` and filters every triple with `t.a == aid` (hard removal).
  `update-attr`, `restore-attr`, and `rule-params` fall through to `unsupported tx op`.
  `validation_attr_for_id` resolves `add-attr`/`delete-attr` optimistically in reverse order for
  same-tx validation only.
- `blood-server/query.blood`: scans `db.triples`; `index` is a stored boolean flag with no planner
  effect; no index-state gate.

## 1. `update-attr [op attr-map]`

Wire form: `["update-attr", { "id": attr-id, ...patch fields }]`.

Semantics:

- `id` is required and must resolve to a live (non-deletion-marked) attr in the app or to an
  optimistic `add-attr` earlier in the same transaction; otherwise fail `UnknownAttr`.
- Partial patch: only keys present in the map are changed; absent keys keep the existing value, and
  an explicit JSON `null` for an optional field (`unique`, `index`, `required`, `on-delete`,
  `on-delete-reverse`, `reverse`) clears/resets it. Unknown keys and attempts to change `id` are
  `BadAttr`.
- Strict coercion for `value-type` (`"blob"|"ref"`) and `cardinality` (`"one"|"many"`): invalid
  values are `BadAttr`, never silently defaulted (fixing `parse_attr` looseness for updates; new
  attrs use the same validator).
- Mutable fields: `value-type`, `cardinality`, `unique`, `index`, `required`, `on-delete`,
  `on-delete-reverse`, `forward`/`reverse` identity labels. Changing `cardinality` from `many` to
  `one` is rejected if any entity currently has more than one value for the attr
  (`Cardinality`); `one` to `many` is allowed. Changing `value-type` is the checked-type path
  (section 6) and does not rewrite stored JSON.
- `unique: true` / `index: true` / value-type checks are not instant toggles against existing data:
  set the desired flag and enqueue staged index/unique/type-check jobs (section 5). `unique` and
  `index` desired values are visible on `Attr` immediately, but `is_indexed`/`checked_data_type`
  transition only when the job completes.
- `required: true` is validated at commit over all affected/all live entities (section 4), not
  during the patch.
- Updating `forward.etype/label` must preserve ident uniqueness within the app (collision with a
  live attr's ident or a soft-deleted attr's preserved ident is `BadAttr`); `reverse` identity is
  created/removed consistently.
- Same-tx ordering: a later `add-triple` with `transitional`/legacy payloads still behaves as
  before; `update-attr` affects subsequent step validation (e.g. cardinality/required) and is
  visible to later steps in the same tx, rolled back with the tx on any failure.

## 2. `delete-attr [op attr-id]` — soft delete

`delete-attr` must stop hard-removing. Behavior:

- Resolve `attr-id` to a live attr in the app or optimistic `add-attr`; unknown or already
  soft-deleted is `UnknownAttr` (idempotent re-delete is rejected, not silently accepted).
- Mark `deletion_marked_at = now_ms` on the attr, set `is_indexed = false`, `is_required = false`,
  `unique = false`, cancel/never-schedule pending jobs, and retain a snapshot of the attr row and
  idents (identities are renamed/preserved in a tombstone namespace so a future `add-attr` can
  reuse the label).
- Triples of the deleted attr are preserved in storage with `ea/eav/av/ave/vae = false`
  (no index flags); they are excluded from all InstaQL queries, counts, required validation, and
  index planning because the attr is soft-deleted. They are not returned and not deleted by tx.
- A subsequent `add-attr` with the same label gets a new attr id and does not resurrect old
  triples; the old attr remains deletion-marked until custodian hard-delete (out of scope here).
- Soft-deleted attr ids are rejected by `add-triple`, `deep-merge-triple`, `retract-triple`,
  `update-attr`, query `where`, `order`, `fields`, and `$files` resolution (`UnknownAttr`),
  except that `retract-triple` on already-stored triples may no-op as specified in the
  transaction spec.
- Partial index exclusion: the Postgres attr partial index (`where deletion_marked_at is null`)
  and all `attrs` reads by the app filter `deletion_marked_at is null`. Backups exclude
  soft-deleted attrs (per `storage.md`), and cascade app delete removes them.

## 3. `restore-attr [op attr-id]`

Wire form: `["restore-attr", attr-id]` (attr id string; upstream uses an attr id, not an ident).

- Resolves to a soft-deleted attr of the current app only; live or unknown attrs fail
  `UnknownAttr` / `BadStep` (never silently no-op). Cross-app attr ids are rejected as unknown.
- Restores the original id, forward/reverse idents (if the original label is now taken by a live
  attr, fail `BadAttr` and leave the tx unchanged), value type, cardinality, `on-delete` fields,
  and metadata snapshot.
- Deliberately restores with `is_indexed = false`, `is_required = false`, `is_unique = false`
  (even if the snapshot had them true); the caller must re-enable them via `update-attr`, which
  enqueues fresh backfill jobs. `deletion_marked_at` is cleared and stale index flags on triples
  stay false.
- Transactional rules: restore is one atomic step like `add-attr`; if any later step or commit-time
  validation fails, the attr stays deletion-marked and no triples/idents change. Restore + query
  planning: until index backfill completes, queries against restored attr use fallback scan
  (section 5); `order` on a restored not-indexed attr is rejected with the normal not-indexed
  error, matching upstream.
- `restore-attr` followed by `delete-attr` in the same tx is allowed only as net outcome:
  final commit sees deletion-marked; no partial index/job side effects are committed.

## 4. `required` validation at transact commit

- After all steps apply (writes, retracts, deletes, attr patches, restores), before `tx_id` is
  incremented or refresh is published, validate required attrs: for every live attr with
  `required = true`, every existing entity whose `forward.etype` matches the attr's etype must
  have at least one value of that attr (for cardinality-one exactly one, for many at least one).
- Affected scope: all attr updates that set `required = true` validate existing entities of that
  etype; any `add-triple`/`retract-triple`/`delete-entity`/`delete-attr`/`restore-attr` in the tx
  re-validates affected entities (retracting the last value, deleting an entity is exempt from
  validating a deleted entity; deleting a required attr clears its requirement).
- Deleting the last value for a required attr on a live entity fails `RequiredAttr { attr_id,
  entity_id }` (new `ModelError` variant); `delete-entity` is allowed and does not trigger
  validation for the removed entity.
- Validation failure rolls back the entire tx (`tx_id` unchanged, no refresh event). Null triples
  created by index jobs (`v = null`) do not satisfy required.
- Reserved `$...` attrs cannot become required outside the system catalog app (same rule as
  `storage.md` migration 92).

## 5. Staged index jobs, `IndexState`, backfill, planner fallback

Add an explicit index lifecycle and job queue instead of a bare `index: bool`:

```
enum IndexState { NotIndexed, Indexing, Indexed, Removing }
Attr.index_desired: bool        // update-attr target
Attr.index_state: IndexState    // default NotIndexed
Attr.indexing: bool             // job in flight (Indexing|Removing)
Attr.checked_data_type: Option<str>   // "blob"|"ref" after type check completes
Attr.checking_data_type: Option<str>  // type check job in flight
Attr.setting_unique: bool       // unique job in flight
```

- `update-attr index:true`/`add-attr index:true`: desired=true; if attr has existing triples and is
  live, transition `NotIndexed -> Indexing`, enqueue an IndexJob `{app_id, attr_id, kind:"index",
  state:"pending"}`; when all triples are flagged in bounded batches and null triples exist for
  missing values (so null queries use the same path), set `is_indexed=true`, `index_state=Indexed`,
  `indexing=false`. Empty attr can complete synchronously in the tx.
- `index:false`: desired=false; if indexed, `Removing` job batches `ave=false` and clears index
  flags, then `NotIndexed`. A pending Indexing job is cancelled (state `cancelled`), final state
  `NotIndexed`.
- `unique:true` runs a uniqueness scan job (`setting_unique`) over existing values before
  `is_unique=true`; conflict fails the job and leaves `is_unique=false` (and reports job error).
- Jobs are durable per app and serialized per attr; one active job per attr. Tx commit records the
  desired state and job rows atomically; workers claim jobs with row locking (idempotent, resumable
  from last processed batch). Soft-delete/restore cancels or supersedes jobs as in sections 2–3.
- Query planning: indexed equality/`order` use index flags only when `is_indexed && !indexing &&
  !deletion_marked_at`. While `Indexing`/`Removing`/`NotIndexed`, queries must still return
  correct results via the unindexed fallback scan (flag-filtered in Postgres), and `order` on a
  non-indexed or `Indexing` attr fails with the upstream not-indexed error. `serverCreatedAt`
  ordering is id-backed and unaffected. Query correctness never depends on index completion;
  only planner choice/performance and `order` eligibility do.
- Index job effects are excluded from query visibility until commit; a refresh published after
  job completion is normal.

## 6. Inferred vs checked value types

- `inferred_types` (already on `Attr`, updated by triple writes) are observational only: they
  record JSON types seen and never reject writes or gate queries. Serialization keeps
  `inferred-types`.
- `checked_data_type` is the authoritative typed check. Setting it (via `update-attr` or
  `add-attr` with `checked-data-type` / legacy `checkedDataType`) requires a type-check job:
  `checking_data_type` is set while scanning; if every existing non-null value matches, set
  `checked_data_type` and `is_indexed` eligibility; mismatch fails the job, clears
  `checking_data_type`, leaves `checked_data_type` unchanged, and records the error. New writes
  while a check is pending are validated against the pending type; failing writes are rejected
  as `BadAttr`/type error.
- `value_type` (`blob|ref`) remains authoritative for ref semantics; for `ref`, value must be a
  UUID string or `null` (null triples allowed when indexed). `checked_data_type` values are
  `"blob"`/`"ref"` in this milestone; richer scalar type names (`string`, `number`, `boolean`,
  `date`, `json`) are accepted only when the upstream-compatible checked-type validator exists
  and must be listed in the implementation PR if added. Until then unknown type names are
  `BadAttr`.
- `inferred_types` never substitute for `checked_data_type` in order validation.

## 7. Operation grouping and ordering in a tx

- Blood `apply_tx_steps` currently executes array order directly. Per `instaql-tx.md`, upstream
  preserves first-seen operation-group order while grouping writes by op: implementation must
  either preserve list order exactly or implement that grouping explicitly, and the choice is
  documented in the PR. Until grouping exists, list order is the canonical evaluation order.
  In both models, optimistic visibility of `add-attr`/`update-attr`/`delete-attr`/`restore-attr`
  applies to later steps and to lookup/validation helpers, and grouping may not move attr steps
  across triple steps in a way that changes net validation results.
- Commit-time phases, in order: (1) all steps apply to a staged copy; (2) required validation over
  affected/all live entities; (3) unique and cardinality constraint checks over final state (unique
  violations include values written earlier in the same tx and optimistic attrs); (4) derive
  attr/job/triple-flag mutation plan; (5) single storage transaction commits rows, tx_id, and job
  rows atomically; (6) publish refreshes and only then wake workers.
- Same-tx combinations that must be defined: `add-attr` then `add-triple` with that attr; `add-attr`
  then `delete-attr` (net soft-deleted or rejected — define: soft-deleted final, triples removed/
  not visible); `update-attr required:true` then `retract-triple` last value (fails commit);
  `delete-attr` then `add-attr` same label (new id, old tombstone); `restore-attr` then
  `update-attr index:true` (one Indexing job, not two). Cross-app ids in any step are unknown.
- `delete-entity` cascade expansion (see `instaql-tx.md`) happens during step application, with
  generated steps in deterministic order and recorded for rule-params propagation.

## 8. Explicit current Blood gaps (0.0.26)

1. No `update-attr` op; falls to `unsupported tx op`. No partial-attr semantics, no `on-delete`
   fields on `Attr`.
2. No `restore-attr` op; no `deletion_marked_at` or tombstone snapshot; restored-not-indexed
   semantics absent.
3. `delete-attr` hard-removes the attr and filters all its triples (`transact.blood`); no partial
   index exclusion, no preserved triples, no ident tombstone.
4. `parse_attr` silently defaults invalid `value-type`/`cardinality` to `blob`/`one`.
5. `required` is stored but not validated at commit; no `RequiredAttr` error; no reserved-`$` rule.
6. `index` is a boolean on `Attr` with no planner effect, no `is_indexed`/`indexing`/job queue, no
   null triples, no backfill or fallback distinction; queries always scan `Vec<Triple>`.
7. `inferred_types` exists but there is no `checked_data_type`/`checking_data_type` or type-check
   job; `unique` is not staged (`setting_unique` absent).
8. No `rule-params` op; no stored/validated rule params propagation on cascades.
9. `validation_attr_for_id` only understands `add-attr`/`delete-attr`, not `update-attr`/
   `restore-attr`; `entity_exists_for_attr` does not model tombstoned attrs.
10. `add-attr` has no ident-uniqueness check against live/tombstoned attrs, and `Reverse` ident
    lifecycle on update/delete/restore is unmodeled.

## Acceptance tests

Exact names for the implementation PR (use `@tag("postgres")` on the Postgres-backed test for
each slice — one tagged test per slice; the remaining in-memory tests are untagged):

- Slices 1–2 (update/delete-attr): `update_attr_partial_patch_preserves_unset_fields`,
  `update_attr_rejects_invalid_value_type_and_cardinality`, `update_attr_many_to_one_rejects_multi_value`,
  `delete_attr_soft_deletes_without_removing_triples`,
  `delete_attr_excludes_soft_deleted_attr_from_queries_and_indexes`,
  `delete_attr_then_add_attr_same_label_gets_new_id`;
  Postgres slice test: `schema_ops_postgres_soft_delete_partial_index_excluded`.
- Slice 3 (restore): `restore_attr_restores_identities_and_starts_not_indexed`,
  `restore_attr_rejects_live_unknown_and_cross_app_attr`,
  `restore_attr_rolls_back_on_commit_validation_failure`,
  `restore_attr_then_delete_attr_commits_deletion_marked`;
  Postgres slice test: `schema_ops_postgres_restore_attr_ident_collision_rolls_back`.
- Slice 4 (required): `required_validation_rejects_retract_last_value_at_commit`,
  `required_validation_allows_delete_entity`,
  `required_validation_on_update_attr_required_checks_existing_entities`,
  `required_validation_ignores_null_triples_and_soft_deleted_attrs`,
  `required_validation_rejects_reserved_attr_outside_catalog`;
  Postgres slice test: `schema_ops_postgres_required_commit_rollback_keeps_tx_id`.
- Slice 5 (index jobs): `index_job_indexes_existing_triples_batches_and_null_triples`,
  `index_job_cancelled_on_index_false_and_attr_delete`,
  `index_false_transitions_indexed_to_not_indexed`,
  `unique_job_detects_existing_conflict_leaves_is_unique_false`,
  `query_planner_falls_back_while_indexing`,
  `order_rejected_on_not_indexed_or_indexing_attr`;
  Postgres slice test: `schema_ops_postgres_index_job_resumes_and_backfills`.
- Slice 6 (types): `inferred_types_never_reject_writes_or_gate_order`,
  `checked_type_job_sets_checked_data_type_on_success`,
  `checked_type_job_mismatch_fails_and_clears_checking`,
  `ref_value_requires_uuid_string_or_null`,
  `unknown_checked_type_name_is_bad_attr`;
  Postgres slice test: `schema_ops_postgres_type_check_job_atomic_with_attr_state`.
- Slices 7–8 (ordering + gaps): `tx_step_order_is_evaluation_order_with_optimistic_attrs`,
  `tx_add_update_delete_restore_same_attr_net_state`,
  `tx_unsupported_rule_params_rejected_explicitly`,
  `tx_validation_failure_leaves_tx_id_and_no_refresh`,
  `tx_cross_app_attr_id_rejected`;
  Postgres slice test: `schema_ops_postgres_tx_attr_jobs_commit_atomically`.

## Out of scope

- `rule-params` op and rules engine execution (only explicit rejection is in scope).
- Custodian hard-delete/physical purge of soft-deleted attrs and tombstoned triples.
- Richer checked scalar types beyond `blob|ref` unless implemented with the upstream validator.
- Background worker deployment/scheduling infrastructure; this spec defines state machine and job
  contract only.
- Clone/backup/restore-attr interactions beyond excluding soft-deleted attrs.
- Client SDK/dashboard UI, browser QA, and production deploy.
