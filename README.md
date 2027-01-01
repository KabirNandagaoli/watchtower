# Watchtower

Watchtower is a workspace-scoped public product trial for exploring agents, tasks, policies, approvals, activity and controlled execution. Visitors can read product pages and view static, read-only sample content at `/demo`. Accounts use the existing PostgreSQL-backed authentication and workspace system; no email delivery, beta approval, invitation, provider connection, billing or hosted execution is required to try the product.

## Local development

Requirements: Node.js 22+, pnpm, and PostgreSQL 17 command-line tools (`initdb`, `pg_ctl`, `psql`). No hosted service or payment card is needed.

```sh
pnpm install
cp .env.example .env.local
pnpm db:up
pnpm db:migrate
pnpm dev
```

The local PostgreSQL helper creates an ignored cluster under `.local/postgres` and listens only on `127.0.0.1:54329`. Signup and login do not send email. Password reset by email and invitation delivery are not enabled in the public trial path. Stop PostgreSQL with `pg_ctl -D .local/postgres stop -m fast`.

Local verification commands:

```sh
pnpm test:auth
pnpm test:stage3
pnpm test:stage4
pnpm test:stage5
pnpm test:stage6
pnpm test:stage7
pnpm test:stage8
pnpm test:stage9
pnpm test:stage10
pnpm test:stage11-14
pnpm test:stage15
pnpm test:action-fingerprint
pnpm test:sdk
pnpm build
```

## External agent action-bound approvals

External agents must submit the full proposed tool call to `POST /api/agent-gateway/evaluate` using their Watchtower bearer credential:

```json
{
  "requestId": "a unique UUID for this proposed call",
  "action": "external.share",
  "toolName": "external.share",
  "arguments": { "fileId": "file-123", "recipient": "reviewer@example.com" },
  "target": "workspace-file:file-123"
}
```

The gateway fingerprints the workspace, agent, policy action, tool name, canonical JSON arguments and target with HMAC-SHA-256. Reusing a request ID with a different payload is rejected. If the decision is `REVIEW`, the approval inbox displays the exact proposed call. High/critical actions are bound to the workspace owner as the named approver. Approvals expire after ten minutes.

After a human approves, an integration adapter must call `POST /api/agent-gateway/consume` with the same request payload immediately before invoking the tool. The endpoint rechecks the current workspace policy, verifies the exact fingerprint, checks expiry and named-approver identity, and atomically consumes the approval once. It returns the exact tool call in `executionPermit`; the adapter must execute only that returned call without substituting or modifying any field.

**Important boundary:** Watchtower's external gateway does not execute arbitrary third-party tools itself. Enforcement at the external tool boundary therefore depends on the framework adapter calling `/consume` immediately before execution and using only the returned exact call. An agent that bypasses or ignores its adapter can bypass this integration; do not describe this as a universal network-level execution proxy.

`ACTION_APPROVAL_SECRET` must be a separately generated random secret of at least 32 bytes. Without it, action fingerprint creation fails closed.

### TypeScript execution adapter

The framework-neutral adapter source is in `sdk/typescript/index.ts`. It wraps a tool execution callback without replacing the agent framework:

```ts
import { WatchtowerClient } from "./sdk/typescript/index";

const watchtower = new WatchtowerClient({
  baseUrl: process.env.WATCHTOWER_URL!,
  credential: process.env.WATCHTOWER_CREDENTIAL!,
});

const result = await watchtower.authorizeAndExecute(
  {
    action: "external.share",
    toolName: "external.share",
    arguments: { fileId: "file-123", recipient: "reviewer@example.test" },
    target: "workspace-file:file-123",
  },
  async (authorizedCall) => {
    // Invoke your existing framework/tool using ONLY these returned values.
    return existingTool.execute({\n      toolName: authorizedCall.toolName,\n      arguments: authorizedCall.arguments,\n      target: authorizedCall.target,\n    });
  },
);
```

