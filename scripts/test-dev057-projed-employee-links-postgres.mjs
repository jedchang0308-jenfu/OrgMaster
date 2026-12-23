import assert from 'node:assert/strict'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { verifyCentralEmployeeLoginCases } from './lib/dev057-central-employee-login-cases.mjs'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { withAdministrationPostgresFixture, prepareAdministrationInitializationFixture, drainAdministrationFixtureEvents, createAdministrativeHumanFixture } from './lib/dev070-administration-postgres-fixture.mjs'

const platformRoot = process.env.ORGMASTER_DEV057_PLATFORM_ROOT ?? 'C:/VIBE CODING/Jenfu-Platform'
const projedRoot = process.env.ORGMASTER_DEV057_PROJED_ROOT
assert.ok(projedRoot, 'An explicit registered ProJED source checkout is required')
const adapter = await import(pathToFileURL(resolve(platformRoot, 'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
const { captureSessionPermissions } = await import(pathToFileURL(resolve(projedRoot, 'server/sessionPermissions.ts')).href)
const { PostgresAppSessionStore } = await import(pathToFileURL(resolve(projedRoot, 'server/postgresAppSessionStore.ts')).href)
const { runActorTransaction } = await import(pathToFileURL(resolve(projedRoot, 'server/actorTransaction.ts')).href)
const { hasEmployeeSession } = await import(pathToFileURL(resolve(projedRoot, 'server/employeeLinks.ts')).href)
const { runCalendarFeedTransaction } = await import(pathToFileURL(resolve(projedRoot, 'server/calendarFeedTransaction.ts')).href)
const { CollaborationWriteRepository } = await import(pathToFileURL(resolve(projedRoot, 'server/collaborationWrite.ts')).href)
const { manageProjedEmployeeLink } = await import('../server/orgmasterProjedEmployeeLinks.ts')
const { createProjedUsersService } = await import('../server/orgmasterProjedUsers.ts')
const { projectUserEmployeeRelationships } = await import('../server/orgmasterUserEmployeeRelationships.ts')
const { createUsersService } = await import('../server/orgmasterUsers.ts')
let passed = 0
await withAdministrationPostgresFixture(async fixture => {
 const { admin, connect, handle } = fixture
 const check = async (name, run) => { await run(); passed++; console.log('PASS ' + name) }
 await admin.query('CREATE ROLE projed_owner_disposable NOLOGIN; CREATE ROLE projed_runtime_disposable LOGIN; CREATE ROLE projed_importer_disposable NOLOGIN; CREATE ROLE jenfu_grease_trap_runtime NOLOGIN')
 for (const name of (await readdir('db/migrations')).filter(n => /^\d{3}_.*\.sql$/.test(n) && Number(n.slice(0,3)) >= 51 && Number(n.slice(0,3)) <= 69).sort()) await admin.query(await readFile(resolve('db/migrations',name),'utf8'))
 await admin.query(`GRANT CREATE ON DATABASE "${handle.databaseName}" TO projed_owner_disposable; SET ROLE projed_owner_disposable`)
 try {
  for (const name of (await readdir(resolve(projedRoot,'db/migrations'))).filter(n => /^\d{4}_.*\.sql$/.test(n)).sort()) {
   try { await admin.query(await readFile(resolve(projedRoot,'db/migrations',name),'utf8')) }
   catch (error) { throw new Error('PROJED_MIGRATION_FAILED:' + name, { cause: error }) }
  }
 } finally { await admin.query('RESET ROLE') }
 for (const name of ['070_dev057_projed_user_directory.sql','071_dev057_all_user_directory.sql','072_dev057_user_directory_optimized_grants.sql',
  '073_dev057_bulk_principal_mapping_counts.sql','073_dev070_fms_administrative_projection_current.sql','074_dev057_materialize_active_principal_publication.sql',
  '075_dev059_administration_lifecycle_application_scope.sql','076_dev038_grease_trap_qualification.sql','077_dev070_full_application_admin.sql',
  '078_dev070_administration_canonical_write.sql','079_dev038_grease_trap_administrator.sql','080_dev070_administration_session_lifetime.sql',
  '081_dev070_grease_trap_change_log.sql','082_dev057_projed_employee_links.sql','088_dev057_central_employee_relationship.sql',
  '089_dev057_targeted_lifecycle_session_invalidation.sql']) {
  try { await admin.query(await readFile(resolve('db/migrations',name),'utf8')) }
  catch (error) { throw new Error('OWNER_MIGRATION_FAILED:' + name, { cause: error }) }
 }
 await admin.query(await readFile(resolve(projedRoot,'qa/dev-139/s3/seed.sql'),'utf8'))
 const runtime = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
 const platform = await connect('platform-prod-runtime@jenfu-platform-prod.iam')
 const projed = await connect('projed_runtime_disposable')
 const initialization = await prepareAdministrationInitializationFixture(fixture)
 await initialization.initialize()
 await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle}))
 await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:'principal-legacy'})
 const human = await createAdministrativeHumanFixture(fixture)
 const actor = { ...human.actor, principalId: human.principalId }
 if (process.argv.includes('--erp-after-login')) {
  assert.ok(process.env.ORGMASTER_DEV057_ERP_ROOT && process.env.ORGMASTER_DEV057_PDM_ROOT)
  const { prepareErpManagedTargetFixture, verifyErpExpenseProduction } = await import('./lib/dev057-erp-production-cases.mjs')
  const { installPdmNativeFixture } = await import('./lib/dev057-pdm-native-fixture.mjs')
  const erpTarget = await prepareErpManagedTargetFixture(fixture,{templateEmployeeId:'employee-legacy'})
  await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle}))
  await installPdmNativeFixture({ admin, handle, pdmRoot:process.env.ORGMASTER_DEV057_PDM_ROOT })
  for (const name of [
   '082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql',
   '084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql',
   '086_dev070_grease_admin_qualification_writer.sql','087_dev070_projed_owner_admission.sql',
   '090_dev057_unified_pdm_qualification.sql','092_dev057_projet_scoped_principal_admission.sql',
   '093_dev057_scoped_employee_relationship_deadlines.sql',
  ]) await admin.query((await readFile(resolve('db/migrations',name),'utf8')).replaceAll('\r\n','\n'))
  return verifyErpExpenseProduction({admin,connect,handle,actor,check,platformRoot,erpRoot:process.env.ORGMASTER_DEV057_ERP_ROOT,erpTarget})
 }
 if (process.argv.includes('--governance-readers')) {
  const { verifyGovernanceReaders } = await import('./lib/dev057-governance-reader-cases.mjs')
  return verifyGovernanceReaders({ ...fixture, runtime, platform, projed, actor, check, human, adapter })
 }
 // Standalone link tests exercise the current directory service, which reads the
 // batched relationship contract. The PDM upgrade suite stages its own predecessors.
 if (!process.env.ORGMASTER_DEV057_PDM_ROOT) {
  const { installPdmNativeFixture } = await import('./lib/dev057-pdm-native-fixture.mjs')
  const pdmRoot = process.env.ORGMASTER_DEV148_PDM_ROOT ?? resolve(platformRoot,'../AI_PDM')
  await installPdmNativeFixture({admin,handle,pdmRoot})
  for (const name of [
   '082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql',
   '084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql',
   '086_dev070_grease_admin_qualification_writer.sql','087_dev070_projed_owner_admission.sql',
   '090_dev057_unified_pdm_qualification.sql','092_dev057_projet_scoped_principal_admission.sql',
   '093_dev057_scoped_employee_relationship_deadlines.sql','097_dev057_scoped_user_directory.sql',
  ]) {
   await admin.query((await readFile(resolve('db/migrations',name),'utf8')).replaceAll('\r\n','\n'))
  }
 }
 const localId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', subject = 'synthetic-google-a'
 const principal = 'principal-personal:' + randomUUID(), employeeId = 'employee-two', identityId = randomUUID()
 await admin.query(`INSERT INTO orgmaster_core.principal_owners_v2 VALUES($1,'personal',NULL,'human_personal',clock_timestamp(),'isolated-employee-link-case')`,[principal])
 await admin.query(`INSERT INTO orgmaster_core.principal_subjects_v2 VALUES('https://accounts.google.com',$1,$2,'personal',NULL,clock_timestamp(),'isolated-employee-link-case')`,[subject,principal])
 await admin.query(`INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) VALUES($1,$2,'active')`,[principal,subject])
 await admin.query(`INSERT INTO orgmaster_core.managed_daily_identities(identity_record_id,employee_id,principal_id,directory_customer_id,directory_user_id,last_verified_primary_email,link_state,created_by,updated_by)
  VALUES($1,$2,$3,'fixture-customer',$4,'a@example.invalid','directory_linked_pending_auth','fixture','fixture')`,[identityId,employeeId,'principal-managed:'+identityId,subject])
 await admin.query(`INSERT INTO orgmaster_core.managed_identity_observations(identity_record_id,primary_email,directory_state,adapter_outcome,trusted_observed_at,last_attempt_at,freshness)
  VALUES($1,'a@example.invalid','present','success',clock_timestamp(),clock_timestamp(),'fresh')`,[identityId])
 const workspace='12222222-2222-4222-8222-222222222222', board='22222222-2222-4222-8222-222222222222'
 const oldRecord=randomUUID(), oldInvite=randomUUID()
 await admin.query(`INSERT INTO projed_core.knowledge_records(id,tenant_id,project_id,record_type,title,content,occurred_at,status,visibility,recorded_by,created_by)
  VALUES($1,$2,$3,'meeting','Existing meeting','Existing content must remain byte-identical',clock_timestamp(),'published','project',$4,$4)`,[oldRecord,workspace,board,localId])
 await admin.query(`INSERT INTO projed_core.board_invites(id,tenant_id,project_id,legacy_workspace_id,legacy_board_id,email,status,token_hash,expires_at,accepted_at)
  VALUES($1,$2,$3,'ws-b','board-shared','a@example.invalid','accepted',$4,clock_timestamp()-interval '5 months',clock_timestamp()-interval '6 months')`,[oldInvite,workspace,board,randomBytes(32).toString('hex')])
 await admin.query(`INSERT INTO projed_core.audit_logs(id,tenant_id,project_id,actor_id,action,entity_table,entity_id,after_data)
  VALUES($1,$2,$3,$4,'invite_accepted','board_invites',$5,'{"original":true}')`,[randomUUID(),workspace,board,localId,oldInvite])
 const calendarToken=randomBytes(32).toString('hex')
 await admin.query(`INSERT INTO projed_core.calendar_subscriptions(id,owner_user_id,name,token_hash,filters_json)
  VALUES($1,$2,'Existing subscription',$3,'{}')`,[randomUUID(),localId,calendarToken])
 const directory = { readByDirectoryKey: async (customerId,userId) => ({ok:true,observedAt:new Date().toISOString(),user:{customerId,userId,primaryEmail:'a@example.invalid',directoryState:'present',sourceEtag:null}}) }
 const list = async () => (await runtime.query('SELECT orgmaster_core.manage_projed_user_v1($1::jsonb,NULL) result',[JSON.stringify(actor)])).rows[0].result
 const row = async () => (await list()).users.find(user => user.googleSubject===subject)
 const cmd = async action => { const value = await row(); return {commandId:randomUUID(),googleSubject:subject,employeeId,expectedRevision:value.revision,linkRevision:value.employeeLink.revision,action} }
 const relation = async () => (await projed.query('SELECT * FROM orgmaster_contract.read_projed_employee_link_v1($1,$2)',[principal,subject])).rows
 const guard = async (id=localId) => String((await admin.query('SELECT revision FROM projed_core.account_authorization_guards WHERE local_user_id=$1',[id])).rows[0].revision)
 const capture = async (entry='main', revision) => {
  await projed.query('BEGIN')
  try {
   await projed.query("SELECT set_config('projed.actor_local_user_id',$1,true),set_config('projed.actor_guard_revision',$2,true),set_config('projed.actor_principal_id',$3,true),set_config('projed.actor_entry',$4,true),set_config('projed.actor_context_id',$5,true)",[localId,revision??await guard(),principal,entry,randomUUID()])
   const result = await captureSessionPermissions(projed,{principalId:principal,principalKind:'personal',googleSubject:subject})
   await projed.query('ROLLBACK'); return result
  } catch (error) { await projed.query('ROLLBACK'); throw error }
 }
 const unchangedTables=['profiles','google_identity_proofs','tenants','projects','tenant_members','project_members','board_role_permissions','wbs_items','knowledge_records','record_task_links','board_invites','audit_logs','calendar_subscriptions']
 // Calendar's normal read updates last_accessed_at. Compare its configuration,
 // bearer binding and ownership; every business row retains all its columns.
 const businessSnapshot = async () => { const snapshot={}; for(const table of unchangedTables) snapshot[table]=(await admin.query(`SELECT COALESCE(jsonb_agg(value ORDER BY value::text),'[]'::jsonb) rows FROM (SELECT ${table==='calendar_subscriptions'?"to_jsonb(t)-'last_accessed_at'":'to_jsonb(t)'} value FROM projed_core.${table} t) snapshot`)).rows[0].rows; return snapshot }
 let finishPdm
 if(process.env.ORGMASTER_DEV057_PDM_ROOT){
  const {verifyUnifiedPdmQualification}=await import('./lib/dev057-unified-pdm-cases.mjs')
  finishPdm = await verifyUnifiedPdmQualification({admin,connect,handle,actor,principal,subject,employeeId,check,businessSnapshot})
 }
 const original = await businessSnapshot()
 const originalOwnership=(await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[principal])).rows
 const before=await capture(), oldGuard=await guard()
 const shared='22222222-2222-4222-8222-222222222222', own='21111111-1111-4111-8111-111111111111', unrelated='23333333-3333-4333-8333-333333333333'
 // Only upstream token/current-state proof is synthetic. ProJED login, stored
 // Sessions, permission snapshots, actor guards and private reads are real.
 assert.equal(handle.targetClass,'task-owned-local')
 assert.equal((await admin.query("SELECT to_regprocedure('platform_contract.read_projed_principal_state_v1(text,text,text)') value")).rows[0].value,null)
 await admin.query(`CREATE FUNCTION platform_contract.read_projed_principal_state_v1(p_issuer text,p_subject text,p_principal text)
  RETURNS TABLE(contract_version text,principal_id text,principal_kind text,employee_id text,identity_issuer text,
   identity_subject text,google_subject text,mapping_revision bigint,auth_epoch bigint,revoked_before timestamptz,read_at timestamptz)
  LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
   SELECT 'jenfu.platform.projed-principal-state.v1',owner.principal_id,owner.principal_kind,owner.employee_id,
    'https://securetoken.google.com/isolated-case',p_subject,admission.google_subject,
    admission.mapping_revision,1::bigint,NULL::timestamptz,clock_timestamp()-interval '100 milliseconds'
   FROM orgmaster_core.projed_principal_admissions admission JOIN orgmaster_core.principal_owners_v2 owner USING(principal_id)
   WHERE owner.principal_id=p_principal AND p_issuer='https://securetoken.google.com/isolated-case'
    AND (p_subject='isolated-case-subject' OR p_subject='cohort:'||owner.principal_id) AND admission.status='active';
  $$;
  REVOKE ALL ON FUNCTION platform_contract.read_projed_principal_state_v1(text,text,text) FROM PUBLIC;
  GRANT USAGE ON SCHEMA platform_contract TO projed_runtime_disposable;
  GRANT EXECUTE ON FUNCTION platform_contract.read_projed_principal_state_v1(text,text,text) TO projed_runtime_disposable;`)
 const sessionClient=await connect('projed_runtime_disposable')
 const database={checkout:async()=>({client:sessionClient,release(){}})}
 const sessionStore=new PostgresAppSessionStore(database)
 const config={env:'disposable',profile:JSON.parse(await readFile(resolve(projedRoot,'config/dev-139/s3-read-disposable.profile.json'),'utf8'))}
 const login=async (entry,account={principalId:principal,googleSubject:subject},previous=null)=>{
  const hash=()=>randomBytes(32).toString('hex'),now=Date.now(),tokenHash=hash(),stateHash=hash(),claimHash=hash()
  const row={tokenHash,stateHash,entry,publicOrigin:'https://projed.example.invalid',returnPath:'/',oldSessionHash:previous?.tokenHash??null,rememberDevice:account.remembered===true,
   codeVerifier:randomBytes(32).toString('base64url'),status:'pending',claimHash:null,completedSessionHash:null,expiresAtMs:now+300_000}
  await sessionStore.begin(row); await sessionStore.claim(tokenHash,stateHash,claimHash,now)
  const revision=String((await admin.query('SELECT mapping_revision FROM orgmaster_core.projed_principal_admissions WHERE principal_id=$1',[account.principalId])).rows[0].mapping_revision)
  return sessionStore.complete({tokenHash,stateHash,claimHash,sessionTokenHash:hash(),contextId:randomUUID(),entry,nowMs:now,
   identity:{contractVersion:'jenfu.sso-handoff.v4',manifestSha256:'a'.repeat(64),issuer:'https://platform.example.invalid/api/sso',audience:'projed',
    identityIssuer:'https://securetoken.google.com/isolated-case',identitySubject:account.principalId===principal?'isolated-case-subject':'cohort:'+account.principalId,principalId:account.principalId,
    principalKind:'personal',employeeId:null,googleSubject:account.googleSubject,authEpoch:1,authenticatedAtMs:now-60_000,revokedBeforeMs:null,
    issuedAtMs:now-1,expiresAtMs:now+59_000,currentStateExpiresAtMs:now+10_000,sourceSessionExpiresAtMs:now+28_800_000,mappingRevision:revision}})
 }
 const sessionActor=session=>({
  principalId:session.identity.principalId,principalKind:session.identity.principalKind,googleSubject:session.identity.googleSubject,localUserId:session.localUserId,entry:session.entry,
  contextId:session.contextId,accountGuardRevision:session.accountGuardRevision,expiresAtMs:session.expiresAtMs,sessionTokenHash:session.tokenHash})
 const withSession=async(session,callback)=>runActorTransaction(database,config,sessionActor(session),callback)
 const oldSessions=[await login('main'),await login('quick')]
 const calendarBoards=async()=>runCalendarFeedTransaction(database,{...config,env:'managed'},calendarToken,async port=>(await port.query('SELECT id::text FROM projed_core.projects')).rows.map(r=>r.id))
 await check('original failure: legacy shared membership is excluded for an unlinked personal principal',async()=>{
  assert.ok(before.boards[own]?.capabilities.includes('read_board')); assert.equal(before.boards[shared],undefined)
  assert.equal(before.boards[unrelated],undefined); assert.equal((await row()).employeeLink.status,'AVAILABLE')
  assert.ok(!(await calendarBoards()).includes(shared))
 })
 await check('central native employee classification does not require a ProJED-specific confirmation',async()=>{
  const originalOwner=(await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[actor.principalId])).rows
  const value=await projectUserEmployeeRelationships(runtime,{users:[{principalId:actor.principalId,googleSubject:'unconfirmed-app-subject',kind:'personal',employeeLink:{status:'AVAILABLE'}}]})
  assert.equal(value.users[0].employeeRelationship.status,'ACTIVE')
  assert.equal(value.users[0].employeeRelationship.employeeId,'employee-legacy')
  assert.equal(value.users[0].employeeLink.status,'AVAILABLE')
  assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[actor.principalId])).rows,originalOwner)
 })
 await check('central display uses the effective publication and rejects draft, future, expired, retired and conflicting employee relationships',async()=>{
  await admin.query('BEGIN')
  try {
   const originalDocument=(await admin.query(`SELECT payload FROM orgmaster_core.persistence_artifacts WHERE
    batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)
    AND artifact_key='orgmaster-governance.v3.json'`)).rows[0].payload
   const target='principal-classification-'+randomUUID()
   const link={id:'classification-link',principalId:target,issuer:'https://classification.example.invalid',subject:'exact-subject',employeeId,
    status:'active',validFrom:'2020-01-01T00:00:00Z',validTo:null}
   const publish=async links=>{
    const document=structuredClone(originalDocument)
    document.draft.identityLinks.push(link)
    document.publishedVersions.find(version=>version.id===document.activePolicyVersionId).policy.identityLinks.push(...links)
    await admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,
     canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
     WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)
      AND artifact_key='orgmaster-governance.v3.json'`,[JSON.stringify(document)])
   }
   const state=async()=>(await projectUserEmployeeRelationships(admin,{users:[{principalId:target}]})).users[0].employeeRelationship.status
   await publish([]);assert.equal(await state(),'NONE')
   await publish([{...link,validFrom:'2100-01-01T00:00:00Z'}]);assert.equal(await state(),'NONE')
   await publish([{...link,validTo:'2020-01-02T00:00:00Z'}]);assert.equal(await state(),'NONE')
   await publish([link]);assert.equal(await state(),'ACTIVE')
   await publish([link,{...link,id:'classification-conflict',subject:'different-subject',employeeId:'employee-legacy'}]);assert.equal(await state(),'CONFLICT')
   await publish([link])
   await admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=jsonb_set(payload,'{state,employees}',
    (SELECT jsonb_agg(CASE WHEN employee->>'id'=$1 THEN jsonb_set(employee,'{status}','"inactive"'::jsonb) ELSE employee END)
     FROM jsonb_array_elements(payload#>'{state,employees}') employee))
    WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)
     AND artifact_key='orgmaster-versions/current.json'`,[employeeId])
   assert.equal(await state(),'NONE')
  } finally { await admin.query('ROLLBACK') }
 })
 const first=await cmd('link-employee')
 await check('wrong employee, stale revision, missing proof and nonadministrator cannot create a relationship',async()=>{
  for(const command of [{...first,employeeId:'employee-legacy'},{...first,linkRevision:'8'}]) await assert.rejects(manageProjedEmployeeLink(runtime,actor,command,directory))
  await assert.rejects(runtime.query('SELECT orgmaster_core.manage_projed_employee_link_v1($1,$2,NULL)',[JSON.stringify(actor),JSON.stringify(first)]),/PROJED_EMPLOYEE_LINK_PROOF_INVALID/)
  await assert.rejects(manageProjedEmployeeLink(runtime,{...actor,principalId:principal},first,directory))
  assert.deepEqual(await relation(),[]); assert.equal(await guard(),oldGuard)
 })
 await check('verified normal owner command links the existing account and fences both old entries',async()=>{
  await createProjedUsersService(runtime,undefined,directory).manage(actor,first)
  assert.equal((await relation())[0].status,'ACTIVE'); assert.notEqual(await guard(),oldGuard)
  for(const entry of ['main','quick']) {
   const fresh=await capture(entry); assert.ok(fresh.boards[shared]?.capabilities.includes('read_board'))
   assert.equal(fresh.boards[shared].role,'member'); assert.equal(fresh.boards[unrelated],undefined)
   assert.equal(fresh.employeeLink.employeeId,employeeId)
   const stale=await capture(entry,oldGuard); assert.deepEqual(stale.boards,{})
  }
 })
 await check('both real runtime directories retain the confirmed personal Principal as an employee without changing app grants or content',async()=>{
  const content=await businessSnapshot()
  const all=await createUsersService(runtime).read(actor)
  const direct=await createProjedUsersService(runtime).manage(actor)
  const fromAll=all.users.find(user=>user.principalId===principal)
  const fromDirect=direct.users.find(user=>user.principalId===principal)
  assert.equal(fromAll.employeeRelationship.status,'ACTIVE')
  assert.equal(fromAll.employeeRelationship.employeeId,employeeId)
  assert.equal(fromDirect.employeeRelationship.status,'ACTIVE')
  assert.equal(fromDirect.employeeRelationship.employeeId,employeeId)
  assert.equal(fromDirect.accountId,localId);assert.equal(fromDirect.kind,'personal')
  assert.equal(fromDirect.employeeLink.status,'ACTIVE')
  const noAppMetadata=await projectUserEmployeeRelationships(runtime,{users:[{principalId:principal,systems:[]}]})
  assert.equal(noAppMetadata.users[0].employeeRelationship.status,'ACTIVE')
  assert.equal(noAppMetadata.users[0].employeeRelationship.employeeId,employeeId)
  assert.deepEqual(await businessSnapshot(),content)
  assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[principal])).rows,originalOwnership)
 })
 let newSessions
 await check('real main/Quick login retains original UUID; old Sessions fail and new Sessions read only original scopes',async()=>{
  for(const session of oldSessions) await assert.rejects(withSession(session,port=>port.query('SELECT id FROM projed_core.projects')))
  newSessions=[await login('main'),await login('quick')]
  for(const session of newSessions) {
   assert.equal(session.localUserId,localId)
   const ids=await withSession(session,async port=>(await port.query('SELECT id::text FROM projed_core.projects')).rows.map(r=>r.id))
   assert.ok(ids.includes(shared)); assert.ok(ids.includes(own)); assert.ok(!ids.includes(unrelated))
  }
  const feed=await calendarBoards(); assert.ok(feed.includes(shared)); assert.ok(!feed.includes(unrelated))
 })
 await check('replay after a lost response is idempotent; changed content with the same ID is rejected',async()=>{
  const revision=await guard(); await manageProjedEmployeeLink(runtime,actor,first,directory)
  assert.equal(await guard(),revision)
  await assert.rejects(manageProjedEmployeeLink(runtime,actor,{...first,action:'unlink-employee'},directory),/PROJED_USER_CONFLICT/)
 })
 await check('UUID, immutable Principal, memberships, roles, task/record content and audit history are preserved byte-for-byte',async()=>{
  assert.deepEqual(await businessSnapshot(),original)
  assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[principal])).rows,originalOwnership)
  assert.equal((await admin.query('SELECT local_user_id::text FROM projed_core.google_identity_proofs WHERE google_subject=$1',[subject])).rows[0].local_user_id,localId)
 })
 await check('subsequent invite writes use the captured, bound Session relation without a new upstream lookup',async()=>{
  for(const session of newSessions) assert.equal(await withSession(session,port=>hasEmployeeSession(port,sessionActor(session))),true)
 })
 await check('unlink revokes old access without deleting the personal workspace or business data',async()=>{
  const revision=await guard(); await manageProjedEmployeeLink(runtime,actor,await cmd('unlink-employee'),directory)
  assert.notEqual(await guard(),revision); const now=await capture()
  assert.equal(now.boards[shared],undefined); assert.ok(now.boards[own]?.capabilities.includes('read_board'))
  assert.ok(!(await calendarBoards()).includes(shared))
  assert.deepEqual(await businessSnapshot(),original)
  for(const session of newSessions) await assert.rejects(withSession(session,port=>port.query('SELECT id FROM projed_core.projects')))
 })
 await check('competing administrative commands have one winner and retain the original ownership',async()=>{
  const a=await cmd('link-employee'), b={...a,commandId:randomUUID()}
  const other=await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  const results=await Promise.allSettled([manageProjedEmployeeLink(runtime,actor,a,directory),manageProjedEmployeeLink(other,actor,b,directory)])
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1)
  assert.equal((await relation())[0].status,'ACTIVE')
 })
 await check('Directory suspension revokes an active link; restoring Directory alone does not restore access',async()=>{
  const revision=await guard()
  await admin.query("UPDATE orgmaster_core.managed_identity_observations SET directory_state='suspended' WHERE identity_record_id=$1",[identityId])
  assert.equal((await relation())[0].status,'INACTIVE'); assert.notEqual(await guard(),revision)
  assert.equal((await createProjedUsersService(runtime).manage(actor)).users.find(user=>user.principalId===principal).employeeRelationship.status,'NONE')
  assert.equal((await capture()).boards[shared],undefined)
  await admin.query("UPDATE orgmaster_core.managed_identity_observations SET directory_state='present' WHERE identity_record_id=$1",[identityId])
  assert.equal((await relation())[0].status,'INACTIVE')
 })
 await check('only reviewed contract metadata is exposed; runtime cannot edit owner links or provider reservations',async()=>{
  await assert.rejects(projed.query('SELECT * FROM orgmaster_core.projed_employee_links_v1'),/permission denied/)
  await assert.rejects(runtime.query("UPDATE orgmaster_core.principal_owners_v2 SET principal_kind='employee' WHERE principal_id=$1",[principal]),/permission denied/)
 })
 await check('employee retirement revokes the link and stored Sessions; reactivation does not silently restore it',async()=>{
  await manageProjedEmployeeLink(runtime,actor,await cmd('link-employee'),directory)
  const session=await login('main'), revision=await guard()
  const setEmployee=async status=>admin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET
   payload=jsonb_set(payload,'{state,employees}',(SELECT jsonb_agg(CASE WHEN person->>'id'=$1 THEN jsonb_set(person,'{status}',to_jsonb($2::text)) ELSE person END)
    FROM jsonb_array_elements(artifact.payload#>'{state,employees}') person))
   WHERE artifact.batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)
    AND artifact.artifact_key='orgmaster-versions/current.json'`,[employeeId,status])
  await setEmployee('inactive')
  assert.equal((await relation())[0].status,'INACTIVE');assert.notEqual(await guard(),revision)
  await assert.rejects(withSession(session,port=>port.query('SELECT id FROM projed_core.projects')))
  assert.equal((await capture()).boards[shared],undefined)
  await setEmployee('active');assert.equal((await relation())[0].status,'INACTIVE')
 })
 await check('a disabled account and stale Directory proof cannot activate a relationship',async()=>{
  await admin.query("UPDATE orgmaster_core.projed_principal_admissions SET status='inactive' WHERE principal_id=$1",[principal])
  await assert.rejects(manageProjedEmployeeLink(runtime,actor,await cmd('link-employee'),directory))
  await admin.query("UPDATE orgmaster_core.projed_principal_admissions SET status='active' WHERE principal_id=$1",[principal])
  const command=await cmd('link-employee')
  await assert.rejects(runtime.query('SELECT orgmaster_core.manage_projed_employee_link_v1($1,$2,$3)',[JSON.stringify(actor),JSON.stringify(command),
   JSON.stringify({customerId:'fixture-customer',userId:subject,directoryState:'present',observedAt:'2020-01-01T00:00:00Z'})]),/PROJED_EMPLOYEE_LINK_PROOF_INVALID/)
  assert.equal((await relation())[0].status,'INACTIVE')
 })
 await check('failed session invalidation atomically rolls back the relationship command and receipt',async()=>{
  const command=await cmd('link-employee'), revision=await guard()
  await admin.query('ALTER FUNCTION projed_contract.invalidate_google_sessions_v1(text) RENAME TO isolated_missing_invalidation')
  try {
   await assert.rejects(manageProjedEmployeeLink(runtime,actor,command,directory),/PROJED_REVOCATION_CONTRACT_UNAVAILABLE/)
   assert.equal((await relation())[0].status,'INACTIVE'); assert.equal(await guard(),revision)
   assert.equal((await admin.query('SELECT 1 FROM orgmaster_core.projed_employee_link_commands_v1 WHERE command_id=$1',[command.commandId])).rowCount,0)
  } finally { await admin.query('ALTER FUNCTION projed_contract.isolated_missing_invalidation(text) RENAME TO invalidate_google_sessions_v1') }
 })
 await check('new internal invitation acceptance uses the existing account and newly verified Session relation',async()=>{
  await manageProjedEmployeeLink(runtime,actor,await cmd('link-employee'),directory)
  const session=await login('main'), token=randomBytes(32).toString('base64url'), invite=randomUUID()
  await admin.query(`INSERT INTO projed_core.board_invites(id,tenant_id,project_id,legacy_workspace_id,legacy_board_id,email,token_hash,expires_at)
   VALUES($1,$2,$3,'ws-b','board-private','a@example.invalid',$4,clock_timestamp()+interval '1 day')`,[invite,workspace,unrelated,createHash('sha256').update(token).digest('hex')])
  await withSession(session,port=>new CollaborationWriteRepository().acceptInvite(port,token,sessionActor(session)))
  assert.equal((await admin.query('SELECT status FROM projed_core.board_invites WHERE id=$1',[invite])).rows[0].status,'accepted')
  assert.equal((await admin.query('SELECT role FROM projed_core.project_members WHERE project_id=$1 AND user_id=$2',[unrelated,localId])).rows[0].role,'member')
 })
 await verifyCentralEmployeeLoginCases({admin,projed,handle,login,withSession,guard,businessSnapshot,check,originalPrincipal:principal})
 let erpTarget
 if(process.env.ORGMASTER_DEV057_ERP_ROOT){
  const {prepareErpManagedTargetFixture}=await import('./lib/dev057-erp-production-cases.mjs')
  erpTarget=await prepareErpManagedTargetFixture({admin,handle},{templateEmployeeId:employeeId})
  await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle}))
 }
 if (finishPdm) await finishPdm()
 if(process.env.ORGMASTER_DEV057_ERP_ROOT){
  assert.ok(process.env.ORGMASTER_DEV057_PDM_ROOT,'ERP onboarding checks require the native unified-PDM prerequisite')
  const {verifyErpExpenseProduction}=await import('./lib/dev057-erp-production-cases.mjs')
  await verifyErpExpenseProduction({admin,connect,handle,actor,principal,subject,employeeId,check,platformRoot,erpRoot:process.env.ORGMASTER_DEV057_ERP_ROOT,erpTarget})
 }
}, {platformRoot,maxConnections:process.env.ORGMASTER_DEV057_ERP_ROOT?24:16})
console.log(JSON.stringify({passed,environment:'task-owned disposable PostgreSQL',identity:'synthetic verified Google/Directory fixture; no production mutation'}))
