import Link from "next/link";
import { AuthLayout } from "@/components/auth/auth-layout";

export default async function CheckEmailPage({ searchParams }: { searchParams: Promise<{ address?: string }> }) {
  const { address } = await searchParams;
  return <AuthLayout mode="signup" showSwitch={false}>
    <p className="eyebrow">ONE QUICK CHECK</p>
    <h2>Check your inbox</h2>
    <p className="auth-intro">We sent a verification link to <strong>{address ?? "your email address"}</strong>. Open it to verify your email and continue setting up your workspace.</p>
    <p className="auth-switch"><Link href="/login">Return to sign in</Link></p>
  </AuthLayout>;
}