For `REVIEW`, the adapter polls the idempotent evaluation request until the human decision is recorded, consumes the approval immediately before calling the tool, and hands the exact approved tool/arguments/target to the callback. A consumed approval is not retried if the downstream tool fails; request a new approval. The callback is the integration boundary: do not ignore or replace its `authorizedCall` values.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string for ordinary app traffic. It must use the dedicated non-owner `watchtower_app` role. Production must point to a persistent database and include `sslmode=verify-full`. |
| `MIGRATION_DATABASE_URL` | Yes for migrations | Restricted deployment-only migration role/owner connection. Never use it for web requests. Production must use verified TLS. |
| `APP_URL` | Yes | Public application origin. Must be HTTPS in production. |
| `INTEGRATION_ENCRYPTION_KEY` | Optional | 32-byte AES-256-GCM key, encoded as 64 hex characters or canonical base64. Needed only to save provider credentials. |
| `RATE_LIMIT_SECRET` | Mandatory in production | Random secret of at least 32 bytes used to HMAC rate-limit subjects and addresses before storing them. |
| `ACTION_APPROVAL_SECRET` | Mandatory wherever action-bound approvals are used; mandatory in production | Independent random secret of at least 32 bytes used to HMAC exact tool-call fingerprints. Never reuse `RATE_LIMIT_SECRET`. |
| `TRUST_PROXY_HEADERS` | Mandatory in production | Must be `true` only behind a trusted proxy that overwrites `X-Real-IP`; the proxy must be the only public path to the app. |
| `PORT` | Optional | HTTP listen port; defaults to `3000`. Terminate public TLS at the trusted proxy. |
| `ALLOW_PRODUCTION_MIGRATIONS` | Migration command only | Set to `true` for the explicit production migration step. It is not needed by the running app. |
| `BETA_ADMIN_EMAILS` | Optional | Comma-separated account emails for retained private beta administration tools. Not required for trial signup or workspace creation. |

Generate encryption, rate-limit and action-approval keys independently:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Keep all three values in a deployment secret manager or similarly access-controlled store. Back them up separately from PostgreSQL. Losing `INTEGRATION_ENCRYPTION_KEY` makes saved provider credentials unrecoverable. Do not copy either key into the database, image, source control, application logs or backups stored beside the database.

## Production deployment

### Vercel public product trial

The trial's minimum Vercel runtime variables are `DATABASE_URL`, `APP_URL`, `RATE_LIMIT_SECRET`, `ACTION_APPROVAL_SECRET`, and `TRUST_PROXY_HEADERS=true` when Vercel's trusted ingress overwrites `X-Real-IP`. Use the restricted `watchtower_app` Neon role for runtime traffic, preferably Neon’s pooled (`-pooler`) endpoint, and set `sslmode=verify-full`. `INTEGRATION_ENCRYPTION_KEY` is optional until provider credentials are enabled. SMTP, `BETA_ACCESS_MODE`, and `BETA_ADMIN_EMAILS` are not required for public signup or workspace creation. The Vercel Next.js runtime does not use the standalone container startup command; use `/api/health` to check the live runtime's environment, database connection, app-role restrictions and RLS state.

Use `MIGRATION_DATABASE_URL` only in a controlled one-off migration runner, never as a Vercel runtime variable. The code changes for the public trial add no schema migration. A database that lacks the complete current schema needs migrations `0001`–`0019` before dashboard features work. Do not apply them blindly: migration `0005` copies task history into workspace events and then drops `task_history`. Inspect the existing Neon migration ledger and data and take a backup before deciding whether any migration is safe to run.

The repository includes a non-root Docker image, a production startup preflight, and a standalone Next.js output. Build the image from the repository root:

```sh
docker build -t watchtower:stage8 .
```

Run one app container behind a trusted TLS-terminating reverse proxy. Inject all production variables at runtime; do not bake `.env` files or secrets into the image. Configure the proxy to overwrite `X-Real-IP`, preserve the external `Host` and HTTPS forwarding information, reject direct public connections to the app container, and route `/api/health` for readiness checks. The app requires a durable PostgreSQL service reachable over certificate-verified TLS. Do not use a container-local or ephemeral database filesystem. A free, self-hosted PostgreSQL installation is supported, provided its storage, TLS certificate and backups are operated durably.

The container start command (`pnpm start` outside Docker) validates the required production configuration, then launches the Next.js standalone server. It rejects missing/invalid database TLS, rate-limit, HTTPS origin or trusted-proxy settings before serving requests. Signup does not depend on SMTP. SIGTERM/SIGINT are forwarded to the app, which closes its PostgreSQL pool during shutdown. The container's health check calls `/api/health`, which also checks that the connected application role is restricted and required row-security flags are on.

