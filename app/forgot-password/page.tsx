import Link from "next/link";
import { requestPasswordResetAction } from "@/app/auth/actions";
import { AuthLayout } from "@/components/auth/auth-layout";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const { error, sent } = await searchParams;
  return <AuthLayout mode="login" showSwitch={false}>
    <p className="eyebrow">ACCOUNT RECOVERY</p>
    <h2>Forgot your password?</h2>
    <p className="auth-intro">Enter the email address associated with your Watchtower account. We'll send a secure reset link if an account matches.</p>
    {sent && <p className="auth-message" role="status">If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.</p>}
    {error === "invalid" && <p className="auth-message" role="alert">Enter a valid email address and try again.</p>}
    {error === "rate-limited" && <p className="auth-message" role="alert">Too many requests. Please wait before trying again.</p>}
    {error === "delivery" && <p className="auth-message" role="alert">We couldn't send the reset email right now. Please try again later.</p>}
    <form action={requestPasswordResetAction}>
      <label className="field-label">Work email<input className="text-input" type="email" name="email" autoComplete="email" maxLength={254} placeholder="you@company.com" required /></label>
      <button className="button button-primary auth-submit" type="submit">Send reset link<span aria-hidden="true">↗</span></button>
    </form>
    <p className="auth-switch"><Link href="/login">Return to sign in</Link></p>
  </AuthLayout>;
}
