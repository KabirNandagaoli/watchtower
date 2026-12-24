import Link from "next/link";
import { loginAction, signUpAction } from "@/app/auth/actions";

const messages: Record<string, string> = {
  invalid: "Check the details and try again. Passwords must be at least 8 characters.",
  "account-exists": "An account with this email already exists. Try signing in instead.",
  email: "We couldn't send the verification email. Please try again shortly.",
  "rate-limited": "Too many attempts were made. Wait a little and try again.",
};

export function AuthForm({ mode, error, notice, next }: { mode: "login" | "signup"; error?: string; notice?: string; next?: string }) {
  const isSignup = mode === "signup";
  const action = isSignup ? signUpAction : loginAction;
  const message = error ? (messages[error] ?? "Something went wrong. Please try again.") :
    notice === "password-reset" ? "Your password has been updated. Sign in with the new password." :
    notice === "signed-out" ? "You have signed out." : undefined;

  return <>
    <p className="eyebrow">{isSignup ? "A MORE INTENTIONAL WORKSPACE" : "WELCOME BACK"}</p>
    <h2>{isSignup ? "Create your account" : "Sign in to Watchtower"}</h2>
    <p className="auth-intro">{isSignup ? "Start building a more thoughtful way to operate AI." : "Your workspace is right where you left it."}</p>
    {message && <p className="auth-message" role="alert">{message}</p>}
    <form action={action}>
      {next && <input type="hidden" name="next" value={next}/>}
      {isSignup && <label className="field-label">Your name<input className="text-input" type="text" name="name" placeholder="Alex Morgan" autoComplete="name" maxLength={80} required /></label>}
      <label className="field-label">Work email<input className="text-input" type="email" name="email" placeholder="you@company.com" autoComplete="email" maxLength={254} required /></label>
      <label className="field-label">Password<input className="text-input" type="password" name="password" placeholder={isSignup ? "At least 8 characters" : "Enter your password"} autoComplete={isSignup ? "new-password" : "current-password"} minLength={8} maxLength={128} required /></label>
      {isSignup && <label className="check-label"><input type="checkbox" name="terms" required/><span>I understand Watchtower is in private beta. The <Link href="/terms">terms</Link> and <Link href="/privacy">privacy notice</Link> are drafts that require legal review.</span></label>}
      <button className="button button-primary auth-submit" type="submit">{isSignup ? "Create account" : "Sign in"}<span aria-hidden="true">↗</span></button>
    </form>
    {!isSignup && <Link className="forgot-link" href="/forgot-password">Forgot your password?</Link>}
    <p className="auth-switch">{isSignup ? <>Already have an account? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}>Sign in</Link></> : <>New to Watchtower? <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"}>Create an account</Link></>}</p>
  </>;
}
