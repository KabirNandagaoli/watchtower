import "server-only";
import { integrationEncryptionIsConfigured } from "@/lib/integrations/credential-crypto";

export function validateProductionEnvironment() {
  const problems: string[] = [];
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) problems.push("DATABASE_URL is required.");
  else {
    try {
      const url = new URL(databaseUrl);
      if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") problems.push("DATABASE_URL must use PostgreSQL.");
      if (url.searchParams.get("sslmode") !== "verify-full") problems.push("Production DATABASE_URL must set sslmode=verify-full.");
    } catch { problems.push("DATABASE_URL must be a valid PostgreSQL URL."); }
  }
  const appUrl = process.env.APP_URL;
  if (!appUrl) problems.push("APP_URL is required.");
  else {
    try {
      const url = new URL(appUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") problems.push("Production APP_URL must be a public HTTPS origin without credentials, path, query or fragment.");
    } catch { problems.push("APP_URL must be a valid HTTPS URL."); }
  }
  if (!integrationEncryptionIsConfigured()) problems.push("INTEGRATION_ENCRYPTION_KEY must be a valid 32-byte base64 or hex key.");
  if (!process.env.RATE_LIMIT_SECRET || Buffer.byteLength(process.env.RATE_LIMIT_SECRET, "utf8") < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 bytes.");
  if ((process.env.RATE_LIMIT_SECRET ?? "").trim().length < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 characters.");
  if (!process.env.SMTP_HOST?.trim()) problems.push("SMTP_HOST is required in production.");
  const port = Number(process.env.SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push("SMTP_PORT must be a valid port number.");
  if (!process.env.SMTP_FROM?.trim()) problems.push("SMTP_FROM is required in production.");
  if (Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD)) problems.push("SMTP_USER and SMTP_PASSWORD must be configured together.");
  if (process.env.TRUST_PROXY_HEADERS !== "true") problems.push("Set TRUST_PROXY_HEADERS=true only when a trusted reverse proxy overwrites X-Real-IP before forwarding requests.");
  const betaAdmins = (process.env.BETA_ADMIN_EMAILS ?? "").split(",").map((email) => email.trim()).filter(Boolean);
  if (!betaAdmins.length || betaAdmins.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) problems.push("BETA_ADMIN_EMAILS must contain one or more comma-separated administrator email addresses.");
  if (process.env.BETA_ACCESS_MODE !== "true") problems.push("BETA_ACCESS_MODE must be true in production so unapproved accounts cannot create workspaces.");
  return problems;
}

export function productionReadiness() {
  return { environmentConfigured: validateProductionEnvironment().length === 0 };
}
