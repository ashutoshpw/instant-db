# Blood dashboard contract (planning inventory)

Status: read-only planning inventory for a future Blood M5/dashboard compatibility slice.
Full upstream route listing/error/CORS details live in [`specs/admin-api.md`](./specs/admin-api.md); this doc is the smaller contract needed to keep the unmodified dashboard clients working. Upstream references are `file:line` in this checkout; Blood is at `0.0.26` (`blood-server/BLOOD_VERSION`).

## 1. Upstream route inventory summary

`server/src/instant/dash/routes.clj:2725-2903` defines `/dash/*`; `server/src/instant/superadmin/routes.clj:333-351` defines `/superadmin/*`. The server returns JSON (not HTML). Representative groups:

| Area | Method + path | Handler / one-liner |
|---|---|---|
| Dashboard auth | `POST /dash/auth/send_magic_code`, `POST /dash/auth/verify_magic_code` | Reuse app magic-code flow for users; verify creates a user refresh token (`dash/routes.clj:257`, `:296`). |
| Session/read | `GET /dash`, `GET /dash/me` | `{apps, superuser, orgs, profile, invites, user, sunset}` (+ `instant_config_app_id` for superadmin); `{user}` (`dash/routes.clj:533`, `:559`). |
| CLI login | `POST /dash/cli/auth/register`, `check`, `claim`, `void` | Two-step ticket: `register -> {secret, ticket}`, `check -> {token, email}`, browser `claim`/`void` consumes ticket (`dash/routes.clj:2375-2405`, `:2789-2792`). |
| Apps | `POST /dash/apps`, `GET/DELETE /dash/apps/:app_id`, `POST .../tokens`, `POST .../rules` | Create with `{id,title,admin_token,org_id?,schema?,rules?:{code}}`; token regenerate is admin-only; rules replace returns `{rules}` (`dash/routes.clj:577`, `:631`, `:635`, `:670`, `:688`). |
| Schema/perms | `GET .../schema/pull`, `POST .../schema/push/plan|apply`, `POST .../schema/steps/apply`, `GET .../perms/pull` | Pull `{schema,attrs,app-title}`; steps apply `{steps}`; perms pull `{perms}` (`dash/routes.clj:2839-2843`, `:1808-1857`). |
| Indexing/backup | `GET .../indexing-jobs/group/:group_id`, backups/backup-jobs | `{jobs}`; backups `{backups}`, files `{files:[{name,size}]}`, URL `{url}` (`dash/routes.clj:1867`, `:2850-2855`). |
| Orgs | `POST /dash/orgs`, `GET /dash/orgs/:org_id`, rename/members/billing | Org CRUD, invites, team roles, billing (`dash/routes.clj:2872-2885`); billing is out of the minimal slice. |
| Superadmin | `GET/POST /superadmin/apps`, `GET/POST/DELETE /superadmin/apps/:app_id`, orgs/apps, schema plan/apply, perms, `GET /platform/oauth/token-info` | Platform SDK surface used by `@instantdb/platform` (`superadmin/routes.clj:333-351`). |
| Other | ephemeral apps, OAuth apps, webhooks, email templates, restore jobs | Deferred for the minimal slice (`dash/routes.clj:2763-2865`). |

### Dashboard auth and authz

