import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

async function main() {
  try { const env = await readFile(new URL("../.env.local", import.meta.url), "utf8"); for (const line of env.split(/\r?\n/)) { const match = line.match(/^([A-Z0-9_]+)=(.*)$/); if (match && !process.env[match[1]]) process.env[match[1]] = match[2]; } } catch {}
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must use watchtower_app for Stage 15 verification.");
  const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@/watchtower_dev?host=/private/tmp/wtpg&port=54329";
  const admin = new pg.Pool({ connectionString: adminUrl, max: 2 });
  const { db } = await import("../lib/db");
  const { withWorkspaceDatabaseScope } = await import("../lib/db-scope");
  const { createAgent, getAgent, deleteAgent } = await import("../lib/agent-service");
  const { createTask, getTask } = await import("../lib/task-service");
  const { createSecurityPolicy, setAgentPolicyAssignment, evaluateAgentAction, listApprovalRequests, resolveApprovalRequest } = await import("../lib/security-service");
  process.env.ACTION_APPROVAL_SECRET ??= "stage15-test-action-approval-secret-32-bytes";
  const { createExternalAgentCredential, listExternalAgentCredentials, evaluateExternalAgentRequest } = await import("../lib/external-agent-service");
  const { listProviderConnections } = await import("../lib/integrations/provider-service");
  const { emptyWorkflowDefinition } = await import("../lib/workflow-schema");
  const { saveWorkflow, publishWorkflow, createAutomation, listAutomations, listWorkflows, createCloudDeploymentDraft, listCloudDeployments } = await import("../lib/workflow-service");
  const { listExecutions, startAgentExecution } = await import("../lib/execution-service");
  const { createSessionRecord } = await import("../lib/session");
  const { submitEarlyAccessApplication, reviewApplication, listApplications, getBetaAnalytics, acceptWorkspaceInvitation, getInvitation } = await import("../lib/beta-service");
  const { hashToken, createOpaqueToken } = await import("../lib/security");
  const { createDemoWorkspace } = await import("../lib/demo-service");
  const suffix = Date.now();
  const emails = [`stage15-a-${suffix}@example.test`, `stage15-b-${suffix}@example.test`];
  process.env.BETA_ADMIN_EMAILS = emails[0];
  const userIds: string[] = [];
  const workspaceIds: string[] = [];
  try {
    const role = await db.query<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean; can_create_schema: boolean }>(
      "SELECT r.rolname AS current_user,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,has_schema_privilege(r.rolname,'public','CREATE') AS can_create_schema FROM pg_roles r WHERE r.rolname=current_user");
    assert.equal(role.rows[0]?.current_user, "watchtower_app");
    assert.deepEqual([role.rows[0].rolsuper,role.rows[0].rolbypassrls,role.rows[0].rolcreaterole,role.rows[0].rolcreatedb,role.rows[0].can_create_schema], [false,false,false,false,false]);
    const defaultGrants=await admin.query("SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) x WHERE x.grantee=(SELECT oid FROM pg_roles WHERE rolname='watchtower_app') AND d.defaclnamespace='public'::regnamespace AND d.defaclnamespace<>0 AND d.defaclobjtype='r' AND x.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')");
    assert.equal(defaultGrants.rowCount,0,"future tables do not inherit blanket app CRUD privileges");
    const catalog = await admin.query<{ relname: string; owner: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      "SELECT c.relname,pg_get_userbyid(c.relowner) owner,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY c.relname");
    const tenantTables = ["workspaces","workspace_memberships","workspace_events","workspace_jobs","workspace_invitations","workspace_feedback","workspace_runtime_settings","agents","tasks","task_notes","security_policies","security_policy_versions","policy_agent_assignments","authorization_decisions","approval_requests","provider_connections","workspace_tools","agent_executions","execution_actions","workflows","automations","automation_runs","cloud_deployments","external_agent_credentials","agent_gateway_requests","god_workspace_settings","god_decisions","god_registered_read_tools"];
    for (const name of tenantTables) {
      const row = catalog.rows.find((item) => item.relname === name);
      assert.ok(row, `tenant table ${name} exists`);
      assert.equal(row.relrowsecurity, true, `${name} has RLS ENABLE`);
      assert.equal(row.relforcerowsecurity, true, `${name} has RLS FORCE`);
      assert.notEqual(row.owner, "watchtower_app", `${name} is not owned by the application role`);
    }
    for (const name of ["early_access_applications","admin_audit_events"]) {
      const row=catalog.rows.find((item)=>item.relname===name);
      assert.ok(row,`protected global/admin table ${name} exists`);
      assert.equal(row.relrowsecurity,true,`${name} has RLS ENABLE`);
      assert.equal(row.relforcerowsecurity,true,`${name} has RLS FORCE`);
      assert.notEqual(row.owner,"watchtower_app",`${name} is not owned by the application role`);
    }

    const users = await admin.query<{ id: string; email: string }>("INSERT INTO users(name,email,password_hash,email_verified_at) VALUES('Stage 15 A',$1,'test',now()),('Stage 15 B',$2,'test',now()) RETURNING id,email", emails);
    userIds.push(...users.rows.map((item) => item.id));
    const spaces = await admin.query<{ id: string }>("INSERT INTO workspaces(name) VALUES($1),($2) RETURNING id", [`Stage 15 workspace A ${suffix}`,`Stage 15 workspace B ${suffix}`]);
    workspaceIds.push(...spaces.rows.map((item) => item.id));
    await admin.query("INSERT INTO workspace_memberships(workspace_id,user_id,role) VALUES($1,$2,'owner'),($3,$4,'owner')", [workspaceIds[0],userIds[0],workspaceIds[1],userIds[1]]);
    const contextA = { userId:userIds[0],workspaceId:workspaceIds[0],role:"owner" as const };
    const contextB = { userId:userIds[1],workspaceId:workspaceIds[1],role:"owner" as const };

    assert.equal(await submitEarlyAccessApplication({name:"Stage 15 admin applicant",email:emails[0],background:"Developer testing RLS-backed Watchtower beta administration.",useCase:"Review access controls and admin analytics under the application role."}),"created");
    assert.equal((await withWorkspaceDatabaseScope(contextA,()=>db.query("SELECT id FROM early_access_applications WHERE email=$1",[emails[0]]))).rowCount,0,"non-admin workspace scope cannot read global applications");
    await assert.rejects(()=>listApplications(undefined,userIds[1]),/administrator/,"unlisted user cannot open beta applications");
    const applications=await listApplications(undefined,userIds[0]);
    const application=applications.find((item:any)=>item.email===emails[0]) as {id:string}|undefined;
    assert.ok(application,"verified allowlisted admin can read applications");
    assert.equal(await reviewApplication(application!.id,"approved",userIds[0]),true,"beta admin can review through audited scope");
    assert.ok(await getBetaAnalytics(userIds[0]),"beta admin can read aggregates through audited scope");
    assert.ok((await admin.query("SELECT 1 FROM admin_audit_events WHERE admin_user_id=$1 AND action='beta.analytics.view'",[userIds[0]])).rowCount,"cross-workspace analytics access is audited");
    const sessionToken=await createSessionRecord(userIds[0]);
    const ownerSession=(await admin.query<{id:string}>("SELECT id FROM sessions WHERE token_hash=$1",[hashToken(sessionToken)])).rows[0];
    const demoWorkspace=await createDemoWorkspace(userIds[0],ownerSession.id);
    assert.ok(demoWorkspace,"a signed-in trial user can create an isolated demo workspace under RLS");
    workspaceIds.push(demoWorkspace!);

    const agentA = await createAgent(contextA,{name:`Tenant A ${suffix}`,description:"",purpose:"",instructions:"",status:"active"});
    const agentB = await createAgent(contextB,{name:`Tenant B ${suffix}`,description:"",purpose:"",instructions:"",status:"active"});
    const taskA = await createTask(contextA,{agentId:agentA,title:`Task A ${suffix}`,description:"",instructions:"",priority:"normal"});
    assert.ok(taskA);
    assert.equal(await getAgent(contextB,agentA),null,"guessed agent ID is hidden by RLS and service scope");
    assert.equal(await getTask(contextB,taskA!),null,"guessed task ID is hidden by RLS and service scope");
    assert.equal((await withWorkspaceDatabaseScope(contextB,()=>db.query("SELECT id FROM workspaces WHERE id=$1",[workspaceIds[0]]))).rowCount,0,"workspace lookup is hidden across tenants");
    const before = await withWorkspaceDatabaseScope(contextA,()=>db.query("SELECT name FROM agents WHERE id=$1",[agentA]));
    assert.equal(before.rows[0]?.name,`Tenant A ${suffix}`);
    assert.equal((await withWorkspaceDatabaseScope(contextB,()=>db.query("UPDATE agents SET name='stolen' WHERE workspace_id=$1 AND id=$2 RETURNING id",[workspaceIds[0],agentA]))).rowCount,0,"cross-tenant update affects no record");
    assert.equal(await deleteAgent(contextB,agentA).then((result)=>result.deleted),false,"cross-tenant delete affects no record");
    await assert.rejects(()=>withWorkspaceDatabaseScope(contextB,()=>db.query("INSERT INTO agents(workspace_id,created_by,name,description,purpose,instructions,status) VALUES($1,$2,'invalid','','','','active')",[workspaceIds[0],userIds[1]])),(error:any)=>error?.code==="42501","cross-tenant insert is rejected by RLS");
    assert.equal((await db.query("SELECT id FROM agents WHERE id=$1",[agentA])).rowCount,0,"missing context fails closed for reads");
    assert.equal((await db.query("DELETE FROM agents WHERE id=$1",[agentA])).rowCount,0,"missing context fails closed for deletes");

    const policy = await createSecurityPolicy(contextA,{name:`Tenant A policy ${suffix}`,description:"",isActive:true,rules:[{action:"stage15.review",decision:"review"}]});
    await setAgentPolicyAssignment(contextA,agentA,policy,true);
    const review = await evaluateAgentAction(contextA,agentA,"stage15.review",randomUUID());
    assert.equal(review.decision,"REVIEW");
    assert.equal((await listApprovalRequests(contextB,"pending")).length,0,"approvals are tenant isolated");
    assert.equal(await resolveApprovalRequest(contextB,review.approvalRequestId!,"approved"),false,"other workspace cannot approve guessed approval ID");
    const credential = await createExternalAgentCredential(contextA,agentA,"Stage 15 test client");
    assert.equal((await listExternalAgentCredentials(contextB,agentA)).length,0,"external credentials remain tenant isolated");
    const externalInput = {requestId:randomUUID(),action:"stage15.unlisted",toolName:"stage15.unlisted",arguments:{probe:true},target:"workspace:stage15"};
    const external = await evaluateExternalAgentRequest(credential.token,externalInput);
    assert.equal(external.ok,true,"credential-bound gateway request is evaluated in its originating workspace");
    if(external.ok)assert.equal(external.decision,"BLOCK","unlisted external action fails closed");
    if(process.env.STAGE15_API_BASE_URL){
      const response=await fetch(new URL("/api/agent-gateway/evaluate",process.env.STAGE15_API_BASE_URL),{method:"POST",headers:{authorization:`Bearer ${credential.token}`,"content-type":"application/json"},body:JSON.stringify({requestId:randomUUID(),action:"stage15.unlisted",toolName:"stage15.unlisted",arguments:{probe:true},target:"workspace:stage15"})});
      assert.equal(response.status,403,"real gateway API request fails closed through the app role");
      assert.equal((await response.json()).decision,"BLOCK","gateway API returns the actual fail-closed policy result");
    }
    assert.equal((await listProviderConnections(contextB)).length,0,"integration connections are tenant isolated");

    const execution = await withWorkspaceDatabaseScope(contextA,()=>db.query<{id:string}>("INSERT INTO agent_executions(workspace_id,agent_id,task_id,started_by,status,provider,model,result,finished_at) VALUES($1,$2,$3,$4,'succeeded','test','test','synthetic regression result',now()) RETURNING id",[workspaceIds[0],agentA,taskA,userIds[0]]));
    assert.equal((await listExecutions(contextB)).length,0,"execution history is tenant isolated");
    assert.equal((await startAgentExecution(contextB,agentA,taskA,{})).executionId,undefined,"cross-workspace execution start is rejected before provider access");
    const definition=emptyWorkflowDefinition();definition.nodes.find((node)=>node.type==="agent")!.config.agentId=agentA;
    const workflow=await saveWorkflow(contextA,{name:`RLS workflow ${suffix}`,description:"",definition});assert.ok(workflow);
    assert.equal(await publishWorkflow(contextA,workflow!),true);
    assert.equal(await createAutomation(contextA,workflow!,`RLS automation ${suffix}`).then(Boolean),true);
    assert.equal((await listWorkflows(contextB)).length,0,"workflow definitions are tenant isolated");
    assert.equal((await listAutomations(contextB)).length,0,"automations are tenant isolated");
    assert.equal((await withWorkspaceDatabaseScope(contextB,()=>db.query("SELECT id FROM automation_runs WHERE workspace_id=$1",[workspaceIds[0]]))).rowCount,0,"automation run history is tenant isolated");
    assert.ok(await createCloudDeploymentDraft(contextA,{name:`Draft ${suffix}`,workflowId:workflow!,resources:{cpuMilli:250,memoryMb:256,storageMb:100,maxExecutionSeconds:120}}));
    assert.equal((await listCloudDeployments(contextB)).length,0,"deployments are tenant isolated");
    assert.equal((await withWorkspaceDatabaseScope(contextB,()=>db.query("UPDATE cloud_deployments SET name='cross-tenant' WHERE workspace_id=$1 RETURNING id",[workspaceIds[0]]))).rowCount,0,"cross-workspace deployment update is denied");
    assert.equal((await withWorkspaceDatabaseScope(contextB,()=>db.query("DELETE FROM cloud_deployments WHERE workspace_id=$1 RETURNING id",[workspaceIds[0]]))).rowCount,0,"cross-workspace deployment deletion is denied");

    const afterA = await withWorkspaceDatabaseScope(contextA,()=>db.query<{pid:number;workspace:string|null}>("SELECT pg_backend_pid() pid,current_setting('watchtower.workspace_id',true) workspace"));
    const afterB = await withWorkspaceDatabaseScope(contextB,()=>db.query<{pid:number;workspace:string|null}>("SELECT pg_backend_pid() pid,current_setting('watchtower.workspace_id',true) workspace"));
    const afterAAgain = await withWorkspaceDatabaseScope(contextA,()=>db.query<{pid:number;workspace:string|null}>("SELECT pg_backend_pid() pid,current_setting('watchtower.workspace_id',true) workspace"));
    assert.equal(afterA.rows[0].workspace,workspaceIds[0]);
    assert.equal(afterB.rows[0].workspace,workspaceIds[1]);
    assert.equal(afterAAgain.rows[0].workspace,workspaceIds[0]);
    assert.equal((await db.query<{workspace:string|null}>("SELECT NULLIF(current_setting('watchtower.workspace_id',true),'') workspace")).rows[0].workspace,null,"transaction-local context does not leak through pool reuse");
    const invitationToken=createOpaqueToken();
    await admin.query("INSERT INTO workspace_invitations(workspace_id,email,token_hash,invited_by,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')",[workspaceIds[0],emails[1],hashToken(invitationToken),userIds[0]]);
    assert.ok(await getInvitation(invitationToken),"invitation token can resolve without a tenant context");
    const memberToken=await createSessionRecord(userIds[1]);
    const memberSession=(await admin.query<{id:string}>("SELECT id FROM sessions WHERE token_hash=$1",[hashToken(memberToken)])).rows[0];
    assert.equal(await acceptWorkspaceInvitation(invitationToken,userIds[1],emails[1],memberSession.id),workspaceIds[0],"invitation grants only its selected workspace under RLS");
    console.log(`Stage 15 passed under ${role.rows[0].current_user}: ${tenantTables.length} tenant tables have ENABLE and FORCE RLS; cross-tenant reads/writes, approvals, credentials, integrations, execution, workflows, automations and deployments were denied; transaction context cleared on pool reuse.`);
    console.log(`RLS tenant tables: ${tenantTables.join(", ")}`);
  } finally {
    if(workspaceIds.length)await admin.query("DELETE FROM workspaces WHERE id=ANY($1::uuid[])",[workspaceIds]);
    if(userIds.length)await admin.query("DELETE FROM users WHERE id=ANY($1::uuid[])",[userIds]);
    await admin.end();
    await db.end();
  }
}
void main();
