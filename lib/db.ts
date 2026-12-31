import "server-only";
import { Pool, type QueryResultRow } from "pg";
import { currentDatabaseScope } from "@/lib/db-scope";

const globalForPg = globalThis as typeof globalThis & { watchtowerPool?: Pool; watchtowerPoolShutdownHooks?: boolean };

const pool = globalForPg.watchtowerPool ?? new Pool({
  connectionString: process.env.DATABASE_URL,
  // Always verify the Neon TLS certificate and hostname in production.
  // This is enforced even when the provider URL uses sslmode=require.
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

if (process.env.NODE_ENV !== "production") globalForPg.watchtowerPool = pool;

if (!globalForPg.watchtowerPoolShutdownHooks) {
  const closePool = () => { void pool.end().catch(() => {}); };
  process.once("SIGTERM", closePool);
  process.once("SIGINT", closePool);
  globalForPg.watchtowerPoolShutdownHooks = true;
}

async function setTransactionScope(client: import("pg").PoolClient, scope: ReturnType<typeof currentDatabaseScope>) {
  if (!scope) return;
  await client.query(
    `SELECT set_config('watchtower.user_id',$1,true),
            set_config('watchtower.workspace_id',$2,true),
            set_config('watchtower.session_token_hash',$3,true),
            set_config('watchtower.provisioning_user_id',$4,true),
            set_config('watchtower.invitation_token_hash',$5,true),
            set_config('watchtower.external_token_hash',$6,true),
            set_config('watchtower.beta_admin_user_id',$7,true)`,
    [scope.userId ?? "", scope.workspaceId ?? "", scope.sessionTokenHash ?? "", scope.provisioningUserId ?? "", scope.invitationTokenHash ?? "", scope.externalTokenHash ?? "", scope.betaAdminUserId ?? ""],
  );
}

export const db = {
  async query<T extends QueryResultRow = any>(text: string, values?: any[]) {
    const scope = currentDatabaseScope();
    if (!scope) return pool.query<T>(text, values);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await setTransactionScope(client, scope);
      const result = await client.query<T>(text, values);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  },
  async connect() {
    const client = await pool.connect();
    const scope = currentDatabaseScope();
    return new Proxy(client, {
      get(target, property, receiver) {
        if (property !== "query") return Reflect.get(target, property, receiver);
        return async (...args: Parameters<typeof target.query>) => {
          const sql = typeof args[0] === "string" ? args[0].trim().toUpperCase() : "";
          const result = await target.query(...args);
          if (sql === "BEGIN" && scope) {
            await setTransactionScope(target, scope);
          }
          return result;
        };
      },
    });
  },
  end() { return pool.end(); },
};
