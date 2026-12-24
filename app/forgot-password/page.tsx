import Link from "next/link";
import { AuthLayout } from "@/components/auth/auth-layout";

export default function ForgotPasswordPage() {
  return <AuthLayout mode="login" showSwitch={false}>
    <p className="eyebrow">ACCOUNT RECOVERY</p>
    <h2>Reset your password</h2>
    <p className="auth-intro">Password recovery email is not enabled in the public trial because it does not use SMTP.</p>
    <p className="auth-message" role="status">If you cannot sign in, create a separate trial account using another email address.</p>
    <p className="auth-switch"><Link href="/login">Return to sign in</Link></p>
  </AuthLayout>;
}
