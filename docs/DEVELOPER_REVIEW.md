# Watchtower developer review brief

## Demo environment

- Product: Watchtower — workspace-scoped AI-agent authorization, governance and human approvals.
- G.O.D.: Governance, Orchestration & Defense.
- Review branch: `feature/god-action-bound-security`.
- Preview deployment alias: https://watchtower-git-feature-god-ac-de22b7-kabir-nandagaolis-projects.vercel.app
- Health endpoint: https://watchtower-git-feature-god-ac-de22b7-kabir-nandagaolis-projects.vercel.app/api/health
- Static read-only demo: append `/demo`.

The preview deployment for commit `f7913536f8592e31be91744f96a7708e096cc2d6` is READY. GitHub Actions CI run #15 passed on that exact commit. This build includes the action-fingerprint and SDK tests plus the Next.js production build; it is not evidence that the database-backed integration suites or third-party framework integration have passed.

## How to inspect G.O.D.

1. Open the preview URL and create a test account.
2. Visit `/test-lab` and create a separate synthetic demo workspace.
3. Visit `/god` to inspect G.O.D. workspace controls and decision history.
4. Visit `/approvals` to inspect human approval records.

The `/demo` route is static and read-only. Test Lab scenarios record policy outcomes and approvals but do not execute external tools.

## What is implemented

- Workspace-scoped Watchtower agents, tasks, policies, approvals and activity.
- G.O.D. decisions recorded with risk level, rationale, outcome and trial-credit accounting.
- Supervised mode requires review for medium, high and critical actions; autonomous mode still requires review for high and critical actions.
- Deterministic action-name risk classification. This is not behavioural analysis or an AI impact model.
- External-agent credentials stored as hashes and revocable by workspace owners.
- External gateway evaluation bound to workspace, agent, policy action, tool name, canonical arguments and target using HMAC-SHA-256.
- Request-ID reuse with a changed payload is rejected.
- High/critical external actions require a named workspace-owner approval.
- Action-bound approvals expire and are consumed once.
- TypeScript adapter source in `sdk/typescript/index.ts`; the callback receives exact permit values.

## Integration boundary

Watchtower is not a universal network-level execution proxy. An external agent can bypass enforcement if its developer does not route every relevant tool callback through the adapter. The adapter must use only the exact `executionPermit` values returned by Watchtower and must not substitute arguments or targets downstream. A real third-party framework integration and actual tool-callback smoke test remain outstanding.

## Database and security review (2027-01-02)

### Preview database

- Isolated Neon preview branch: `watchtower-schema-validation-2`.
- Migrations `0001` through `0022` are present.
- Catalog inspection: all 27 tenant tables have RLS ENABLE and FORCE; both beta-admin tables (`early_access_applications`, `admin_audit_events`) also have RLS ENABLE and FORCE.
- The `watchtower_app` role is not superuser, has no BYPASSRLS, CREATEROLE or CREATEDB, and cannot CREATE in the public schema.
- A direct query under `watchtower_app` with workspace B context returned zero rows when querying workspace A's workspace and agent records.
- The full Stage 11–14 and Stage 15 service integration scripts have not yet been demonstrated passing against this branch.

### Global authentication tables

- `users`, `auth_tokens` and `request_rate_limits` are not tenant-RLS protected. `schema_migrations` is also not RLS protected but the application role has no CRUD privileges on it.
- The application role currently has CRUD privileges on `users`, `auth_tokens` and `request_rate_limits`. A restricted-role check confirmed that `users` is readable without a workspace scope. This is a known global-auth data exposure surface at the database-role level and needs an explicit access-control design before production promotion.
- Tenant isolation for workspace-owned tables does not imply that global user or authentication data is tenant-isolated.

### Migration ledger

- The preview ledger has 22 rows and all 22 currently have NULL checksums. The migration runner contains compatibility code to populate checksums when run with the migration-capable database role, but checksum normalization has not yet been completed.
- Production ledger is the version/checksum format and has valid checksums through `0020`.
- Production schema remains at migration `0020`; migrations `0021` and `0022` have not been applied there.

### Production backup and rollback

- A manual snapshot was created before the proposed migrations:
  - Snapshot: `snap-misty-voice-bi2p8021`
  - Name: `watchtower-production-pre-god-0021-0022-2027-01-02`
  - Source branch: production.
- Automatic snapshot scheduling is not enabled for this Neon project plan.
- Neon branch protection is also unavailable on the current plan. The manual snapshot is therefore the available pre-migration recovery point. A restore should first be made into a new branch and validated; do not finalize a restore over production without explicit operator confirmation.

## GitHub and Vercel release status

- PR #1 (G.O.D. foundation) is marked ready for review and targets `main`.
- PR #2 (action-bound approvals and TypeScript adapter) is marked ready for review and is stacked on PR #1.
- Neither PR has an approving review. Repository rules require one approval; do not bypass that requirement. Intended merge order is PR #1, then PR #2.
- The current G.O.D. feature branch is deployed as a Vercel preview. Production is still the deployment from `main`; the G.O.D. branch has not been promoted.
- Do not apply production migrations or promote production until the database-backed tests, actual framework callback test, global-auth access review and rollback plan are complete.

## Suggested reviewer attack scenarios

1. **Allowed low-risk call:** confirm the adapter invokes the existing tool callback only after Watchtower returns ALLOW.
2. **Blocked call:** configure policy BLOCK and verify the tool callback is never invoked.
3. **Human approval:** propose `external.share`; verify exact recipient, file/target and named approver.
4. **Payload substitution:** approve one recipient, then attempt consume with a different recipient; it must be rejected.
5. **Replay:** consume the same approval twice; the second consume must be rejected.
6. **Request-ID collision:** reuse a request ID with changed tool arguments; the gateway must return a conflict.
7. **Policy change / credential revocation:** change policy or revoke the credential between evaluation and consume; execution must be denied.
8. **Tenant isolation:** attempt to read or mutate another workspace's agent, task, approval and G.O.D. records.
9. **Global-auth isolation:** attempt to enumerate users or read authentication-token hashes through the app role; this remains a release blocker until addressed.

## Review feedback requested

Please review the authorization model, deterministic risk classification, approval state transitions, action fingerprinting, replay/expiry behaviour, global auth-table access, tenant isolation, SDK integration boundary, migration safety and operational deployment assumptions. Distinguish code-level findings from findings demonstrated by end-to-end tests.
