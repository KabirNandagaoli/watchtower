import "server-only";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword, hashToken, sendVerificationEmail, sendPasswordResetEmail } from "@/lib/auth";
import { createOpaqueToken, SESSION_MAX_AGE } from "@/lib/security";
import { withDatabaseScope } from "@/lib/db-scope";

export async function registerUser(name: string, email: string, password: string, returnTo?: string) {
  const passwordHash = await hashPassword(password);
  const result = await db.query<{ id: string }>(
    "INSERT INTO users(name, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT(email) DO NOTHING RETURNING id",
    [name, email, passwordHash],
  );
  const user = result.rows[0];
  if (!user) return null;
  const verificationToken = await sendVerificationEmail(user.id, email, returnTo);
  return { id: user.id, verificationToken };
}

export async function checkCredentials(email: string, password: string) {
  const result = await db.query<{ id: string; password_hash: string; email_verified_at: Date | null }>(
    "SELECT id, password_hash, email_verified_at FROM users WHERE email = $1",
    [email],
  );
  const user = result.rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) return { status: "invalid" as const };
  if (!user.email_verified_at) return { status: "unverified" as const, userId: user.id };
  return { status: "verified" as const, userId: user.id };
}

export async function verifyEmailToken(token: string) {
  const sessionToken = createOpaqueToken();
  return withDatabaseScope({}, async () => {
  const client = await db.connect();
  let userId: string | undefined;
  let sessionId: string | undefined;
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'verify_email' AND used_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [hashToken(token)],
    );
    const authToken = result.rows[0];
    if (authToken) {
      userId = authToken.user_id;
      await client.query("SELECT set_config('watchtower.user_id',$1,true)", [userId]);
      await client.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1", [userId]);
      await client.query("UPDATE auth_tokens SET used_at = now() WHERE id = $1", [authToken.id]);
      const membership = await client.query<{ workspace_id: string }>("SELECT workspace_id FROM workspace_memberships WHERE user_id = $1 ORDER BY created_at, workspace_id LIMIT 1", [userId]);
      const session = await client.query<{ id: string }>(
        "INSERT INTO sessions(user_id, active_workspace_id, token_hash, expires_at) VALUES ($1, $2, $3, $4) RETURNING id",
        [userId, membership.rows[0]?.workspace_id ?? null, hashToken(sessionToken), new Date(Date.now() + SESSION_MAX_AGE * 1000)],
      );
      sessionId = session.rows[0].id;
    }
    await client.query(userId ? "COMMIT" : "ROLLBACK");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return userId && sessionId ? { userId, sessionId, sessionToken } : null;
  });
}

export async function requestPasswordReset(email: string) {
  const result = await db.query<{ id: string }>("SELECT id FROM users WHERE email = $1 AND email_verified_at IS NOT NULL", [email]);
  if (!result.rows[0]) return null;
  return sendPasswordResetEmail(result.rows[0].id, email);
}

export async function resetPasswordWithToken(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  const client = await db.connect();
  let reset = false;
  try {
    await client.query("BEGIN");
    const found = await client.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'reset_password' AND used_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [hashToken(token)],
    );
    if (found.rows[0]) {
      const { id, user_id: userId } = found.rows[0];
      await client.query("SELECT set_config('watchtower.user_id',$1,true)", [userId]);
      await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, userId]);
      await client.query("UPDATE auth_tokens SET used_at = now() WHERE id = $1", [id]);
      await client.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
      reset = true;
    }
    await client.query(reset ? "COMMIT" : "ROLLBACK");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return reset;
}