Visitors can explore `/demo` without an account. Signup creates an account and session without email verification or delivery; the account's email remains unverified. After signup, users create their own workspace. `BETA_ADMIN_EMAILS` and the retained application/invitation tools are optional and do not gate trial access. Password reset email and invitation delivery are not part of the trial path.

Apply schema changes as a separate, single deployment step before starting the new app version. From a deployment runner with the migration-capable app package/image and the production environment loaded:

```sh
NODE_ENV=production ALLOW_PRODUCTION_MIGRATIONS=true pnpm db:migrate
```

The migration runner serializes concurrent runs with a PostgreSQL advisory lock, applies each SQL migration in a transaction, records SHA-256 checksums, and refuses to run a changed already-recorded migration. Always add a new numbered migration for schema changes. Back up the database before applying migrations. The runner does not automatically roll back a migration after it commits; write forward-fix migrations if a later release needs correction. Older migration records without checksums are adopted by storing their current checksum on the first Stage 8 migration run.

For Docker deployments, use the same image with an explicit one-off command and production secrets, for example:

```sh
docker run --rm --env-file /secure/path/watchtower.env \
  -e NODE_ENV=production -e ALLOW_PRODUCTION_MIGRATIONS=true \
  --entrypoint node watchtower:stage8 .next/standalone/scripts/migrate.mjs
```

Keep the deployment runner private. It needs production `DATABASE_URL`, but does not need to serve user traffic.

## Operations, monitoring and recovery

- `GET /api/health` returns a minimal status and checks PostgreSQL connectivity plus required production configuration. It returns 503 when unavailable or misconfigured and 429 when its per-address check limit is exceeded. It does not expose environment values or database errors. The endpoint is intended for trusted proxy/container probes.
- The app emits structured JSON startup and execution-failure logs with allowlisted fields. It does not log credentials, reset/verification links, task content or user email addresses. Avoid adding request bodies, provider responses or arbitrary exception messages to logs.
- Verification and reset tokens are short-lived, one-use URL parameters in the existing email flow. The app disables caching/referrers on those routes; configure the reverse proxy to redact the `token` query parameter from its access logs.
- Beta invitation links are short-lived, one-use, email-bound tokens. The app disables caching/referrers on invitation pages; configure the reverse proxy to redact their `token` query parameter as well.
- Authentication, workspace mutations, integrations, health checks and execution actions use PostgreSQL-backed fixed-window limits. Their identifiers are stored only as HMAC digests. Production limits depend on `RATE_LIMIT_SECRET` remaining stable across replicas and deployments.
- Back up PostgreSQL regularly using encrypted, access-controlled storage. For example, with the free `age` utility and a configured recipient, use `umask 077` and run `pg_dump --format=custom "$DATABASE_URL" | age -r "$BACKUP_AGE_RECIPIENT" > watchtower-YYYY-MM-DD.dump.age`. Store the age identity/recovery key and `INTEGRATION_ENCRYPTION_KEY` in a separate protected location.
- To recover, provision a fresh compatible PostgreSQL database, decrypt the archive into `pg_restore --dbname "$RESTORE_DATABASE_URL" --no-owner --clean --if-exists`, restore the matching encryption key, deploy the corresponding app version, and verify `/api/health` and sign-in before directing traffic. Test restore procedures periodically; a dump that has not been restored has not been verified.
- Keep database backups, encryption-key backups and app release identifiers coordinated. A database backup without its matching encryption key cannot restore provider integrations.

## Security controls in this release

Sessions use random opaque tokens stored as hashes and an HttpOnly, SameSite=Lax cookie with Secure enabled in production. Next.js Server Actions enforce same-origin checks; actions have a 64 KB body limit. Response headers include frame/content-type protections, a restrictive referrer policy and production HSTS. Workspace services re-check membership and scope queries by workspace. Provider credentials remain AES-256-GCM encrypted at rest. Authorization errors and policy re-check failures stop execution.

### Stage 15 database-enforced tenant isolation