- User/dashboard session auth: `Authorization: Bearer <instant_user_refresh_tokens.id>` resolved by `req->auth-user!` via `instant-user-model/get-by-refresh-token!` (`server/src/instant/util/http.clj:58-70`). App routes use `req->app-and-user!` (role `get-app-with-role!`, `http.clj:72-80`) or `req->app-accepting-superadmin-or-ref-token!` (scope + role, e.g. `:apps/read|write`, collaborator). Org routes use `req->org-and-user!` (`dash/routes.clj:151`).
- App roles: owner/admin/collaborator. Delete/token regeneration require admin; deleting a personal app requires owner; rules/schema writes require collaborator plus write scope. Create with `org_id` requires org collaborator; without it the creator owns a personal app (`dash/routes.clj:577-600`).
- Superadmin auth accepts a personal access token (`is-personal-access-token?`), a platform OAuth access token with scopes (`apps/read|write`, `data/read|write`, `storage/read|write`), or an app admin token. An app admin token is bound to one app; requesting another app yields `admin-token-mismatch` (`superadmin/routes.clj:34-96`).
- Errors are JSON `{type,message,hint?,trace-id?}`; schema/rule validation uses `hint.errors` (`specs/admin-api.md:78-84`, `util/exception.clj`).

## 2. Client contract (unmodified clients)

### `@instantdb/platform` (`client/packages/platform/src/api.ts`)

`jsonFetch` (`api.ts:316-345`) requires HTTP 200 for success, parses error JSON into `InstantAPIError`, and always sends `Instant-Platform-Version`, `Instant-Core-Version`, `X-Instant-Source: platform-sdk`, `X-Instant-Version`. Types are at `api.ts:42-315`.

**Critical split:** the platform SDK does **not** call `/dash/*` for app management; it calls `/superadmin/*` with a personal/OAuth token. The CLI and magic-code login use `/dash/*`. Both groups (or a compatibility mapping) are therefore required for unmodified clients.

- `getApps` (`api.ts:502`): `GET /superadmin/apps?include=perms,schema` -> `{apps:[{id,title,created_at,org_id,'admin-token'?}]}` (SDK maps `createdAt`, `orgId`, `adminToken` via `coerceApp`).
- `getOrgs`/`getAppsForOrg` (`:532`, `:548`): `GET /superadmin/orgs` -> `{orgs}`; `GET /superadmin/orgs/:orgId/apps?include=` -> `{apps}`.
- `getApp` (`:625`), `getAppSchema` (`:595`), `getAppPerms` (`:604`): `GET /superadmin/apps/:appId`, `GET .../schema` -> `{schema}`, `GET .../perms` -> `{perms:<code>}`.
- `createApp` (`:661`): `POST /superadmin/apps` with `{id,title,org_id?,...}` -> `{app:{...,'admin-token':...}}`. `updateApp` (`:714`): `POST /superadmin/apps/:appId` -> `{app}`. `deleteApp` (`:735`): `DELETE /superadmin/apps/:appId` -> `{app}` (note: CLI `/dash` delete expects `{ok:true}`).
- `planSchemaPush` (`:927`): `POST /superadmin/apps/:appId/schema/push/plan` with `{schema,check_types:true,supports_background_updates:true}` -> `{new-schema,current-schema,current-attrs,steps}`.
- `schemaPush` (`:1240-1335`): `POST /superadmin/apps/:appId/schema/push/apply`; optional response `indexing-jobs:{'group-id',jobs}` then polls `GET /dash/apps/:appId/indexing-jobs/group/:groupId` -> `{jobs}` (`:1053`, `:1318`).
- `pushPerms` (`:1362`): `POST /superadmin/apps/:appId/perms` with `{code}` -> `{rules:{code}}`.
- `tokenInfo` (`:1383`): `GET /platform/oauth/token-info?access_token=` -> `{expires_in,scopes,token_type:'Bearer'}`.
- `backups.ts` uses `/dash/apps/:id/backups*` (`{backups}`, `{files:[{name,size}]}`, `{url}`, NDJSON storage-files), outside this slice.
- Transient app create/claim uses `/dash/apps/ephemeral` and `/dash/apps/ephemeral/:id/claim` (`api.ts:695`, CLI `claim.ts:28`); deferred.

### `@instantdb/cli` (`client/packages/cli/src`)

CLI sends `X-Instant-Command` and uses `/dash/*` for management plus `/admin/*` for data:

