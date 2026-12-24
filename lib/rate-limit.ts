import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { isIP } from "node:net";
import { db } from "@/lib/db";

export class RateLimitExceeded extends Error {
  constructor() { super("Request limit reached. Wait briefly and try again."); this.name = "RateLimitExceeded"; }
}

export async function getRequestAddress() {
  const incoming = await headers();
  const value = incoming.get("x-real-ip")?.trim() ?? "";
  return isIP(value) ? value : "unknown";
}

export async function enforceRequestRateLimit(scope: string, subject: string, limit: number, windowSeconds: number, ipLimit = 60) {
  const address = await getRequestAddress();
  await enforceRateLimit(`${scope}.ip`, address, ipLimit, windowSeconds);
  await enforceRateLimit(`${scope}.subject`, subject, limit, windowSeconds);
}

export async function enforceRateLimit(scope: string, subject: string, limit: number, windowSeconds: number) {
  if (!/^[a-z0-9_.:-]{1,80}$/i.test(scope) || !subject || subject.length > 320 || !Number.isInteger(limit) || limit < 1 || !Number.isInteger(windowSeconds) || windowSeconds < 1) throw new Error("Invalid rate-limit parameters.");
  const key = process.env.RATE_LIMIT_SECRET ?? process.env.INTEGRATION_ENCRYPTION_KEY ?? "watchtower-local-only-rate-limit-key";
  const hash = createHmac("sha256", key).update(`${scope}\0${subject}`).digest("hex");
  const result = await db.query<{ request_count: number }>(
    `INSERT INTO request_rate_limits(bucket_hash, window_started_at, request_count)
     VALUES ($1, now(), 1)
     ON CONFLICT (bucket_hash) DO UPDATE SET
       request_count = CASE WHEN request_rate_limits.window_started_at + ($2 * interval '1 second') <= now() THEN 1 ELSE request_rate_limits.request_count + 1 END,
       window_started_at = CASE WHEN request_rate_limits.window_started_at + ($2 * interval '1 second') <= now() THEN now() ELSE request_rate_limits.window_started_at END,
       updated_at = now()
     RETURNING request_count`, [hash, windowSeconds]);
  if (Math.random() < 0.01) await db.query("DELETE FROM request_rate_limits WHERE window_started_at < now() - interval '7 days'");
  if (result.rows[0].request_count > limit) throw new RateLimitExceeded();
}
