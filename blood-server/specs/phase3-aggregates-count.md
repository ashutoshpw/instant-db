# Phase 3A — InstaQL aggregate count

Implement upstream-compatible InstaQL `aggregate: "count"` in `blood-server/query.blood`, `blood-server/model.blood`, and `blood-server/protocol.blood`. Reference: `server/src/instant/db/instaql.clj`, `server/src/instant/reactive/query.clj`, and `client/packages/core/src/instaql.ts`.

## Exact files / line ranges
- `blood-server/query.blood`: query option parsing (`parse_options`), query evaluation (`eval_query_with_page_info` / `collect_form`), aggregate metadata output.
- `blood-server/model.blood:565-578` (`query_result_json`).
- `blood-server/protocol.blood:326-365` (`handle_add_query`), `:430-455` (`refresh_messages`).
- `blood-server/query_tests.blood` and `blood-server/protocol_tests.blood` (focused tests; keep existing tests passing).

## Acceptance criteria
- Support only `aggregate: "count"` (JSON string). Invalid values fail with:
  `The aggregate field only accepts "count", got %s.` where `%s` is the JSON-encoded value.
- Aggregates require an admin query context. Non-admin aggregate queries fail with:
  `Aggregates are currently only available for admin queries.`
- Combining an aggregate with child queries fails with:
  `You can not combine aggregates with child queries at this time.`
- Admin aggregate results carry `aggregate: {"<root>": {"count": N}}` as a sibling of `datalog-result` inside `data`, matching upstream `collect-instaql-results-for-client` and the unmodified `@instantdb/core` client. Aggregate roots return no triples (the existing empty join-rows placeholder) and no page info.
- Counts honor `where` filters (and pagination bounds when supplied) and return `0` for matches with no entities. Non-aggregate queries preserve existing triples, page info, and `pageInfo` behavior.
- Protocol `add-query` and `refresh` pass the session admin flag and return aggregate payloads.
- Blood 0.0.26: no anonymous closures; use `.clone()` for read-borrow ownership; `blood check` passes. Run targeted `query_tests.blood`/`protocol_tests.blood` and full suite with isolated DB/port env vars.

## Workflow / isolation
- Worktree DB names: `instant_blood_agg_test`, `instant_blood_agg_mig_test`; live test port `8893`.
- Edit-first; never bypass hooks; never merge; open a PR against `ashutoshpw/instant-db` `main` only. Keep unmodified clients working.
