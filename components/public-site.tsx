import Link from "next/link";

const links = [{ href: "/product", label: "Product" }, { href: "/demo", label: "Demo" }, { href: "/how-it-works", label: "How it works" }, { href: "/security-architecture", label: "Security" }, { href: "/docs", label: "Developers" }, { href: "/about", label: "About" }];

export function PublicSite({ eyebrow, title, lede, children, current }: { eyebrow: string; title: string; lede: string; children: React.ReactNode; current?: string }) {
  return <main className="public-site"><header className="public-site-header"><Link href="/" className="brand public-site-brand"><span className="brand-mark">W</span><span className="brand-copy"><strong>WATCHTOWER</strong><small>AI OPERATIONS</small></span></Link><nav aria-label="Public navigation">{links.map((link) => <Link key={link.href} className={current === link.href ? "active" : ""} href={link.href}>{link.label}</Link>)}</nav><div className="public-site-actions"><Link href="/login">Sign in</Link><Link className="button button-primary" href="/signup">Try Watchtower</Link></div></header><section className="public-site-hero"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{lede}</p></section><div className="public-site-content">{children}</div><footer className="public-site-footer"><Link href="/">WATCHTOWER</Link><span>Independent agent control and security layer · Public trial</span><nav><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="mailto:hello@watchtower.ai">Support</Link></nav></footer></main>;
}

export function PublicFeature({ title, status, children }: { title: string; status: "Available in beta" | "Limited beta capability" | "Planned"; children: React.ReactNode }) {
  return <article className="public-feature panel"><span className={`public-feature-status ${status.startsWith("Available") ? "available" : status.startsWith("Limited") ? "limited" : "planned"}`}>{status}</span><h2>{title}</h2><p>{children}</p></article>;
}