- Login: `POST /dash/cli/auth/register` -> `{secret,ticket}`; poll `POST /dash/cli/auth/check` `{secret}` -> `{token,email}` (`lib/login.ts:21-28`).
- Create: `POST /dash/apps` body `{id,title,admin_token,org_id?}` -> `{app}` (`lib/createApp.ts:17`).
- Info: `GET /dash/me` -> `{user}`; `GET /dash/apps/:id` -> `{app}` (`commands/info.ts:33`, `:50`).
- Schema pull: `GET /dash/apps/:id/schema/pull` -> `{schema:{refs,blobs},attrs,'app-title'}` (`lib/pullSchema.ts:30`).
- Schema push: GET pull, then `POST /dash/apps/:id/schema/steps/apply` `{steps}` -> apply result incl. optional `indexing-jobs` (`lib/pushSchema.ts:94,173`).
- Perms: `GET /dash/apps/:id/perms/pull` -> `{perms}`, then `POST /dash/apps/:id/rules` `{code}` -> `{rules}` (`lib/pullPerms.ts:20`, `lib/pushPerms.ts:41,76`).
- Data: `POST /admin/query` body `{query,'inference?':true}`, headers `app-id` plus optional `as-email`/`as-guest`/`as-token` (`commands/query.ts:45`). `/admin/query` + `/admin/transact` are the subject of open PR #13 (https://github.com/ashutoshpw/instant-db/pull/13, `feat/blood-admin-api`, `blood-server/admin.blood` + `specs/phase3-admin-api.md`).

## 3. Gap vs Blood today

Blood serves only `GET /health`, `GET /`, and the `/runtime/session` WebSocket, with all other paths returning 404 (`blood-server/server.blood:174-208`). README limits confirm no dashboard/admin HTTP API, no permissions/CEL, no schema migrations/indexing, and only app-id-on-init isolation (`blood-server/README.md:124-137`).

- Auth exists for WS init refresh-token lookup only; no dashboard Bearer session, magic codes, role/org model, CLI ticket flow, or PAT/OAuth token types.
- No `/dash/*` JSON routes, no `/superadmin/*` routes, no schema push/pull/perms endpoints, no orgs.
- Open PR #13 adds an initial `/admin/query` + `/admin/transact` subset (`admin.blood`, `admin_tests.blood`, `server.blood`, `storage_schema.blood`); it is not yet the full dashboard and its auth semantics must be aligned with the slice below.
- Client compatibility is currently zero for unmodified SDK/CLI beyond the WS runtime.

## 4. Minimal dashboard slice (future M5)

Goal: unmodified `@instantdb/platform` and `@instantdb/cli` work against Blood for app management, schema/perms, and query/transact. Do **not** implement billing/Stripe, real email sending, OAuth providers, or ephemeral apps yet.

Routes required (minimum):

1. Dashboard session/auth: reuse magic-code parity (`POST /dash/auth/send_magic_code`, `POST /dash/auth/verify_magic_code`) and CLI login (`POST /dash/cli/auth/register|check|claim|void`); issue dashboard session tokens accepted as `Authorization: Bearer <refresh-token id>` (or document a Blood-compatible token model with `specs/auth.md`).
2. `GET /dash`, `GET /dash/me`, `GET /dash/apps` (compatibility alias for app list), `POST /dash/apps`, `GET/DELETE /dash/apps/:id` with exact shapes:
   - `GET /dash` -> `{apps,superuser,orgs,profile,invites,user,sunset}`; `GET /dash/me` -> `{user}`; `GET /dash/apps/:id` -> `{app}`; `DELETE /dash/apps/:id` -> `{ok:true}`.
   - `POST /dash/apps` accepts `{id,title,admin_token,org_id?,schema?,rules?:{code}}` -> `{app}`; validates rules before create.
   - Keep `/superadmin/*` SDK routes (or map them) for `GET/POST /superadmin/apps`, `GET /superadmin/orgs`, `GET /superadmin/orgs/:orgId/apps`, `GET/POST/DELETE /superadmin/apps/:appId`, `GET .../schema`, `POST .../schema/push/plan|apply`, `GET/POST .../perms`, `GET /platform/oauth/token-info` as needed by SDK; exact paths per section 2.
