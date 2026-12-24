import "server-only";

export function isBetaAdmin(email: string) {
  const admins = (process.env.BETA_ADMIN_EMAILS ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  return admins.includes(email.toLowerCase());
}
