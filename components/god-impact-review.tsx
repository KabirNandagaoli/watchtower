"use client";

import { useState } from "react";

export function GodImpactReview() {
  const [decision, setDecision] = useState<"pending" | "held" | "reviewed">("pending");

  return (
    <section className="panel" aria-labelledby="god-impact-title">
      <div className="management-heading">
        <div>
          <p className="eyebrow">G.O.D. · HUMAN IMPACT REVIEW</p>
          <h2 id="god-impact-title">Who does this affect?</h2>
          <p className="page-subtitle">An agent is requesting to share a customer file outside this workspace.</p>
        </div>
        <span className="status-pill paused">Illustrative demo</span>
      </div>

      <div className="security-content-grid" style={{ marginTop: 20 }}>
        <div>
          <p className="eyebrow">PERSON AFFECTED · FROM ACTION DATA</p>
          <h3>Maya Chen</h3>
          <p className="page-subtitle">Customer record owner · customer-1048</p>
        </div>
        <div>
          <p className="eyebrow">CONSENT · RECORDED EVIDENCE</p>
          <h3>Unknown</h3>
          <p className="page-subtitle">No consent record is available in this example.</p>
        </div>
      </div>

      <div className="panel" style={{ marginTop: 18 }}>
        <p className="eyebrow">POSSIBLE CONSEQUENCE · AI SUGGESTION</p>
        <p>If shared, the recipient may retain or redistribute the customer's personal information.</p>
        <p className="page-subtitle">This is a suggested consequence, not a verified fact.</p>
      </div>

      <div className="panel" style={{ marginTop: 18 }}>
        <p className="eyebrow">FIXED RULE · DEMONSTRATION</p>
        <h3>Customer data cannot leave the workspace without approval.</h3>
        <p className="page-subtitle">Because consent is unknown, this example's fixed rule holds the request for review. The AI suggestion does not decide whether the action is blocked.</p>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 20 }}>
        <button className="button button-primary" type="button" onClick={() => setDecision("held")}>Keep on hold</button>
        <button className="button button-secondary" type="button" onClick={() => setDecision("reviewed")}>Mark reviewed (demo only)</button>
      </div>
      <p className="page-subtitle" role="status" aria-live="polite" style={{ marginTop: 14 }}>
        {decision === "pending" && "Demo state: the illustrative request is awaiting review."}
        {decision === "held" && "Demo decision recorded locally: request remains on hold. No file was sent."}
        {decision === "reviewed" && "Demo review recorded locally. No approval was granted and no file was sent."}
      </p>
      <p className="page-subtitle" style={{ marginTop: 12 }}>Made-up data · Clickable concept mock-up · No real customer data, policy enforcement, file transfer or audit record is connected.</p>
    </section>
  );
}
