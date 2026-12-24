import Link from "next/link";
import { resetPasswordAction } from "@/app/auth/actions";
import { AuthLayout } from "@/components/auth/auth-layout";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return <AuthLayout mode="login" showSwitch={false}>
    <p className="eyebrow">ACCOUNT RECOVERY</p>
    <h2>Choose a new password</h2>
    <p className="auth-intro">Use at least 8 characters for your new password.</p>
    {error && <p className="auth-message" role="alert">{error === "rate-limited" ? "Too many attempts were made. Wait a little and try again." : "This reset link is invalid or has expired. Request a fresh link to continue."}</p>}
    {!token ? <p className="auth-switch"><Link href="/forgot-password">Request a password reset link</Link></p> : <form action={resetPasswordAction}>
      <input type="hidden" name="token" value={token}/>
      <label className="field-label">New password<input className="text-input" type="password" name="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
      <label className="field-label">Confirm new password<input className="text-input" type="password" name="confirmPassword" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
      <button className="button button-primary auth-submit" type="submit">Update password<span aria-hidden="true">↗</span></button>
    </form>}
  </AuthLayout>;
}
