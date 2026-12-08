import assert from 'node:assert/strict'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'

export async function verifyCentralEmployeeLoginCases({admin,projed,handle,login,withSession,guard,businessSnapshot,check,originalPrincipal}) {
 assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
 const defaultAccounts=['dani','jed','peter'].map((name,index)=>({email:name+'@example.invalid',accountId:randomUUID(),principalId:'principal-cohort:'+randomUUID(),employeeId:'employee-cohort-'+index}))
 const input=process.env.ORGMASTER_DEV057_LOGIN_COHORT ? JSON.parse(await readFile(process.env.ORGMASTER_DEV057_LOGIN_COHORT,'utf8')) : {
  scope:'synthetic native-role equivalent fixture',accounts:defaultAccounts,boards:[
   {title:'Management',roles:[{email:defaultAccounts[1].email,role:'owner'},{email:defaultAccounts[0].email,role:'member'}]},
   {title:'Engineering',roles:[{email:defaultAccounts[1].email,role:'owner'},{email:defaultAccounts[2].email,role:'member'}]},
   {title:'Private owner board',roles:[{email:defaultAccounts[1].email,role:'owner'}]},
   {title:'Existing non-owner share',roles:[{email:'other@example.invalid',role:'owner'},{email:defaultAccounts[1].email,role:'member'}]}
  ]}
 assert.equal(input.accounts.length,3);assert.ok(input.boards.length>=4)
 const ids=new Map(),members=new Map(),sessions=new Map(),workspaces=new Map()
 for(const account of input.accounts) {
  assert.match(account.accountId,/^[a-f0-9-]{36}$/);assert.ok(account.principalId && account.employeeId && account.email)
  assert.ok(!ids.has(account.email));ids.set(account.email,account.accountId)
  account.googleSubject='isolated-cohort-'+randomUUID()
 }
 for(const board of input.boards)for(const role of board.roles)if(!ids.has(role.email))ids.set(role.email,randomUUID())
 for(const [email,id] of ids) {
  await admin.query('INSERT INTO projed_core.profiles(id,email,display_name) VALUES($1,$2,$2)',[id,email])
  await admin.query('INSERT INTO projed_core.account_authorization_guards(local_user_id,active,revision) VALUES($1,true,1)',[id])
 }
 for(const account of input.accounts) {
  await admin.query('INSERT INTO projed_core.google_identity_proofs(google_subject,local_user_id) VALUES($1,$2)',[account.googleSubject,account.accountId])
  await admin.query("INSERT INTO orgmaster_core.principal_owners_v2 VALUES($1,'personal',NULL,'human_personal',clock_timestamp(),'isolated-central-employment')",[account.principalId])
  await admin.query("INSERT INTO orgmaster_core.principal_subjects_v2 VALUES('https://accounts.google.com',$1,$2,'personal',NULL,clock_timestamp(),'isolated-central-employment')",[account.googleSubject,account.principalId])
  await admin.query("INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) VALUES($1,$2,'active')",[account.principalId,account.googleSubject])
 }
 // Fixture data establishes only original memberships and central employment.
 // No expected permission snapshot, employee-link row or Session is seeded.
 const workspacePath="artifact_key='orgmaster-versions/current.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)"
 const workspace=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+workspacePath)).rows[0].payload
 workspace.state.employees.push(...input.accounts.map(a=>({id:a.employeeId,name:a.email,status:'active'})))
 await admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1 WHERE '+workspacePath,[JSON.stringify(workspace)])
 const policyPath="artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)"
 const document=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyPath)).rows[0].payload
 const publication=document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
 const links=input.accounts.map(a=>({id:'central-cohort-'+a.accountId,principalId:a.principalId,employeeId:a.employeeId,issuer:'https://cohort.example.invalid',subject:a.accountId,status:'active',validFrom:'2020-01-01T00:00:00.000Z',validTo:null}))
 publication.policy.identityLinks.push(...links)
 const publish=async()=>admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE '+policyPath,[JSON.stringify(document)])
 await publish()
 for(const [index,board] of input.boards.entries()){
  const boardId=randomUUID(),group=board.fixtureWorkspaceGroup??index,owner=board.roles.find(r=>r.role==='owner')
  assert.ok(owner)
  const ownerId=ids.get(owner.email)
  let workspaceId=workspaces.get(group)
  if(!workspaceId){workspaceId=randomUUID();workspaces.set(group,workspaceId)
   await admin.query('INSERT INTO projed_core.tenants(id,legacy_workspace_id,title,owner_id) VALUES($1,$2,$3,$4)',[workspaceId,'cohort-ws-'+index,board.title,ownerId])
   await admin.query("INSERT INTO projed_core.tenant_members(tenant_id,user_id,role,status) VALUES($1,$2,'owner','active')",[workspaceId,ownerId])
   await admin.query('INSERT INTO projed_core.actor_scope_access(local_user_id,tenant_id,project_id,active,scope_revision) VALUES($1,$2,NULL,true,1)',[ownerId,workspaceId])
  }
  await admin.query('INSERT INTO projed_core.projects(id,tenant_id,legacy_board_id,title,created_by) VALUES($1,$2,$3,$4,$5)',[boardId,workspaceId,'cohort-board-'+index,board.title,ownerId])
  await admin.query("INSERT INTO projed_core.board_role_permissions(tenant_id,project_id,role,capabilities) SELECT $1,$2,role,capabilities FROM projed_core.board_role_permissions WHERE project_id='22222222-2222-4222-8222-222222222222'",[workspaceId,boardId])
  for(const role of board.roles){
   await admin.query("INSERT INTO projed_core.tenant_members(tenant_id,user_id,role,status) VALUES($1,$2,'member','active') ON CONFLICT DO NOTHING",[workspaceId,ids.get(role.email)])
   await admin.query('INSERT INTO projed_core.project_members(tenant_id,project_id,user_id,role,member_email) VALUES($1,$2,$3,$4,$5)',[workspaceId,boardId,ids.get(role.email),role.role,role.email])
   await admin.query('INSERT INTO projed_core.actor_scope_access(local_user_id,tenant_id,project_id,active,scope_revision) VALUES($1,$2,$3,true,1)',[ids.get(role.email),workspaceId,boardId])
  }
  members.set(boardId,{...board,id:boardId})
 }
 const original=await businessSnapshot()
 const owners=(await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 ORDER BY principal_id')).rows
 await check('central employment requires no per-person confirmation or owner-row rewrite',async()=>{
  for(const account of input.accounts){
   const relation=(await projed.query('SELECT * FROM orgmaster_contract.read_projed_employee_relationship_v1($1,$2)',[account.principalId,account.googleSubject])).rows[0]
   assert.equal(relation.status,'ACTIVE');assert.equal(relation.relationship_source,'CENTRAL');assert.equal(relation.employee_id,account.employeeId)
   assert.equal((await admin.query('SELECT count(*)::int count FROM orgmaster_core.projed_employee_links_v1 WHERE principal_id=$1',[account.principalId])).rows[0].count,0)
  }
 })
 const assertScopes=async(account,session)=>{
  assert.equal(session.localUserId,account.accountId);assert.equal(session.identity.principalId,account.principalId);assert.equal(session.identity.principalKind,'personal')
  const rows=await withSession(session,async port=>(await port.query('SELECT id::text,title FROM projed_core.projects')).rows)
  const expected=[...members].filter(([,b])=>b.roles.some(r=>r.email===account.email)).map(([id])=>id).sort()
  assert.deepEqual(rows.map(r=>r.id).sort(),expected,'only pre-existing authorized boards are readable')
  const snapshot=(await admin.query('SELECT permission_snapshot FROM projed_core.app_sessions WHERE token_hash=$1',[session.tokenHash])).rows[0].permission_snapshot
  for(const [id,board] of members){
   const role=board.roles.find(r=>r.email===account.email)
   if(role){assert.equal(snapshot.boards[id].role,role.role);assert.ok(snapshot.boards[id].capabilities.includes('read_board'))}
   else assert.equal(snapshot.boards[id],undefined,'employment never grants an unassigned board')
  }
 }
 for(const account of input.accounts)await check('fresh Main/Quick login and re-login retain '+account.email+' original UUID and exact board roles',async()=>{
  const latest=[]
  for(const entry of ['main','quick']){
   const first=await login(entry,account),second=await login(entry,account,first)
   await assertScopes(account,second)
   await assert.rejects(withSession(first,port=>port.query('SELECT id FROM projed_core.projects')))
   latest.push(second)
  }
  sessions.set(account.principalId,latest)
 })
 await check('three-person login preserves all original account, membership, permission-matrix, business and audit rows',async()=>{
  assert.deepEqual(await businessSnapshot(),original)
  assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 ORDER BY principal_id')).rows,owners)
 })
 await check('actual 088 upgrade fences pre-existing active employee Sessions without rewriting original rows',async()=>{
  const sql=await readFile(new URL('../../db/migrations/088_dev057_central_employee_relationship.sql',import.meta.url),'utf8')
  const upgrade=sql.match(/DO \$upgrade\$[\s\S]*?END \$upgrade\$;/)?.[0]
  assert.ok(upgrade)
  const before=await Promise.all(input.accounts.map(a=>guard(a.accountId)))
  await admin.query('BEGIN')
  try {
   await admin.query(upgrade)
   for(const [index,account] of input.accounts.entries())assert.ok(BigInt(await guard(account.accountId))>BigInt(before[index]))
   assert.deepEqual(await businessSnapshot(),original)
  } finally {await admin.query('ROLLBACK')}
 })
 await check('lifecycle delivery invalidates only the event target and avoids a directory-wide relationship scan',async()=>{
  const first=input.accounts[0],others=input.accounts.slice(1)
  const before=await Promise.all(input.accounts.map(account=>guard(account.accountId)))
  const triggers=(await admin.query(`SELECT tgname,(tgtype & 1)<>0 AS row_level FROM pg_trigger
   WHERE tgrelid='orgmaster_core.principal_lifecycle_delivery_v2'::regclass AND NOT tgisinternal
    AND (tgname LIKE 'projed_employee_relationship_%' OR tgname='projed_employee_lifecycle_delivery_sessions_v1') ORDER BY tgname`)).rows
  assert.deepEqual(triggers,[{tgname:'projed_employee_lifecycle_delivery_sessions_v1',row_level:true}])
  const eventId=randomUUID(),receiptId=randomUUID()
  const snapshotText=JSON.stringify({principals:[{principalId:first.principalId,employeeId:first.employeeId,
   accountType:'human_personal',pairs:[{issuer:'https://accounts.google.com',subject:first.googleSubject}]}]})
  await admin.query(`INSERT INTO orgmaster_core.principal_lifecycle_events_v2
   (event_id,operation_id,source_revision,originating_principal_id,reason_code,snapshot_text,snapshot_hash)
   VALUES($1,$2,$3,$4,'relationship_fence_test',$5,$6)`,[
   eventId,randomUUID(),randomUUID(),first.principalId,snapshotText,createHash('sha256').update(snapshotText).digest('hex')])
  await admin.query(`INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id,status) VALUES($1,'pending')`,[eventId])
  const pending=await Promise.all(input.accounts.map(account=>guard(account.accountId)))
  assert.ok(BigInt(pending[0])>BigInt(before[0]))
  for(let index=1;index<input.accounts.length;index++)assert.equal(pending[index],before[index])
  for(const session of sessions.get(first.principalId))await assert.rejects(withSession(session,port=>port.query('SELECT id FROM projed_core.projects')))
  for(const account of others)for(const session of sessions.get(account.principalId))await assertScopes(account,session)

  await admin.query(`UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='completed',receipt_id=$2,
   completed_at=clock_timestamp() WHERE event_id=$1`,[eventId,receiptId])
  const completed=await Promise.all(input.accounts.map(account=>guard(account.accountId)))
  assert.ok(BigInt(completed[0])>BigInt(pending[0]))
  for(let index=1;index<input.accounts.length;index++)assert.equal(completed[index],pending[index])
  const refreshed=[]
  for(const entry of ['main','quick']){
   const session=await login(entry,first);await assertScopes(first,session);refreshed.push(session)
  }
  sessions.set(first.principalId,refreshed)
 })
 await check('retiring the active publication batch fences its employee relationships in the same transaction',async()=>{
  const before=await guard(input.accounts[0].accountId)
  await admin.query('BEGIN')
  try {
   await admin.query("UPDATE orgmaster_core.persistence_batches SET status='retired' WHERE id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)")
   assert.equal((await admin.query('SELECT status FROM orgmaster_contract.read_principal_employee_relationship_v1($1)',[input.accounts[0].principalId])).rows[0].status,'NONE')
   assert.ok(BigInt(await guard(input.accounts[0].accountId))>BigInt(before))
  } finally {await admin.query('ROLLBACK')}
 })
 const first=input.accounts[0],other=input.accounts.slice(1),firstLink=links[0]
 await check('central publication rolls back atomically when Session invalidation is unavailable',async()=>{
  const before=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyPath)).rows[0].payload
  const revisions=await Promise.all(input.accounts.map(a=>guard(a.accountId)))
  await admin.query('ALTER FUNCTION projed_contract.invalidate_google_sessions_v1(text) RENAME TO isolated_missing_central_invalidation')
  try {
   firstLink.status='inactive'
   await assert.rejects(publish(),/PROJED_REVOCATION_CONTRACT_UNAVAILABLE/)
   assert.deepEqual((await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyPath)).rows[0].payload,before)
   assert.deepEqual(await Promise.all(input.accounts.map(a=>guard(a.accountId))),revisions)
  } finally {
   firstLink.status='active'
   await admin.query('ALTER FUNCTION projed_contract.isolated_missing_central_invalidation(text) RENAME TO invalidate_google_sessions_v1')
  }
 })
 const untouched=await Promise.all(other.map(a=>guard(a.accountId)))
 firstLink.status='inactive';await publish()
 await check('central employment loss fences both old entries and leaves unrelated people usable',async()=>{
  for(const session of sessions.get(first.principalId))await assert.rejects(withSession(session,port=>port.query('SELECT id FROM projed_core.projects')))
  for(const [index,account] of other.entries()){
   assert.equal(await guard(account.accountId),untouched[index])
   for(const session of sessions.get(account.principalId))await assertScopes(account,session)
  }
  const session=await login('main',first)
  assert.deepEqual(await withSession(session,async port=>(await port.query('SELECT id FROM projed_core.projects')).rows),[])
  assert.deepEqual(await businessSnapshot(),original)
 })
 firstLink.status='active';await publish()
 await check('restored central employment works at re-login without creating a special link',async()=>assertScopes(first,await login('main',first)))
 firstLink.validTo=new Date(Date.now()+120_000).toISOString();await publish()
 await check('central validity deadline caps remembered and ordinary Session duration',async()=>{
  for(const remembered of [false,true]){
   const session=await login('main',{...first,remembered})
   assert.ok(session.expiresAtMs<=Date.parse(firstLink.validTo))
  }
 })
 firstLink.validTo=null;await publish()
 const futureLink={...firstLink,id:'future-cohort-employment',employeeId:other[0].employeeId,
  subject:'future-exact-identity',validFrom:new Date(Date.now()+120_000).toISOString()}
 publication.policy.identityLinks.push(futureLink);await publish()
 await check('scheduled central relationship changes cap existing employment before their effective boundary',async()=>{
  for(const remembered of [false,true]){
   const session=await login('main',{...first,remembered})
   assert.ok(session.expiresAtMs<=Date.parse(futureLink.validFrom),'login cannot outlive an already published employment change')
  }
 })
 publication.policy.identityLinks.pop();await publish()
 publication.policy.identityLinks.push({...firstLink,id:'conflicting-cohort',employeeId:other[0].employeeId,subject:'other-exact-identity'})
 await publish()
 await check('ambiguous central employment denies new login rather than choosing a privileged employee',async()=>{
  await assert.rejects(login('main',first),{code:'IDENTITY_STATE_UNAVAILABLE'})
 })
 publication.policy.identityLinks.pop();await publish()
 await check('original business rows and immutable owners remain identical after revoke, restore and conflict',async()=>{
  assert.deepEqual(await businessSnapshot(),original)
  assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 ORDER BY principal_id')).rows,owners)
 })
 console.log('COHORT '+JSON.stringify({scope:input.scope,environment:'task-owned-local',upstreamIdentity:'synthetic; no real Google token or production Session',boardIds:'isolated fixture UUIDs',accounts:input.accounts.map(a=>({email:a.email,originalUUID:a.accountId,principalId:a.principalId,authorizedBoards:input.boards.filter(b=>b.roles.some(r=>r.email===a.email)).map(b=>({title:b.title,role:b.roles.find(r=>r.email===a.email).role}))})),manualConfirmations:0,preserved:true}))
}
