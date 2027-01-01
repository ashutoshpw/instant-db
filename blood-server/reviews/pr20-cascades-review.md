# PR #20 review — cascade deletes and ref-aware attr schema

- Reviewed head: `6efd94aac9c9d7bc8fb961dd51828c33ae45788f` (`origin/feat/blood-cascades`)
- Base: `origin/main` `788e7963051a479fc72880b8f263156404ed6b63`
- Scope: 12 files, +449/-9; source/tests/spec plus Attr literal updates in existing tests.
- Verdict: **approve with nits** (no blockers).

## Findings

1. **Cascade semantics match upstream and spec** — `transact.blood:648` `expand_delete_cascade` includes the root first, follows forward `on_delete=cascade` refs whose reverse etype matches (`transact.blood:663-678`, triples `a==attr.id && v==eid` → owner `t.e`), follows reverse `on_delete_reverse=cascade` refs whose forward etype matches (`transact.blood:686-702`, outgoing `e==eid` → target `t.v`), and dedupes via `out.contains` (`transact.blood:681,704`) so cycles terminate. This matches upstream `expand-delete-entity-cascade` (`transaction.clj:463-521`) and `specs/instaql-tx.md:59-61`.
2. **`delete-entity` triple cleanup is narrowly ref-aware** — `model.blood:452-466` drops outgoing triples for the deleted id and incoming triples only when the attr is `.Ref` and the value string equals the id; blob strings equal to an id are preserved (covered by a test). Compatible with upstream `delete-entity-multi!` intent (upstream additionally filters `reverse_etype`, Blood matches on id).
3. **Attr parsing/serialization is explicit and strict** — `model.blood:106-141` accepts only `"cascade"` or null for both keys and fails `.BadAttr` otherwise; `model.blood:231-241` emits `on-delete`/`on-delete-reverse` only when present. This matches backup config shape (`schema.clj:259-265` writes `onDelete` on link forward/reverse) and rejects unknown policies rather than silently ignoring them.
4. **Migration enum handling is correct for known schemas** — `storage.blood:231` detects column presence and `udt_name='attr_on_delete'`; `storage.blood:294-309` casts text to the enum only when the column is that UDT, otherwise binds `$14::text`/`$15::text`. `load_app` (`storage.blood:143-145,171-178`) selects `::text` with NULL fallbacks and maps only `"cascade"`. Compatible with Blood bootstrap text columns (`storage_schema.blood:274-275`) and upstream enum migrations `35`/`54`.
5. **Nit — parameter index `$15` is positional-fragile** — `storage.blood:304-316` appends the reverse column param conditionally but hardcodes `$15`. Because `on_delete` is pushed first only when its column exists, this works in all shipped schemas (migration 35 precedes 54), but a schema with only `on_delete_reverse` would reference an out-of-range `$15`. Prefer deriving the placeholder from `attr_params.len()`.
6. **Nit — unknown stored policies are silently dropped** — `storage.blood:171-178` maps any non-`"cascade"` value to `None`. Fine today (only `cascade` exists), but if upstream adds `restrict`/`set-null`, Blood would silently treat them as no policy instead of failing or preserving them. A comment or explicit failure is safer.
7. **Nit — backup/restore does not round-trip delete policies** — `restore.blood:162-163,200-201` sets both fields to `None` for links, and `backup.blood:305-340` omits `onDelete` from emitted link schema. Upstream backup (`backup.clj:316-320` → `schema.clj:259-265`) emits `onDelete`, so restoring a cascade backup into Blood loses cascade behavior. Not a regression in Blood's current restore surface, but worth tracking in `specs/storage.md`.
8. **Nit — `entity_etype` picks the first outgoing attr's etype** — `transact.blood:629-642` returns the first matching attr's `forward.etype`, which assumes an entity's triples all share one etype (invariant in Instant, not enforced here). Acceptable, but a comment or etype-consistency check would guard against malformed in-memory data.
9. **Nit — spec deviation statement is accurate** — `specs/instaql-tx.md:61` correctly says `rule-params` propagation is not applicable; Blood rejects `rule-params` as unsupported (`transact.blood:378`). Upstream emits `rule-params` for cascaded children only when a parent root step has rule params (`transaction.clj:524-533`). No overclaim.

## Tests and coverage

- New tests are behavior-level (`transact_tests.blood:710-800`, `model_tests.blood:292-329`, `storage_tx_tests.blood`, `server_storage_tests.blood:299-337`), assert entity existence/values and stored policy rather than internal structures, and do not assert returned tx-id adjacency.
- Gaps (non-blocking): no test with both `on-delete` and `on-delete-reverse` on one attr; no multi-level reverse cascade; no cycle mixing forward and reverse edges; no `delete-entity` on an entity with no triples (`entity_etype` None); no invalid-JSON-type test for `on-delete` (non-string, e.g. number/object); no assertion that `attr_to_json` omits keys when `None`; no postgres test exercising the `attr_on_delete` enum cast path (the postgres test runs on Blood's text-column bootstrap); no backup/restore round-trip preserving delete policies.

## Current-state check

- Cascade deletion works end-to-end in memory and through Postgres (`server_storage_tests.blood:299-337` persists `on-delete=cascade` and deletes root + child).
- Existing tests were updated only to add `on_delete: Option.None<str>` fields to `Attr` literals; no test was weakened or disabled.

## Required fixes

- None.

## Nits (optional before merge)

- Derive the reverse-column placeholder from `attr_params.len()` instead of hardcoded `$15` (`storage.blood:304-316`).
- Decide and document behavior for future non-`cascade` policy values in `load_app` (`storage.blood:171-178`).
- Add tests for combined policies, multi-level reverse cascade, enum storage path, and backup/restore policy retention.
