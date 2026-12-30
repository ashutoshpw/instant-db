# Lookup-ref transactions

Branch: `feat/blood-lookup-ref-tx` (base `main` at `85af2ec2`).

## Problem
- Lookup create fails with `storage error: StorageError.Codec { message: invalid uuid length }`.
- Lookup update reports success but rewrites the entity's id value to the lookup array.
- Both entity and value lookups in `add-triple [lookup, idAttr, lookup]` must resolve to the entity id and persist.

## Scope
- Fix lookup-ref resolution/validation for create and update in `blood-server` (`transact.blood`, `model.blood`, storage UUID codec/plan).
- Match upstream Instant behavior: reject non-UUID lookups/entity IDs with upstream-compatible messages; create targets must not exist, update targets must exist; use pre-transaction attrs; never rewrite the id triple with the lookup array.
- Ensure failed transactions leave storage unswapped (protocol rollback/commit).

## Tests
- In-memory and storage/server regressions for create, update, and lookup resolution.
- `@instantdb/core` regression coverage with the unmodified client (lookup create/update, links).
- Run full `scripts/test.sh` with isolated env `INSTANT_BLOOD_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_lookup_test?sslmode=disable`, `INSTANT_BLOOD_MIG_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_lookup_mig_test?sslmode=disable`, `INSTANT_BLOOD_PORT=8891`.

## Delivery
- Small commits, push branch, open PR against `ashutoshpw/instant-db` `main`. Do not merge or force-push.
