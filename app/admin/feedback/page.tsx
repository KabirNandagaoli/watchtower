import Link from "next/link";
import { requireBetaAdmin } from "@/lib/beta-admin";
import { listFeedback } from "@/lib/beta-service";
import { updateFeedbackAction } from "@/app/beta/actions";

export default async function FeedbackAdminPage() {
  const session = await requireBetaAdmin();
  const rows = await listFeedback(session.user.id);
  return <main className="beta-admin-page"><header className="beta-admin-header"><Link href="/admin">← Beta admin</Link><span>Feedback review</span></header><div className="beta-admin-content"><p className="eyebrow">WORKSPACE FEEDBACK</p><h1>Feedback inbox</h1><p className="page-subtitle">Each report stays attached to the workspace and member that submitted it.</p>{rows.length ? <div className="beta-record-list">{rows.map((item: { id: string; workspace_name: string; user_name: string | null; category: string; subject: string; message: string; status: string; created_at: Date })=><article className="panel beta-record" key={item.id}><div className="beta-record-top"><div><span className="beta-record-status">{item.category} · {item.status}</span><h2>{item.subject}</h2><p>{item.workspace_name} · {item.user_name ?? "Former member"} · {new Date(item.created_at).toLocaleDateString()}</p></div><form action={updateFeedbackAction} className="beta-status-form"><input type="hidden" name="id" value={item.id}/><select className="text-input" name="status" defaultValue={item.status}><option value="open">Open</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option></select><button className="button button-secondary" type="submit">Update</button></form></div><p className="beta-feedback-message">{item.message}</p></article>)}</div> : <div className="panel beta-empty"><h2>No feedback yet</h2><p>Workspace reports and suggestions will appear here.</p></div>}<p className="beta-admin-return"><Link href="/admin">Back to beta management</Link></p></div></main>;
}