- Ordinary requests connect only as `watchtower_app`, a `NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB` role with no ownership of application tables and no `CREATE` privilege on `public`. Migrations use `MIGRATION_DATABASE_URL` separately. The migration role must own or have migration-level DDL rights; never configure it in the web process. Migration `0019` removes automatic CRUD grants on future tables: each new table needs intentional app privileges and RLS policies.
- RLS is both `ENABLE`d and `FORCE`d on 25 workspace tables: `workspaces`, `workspace_memberships`, `workspace_events`, `workspace_jobs`, `workspace_invitations`, `workspace_feedback`, `workspace_runtime_settings`, `agents`, `tasks`, `task_notes`, `security_policies`, `security_policy_versions`, `policy_agent_assignments`, `authorization_decisions`, `approval_requests`, `provider_connections`, `workspace_tools`, `agent_executions`, `execution_actions`, `workflows`, `automations`, `automation_runs`, `cloud_deployments`, `external_agent_credentials`, and `agent_gateway_requests`. `admin_audit_events` and `early_access_applications` also have forced RLS with narrow audited-admin/public-registration policies. `sessions` has forced user/session-token RLS. `users`, `auth_tokens`, and `request_rate_limits` are global identity/system tables rather than workspace tables; services constrain their use by user ID, email or token digest, but PostgreSQL does not enforce user-level RLS on them. `schema_migrations` is global and inaccessible to the app role.
- Server code derives a `WorkspaceContext` only after verifying session and membership. `db.query()` acquires a pool client, begins a transaction, sets user/workspace and narrowly needed auth contexts with transaction-local `set_config(..., true)`, performs the query, then commits or rolls back. Context therefore ends with the transaction. `db.connect()` installs the captured scope immediately after `BEGIN`. Missing scope sees no tenant rows; workspace writes require the matching context and membership. Invitation acceptance uses a one-use token hash; it does not grant general workspace access.
- The policies use PostgreSQL custom GUCs as scope inputs. They protect against omitted tenant predicates and guessed IDs in normal application paths, and tests exercise the actual non-owner role. PostgreSQL custom GUCs are not cryptographically unforgeable by a SQL-capable application role: arbitrary SQL execution or a SQL injection capable of calling `set_config` could forge scope values. This is a residual boundary limitation; database isolation is not a defense against arbitrary SQL execution as `watchtower_app`. Keep parameterized queries and do not expose a general SQL interface.
- The same residual applies to global identity data: `users` and `auth_tokens` are not protected by per-user database policies. The tested database boundary is workspace product data, not a defense against arbitrary SQL execution as the application role.
- Local `pnpm db:up` creates the app role and the separate local migration role. Existing production databases need a DBA to create the app role before applying migration `0014`; supply the role's URL as `DATABASE_URL`, and the restricted migration connection as `MIGRATION_DATABASE_URL`. After deploying migrations, verify `/api/health` reports database and tenant RLS healthy. Use `pnpm test:stage15` locally to exercise two independent users against the non-owner app role.

## Known limitations and deployment blockers

- No external deployment was performed or verified in this workspace. A real persistent PostgreSQL endpoint with valid TLS, public HTTPS/reverse proxy, SMTP relay, and protected encryption/rate-limit secrets must be provisioned before external access.
- Backups, restore drills, SMTP delivery, certificate renewal, DNS, firewalling, proxy header rewriting, monitoring/alert routing and secret rotation are operator responsibilities; this repository does not provision or run paid services for them.
- The app exposes health checks and structured logs, but has no metrics dashboard, distributed tracing or automated alerting.
- Agent execution remains synchronous and bounded to a single provider turn plus one optional final response. Cancellation cannot interrupt a provider request already in flight; it prevents a pending local action from taking effect. External registered tools are descriptive only. The only executable tool is the local task note action.
- Provider/API usage is billed by the provider to the workspace customer. No Watchtower-funded usage or provider service is included.
- Production request limiting uses the app's trusted proxy-provided `X-Real-IP`; direct public access to the app or a proxy that forwards client-supplied values would invalidate IP limits. Keep the app network private behind the proxy.

## Early access and beta operations

