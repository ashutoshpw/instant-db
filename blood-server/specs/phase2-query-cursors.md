# Phase 2C — InstaQL query cursors

Implement upstream-compatible `before`/`after` cursor pagination and cursor-aware `pageInfo` in `blood-server/query.blood`, matching the unmodified `@instantdb/core` client.

## Exact files / line ranges
- `blood-server/query.blood:10-190` (`QueryOptions`, `parse_options`, page-option validation), `:200-340` (order parsing/resolution), `:430-570` (ordering, slicing, page info/cursor JSON), `:491-610` (`collect_form`).
- `blood-server/query_tests.blood`: add focused unit tests using the existing `seed_query_options` fixture and `eval_query_with_page_info`.
- `blood-server/integration/live.mjs`: add `@instantdb/core` cursor pagination coverage using returned `startCursor`/`endCursor`.

## Acceptance criteria
- Parse `before` and `after` as either:
  - 4-tuple `[entity-id, attr-id, value, createdAtInt]`: entity-id and attr-id strings, 4th item integer; or
  - 3-tuple `[entity-id, attr-id, value]`: entity-id and attr-id strings. Only valid for custom order fields; `serverCreatedAt` requires a 4-item cursor (matching upstream behavior).
  - Add cursor validation/error messages following upstream style. Reject malformed shapes/types.
- Parse boolean `beforeInclusive` and `afterInclusive`; reject non-booleans. Treat JSON `null` option values as absent, consistent with existing option parsing. Include both flags and cursor options in `has_page_options`.
- Resolve order when any page option is present (`order`, `limit`, `first`, `last`, `offset`, `before`, `after`, `beforeInclusive`, `afterInclusive`), defaulting to `serverCreatedAt` ascending. Preserve existing nested limit/order ignore behavior; reject child-level `offset` with the existing error string.
- Validate cursor attribute id against the primary order attribute for both `before` and `after`. Use upstream-compatible message:
  - `Invalid before cursor. The query orders by \`X\`, but the query that returned the cursor orders by \`Y\`.` (same for `after`).
  - If the cursor attr id is missing, use `the query that returned the cursor orders by a missing attribute`.
  - Display the id/serverCreatedAt attr as `serverCreatedAt`.
- Apply cursor bounds to the fully ordered post-`where` result before `offset`/`limit`/`last` slicing. Compare using the primary order spec with direction-aware ordering and entity id tie-break:
  - `serverCreatedAt`: compare created-at timestamp (`cursor[3]`) then entity id; 3-tuple cursors are rejected during validation.
  - Other order attrs: compare order value (`cursor[2]`) then entity id.
  - `asc`: `after` keeps keys `>` cursor (or `>=` with `afterInclusive`), `before` keeps keys `<` cursor (or `<=` with `beforeInclusive`).
  - `desc`: `after` keeps keys `<` cursor (or `<=` with `afterInclusive`), `before` keeps keys `>` cursor (or `>=` with `beforeInclusive`).
  - If both bounds are present, apply both (intersection).
- Keep cursor JSON output in the existing 4-tuple format `[entityId, orderAttrId, value, createdAt]`, with `value = entityId` for `serverCreatedAt` and the order attr's triple timestamp.
- `hasNextPage`/`hasPreviousPage` in `pageInfo` must be computed against the full ordered post-`where` list, not the cursor-filtered window:
  - Non-empty page: `hasNextPage` is true if any row exists after the last returned row; `hasPreviousPage` is true if any row exists before the first returned row.
  - Empty page: `hasNextPage = false`; `hasPreviousPage = offset > 0 || after cursor present`; `startCursor`/`endCursor` are `null`.
  - Preserve existing `has_page_options` gating (no `pageInfo` without page options).
- Tests in `blood-server/query_tests.blood` cover: cursor and inclusive validation errors, attr/order mismatch including missing attr and id label as `serverCreatedAt`, asc/desc `before` + `after` with `limit`/`offset`/`last`, inclusive flags, `serverCreatedAt` ties, default order, 3-tuple custom-order cursors (and serverCreatedAt 3-tuple rejection), and upstream-compatible page flags including `limit 1 offset 999`, `first 1 after last`, `last 2 before alex`, and `first 1 after alex desc`. Confirm no page info without page options.
- Integration in `blood-server/integration/live.mjs`: use returned `startCursor`/`endCursor` with `before`/`after` and inclusive flags to traverse pages, matching expected titles and page flags with unmodified `@instantdb/core`.
- Blood 0.0.26: no anonymous closures; use `.clone()` for read-borrow ownership; `blood check` passes. Run:
  - `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 blood test query_tests.blood --engine vm`
  - full suite with worktree-isolated DB URLs/port.

## Workflow / isolation
- Worktree DB names: `instant_blood_cursor_test`, `instant_blood_cursor_mig_test`; live test port `8892`. Parameterize this worktree's test DB constants/script defaults so concurrent suites never collide; never commit per-worktree defaults to main.
- Edit-first; one commit per step; never bypass hooks; never force-push/amend/rebase; never merge; open a PR against `ashutoshpw/instant-db` `main` only. Keep unmodified clients working.
