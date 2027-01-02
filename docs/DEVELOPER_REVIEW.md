# Watchtower developer review brief

## Demo environment

- Product: Watchtower — workspace-scoped AI-agent authorization, governance and human approvals.
- G.O.D.: Governance, Orchestration & Defense.
- Review branch: `feature/god-action-bound-security`
- Functional code head: `122be63028def4e8fe9661837743e28c8d0c997e`
- Latest documentation/branch head: `dba0e47d610fca724cb81f5b9a1d808c1d013db6`
- Preview deployment alias: https://watchtower-git-feature-god-ac-de22b7-kabir-nandagaolis-projects.vercel.app
- Health endpoint: https://watchtower-git-feature-god-ac-de22b7-kabir-nandagaolis-projects.vercel.app/api/health
- Static read-only demo: append `/demo`.

The Vercel preview for the latest documentation/branch head is marked READY. The preceding code deployment compiled successfully and generated all 44 static pages. If Vercel Deployment Protection is enabled, the reviewer may need access granted by the project owner.

## How to inspect G.O.D.

1. Open the preview URL and create a test account.
2. Visit `/test-lab` and create a separate synthetic demo workspace.
3. Visit `/god` to inspect the G.O.D. workspace controls and decision history.
4. Visit `/approvals` to inspect human approval records.

The `/demo` route is static and read-only. The Test Lab scenarios record policy outcomes and approvals but do not execute external tools.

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
- TypeScript adapter source in `sdk/typescript/index.ts`, with a tool callback boundary that receives the exact approved tool name, arguments and target.

## Suggested review scenarios

1. **Allowed low-risk call:** submit a permitted read/status action and confirm the adapter calls the existing tool callback only after Watchtower returns ALLOW.
2. **Blocked call:** configure a policy BLOCK and verify the tool callback is never invoked.
3. **Human approval:** propose `external.share`; verify the approval inbox shows the exact recipient, file/target and named approver.
4. **Payload substitution:** approve a share to one recipient, then attempt consume with a different recipient. It must be rejected.
5. **Replay:** consume the same approval twice. The second consume must be rejected.
6. **Request-ID collision:** reuse a request ID with changed tool arguments. The gateway must return a conflict.
7. **Policy change / credential revocation:** change policy or revoke the credential between evaluation and consume; verify execution is denied.
8. **Tenant isolation:** attempt to read or mutate another workspace's agent, task, approval and G.O.D. records.

## Run the local checks

See the root README for prerequisites and setup. The current branch's `pnpm build` runs the action-fingerprint regression tests, SDK adapter tests, and Next.js production build/type validation.

GitHub Actions CI run #14 passed on the latest documentation/branch head. The database-backed Stage 11–14 and Stage 15 suites still need to be run against the isolated migrated preview database. A real integration test with a third-party agent framework is also still required; the SDK unit test uses a mocked gateway and is not that proof.

## Important integration and database boundaries

Watchtower is not a universal network-level execution proxy. An external agent can bypass enforcement if its developer does not route every relevant tool callback through the adapter. The adapter must use only the exact `executionPermit` values returned by Watchtower and must not substitute arguments or targets downstream.

The production database has 30 of 34 public tables with RLS enabled and forced. Its branch is not marked protected, has no automatic snapshot schedule, and the project history retention is six hours; create a manual snapshot and agree a rollback plan before any production migration. The active preview migration ledger still has null checksums in its legacy format; the migration runner contains compatibility logic to adopt checksums on a subsequent migration run. The four without RLS are global tables: `users`, `auth_tokens`, `request_rate_limits`, and `schema_migrations`. The application role is non-superuser, cannot bypass RLS, and cannot create roles/databases or create in the public schema. However, the global user/auth-token tables are outside tenant RLS and deserve an explicit security review; do not describe all database tables as tenant-isolated.

## Current release status

- Latest verified feature-branch GitHub CI: successful (run #13).
- Current feature-branch Vercel preview: READY on the latest documentation/branch head.
- The existing production deployment is still from `main`; this G.O.D. feature branch has not been promoted to production.
- Production Neon schema: through migration `0020`.
- Isolated preview schema: through migrations `0022`.
- Do not run production migrations `0021`–`0022` or promote this preview until database-backed integration tests pass and a backup/rollback plan is approved.

## Review feedback requested

Please review the authorization model, risk classification, approval state transitions, action fingerprinting, replay/expiry behaviour, global auth-table access, tenant isolation, SDK integration boundary, migration safety and operational deployment assumptions. Please distinguish a code-level finding from a finding demonstrated by an end-to-end test.