- Signed-out visitors see the public early-access page at `/`; signed-in members continue to see the existing workspace dashboard. Applications collect a name, email, developer background and intended use case, with email uniqueness, validation, and IP/email request limits.
- Beta administrators are identified by the server-side `BETA_ADMIN_EMAILS` allowlist. Application review, feedback review and product analytics require a verified account on that list; regular users do not receive admin links or server actions.
- Workspace feedback is tied to its submitting user and workspace. Beta analytics count real account rows, approved requests, accepted invitations, workspace events, agents, tasks, executions and login events. Registrations are distinct from active/returning users. Returning-user tracking starts with Stage 9 login events; older sessions are not backfilled.
- The first workspace setup includes a short guide to BYOK provider connections, agents, policies, approvals and execution limits. Visual workflow design and manually triggered agent automations are available; external tool execution, scheduled/event dispatch and Watchtower-hosted cloud execution are not available.
- Support contact shown to applicants: `hello@watchtower.ai`. Replace this address with a monitored mailbox before external beta access. Publish reviewed privacy and terms pages before collecting real applications; the current product does not yet provide those legal documents.
- No billing or payment processing is included. No paid product service is required by this implementation.

## Stage 10: workflows and cloud foundation

- `/workflows` provides a responsive node canvas with manual trigger, agent, registered tool, condition, approval and finish nodes. Users can add, connect, configure, drag, zoom, pan and remove nodes, save drafts and publish validated definitions. Starter manual-run, approval-gate and priority-branch templates are included. The canvas uses SVG and native browser events; no graph package is required.
- Workflow definitions are stored in PostgreSQL with workspace-scoped reads and writes. Server validation checks size, node and edge limits, unique identifiers, legal node types, references, cycles, reachability, condition branches, finish paths and approval-gate placement. Publishing checks active workspace agent references and registered tool references.
- `/automations` supports manually triggered runs from published workflows. A run captures the workflow version and snapshot, is idempotent, checks that the selected task is pending/draft and assigned to the workflow agent, and records its result in workspace events. Agent actions call the existing Stage 7 execution service, which owns provider credentials, policy decisions, approvals and action execution. Workflow approval nodes use the existing authorization engine and Approval Center; before resuming, Watchtower rechecks current policy and reuses an approval only when its policy-version snapshot is unchanged. A newly restrictive policy blocks the run, and a changed Review policy asks for renewed approval. Stage 7 then performs its own authorization checks for each proposed tool action.
- Simple conditions branch on exact task priority, status or title values. Manual automation execution supports one agent step and one approval checkpoint. Registered tool nodes can be designed and validated, but automations containing them are rejected because no external tool adapter has an execution method. The `ExecutableToolAdapter` contract requires input/output validation and a workspace, agent and task execution context; no implementation is registered. Existing integration registrations and OpenAI BYOK remain in place.
- `/deployments` stores workspace-scoped Draft records and bounded resource requests. `lib/cloud-runtime.ts` defines the future runtime adapter contract, and its adapter registry is empty. Administrators can store a workspace hosted-execution preference, but effective hosted execution stays disabled and there is no path to mark a deployment Active or report cloud usage without a real runtime.
- Migrations `0010`–`0012` add workflows, automations, run history, deployment configuration and cleanup-safe workspace foreign keys. They are forward-only migrations and use the existing migration checksum and advisory-lock mechanism. Run `pnpm db:migrate` and then `pnpm test:stage10` for local Stage 10 verification.

### Stage 10 limitations

- Event and scheduled trigger types are reserved in the schema only. There is no dispatcher, scheduler or background worker for them; the UI and service accept manual triggers only.
- A manual automation runs synchronously inside the server action. There is no durable worker recovery loop for a process crash between marking a run active and completing it. Do not treat this as a production job queue.
- External business tool execution is disabled. Registered tool metadata is referenceable in a workflow, but cannot be invoked. There is no shell, arbitrary code or unrestricted network tool.
- Hosted compute is not provisioned. Deployment records stay in Draft; no Watchtower cloud runtime, isolation boundary, autoscaling, billing, storage service or deployment operations exist. Future hosted execution requires an implemented and reviewed `CloudRuntimeAdapter`, persistent infrastructure, an operator enablement path, observability and a real production security review.
- A workflow approval requires a workspace policy rule that returns Review for its configured action. Missing, blocked or ambiguous policy decisions fail closed.
- The public trial still needs persistent TLS-enabled PostgreSQL, public HTTPS and trusted proxy configuration, a protected rate-limit secret, backups and legal/privacy review. SMTP and provider encryption keys are optional unless those features are enabled.

## Stages 11–14: public experience, security findings and private demo

