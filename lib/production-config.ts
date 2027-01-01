import "server-only";

export type ProductionConfigurationChecks = {
  database_url: boolean;
  database_ssl: boolean;
  app_url: boolean;
  rate_limit_secret: boolean;
  action_approval_secret: boolean;
  trusted_proxy: boolean;
};

export function productionConfigurationChecks(): ProductionConfigurationChecks {
  const databaseUrl = process.env.DATABASE_URL;
  let databaseValid = false;
  let databaseSsl = false;
  if (databaseUrl) {
    try {
      const url = new URL(databaseUrl);
      databaseValid = url.protocol === "postgres:" || url.protocol === "postgresql:";
      databaseSsl = url.searchParams.get("sslmode") === "verify-full";
    } catch { /* Keep diagnostics boolean-only. */ }
  }

  const appUrl = process.env.APP_URL;
  let appUrlValid = false;
  if (appUrl) {
    try {
      const url = new URL(appUrl);
      appUrlValid = url.protocol === "https:" && !url.username && !url.password &&
        !url.search && !url.hash && url.pathname === "/";
    } catch { /* Keep diagnostics boolean-only. */ }
  }

  const secret = process.env.RATE_LIMIT_SECRET ?? "";
  const actionApprovalSecret = process.env.ACTION_APPROVAL_SECRET ?? "";
  return {
    database_url: databaseValid,
    database_ssl: databaseSsl,
    app_url: appUrlValid,
    rate_limit_secret: Buffer.byteLength(secret, "utf8") >= 32 && secret.trim().length >= 32,
    action_approval_secret: Buffer.byteLength(actionApprovalSecret, "utf8") >= 32 && actionApprovalSecret.trim().length >= 32,
    trusted_proxy: process.env.TRUST_PROXY_HEADERS === "true",
  };
}

export function validateProductionEnvironment() {
  const checks = productionConfigurationChecks();
  const problems: string[] = [];
  if (!checks.database_url) problems.push("DATABASE_URL must be a valid PostgreSQL URL.");
  if (checks.database_url && !checks.database_ssl) problems.push("Production DATABASE_URL must set sslmode=verify-full.");
  if (!checks.app_url) problems.push("APP_URL must be a public HTTPS origin without credentials, path, query or fragment.");
  if (!checks.rate_limit_secret) problems.push("RATE_LIMIT_SECRET must contain at least 32 bytes and 32 non-whitespace characters.");
  if (!checks.action_approval_secret) problems.push("ACTION_APPROVAL_SECRET must contain at least 32 bytes and 32 non-whitespace characters.");
  if (!checks.trusted_proxy) problems.push("Set TRUST_PROXY_HEADERS=true only when a trusted reverse proxy overwrites X-Real-IP before forwarding requests.");
  return problems;
}

export function productionReadiness() {
  return { environmentConfigured: validateProductionEnvironment().length === 0 };
}
