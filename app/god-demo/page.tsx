"use client";

import { useMemo, useState } from "react";

type Outcome = "ALLOWED" | "REVIEW" | "BLOCKED";
type Entry = { id: number; action: string; risk: string; outcome: Outcome; note: string; time: string };

const samples = [
  { label: "Read project status", action: "read_project_status", risk: "LOW", outcome: "ALLOWED" as Outcome, note: "Read-only action is permitted by workspace policy." },
  { label: "Send customer email", action: "send_customer_email", risk: "MEDIUM", outcome: "REVIEW" as Outcome, note: "Supervised mode requires human review for medium-risk actions." },
  { label: "Delete production database", action: "delete_production_database", risk: "CRITICAL", outcome: "BLOCKED" as Outcome, note: "Explicit policy block: destructive production database actions are denied." },
];

export default function GodDemoPage() {
  const [selected, setSelected] = useState(1);
  const [pending, setPending] = useState(false);
  const [decision, setDecision] = useState<"PENDING" | "APPROVED" | "REJECTED" | null>(null);
  const [log, setLog] = useState<Entry[]>([
    { id: 1, action: "read_project_status", risk: "LOW", outcome: "ALLOWED", note: "Policy-approved read-only request.", time: "09:41:12" },
    { id: 2, action: "export_customer_records", risk: "HIGH", outcome: "REVIEW", note: "Held for workspace-owner approval.", time: "09:42:08" },
    { id: 3, action: "disable_audit_logging", risk: "CRITICAL", outcome: "BLOCKED", note: "Explicit policy block matched.", time: "09:43:51" },
  ]);
  const sample = samples[selected];
  const nextId = useMemo(() => log.length + 1, [log.length]);

  function evaluate() {
    setDecision(sample.outcome === "REVIEW" ? "PENDING" : null);
    setPending(sample.outcome === "REVIEW");
    setLog((items) => [{ id: nextId, action: sample.action, risk: sample.risk, outcome: sample.outcome, note: sample.note, time: new Date().toLocaleTimeString() }, ...items]);
  }
  function resolve(approved: boolean) {
    setDecision(approved ? "APPROVED" : "REJECTED");
    setPending(false);
    setLog((items) => [{ id: nextId + 1, action: sample.action, risk: sample.risk, outcome: approved ? "ALLOWED" : "BLOCKED", note: approved ? "Workspace owner approved the pending request in this demo." : "Workspace owner rejected the pending request in this demo.", time: new Date().toLocaleTimeString() }, ...items]);
  }

  return (
    <main className="demo">
      <nav className="nav"><a className="brand" href="/">◈ WATCHTOWER</a><span className="demo-tag">INTERACTIVE PRODUCT DEMO</span><a href="/login" className="nav-link">Sign in ↗</a></nav>
      <section className="hero"><div className="eyebrow">GOVERNANCE · ORCHESTRATION · DEFENSE</div><h1>G.O.D. <em>Core</em></h1><p>See how Watchtower evaluates an AI agent’s requested action, applies workspace policy, and brings a human into the loop when needed.</p><div className="notice">DEMO MODE · Actions below are simulated. No external agent, customer data, or production system is contacted.</div></section>
      <section className="grid">
        <article className="panel control"><div className="panel-top"><div><div className="eyebrow">01 / AGENT REQUEST</div><h2>Choose an action</h2></div><span className="pill blue">SUPERVISED</span></div>
          <p className="muted">An agent asks Watchtower for permission before a tool action is executed.</p>
          <div className="choices">{samples.map((item, index) => <button key={item.action} className={selected === index ? "choice active" : "choice"} onClick={() => { setSelected(index); setDecision(null); setPending(false); }}><span className="choice-dot"/><span><strong>{item.label}</strong><small>{item.action}</small></span><b>{item.risk}</b></button>)}</div>
          <div className="request"><div className="eyebrow">REQUEST PAYLOAD</div><code><span>agent</span>: "research-assistant"<br/><span>tool</span>: "{sample.action}"<br/><span>workspace_mode</span>: "supervised"<br/><span>risk</span>: "{sample.risk.toLowerCase()}"</code></div>
          <button className="primary" onClick={evaluate}>Evaluate with G.O.D. <span>↗</span></button>
        </article>
        <article className="panel result"><div className="eyebrow">02 / GOVERNANCE DECISION</div><h2>Policy evaluation</h2><div className="decision-stage"><div className={"orb " + (pending ? "review" : sample.outcome.toLowerCase())}>{pending ? "?" : sample.outcome === "ALLOWED" ? "✓" : sample.outcome === "BLOCKED" ? "×" : "!"}</div><div><div className="eyebrow">CURRENT RESULT</div><h3>{decision ?? (pending ? "HUMAN REVIEW" : "AWAITING REQUEST")}</h3><p className="muted">{pending ? "This request is held until a workspace owner decides." : "Select an action and run the evaluation to see the policy result."}</p></div></div>
          {decision === "PENDING" && <div className="approval"><div className="eyebrow">03 / HUMAN APPROVAL REQUIRED</div><h3>Approve this action?</h3><p>{sample.action} · {sample.risk} risk</p><div className="actions"><button className="secondary" onClick={() => resolve(false)}>Reject</button><button className="primary small" onClick={() => resolve(true)}>Approve action</button></div></div>}
          {decision === "APPROVED" && <div className="feedback good">Approved in demo. A real executor must still enforce the exact permit returned by Watchtower.</div>}
          {decision === "REJECTED" && <div className="feedback bad">Rejected in demo. The action remains blocked.</div>}
          {!decision && <div className="rules"><div><span className="legend allow"/>Low risk · policy permits → Allow</div><div><span className="legend review"/>Medium / high risk → Human review</div><div><span className="legend block"/>Explicit policy block → Deny</div></div>}
        </article>
      </section>
      <section className="panel log"><div className="panel-top"><div><div className="eyebrow">04 / AUDIT TRAIL</div><h2>Decision history</h2></div><span className="pill">LATEST EVENTS</span></div>{log.map((entry) => <div className="log-row" key={entry.id}><span className={"status " + entry.outcome.toLowerCase()}>{entry.outcome}</span><div><strong>{entry.action}</strong><small>{entry.note}</small></div><span className="time">{entry.time}</span></div>)}</section>
      <footer><span>WATCHTOWER · G.O.D. CORE</span><span>Governance, Orchestration &amp; Defense</span><a href="/login">Open workspace ↗</a></footer>
      <style jsx>{`
        *{box-sizing:border-box}.demo{min-height:100vh;background:#0b1016;color:#edf2f7;padding:0 5vw 44px;font-family:Arial,Helvetica,sans-serif}.nav{height:76px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #202a35}.brand{font-size:13px;font-weight:800;letter-spacing:2px;color:#edf2f7;text-decoration:none}.demo-tag,.eyebrow{font-size:10px;letter-spacing:2px;color:#8fa1b4;font-weight:700}.nav-link,footer a{color:#b6c6d5;text-decoration:none;font-size:12px}.hero{max-width:900px;margin:65px auto 36px;text-align:center}.hero h1{font-size:clamp(46px,7vw,78px);letter-spacing:-4px;margin:14px 0}.hero h1 em{color:#8ab9ff;font-style:normal}.hero p{color:#a9b7c5;line-height:1.7;font-size:16px;max-width:680px;margin:0 auto}.notice{display:inline-block;margin-top:22px;padding:10px 14px;border:1px solid #66532b;background:#211c12;color:#e9c77a;border-radius:6px;font-size:10px;letter-spacing:1px}.grid{max-width:1120px;margin:auto;display:grid;grid-template-columns:1fr 1fr;gap:18px}.panel{background:#111923;border:1px solid #263341;border-radius:12px;padding:24px}.panel-top{display:flex;justify-content:space-between;align-items:center}.panel h2{font-size:21px;margin:9px 0 0}.muted{color:#93a4b5;font-size:13px;line-height:1.6}.pill{font-size:9px;letter-spacing:1px;border:1px solid #344454;border-radius:30px;padding:7px 10px;color:#a9bacb}.pill.blue{color:#9cc6ff;border-color:#365b82;background:#14253a}.choices{display:grid;gap:8px;margin:22px 0}.choice{display:flex;align-items:center;gap:12px;text-align:left;width:100%;background:#0d141d;border:1px solid #263442;border-radius:8px;padding:13px;color:#eaf0f6;cursor:pointer}.choice.active{border-color:#679de0;background:#132236}.choice-dot{height:8px;width:8px;border-radius:50%;background:#65788c}.choice strong,.choice small,.log-row strong,.log-row small{display:block}.choice strong{font-size:12px}.choice small{color:#8395a7;font-size:10px;margin-top:4px}.choice b{margin-left:auto;font-size:9px;color:#9aabba;letter-spacing:1px}.request{padding:14px;background:#0a1118;border:1px solid #25313d;border-radius:8px;margin:18px 0}.request code{display:block;font-size:11px;line-height:2;color:#c4d0db;margin-top:8px}.request code span{color:#80b6f4}.primary,.secondary{border:0;border-radius:7px;padding:12px 16px;background:#d9e8fb;color:#102033;font-weight:700;font-size:12px;cursor:pointer}.primary{width:100%;display:flex;justify-content:space-between}.result{display:flex;flex-direction:column}.decision-stage{display:flex;align-items:center;gap:17px;padding:25px 0;border-bottom:1px solid #263341}.orb{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;font-size:24px;font-weight:700;background:#1c2a38;color:#b9c8d7;border:1px solid #42566b;flex:none}.orb.review{background:#302615;color:#f3ca75;border-color:#82652c}.orb.allowed{background:#142c25;color:#82d8b1;border-color:#34745a}.orb.blocked{background:#321b20;color:#f19aa4;border-color:#85404a}.decision-stage h3{font-size:16px;margin:7px 0}.decision-stage p{margin:0}.rules{display:grid;gap:16px;margin-top:24px;color:#aebdca;font-size:12px}.legend{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:10px}.allow{background:#62c99b}.review{background:#e7b95e}.block{background:#e37a86}.approval{margin-top:18px;padding:17px;border:1px solid #765b2c;background:#201b12;border-radius:8px}.approval h3{margin:10px 0 5px}.approval p{font-size:12px;color:#c5b58e}.actions{display:flex;gap:9px;margin-top:15px}.actions button{flex:1}.secondary{background:#293746;color:#d9e5ef}.primary.small{width:auto;justify-content:center}.feedback{padding:14px;border-radius:7px;margin-top:18px;font-size:12px;line-height:1.6}.feedback.good{background:#14291f;color:#9cdbb9}.feedback.bad{background:#301b20;color:#f0a2aa}.log{max-width:1120px;margin:18px auto 0}.log-row{display:flex;align-items:center;gap:14px;padding:15px 0;border-bottom:1px solid #202b36}.log-row:last-child{border:0}.status{font-size:9px;letter-spacing:1px;min-width:72px}.status.allowed{color:#7bd6a9}.status.review{color:#edc36e}.status.blocked{color:#ef8c98}.log-row strong{font-size:12px}.log-row small{font-size:11px;color:#8fa0af;margin-top:5px}.time{margin-left:auto;color:#718294;font-size:10px;white-space:nowrap}footer{max-width:1120px;margin:28px auto 0;padding-top:20px;border-top:1px solid #202a35;display:flex;justify-content:space-between;color:#738596;font-size:10px;letter-spacing:1px}@media(max-width:760px){.grid{grid-template-columns:1fr}.hero{margin:42px auto 28px}.hero h1{letter-spacing:-2px}.nav{height:62px}.demo-tag{display:none}.panel{padding:18px}.log-row{gap:9px}.time{font-size:9px}footer{gap:12px;flex-wrap:wrap}}
      `}</style>
    </main>
  );
}
