# Transaction create/update mode validation

Implement upstream-compatible `create` and `update` mode validation for `add-triple` and `deep-merge-triple` steps in `blood-server/transact.blood`, fixing the current create-mode overwrite bug. Reference upstream: `server/src/instant/db/transaction.clj` (`::mode` near line 25, `validate-mode` near lines 283-354, invoked before writes near line 575) and its tests in `server/test/instant/db/transaction_test.clj` near lines 443-510. Clients emit these modes from `client/packages/core/src/instaml.ts` near lines 250-285.

## Exact files / line ranges
- `blood-server/transact.blood:5-19` (`apply_tx_steps`), `:69-110` (`apply_add_triple`), `:112-147` (lookup resolution).
- `blood-server/transact_tests.blood` (add focused tests; keep existing tests passing).
- `blood-server/model.blood` only if a small `ModelError` addition is needed for clear error messages.

## Acceptance criteria
- Validate all `add-triple` / `deep-merge-triple` steps that specify `mode` `create` or `update` against the pre-transaction app state before applying any write. A failed validation leaves the `AppDb` unchanged (no partial triples and unchanged `tx_id`) and returns a `ModelError` with an upstream-style message identifying the violating create/update operation.
- `mode: "create"`: succeeds when the explicit entity id or lookup ref does not identify an existing entity before the transaction (including multiple create steps for the same new entity id in one transaction). Fails when the explicit id or lookup ref already resolves to an entity before the transaction.
- `mode: "update"`: succeeds when the explicit entity id or lookup ref resolves to an existing entity before the transaction. Fails for a new explicit id or unmatched lookup ref.
- `mode: "upsert"` and omitted/null mode keep existing behavior. Reject unknown or non-string mode values as a bad transaction step.
- The same validation applies to both `add-triple` and `deep-merge-triple` steps. This slice does not change deep-merge value semantics (the shallow nested-object merge remains as-is); it only enforces create/update mode checks for those steps.
- Tests cover create/update with new/existing explicit ids and new/existing lookup refs for both ops, multiple create steps for one new entity, upsert/default behavior, invalid mode, and atomic failure leaving the database unchanged. Run `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 blood test transact_tests.blood --engine vm` and full `BLOOD_CC=clang-18 ./scripts/test.sh` from `blood-server`.
- Blood 0.0.26: no anonymous closures; borrow/copy ownership explicitly; `blood check` passes.

## Workflow / isolation
- Use the standard test fallbacks from `main` and isolate concurrent runs only through runtime environment overrides (`INSTANT_BLOOD_DB_URL`, `INSTANT_BLOOD_MIG_DB_URL`, `INSTANT_BLOOD_PORT`); never commit per-worktree DB/port defaults. Suggested isolated runtime values: `instant_blood_tx_test`, `instant_blood_tx_mig_test`, port `8904`.
- Edit-first; one commit per step; never bypass hooks; never merge; open a PR against `ashutoshpw/instant-db` `main` only. Keep unmodified clients working.