3. Schema/perms: `GET /dash/apps/:id/schema/pull` `{schema,attrs,'app-title'}`, `GET .../perms/pull` `{perms}`, `POST .../rules` `{code}->{rules}`, `POST .../schema/steps/apply` `{steps}`, plus `/superadmin` plan/apply; return shapes above, including optional `indexing-jobs` with pollable group status when async indexing is introduced.
4. Token management: `POST /dash/apps/:id/tokens` admin-only regenerate, and readback via `GET /dash/apps/:id`/`POST ...` responses without leaking tokens to non-owners.
5. Magic-code route reuse for app/users and dashboard login; keep rate-limit/error envelopes compatible.
6. `/admin/query` + `/admin/transact` from PR #13 (with `app-id` header/query and `as-email`/`as-guest`/`as-token` contexts) for CLI query and Explorer.

Authz matrix:

| Action | Owner | Admin | Collaborator | Org member (non-collab) |
|---|---|---|---|---|
| Read app, list via dashboard | yes | yes | yes | no |
| Create/rename app, read/write schema, push rules | yes | yes | yes (write scope) | no (create requires org collaborator) |
| Regenerate admin token, delete org app | yes | yes | no | no |
| Delete personal app | yes (owner only) | no | no | no |
| Superadmin SDK route | scoped PAT/OAuth | scoped PAT/OAuth | scoped PAT/OAuth | no |

Isolation rules: every app path must resolve the caller's role against the path `:app_id`; app-admin tokens only authorize their bound app (mismatch -> validation error); never trust `app-id`/`as-*` headers without token matching; org app creation checks org membership; cross-app reads/writes return 400/401 per upstream envelope.

## 5. Compatibility requirements and later checks (not in this doc change)

- Unmodified `@instantdb/platform` and `@instantdb/cli` must pass against Blood. `jsonFetch` demands HTTP 200 (not 201/204) for success; CLI expects `{app}`, `{user}`, `{perms}`, `{rules}`, `{jobs}` and `{ok:true}` envelopes as listed above, with UUID/timestamp normalization.
- Later verification requests (do not execute now): run SDK calls `getApps`, `getOrgs`, `getAppsForOrg`, `createApp`, `getApp`, `getAppSchema`, `getAppPerms`, `planSchemaPush`, `schemaPush`, `pushPerms`, `deleteApp`; run CLI `login`, `create`, `info`, `pull schema`, `push schema`, `pull perms`, `push perms`, `query`; assert method/path/body/response parity against upstream fixtures, including the `/superadmin` vs `/dash` difference and SDK `DELETE /superadmin` `{app}` vs CLI `DELETE /dash` `{ok:true}`.
- Preserve CORS allowlist, `{type,message,hint}` errors, and keep `specs/admin-api.md` as the deeper edge-case/test plan reference.

## 6. Ownership and dependencies (out of scope here)

- Auth parity (magic codes + dashboard session refresh-token model, CLI ticket flow, roles/orgs) is a prerequisite owned by the auth milestone (`specs/auth.md`). PR #13's `/admin/*` auth semantics must be reconciled with dashboard/PAT/app-token auth before compatibility claims.
- App isolation (durable per-app storage, header/path app-id checks) is a prerequisite for any dashboard data route; without it, do not claim parity.
- Explicitly deferred to later milestones: billing/Stripe, email sending/Postmark, OAuth providers/apps, ephemeral apps, backups/restore, webhooks, email templates, indexing workers, and full Next dashboard parity.
- This document changes no source/tests and runs no gate; implementation slice and its tests are a follow-up once auth, isolation, and #13 are merged.
