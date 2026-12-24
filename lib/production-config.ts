import "server-only";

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
  if (!process.env.RATE_LIMIT_SECRET || Buffer.byteLength(process.env.RATE_LIMIT_SECRET, "utf8") < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 bytes.");
  if ((process.env.RATE_LIMIT_SECRET ?? "").trim().length < 32) problems.push("RATE_LIMIT_SECRET must contain at least 32 characters.");
  if (process.env.TRUST_PROXY_HEADERS !== "true") problems.push("Set TRUST_PROXY_HEADERS=true only when a trusted reverse proxy overwrites X-Real-IP before forwarding requests.");
  return problems;
}

export function productionReadiness() {
  return { environmentConfigured: validateProductionEnvironment().length === 0 };
}
