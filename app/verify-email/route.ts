import { NextResponse } from "next/server";
import { verifyEmailToken } from "@/lib/auth-service";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";
import { enforceRequestRateLimit, RateLimitExceeded } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  if (!token || token.length > 128) return NextResponse.redirect(new URL("/login?error=link-expired", url));
  try { await enforceRequestRateLimit("auth.verify", token, 10, 900, 30); }
  catch (error) {
    if (error instanceof RateLimitExceeded) return NextResponse.redirect(new URL("/login?error=rate-limited", url));
    throw error;
  }

  const verification = await verifyEmailToken(token);
  const requestedNext = url.searchParams.get("next") ?? "";
  const next = requestedNext.startsWith("/") && !requestedNext.startsWith("//") ? requestedNext : "/onboarding";
  const response = NextResponse.redirect(new URL(verification ? next : "/login?error=link-expired", url));
  if (verification) response.cookies.set(SESSION_COOKIE, verification.sessionToken, sessionCookieOptions);
  return response;
}
