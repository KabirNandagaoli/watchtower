# Watchtower developer review brief

## Demo environment

- Product: Watchtower — workspace-scoped AI-agent authorization, governance and human approvals.
- G.O.D.: Governance, Orchestration & Defense.
- Review branch: `feature/god-action-bound-security`
- Reviewed commit before this guide: `e25dfba439be4ed5d30a4537c4fd9ee75ee0263e`
- Preview deployment: https://watchtower-git-feature-god-ac-de22b7-kabir-nandagaolis-projects.vercel.app
- Health endpoint: https://watchtower-git-feature-god-ac-de22b7-kabir-nandagaolis-projects.vercel.app/api/health
- Demo route: append `/demo` to the preview URL.

This is a preview, not a production release. The preview deployment was marked READY and its health endpoint previously returned HTTP 200 with the restricted database role and forced tenant RLS enabled. If Vercel Deployment Protection is enabled for your account, the reviewer may need access granted by the project owner.

## What is implemented

- Workspace-scoped Watchtower agents, tasks, policies, approvals and activity.
- G.O.D. decisions recorded with risk level, rationale, outcome and trial-credit accounting.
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

The database-backed Stage 11–14 and Stage 15 suites still need to be run against the isolated migrated preview database. A real integration test with a third-party agent framework is also still required; the SDK unit test uses a mocked gateway and is not that proof.

## Important integration boundary

Watchtower is not a universal network-level execution proxy. An external agent can bypass enforcement if its developer does not route every relevant tool callback through the adapter. The adapter must use only the exact `executionPermit` values returned by Watchtower and must not substitute arguments or targets downstream.

## Current release status

- Latest verified feature-branch CI run: successful (run #10).
- Latest feature-branch Vercel preview: READY.
- Production deployment: not released.
- Production Neon schema: through migration `0020`.
- Isolated preview schema: through migrations `0022`.
- Do not run production migrations or promote this preview until database-backed integration tests pass and a backup/rollback plan is approved.

## Review feedback requested

Please review the authorization model, risk classification, approval state transitions, action fingerprinting, replay/expiry behaviour, tenant isolation, SDK integration boundary, migration safety and operational deployment assumptions. Please distinguish a code-level finding from a finding demonstrated by an end-to-end test.
