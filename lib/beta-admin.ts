import "server-only";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/session";
import { isBetaAdmin } from "@/lib/beta-admin-policy";

export { isBetaAdmin } from "@/lib/beta-admin-policy";

export async function requireBetaAdmin() {
  const session = await getCurrentSession();
  if (!session || !session.user.emailVerified || !isBetaAdmin(session.user.email)) redirect("/");
  return session;
}
