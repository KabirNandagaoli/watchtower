import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { productionConfigurationChecks, productionReadiness } from "@/lib/production-config";
import { enforceRateLimit, getRequestAddress, RateLimitExceeded } from "@/lib/rate-limit";
import { writeLog } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeErrorCode(error: unknown) {
  if (typeof error !== "object" || error === null || !("code" in error)) return "unknown";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_]{1,80}$/.test(code) ? code : "unknown";
}

export async function GET() {
  try { await enforceRateLimit("api.health", await getRequestAddress(), 120, 60); }
  catch (error) {
    if (error instanceof RateLimitExceeded) return NextResponse.json({ status: "rate_limited" }, { status: 429, headers: { "Cache-Control": "no-store, max-age=0" } });
    writeLog("error", "health.rate_limit_unavailable", { component: "health", operation: "rate_limit", code: safeErrorCode(error) });
    return NextResponse.json({ status: "unavailable", checks: { database: "unavailable" } }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  try {
    const security = await db.query<{ role_ok: boolean; isolation_ok: boolean }>(
      `WITH required_tables(name) AS (SELECT unnest(ARRAY[
        'workspaces','workspace_memberships','workspace_events','workspace_jobs','workspace_invitations','workspace_feedback','workspace_runtime_settings',
        'agents','tasks','task_notes','security_policies','security_policy_versions','policy_agent_assignments','authorization_decisions','approval_requests',
        'provider_connections','workspace_tools','agent_executions','execution_actions','workflows','automations','automation_runs','cloud_deployments',
        'external_agent_credentials','agent_gateway_requests','god_workspace_settings','god_decisions','early_access_applications','admin_audit_events'
      ])), table_status AS (
        SELECT required_tables.name, c.oid IS NOT NULL AS exists,
               c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
               pg_get_userbyid(c.relowner) = current_user AS owned_by_app
        FROM required_tables LEFT JOIN pg_class c ON c.relname=required_tables.name
          AND c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
      )
      SELECT (NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb
              AND NOT has_schema_privilege(current_user,'public','CREATE')) AS role_ok,
             (bool_and(t.exists AND t.enabled AND t.forced AND NOT t.owned_by_app)) AS isolation_ok
      FROM pg_roles r CROSS JOIN table_status t WHERE r.rolname=current_user GROUP BY r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb`);
    const databaseRoleReady = Boolean(security.rows[0]?.role_ok && security.rows[0]?.isolation_ok);
    const configuration = productionConfigurationChecks();
    const ready = productionReadiness();
    const enforceProductionConfiguration = process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production");
    const misconfigured = !databaseRoleReady || (enforceProductionConfiguration && !ready.environmentConfigured);
    return NextResponse.json({
      status: misconfigured ? "not_ready" : "ok",
      checks: {
        database: "ok",
        database_role: databaseRoleReady ? "restricted" : "invalid",
        tenant_rls: security.rows[0]?.isolation_ok ? "enabled_and_forced" : "invalid",
        configuration: enforceProductionConfiguration ? (ready.environmentConfigured ? "ok" : "incomplete") : "not_required_for_preview",
        configuration_details: configuration,
      },
    }, { status: misconfigured ? 503 : 200, headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    writeLog("error", "health.database_unavailable", { component: "health", operation: "database_probe", code: safeErrorCode(error) });
    return NextResponse.json({ status: "unavailable", checks: { database: "unavailable" } }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}
