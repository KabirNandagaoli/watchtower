import { AuthForm } from "@/components/auth/auth-form";
import { AuthLayout } from "@/components/auth/auth-layout";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; next?: string }> }) {
  const params = await searchParams;
  return <AuthLayout mode="login"><AuthForm mode="login" error={params.error} notice={params.notice} next={params.next}/></AuthLayout>;
}
