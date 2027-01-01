# PR #20 follow-up review — cascade policy recovery on backup/restore

- Reviewed head: `13268221b60554b3f8507a62c366fe08f75e3c0d` (`feat/blood-cascade-recovery`)
- Parent: `6efd94aac9c9d7bc8fb961dd51828c33ae45788f` (reviewed in `pr20-cascades-review.md`)
- Base: `origin/main` `788e7963051a479fc72880b8f263156404ed6b63`
- Delta: 3 files, +271/-3 (`backup.blood` +16, `restore.blood` +62/-3, `restore_tests.blood` +196)
- Verdict: **approve** — no blocking issues.

## Findings

1. **Backup export direction mapping is correct** — `blood-server/backup.blood:325-351` emits `forward.onDelete` from `attr.on_delete_reverse` and `reverse.onDelete` from `attr.on_delete`. Verified against upstream `server/src/instant/model/schema.clj:196-197` (`:on-delete` from `forward.onDelete`, `:on-delete-reverse` from `reverse.onDelete`) and `client/packages/core/src/instaml.ts:460-461`. The comment at `backup.blood:325-326` matches the semantics.
2. **Restore parsing reverses the mapping correctly** — `blood-server/restore.blood:185-206` parses `reverse.onDelete → on_delete` and `forward.onDelete → on_delete_reverse`, so a Blood backup round-trips back to the same `Attr` fields. `rst_optional_on_delete` (`restore.blood:213-225`) rejects non-string and non-`cascade` values with `.InvalidConfig` rather than silently dropping them, consistent with `model.blood` parsing.
3. **Persistence handles both schema generations** — `restore.blood:545-556` detects column presence and `udt_name='attr_on_delete'`; `restore.blood:581-598` binds `$14::text[::attr_on_delete]` for `on_delete` and computes the `on_delete_reverse` placeholder as `$15` only when the `on_delete` column exists, else `$14` — fixing the earlier positional-fragility nit. Migration DB uses enum columns, Blood bootstrap uses text columns; both paths are covered.
4. **Existing fixture assertions still hold and are consistent** — `restore_tests.blood:30,80-87` asserts `$$streams$$files` (reverse.onDelete) → `on_delete=cascade, on_delete_reverse=None`, and `$$usersLinkedPrimaryUser` (forward.onDelete) → `on_delete=None, on_delete_reverse=cascade`. With the corrected mapping this matches upstream meaning: deleting `$$streams` cascades to files; deleting `$$users` cascades to linkedGuestUsers.
5. **New regression test is semantically meaningful** — `restore_tests.blood:315-504` creates `child.parent` with `on_delete=cascade` and `goal.owner` with `on_delete_reverse=cascade`, exports JSON, asserts the exported keys (`restore_tests.blood:459,462`), restores into a fresh app, asserts the restored `Attr` fields (`restore_tests.blood:495,497`), and asserts `expand_delete_cascade` finds child from parent and owner from goal (`restore_tests.blood:499-501`). `expand_delete_cascade` (`transact.blood:648+`) follows forward `on_delete=cascade` and reverse `on_delete_reverse=cascade` as expected from `expand-delete-entity-cascade` (`transaction.clj:395-510`), so the assertions cannot pass from stale/zeroed fields alone.
6. **Prior review nits addressed** — backup/restore policy round-trip (finding 7 previously) is fixed; hardcoded `$15` (finding 5 previously) is fixed in `restore.blood:592`. No test was weakened or disabled; existing tests gained only `Attr` fields.

## Remaining non-blocking nits

- **Unknown stored policies silently become `None`** — `blood-server/storage.blood:171-178` still maps any stored value other than `"cascade"` to `Option.None`. Fine today (only `cascade` exists upstream), but `restore.blood:213-225` now rejects unknown values while `load_app` swallows them; a comment or failure would be safer if upstream adds policies.
- **`entity_etype` assumes one etype per entity** — `blood-server/transact.blood:629-642` returns the first matching outgoing attr's `forward.etype` (unchanged from parent; acceptable Instant invariant, not enforced).
- **Test coverage gaps** — new test has no negative control (a non-cascade link asserting no `onDelete` exported / no cascade expansion), and does not assert `.None` on the complementary field for the two links. The restore enum-cast path (`on_delete_is_enum == true`, `restore.blood:581-598`) is not directly exercised by the new test because `instant_blood_cascaderec_test` has text columns; only the migration DB has `attr_on_delete` and no postgres test restores into it. Still missing: both policies on one attr, multi-level reverse cascade, cycle across forward/reverse edges.
- **Theoretical guard** — `restore.blood:581-593` would misalign if a schema had `on_delete_reverse` without `on_delete`, impossible in shipped migrations (35 precedes 54). Already handled by the `idx` computation, so informational only.

## Verification run

- Detached worktree at `13268221b60554b3f8507a62c366fe08f75e3c0d`, fresh DBs `instant_blood_cascaderec_test` and `instant_blood_cascaderec_mig_test`, `INSTANT_BLOOD_PORT=8927`, full `./scripts/test.sh` gate in `blood-server` (drops/recreates migration DB, runs `blood test`, builds `instant_blood.main`, live and restart integration).
- Exit code 0.
- Gate totals: `ok listed=0 picked=124 executed=124 passed=124 failed=0 skipped=0 refused=0`
- Also: `applied migrations`, `ok: built instant_blood.main`, `integration ok: ...`, `restart integration ok: ...`.
- DB schema check confirms `instant_blood_cascaderec_test` attrs `on_delete`/`on_delete_reverse` are `text`, while `instant_blood_cascaderec_mig_test` uses `udt_name = attr_on_delete`.

## Required fixes

- None.
