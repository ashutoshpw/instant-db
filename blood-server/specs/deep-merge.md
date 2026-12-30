# Deep-merge transactions

Branch: `feat/blood-deep-merge` (base `origin/main` at `2fa81c23`).

## Problem
- `deep-merge-triple` currently performs only shallow merges; upstream Instant recursively merges nested JSON objects.

## Scope
- Update `deep-merge-triple` in `blood-server/transact.blood` (helpers as needed in `model.blood`) to recursively merge JSON objects when both the existing and incoming values are objects: preserve non-overlapping nested keys, overwrite conflicts, and replace non-object leaves (arrays/null/scalars) rather than merging them.
- Match upstream edge behavior; creating a triple when none exists behaves like `add-triple`; keep `add-triple` unchanged.
- Keep `@instantdb/core` unmodified; client merge/deep-merge paths must work as-is.

## Tests
- Unit tests in `transact_tests.blood` for nested merge, preserved nested keys, replaced arrays/scalars, create case, and id/lookup refs unaffected.
- `@instantdb/core` integration check in `integration/live.mjs`: merge a nested object and verify nested keys are preserved/updated through the unmodified client.
- Run full `blood-server/scripts/test.sh` with isolated env: `INSTANT_BLOOD_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_deep_merge_test?sslmode=disable`, `INSTANT_BLOOD_MIG_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_deep_merge_mig_test?sslmode=disable`, `INSTANT_BLOOD_PORT=8893`, `BLOOD_CC=clang-18`.

## Delivery
- Small commits, push branch, open PR against `ashutoshpw/instant-db` `main`. Do not merge or force-push.
