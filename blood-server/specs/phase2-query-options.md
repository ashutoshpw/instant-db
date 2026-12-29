# Phase 2A — InstaQL query options

Implement upstream-compatible `$` query options in `blood-server/query.blood`: `where` (existing), `order`, `limit`/`first`/`last`, `offset`, and `fields`. Reference: `server/src/instant/db/instaql.clj` and `datalog.clj`.

## Exact files / line ranges
- `blood-server/query.blood:9-105` (`eval_query` / `collect_form`), `:122-127` (`form_where`), `:129-153` (`apply_limit`), and related field projection helpers.
- `blood-server/query_tests.blood` (add tests; keep existing tests passing).

## Acceptance criteria
- `where` filters before ordering/limit; `order` supports `{field: "asc"|"desc"}`, multiple keys, and deterministic entity-id tie-break.
- `limit`/`first` return the first N; `last` returns the **last** N (fixes current first-N bug); `offset` applies to the ordered result; limit+offset combine correctly; zero/invalid limits follow upstream behavior.
- `fields` restricts returned attributes to requested fields (incl. id semantics matching upstream), without affecting filter/order evaluation.
- Blood 0.0.26: no anonymous closures; read-borrow ownership uses `.clone()`; `blood check` passes.
- Tests cover each option and combinations. Run `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 blood test query_tests.blood --engine vm` and full `BLOOD_CC=clang-18 ./scripts/test.sh`.

## Workflow / isolation
- Worktree DB names: `instant_blood_p1_test`, `instant_blood_p1_mig_test`; live test port `8901`. Parameterize this worktree's test DB constants/script defaults so concurrent suites never collide.
- Edit-first; one commit per step; never bypass hooks; never merge; open PR against `ashutoshpw/instant-db` `main` only. Keep unmodified clients working.
