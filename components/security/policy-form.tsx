import { createSecurityPolicyAction, updateSecurityPolicyAction } from "@/app/security/actions";
import type { PolicyRule, SecurityPolicy } from "@/lib/security-service";

function rulesFor(rules: PolicyRule[], decision: PolicyRule["decision"]) {
  return rules.filter((rule) => rule.decision === decision).map((rule) => rule.action).join("\n");
}

export function PolicyForm({ policy, error }: { policy?: SecurityPolicy; error?: string }) {
  const action = policy ? updateSecurityPolicyAction : createSecurityPolicyAction;
  const rules = (policy?.rules ?? []) as PolicyRule[];
  return <form action={action} className="record-form panel policy-form">
    {policy && <input type="hidden" name="id" value={policy.id}/>}
    {error && <p className="form-error">Check the policy name and action rules. Use one action per line and assign it to one decision.</p>}
    <label>Policy name<input name="name" required maxLength={100} defaultValue={policy?.name} placeholder="e.g. Customer data safeguards"/></label>
    <label>Description <span>Optional</span><textarea name="description" rows={2} maxLength={2000} defaultValue={policy?.description} placeholder="Explain when this policy applies."/></label>
    <div className="policy-rule-grid">
      <label>Allowed actions<textarea name="allowedActions" rows={5} defaultValue={rulesFor(rules, "allow")} placeholder={"customer.read\nreport.create"}/><small>Only explicit allow rules can pass.</small></label>
      <label>Blocked actions<textarea name="blockedActions" rows={5} defaultValue={rulesFor(rules, "block")} placeholder="customer.delete"/><small>Blocked rules take precedence.</small></label>
      <label>Approval required<textarea name="reviewActions" rows={5} defaultValue={rulesFor(rules, "review")} placeholder="email.send"/><small>These actions return REVIEW.</small></label>
    </div>
    <label className="check-row"><input type="checkbox" name="isActive" defaultChecked={policy?.isActive ?? true}/> Active policy <span>Inactive policies do not participate in evaluation.</span></label>
    <div className="form-actions"><a className="button button-secondary" href={policy ? `/security/policies/${policy.id}` : "/security"}>Cancel</a><button className="button button-primary" type="submit">{policy ? "Save new version" : "Create policy"}</button></div>
  </form>;
}
