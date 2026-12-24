import "server-only";
import { db } from "@/lib/db";
import { createOpaqueToken, hashPassword, hashToken, verifyPassword } from "@/lib/security";
import { sendAuthEmail } from "@/lib/email";

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;

function absoluteUrl(path: string) {
  return new URL(path, process.env.APP_URL ?? "http://127.0.0.1:3000").toString();
}

export async function issueAuthToken(userId: string, purpose: "verify_email" | "reset_password", lifetimeMs: number) {
  const token = createOpaqueToken();
  await db.query("DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = $2", [userId, purpose]);
  await db.query("INSERT INTO auth_tokens(user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, $4)", [userId, purpose, hashToken(token), new Date(Date.now() + lifetimeMs)]);
  return token;
}

export async function sendVerificationEmail(userId: string, email: string, returnTo?: string) {
  const token = await issueAuthToken(userId, "verify_email", 24 * 60 * 60 * 1000);
  const next = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? `&next=${encodeURIComponent(returnTo)}` : "";
  const link = absoluteUrl(`/verify-email?token=${encodeURIComponent(token)}${next}`);
  await sendAuthEmail({ to: email, subject: "Verify your Watchtower email", text: `Verify your email to continue setting up Watchtower:\n\n${link}\n\nThis link expires in 24 hours.` });
  return token;
}

export async function sendPasswordResetEmail(userId: string, email: string) {
  const token = await issueAuthToken(userId, "reset_password", 60 * 60 * 1000);
  const link = absoluteUrl(`/reset-password?token=${encodeURIComponent(token)}`);
  await sendAuthEmail({ to: email, subject: "Reset your Watchtower password", text: `Choose a new Watchtower password:\n\n${link}\n\nThis link expires in one hour.` });
  return token;
}

export { hashPassword, hashToken, verifyPassword };
