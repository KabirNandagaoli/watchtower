import Link from "next/link";
import { requestPasswordResetAction } from "@/app/auth/actions";
import { AuthLayout } from "@/components/auth/auth-layout";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { sent, error } = await searchParams;
  return <AuthLayout mode="login" showSwitch={false}>
    <p className="eyebrow">ACCOUNT RECOVERY</p>
    <h2>Reset your password</h2>
    <p className="auth-intro">Enter your work email and we’ll send you a secure reset link.</p>
    {sent && <p className="auth-message" role="status">If an account exists for this email, a reset link is on its way.</p>}
    {error === "rate-limited" && <p className="auth-message" role="alert">Too many reset requests were made. Wait a little and try again.</p>}
    <form action={requestPasswordResetAction}>
      <label className="field-label">Work email<input className="text-input" type="email" name="email" placeholder="you@company.com" autoComplete="email" maxLength={254} required /></label>
      <button className="button button-primary auth-submit" type="submit">Send reset link<span aria-hidden="true">↗</span></button>
    </form>
    <p className="auth-switch"><Link href="/login">Return to sign in</Link></p>
  </AuthLayout>;
}
