import Link from "next/link";

export function AuthLayout({ children, mode, showSwitch = true }: { children: React.ReactNode; mode: "login" | "signup"; showSwitch?: boolean }) {
  return <main className="auth-page">
    <header className="auth-header"><Link href="/" className="brand auth-brand"><span className="brand-mark">W</span><span className="brand-copy"><strong>WATCHTOWER</strong><small>AI OPERATIONS</small></span></Link>{showSwitch && <div className="auth-header-link">{mode === "login" ? <>New to Watchtower? <Link href="/signup">Create an account <span>↗</span></Link></> : <>Already have an account? <Link href="/login">Sign in <span>↗</span></Link></>}</div>}</header>
    <div className="auth-layout-grid"><section className="auth-story"><div className="story-content"><span className="story-kicker"><span className="story-spark"><i/></span> A CLEARER WAY TO WORK WITH AI</span><h1>Give intelligence<br/>a place to <em>work.</em></h1><p>One considered workspace for your agents, your people, and the decisions that matter.</p><div className="story-decoration"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit orbit-three"/><div className="orbit-core"><span>W</span></div><span className="orbit-node node-one"/><span className="orbit-node node-two"/><span className="orbit-node node-three"/></div></div><div className="story-footer"><span>Thoughtful by design.</span><span>Authority by default.</span></div></section>
      <section className="auth-form-area"><div className="auth-card">{children}</div><p className="auth-legal">Private beta. Our <Link href="/terms">terms</Link> and <Link href="/privacy">privacy notice</Link> are drafts that require legal review.</p></section></div>
  </main>;
}