- Stage 11 adds the shared Midnight Ink, Porcelain and Electric Cobalt palette, keyboard focus treatment, reduced motion and public routes `/product`, `/demo`, `/how-it-works`, `/security-architecture`, `/docs`, `/about`, `/privacy` and `/terms`. Privacy and terms still require legal review. Public pages distinguish available, limited and unavailable features; the signed-in dashboard stays behind existing session checks. Browser checks confirmed the public landing page at 1440px and 390px with no horizontal overflow, and the mobile login form at 390px. Other authenticated page layouts have responsive CSS but were not individually browser-checked at every breakpoint.
- The public developer docs describe the real, narrow Stage 13 endpoint: `POST /api/agent-gateway/evaluate` with an issued bearer credential, a UUID `requestId`, and an action name. It records and returns the existing policy decision and replays an idempotent request. It is not an MCP transport, tool proxy or execution path. No remote agent is technically forced to honor a decision, and Watchtower does not claim universal external-agent compatibility. Do not send sensitive tool arguments to this endpoint.
- `/demo` is a public, read-only page containing static sample descriptions and events. It does not query or write the database. `/test-lab` creates a separately labelled `is_demo` workspace for any signed-in user, seeds a synthetic agent, task and three-outcome policy, then requests real policy decisions through the existing security engine. REVIEW creates a real approval record in that demo workspace. The Test Lab never executes an external action. Demo workspaces are excluded from beta usage counts.
- External agent credentials are high-entropy one-time secrets stored as SHA-256 token digests. The endpoint validates request shape, checks that the issuing user remains a workspace member and that the agent remains active, records decisions in the existing authorization/event tables, and does not expose credentials from list operations. Credential issuance/revocation is owner-only. This is a decision API only, not an execution boundary for third-party agents.
- Stage 15 adds forced RLS to all 25 inventoried workspace tables and dedicated RLS for sessions, beta applications and audit records. A two-user test passes against `watchtower_app`: guessed-ID reads, updates and deletes return no rows, cross-workspace inserts and execution starts fail, and approvals, credentials, integrations, executions, workflows, automation runs and deployment records remain isolated. It also checks missing scope and pool reuse. Migration `0019` removed default CRUD grants for future tables. The historical reported data exposure still cannot be reconstructed because this workspace has no Git metadata or incident logs; the test demonstrates current controls, not the historical incident's cause or complete remediation.
- There is no real cloud runtime or MCP-compatible proxy. The deployment lifecycle remains non-running without provisioned infrastructure. This repository has not been publicly deployed.

### Stage 11–14 verification

Run the full local verification set after migrations: `pnpm exec tsc --noEmit`, `pnpm test:auth`, `pnpm test:stage3` through `pnpm test:stage11-14`, `pnpm test:stage8-runtime`, `pnpm test:stage15`, `pnpm db:migrate`, and `pnpm build`. Legacy Stage 3–14 scripts need a local fixture-capable database connection for their direct test setup; they do not prove RLS. Stage 15 separately verifies catalog flags and exercises RLS with two users using the actual non-owner app role. Set `STAGE15_API_BASE_URL` to a running local app URL to include the real gateway HTTP request.

### Public trial readiness

The public demo route is static and read-only; it does not require PostgreSQL. Account signup, login and workspaces do require the existing PostgreSQL schema and restricted app role. The code no longer gates trial signup/workspace creation on email verification, Early Access approval, SMTP or admin invitations. External registered-tool execution and MCP transport are not implemented; the decision endpoint cannot force a remote agent to obey Watchtower. The RLS GUC context is not resistant to arbitrary SQL execution as `watchtower_app`, and user/auth-token tables do not have user-level RLS. The historical incident cannot be reconstructed. Neon/Vercel database configuration and migration state have not been verified from this checkout. Terms and privacy content remain drafts that need review before broad public access.

Before sharing the public trial widely, verify that Neon has migrations `0001`–`0019`, that Vercel `DATABASE_URL` uses the restricted `watchtower_app` role over verified TLS, set `APP_URL`, `RATE_LIMIT_SECRET` and the required proxy setting, and confirm `/api/health` reports `ok`. Do not run migrations until database state and backups are reviewed. Keep the known SQL-injection/GUC trust limitation in view and complete legal/privacy review.
