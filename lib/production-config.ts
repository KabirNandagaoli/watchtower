import "server-only";

export function validateProductionEnvironment() {
  const problems: string[] = [];
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) problems.push("DATABASE_URL is required.");
  else {
    try {
      const url = new URL(databaseUrl);
      if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") problems.push("DATABASE_URL must use PostgreSQL.");
      if (!["verify-full", "require"].includes(url.searchParams.get("sslmode") ?? "")) problems.push("Production DATABASE_URL must enable TLS; certificate and hostname verification are enforced by the application pool.");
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
  if (!process.env.RATE_LIMIT_SECRET || Buffer.byteLength(process.env.RATE_LIMIT_SECRET, "utf8") < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 bytes.");
  if ((process.env.RATE_LIMIT_SECRET ?? "").trim().length < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 characters.");
  const actionApprovalSecret = process.env.ACTION_APPROVAL_SECRET ?? "";
  if (Buffer.byteLength(actionApprovalSecret, "utf8") < 32 || actionApprovalSecret.trim().length < 32) problems.push("ACTION_APPROVAL_SECRET must contain at least 32 bytes and 32 non-whitespace characters.");
  if (process.env.TRUST_PROXY_HEADERS !== "true") problems.push("Set TRUST_PROXY_HEADERS=true only when a trusted reverse proxy overwrites X-Real-IP before forwarding requests.");
  return problems;
}

export function productionReadiness() {
  return { environmentConfigured: validateProductionEnvironment().length === 0 };
}

export function productionConfigurationChecks() {
  const databaseUrl = process.env.DATABASE_URL;
  let databaseValid = false;
  let databaseSsl = false;
  if (databaseUrl) {
    try {
      const url = new URL(databaseUrl);
      databaseValid = url.protocol === "postgres:" || url.protocol === "postgresql:";
      databaseSsl = ["verify-full", "require"].includes(url.searchParams.get("sslmode") ?? "");
    } catch { /* Return boolean diagnostics only. */ }
  }

  const appUrl = process.env.APP_URL;
  let appUrlValid = false;
  if (appUrl) {
    try {
      const url = new URL(appUrl);
      appUrlValid = url.protocol === "https:" && !url.username && !url.password &&
        !url.search && !url.hash && url.pathname === "/";
    } catch { /* Return boolean diagnostics only. */ }
  }

  const secret = process.env.RATE_LIMIT_SECRET ?? "";
  const actionApprovalSecret = process.env.ACTION_APPROVAL_SECRET ?? "";
  return {
    database_url: databaseValid,
    database_ssl: databaseSsl,
    app_url: appUrlValid,
    rate_limit_secret: secret.length >= 32 && secret.trim().length >= 32,
    action_approval_secret: Buffer.byteLength(actionApprovalSecret, "utf8") >= 32 && actionApprovalSecret.trim().length >= 32,
    trusted_proxy: process.env.TRUST_PROXY_HEADERS === "true",
  };
}

