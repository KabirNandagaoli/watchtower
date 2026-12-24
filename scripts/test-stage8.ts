import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

async function main() {
  try {
    const envText = await readFile(new URL("../.env.local", import.meta.url), "utf8");
    for (const line of envText.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
    }
  } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be configured before running test:stage8.");
  const previousNodeEnv = process.env.NODE_ENV;
  const testEnv = process.env as Record<string, string | undefined>;
  testEnv.NODE_ENV = "production";
  process.env.RATE_LIMIT_SECRET = randomBytes(32).toString("base64");
  process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  const { db } = await import("../lib/db");
  const { validateProductionEnvironment, productionReadiness } = await import("../lib/production-config");
  const { enforceRateLimit } = await import("../lib/rate-limit");
  const { writeLog } = await import("../lib/logger");
  const { sessionCookieOptions } = await import("../lib/session");
  const subject = `private-rate-limit-subject-${Date.now()}`;
  const bucketHash = createHmac("sha256", process.env.RATE_LIMIT_SECRET!).update(`stage8.test\0${subject}`).digest("hex");
  try {
    process.env.DATABASE_URL = "postgresql://user@db.example.test/watchtower?sslmode=verify-full";
    process.env.APP_URL = "https://watchtower.example.test";
    process.env.SMTP_HOST = "smtp.example.test";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_FROM = "Watchtower <watchtower@example.test>";
    process.env.TRUST_PROXY_HEADERS = "true";
    process.env.BETA_ADMIN_EMAILS = "beta-admin@example.test";
    process.env.BETA_ACCESS_MODE = "true";
    assert.deepEqual(validateProductionEnvironment(), [], "all configured production variables pass validation");
    assert.deepEqual(Object.values(productionReadiness()), [true]);
    assert.equal(sessionCookieOptions.secure, true, "production sessions use Secure cookies");
    assert.equal(sessionCookieOptions.httpOnly, true, "production sessions are not accessible to browser scripts");
    assert.equal(sessionCookieOptions.sameSite, "lax");
    process.env.INTEGRATION_ENCRYPTION_KEY = "bad";
    assert.ok(validateProductionEnvironment().some((problem) => problem.includes("INTEGRATION_ENCRYPTION_KEY")), "weak integration encryption key blocks production startup");
    process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    process.env.DATABASE_URL = "postgresql://user@db.example.test/watchtower";
    assert.ok(validateProductionEnvironment().some((problem) => problem.includes("sslmode=verify-full")), "unencrypted or unverified production database URL is rejected");
    process.env.DATABASE_URL = "postgresql://user@db.example.test/watchtower?sslmode=verify-full";

    await enforceRateLimit("stage8.test", subject, 2, 3600);
    await enforceRateLimit("stage8.test", subject, 2, 3600);
    await assert.rejects(() => enforceRateLimit("stage8.test", subject, 2, 3600), /Request limit reached/);
    const row = await db.query<{ bucket_hash: string; request_count: number }>("SELECT bucket_hash, request_count FROM request_rate_limits ORDER BY updated_at DESC LIMIT 1");
    assert.equal(row.rows[0].bucket_hash.length, 64, "rate-limit identifiers are stored as HMAC digests");
    assert.equal(row.rows[0].request_count, 3);
    assert.ok(!JSON.stringify(row.rows).includes(subject), "raw identity values are not persisted in rate-limit rows");

    const originalInfo = console.info;
    let logged = "";
    console.info = (message?: unknown) => { logged = String(message); };
    try { writeLog("info", "stage8.test", { operation: "test", code: "safe", email: "private@example.test", token: "private-token", apiKey: "sk-private" }); }
    finally { console.info = originalInfo; }
    assert.ok(logged.includes("stage8.test"));
    assert.ok(!logged.includes("private@example.test") && !logged.includes("private-token") && !logged.includes("sk-private"), "structured logs discard unapproved fields");

    console.log("Stage 8 infrastructure checks passed: production environment validation, TLS and encryption guards, hashed PostgreSQL rate limiting, and structured-log field filtering.");
  } finally {
    await db.query("DELETE FROM request_rate_limits WHERE bucket_hash = $1", [bucketHash]);
    await db.end();
    if (previousNodeEnv === undefined) delete testEnv.NODE_ENV;
    else testEnv.NODE_ENV = previousNodeEnv;
  }
}

void main();
