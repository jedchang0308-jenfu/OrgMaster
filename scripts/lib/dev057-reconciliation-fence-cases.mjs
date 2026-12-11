import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash,randomBytes} from 'node:crypto'
import {createAdditionalAdministrationTargetFixture} from './dev070-administration-postgres-fixture.mjs'
const proj='orgmaster_core.refresh_projed_administrator_fences_v1'
const grease='orgmaster_core.refresh_grease_trap_fences_v1'
const oracleProj='orgmaster_core.refresh_projed_fences_before_107'
const oracleGrease='orgmaster_core.refresh_grease_fences_before_107'
const canonical=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
const sorted=rows=>rows.map(row=>JSON.parse(canonical(row))).sort((a,b)=>canonical(a).localeCompare(canonical(b)))
export async function verifyReconciliationFences({admin,handle,connect,human,target,drain,check}){
 assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
 for(const name of ['101_dev057_session_admission_snapshot.sql','102_dev038_scoped_grease_trap_grants.sql','103_dev057_managed_refresh_relationship_fence.sql','105_dev070_scoped_pdm_manager_accounts.sql','106_dev070_scoped_administration_identity.sql'])await admin.query(await readFile(new URL('../../db/migrations/'+name,import.meta.url),'utf8'))
 const artifact=async()=> (await admin.query("SELECT payload FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.persistence_authority t ON t.active_batch_id=a.batch_id WHERE artifact_key='orgmaster-governance.v3.json'")).rows[0].payload
 const policy=doc=>doc.publishedVersions.find(v=>v.id===doc.activePolicyVersionId).policy
 const workspace=(await admin.query("SELECT artifact_key,payload FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.persistence_authority t ON t.active_batch_id=a.batch_id WHERE artifact_key='orgmaster-versions/'||(SELECT payload->>'currentVersionId' FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-workspace.v1.json'))||'.json'")).rows[0]
 const employees=structuredClone(workspace.payload.state.employees)
 for(const id of ['employee-fence-future','employee-fence-expired']){assert.ok(!employees.some(e=>e.id===id));employees.push({id,status:'active'})}
 const workspacePayload={...workspace.payload,state:{...workspace.payload.state,employees}}
 await admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key=$2",[JSON.stringify(workspacePayload),workspace.artifact_key])
 const future=await createAdditionalAdministrationTargetFixture({admin,handle},{employeeId:'employee-fence-future'})
 const expired=await createAdditionalAdministrationTargetFixture({admin,handle},{employeeId:'employee-fence-expired'})
 await drain()
 const definitions=JSON.parse(await readFile(new URL('../../contracts/orgmaster-administration/v4/administrative-definitions.json',import.meta.url),'utf8')).definitions
 const grant=async(person,app,{from='2020-01-01T00:00:00.000Z',to=null}={})=>{
  const id=policy(await artifact()).administration.grants.find(g=>g.principalId===person.principalId&&g.applicationId===app&&g.status==='active')?.id
  const d=definitions.find(d=>d.applicationId===app),binding={catalogVersion:d.definitionVersion,contentSha256:d.definitionSha256,stableRoleId:d.profileId,roleDefinitionHash:d.definitionSha256}
  const receipt=await human.commit(await human.command(id?'replace_application_administrator':'grant_application_administrator',{grantId:id??null,target:{principalId:person.principalId,employeeId:person.employeeId,applicationId:app,validFrom:from,validTo:to},catalogBindings:{[app]:binding}}));await drain();return receipt
 }
 const revoke=async(person,app)=>{
  const id=policy(await artifact()).administration.grants.find(g=>g.principalId===person.principalId&&g.applicationId===app&&g.status==='active')?.id
  assert.ok(id);await human.commit(await human.command('revoke_application_administrator',{grantId:id}));await drain()
 }
 await admin.query("INSERT INTO orgmaster_core.grease_trap_qualifications_v1(principal_id,employee_id,status,assignment_version,valid_from,valid_until,updated_by,reason,assignment_role) VALUES($1,$2,'active',7,'2020-01-01',NULL,'isolated-107','Legacy user oracle','user')",[target.principalId,target.employeeId])
 for(const app of ['projed','grease-trap']){await grant(target,app);await grant(future,app,{from:'2099-01-01T00:00:00.000Z'});await grant(expired,app,{to:'2021-01-01T00:00:00.000Z'})}
 const signatures=[proj+'()',grease+'()']
 const facts=async()=> (await admin.query(`SELECT p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.prosecdef security_definer,p.proconfig configuration,p.provolatile volatility FROM pg_proc p WHERE p.oid=ANY($1::regprocedure[]) ORDER BY 1`,[signatures])).rows
 const before=await facts()
 const preservedSignatures=['orgmaster_core.sync_grease_trap_fences_v1()','orgmaster_core.reconcile_queued_grease_trap_fences_v1()','orgmaster_core.queue_projed_administrator_fences_v1()','orgmaster_core.reconcile_projed_administrator_fences_v1()']
 const preservedFacts=async()=> (await admin.query('SELECT p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.proconfig configuration FROM pg_proc p WHERE p.oid=ANY($1::regprocedure[]) ORDER BY 1',[preservedSignatures])).rows
 const queuesBefore=await preservedFacts()
 const unrelatedTriggers=async()=> (await admin.query("SELECT tgname,pg_get_triggerdef(oid) definition FROM pg_trigger WHERE tgrelid='orgmaster_core.principal_lifecycle_delivery_v2'::regclass AND NOT tgisinternal AND tgname NOT IN('grease_trap_identity_fence','grease_trap_identity_delivery_update_fence','projed_administrator_source_fence','projed_administrator_delivery_update_fence') ORDER BY 1")).rows
 const unrelatedBefore=await unrelatedTriggers()
 await admin.query('SET ROLE jenfu_orgmaster_migrator')
 try{for(const [name,clone] of [[proj,oracleProj],[grease,oracleGrease]]){const source=before.find(f=>f.signature===name+'()').definition;await admin.query(source.replace(name+'(',clone+'('));await admin.query('REVOKE ALL ON FUNCTION '+clone+'() FROM PUBLIC')}}finally{await admin.query('RESET ROLE')}
 const fences=async()=>({projed:(await admin.query('SELECT principal_id,snapshot,xmin::text revision FROM orgmaster_core.projed_administrator_fences_v1 ORDER BY principal_id')).rows,grease:(await admin.query('SELECT principal_id,snapshot,xmin::text revision FROM orgmaster_core.grease_trap_effective_fences_v1 ORDER BY principal_id')).rows,consumer:(await admin.query('SELECT principal_id,generation::text FROM projed_core.principal_session_fences_v1 ORDER BY principal_id')).rows,sessions:(await admin.query('SELECT token_hash FROM grease_trap_core.sessions ORDER BY token_hash')).rows})
 const snapshots=value=>({projed:value.projed.map(({revision,...row})=>row),grease:value.grease.map(({revision,...row})=>row),consumer:value.consumer,sessions:value.sessions})
 const refresh=async(old=false)=>admin.query('SELECT '+(old?oracleProj:proj)+'(); SELECT '+(old?oracleGrease:grease)+'()')
 const migration=await readFile(new URL('../../db/migrations/107_dev057_scoped_deferred_administration_fences.sql',import.meta.url),'utf8')
 await check('107 replaces only exact candidate/snapshot sources and preserves owner ACL security and queue functions',async()=>{
  await admin.query(migration)
  assert.deepEqual(await preservedFacts(),queuesBefore);assert.deepEqual(await unrelatedTriggers(),unrelatedBefore)
  const after=await facts(),meta=rows=>rows.map(({definition,...v})=>v);assert.deepEqual(meta(after),meta(before))
  const replacements=[
   ['FOR target IN SELECT principal_id FROM orgmaster_contract.v_projed_application_administrators_v1',"FOR target IN SELECT principal_id FROM orgmaster_core.read_administration_fence_candidates_v1('projed')"],
   ['FROM orgmaster_contract.v_projed_application_administrators_v1','FROM orgmaster_contract.read_projed_application_administrators_v1(target.principal_id,NULL)'],
   ["SELECT principal_id FROM orgmaster_contract.v_application_administrator_effective_grants_v2 WHERE application_id='grease-trap'","SELECT principal_id FROM orgmaster_core.read_administration_fence_candidates_v1('grease-trap')"],
   ['FROM orgmaster_core.v_grease_trap_effective_grants_v1 grant_row','FROM orgmaster_core.read_grease_fence_grants_for_principal_v1(target.principal_id) grant_row'],
   ['FROM orgmaster_core.v_grease_trap_effective_roles_v2 role','FROM orgmaster_core.read_grease_fence_roles_for_principal_v1(target.principal_id) role']]
  for(const row of before){let expected=row.definition;for(const [from,to] of replacements)expected=expected.replaceAll(from,to);assert.equal(after.find(f=>f.signature===row.signature).definition,expected)}
 })
 const queueCounts=async()=> (await admin.query('SELECT (SELECT count(*)::int FROM orgmaster_core.grease_trap_reconcile_queue_v1) grease,(SELECT count(*)::int FROM orgmaster_core.projed_administrator_reconcile_queue_v1) projed')).rows[0]
 await check('107 lease retries enqueue neither App fence while both completed boundaries still enqueue',async()=>{
  const delivery=(await admin.query("SELECT * FROM orgmaster_core.principal_lifecycle_delivery_v2 WHERE status='completed' ORDER BY event_id LIMIT 1")).rows[0];assert.ok(delivery)
  const original=await fences()
  await admin.query('BEGIN')
  try{
   await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='pending',receipt_id=NULL,completed_at=NULL WHERE event_id=$1",[delivery.event_id])
   assert.deepEqual(await queueCounts(),{grease:1,projed:1})
   await admin.query('SET CONSTRAINTS ALL IMMEDIATE');await admin.query('SET CONSTRAINTS ALL DEFERRED')
   assert.deepEqual(await queueCounts(),{grease:0,projed:0})
   // Actual workload claim executes pending -> processing and lease/generation changes.
   await admin.query('SET SESSION AUTHORIZATION "orgmaster-prod-runtime@jenfu-platform-prod.iam"')
   let claim
   try{claim=await admin.query("SELECT * FROM orgmaster_core.claim_principal_lifecycle_v2('principal-workload:orgmaster-managed-identity-lifecycle',$1::uuid,2)",[randomBytes(16).toString('hex')])}finally{await admin.query('RESET SESSION AUTHORIZATION')}
   assert.equal(claim.rows.length,1)
   assert.deepEqual(await queueCounts(),{grease:0,projed:0})
   await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET lease_until=lease_until+interval '1 second',last_error_code='isolated-retry' WHERE event_id=$1",[delivery.event_id])
   assert.deepEqual(await queueCounts(),{grease:0,projed:0})
   await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='pending',lease_id=NULL,lease_until=NULL,attempt_count=LEAST(attempt_count+1,5),next_attempt_at=clock_timestamp() WHERE event_id=$1",[delivery.event_id])
   assert.deepEqual(await queueCounts(),{grease:0,projed:0})
   await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='completed',receipt_id=$2,completed_at=$3 WHERE event_id=$1",[delivery.event_id,delivery.receipt_id,delivery.completed_at])
   assert.deepEqual(await queueCounts(),{grease:1,projed:1})
   await admin.query('SET CONSTRAINTS ALL IMMEDIATE');assert.deepEqual(await queueCounts(),{grease:0,projed:0})
  }finally{await admin.query('ROLLBACK')}
  assert.deepEqual(await fences(),original)
 })
 await check('107 retains current future expired and revoked appointment candidates without widening effective access',async()=>{
  for(const app of ['projed','grease-trap']){
   const ids=(await admin.query('SELECT principal_id FROM orgmaster_core.read_administration_fence_candidates_v1($1) ORDER BY principal_id',[app])).rows.map(r=>r.principal_id)
   assert.deepEqual(ids,[target.principalId,future.principalId,expired.principalId].sort())
  }
  assert.deepEqual((await admin.query("SELECT * FROM orgmaster_core.read_administration_fence_candidates_v1('unsupported')")).rows,[])
  for(const person of [target,future,expired,{principalId:human.principalId}]){
   for(const [scoped,legacy] of [['read_grease_fence_roles_for_principal_v1','v_grease_trap_effective_roles_v2'],['read_grease_fence_grants_for_principal_v1','v_grease_trap_effective_grants_v1']])assert.deepEqual(sorted((await admin.query('SELECT * FROM orgmaster_core.'+scoped+'($1)',[person.principalId])).rows),sorted((await admin.query('SELECT * FROM orgmaster_core.'+legacy+' WHERE principal_id=$1',[person.principalId])).rows))
  }
 })
 await check('107 unchanged reconciliation preserves snapshots row versions sessions and consumer generations',async()=>{
  const token=randomBytes(32).toString('hex');await admin.query("INSERT INTO grease_trap_core.sessions VALUES($1,$2,$3,7,clock_timestamp()+interval '1 hour')",[token,target.principalId,target.employeeId])
  const snapshot=await fences();await refresh();await refresh();assert.deepEqual(await fences(),snapshot)
 })
 await check('107 removed appointments still reconcile existing fence UNION and match literal old snapshots',async()=>{
  await admin.query('BEGIN')
  try{
   const doc=await artifact();policy(doc).administration.grants=policy(doc).administration.grants.filter(g=>!(g.principalId===target.principalId&&['projed','grease-trap'].includes(g.applicationId)))
   // Named test-only corrupt-source arrangement; restore the guard before every observation.
   await admin.query('ALTER TABLE orgmaster_core.persistence_artifacts DISABLE TRIGGER administration_artifact_fence')
   try{await admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_key='orgmaster-governance.v3.json'",[JSON.stringify(doc)])}finally{await admin.query('ALTER TABLE orgmaster_core.persistence_artifacts ENABLE TRIGGER administration_artifact_fence')}
   await admin.query('SAVEPOINT before_reconcile');await refresh(true);const old=snapshots(await fences());await admin.query('ROLLBACK TO SAVEPOINT before_reconcile');await refresh();assert.deepEqual(snapshots(await fences()),old)
  }finally{await admin.query('ROLLBACK')}
 })
 await check('107 native replace and revoke preserve legacy user entry while fencing removed administrator access',async()=>{
  const generation=async()=>Number((await admin.query('SELECT generation FROM projed_core.principal_session_fences_v1 WHERE principal_id=$1',[target.principalId])).rows[0].generation)
  const old=await generation();await grant(target,'projed',{to:'2099-01-01T00:00:00.000Z'});assert.equal(await generation(),old+1)
  await grant(target,'grease-trap',{from:'2099-01-01T00:00:00.000Z'});assert.equal((await admin.query('SELECT count(*)::int n FROM grease_trap_core.sessions WHERE principal_id=$1',[target.principalId])).rows[0].n,0)
  await grant(target,'grease-trap')
  await admin.query("INSERT INTO grease_trap_core.sessions VALUES($1,$2,$3,7,clock_timestamp()+interval '1 hour')",[randomBytes(32).toString('hex'),target.principalId,target.employeeId])
  await revoke(target,'grease-trap');assert.equal((await admin.query('SELECT count(*)::int n FROM grease_trap_core.sessions WHERE principal_id=$1',[target.principalId])).rows[0].n,0)
  const row=(await admin.query('SELECT * FROM orgmaster_contract.read_grease_trap_grant_v2($1,$2)',[target.principalId,target.employeeId])).rows;assert.equal(row.length,1);assert.equal(row[0].application_admin,false)
  await revoke(target,'projed');assert.deepEqual((await admin.query('SELECT * FROM orgmaster_contract.read_projed_application_administrators_v1($1,$2)',[target.principalId,target.employeeId])).rows,[])
  await revoke(future,'projed');assert.ok((await admin.query("SELECT * FROM orgmaster_core.read_administration_fence_candidates_v1('projed') WHERE principal_id=$1",[future.principalId])).rows.length)
 })
 await check('107 missing native consumers roll back actual administration commands and leave no queue',async()=>{
  for(const [app,signature,temporary] of [['projed','projed_contract.invalidate_principal_sessions_v1(text)','dev107_missing_projed'],['grease-trap','grease_trap_contract.invalidate_principal_sessions_v1(text)','dev107_missing_grease']]){
   const original=await artifact(),snapshot=await fences(),name=signature.split('(')[0].split('.').at(-1),schema=signature.split('.')[0]
   await admin.query('ALTER FUNCTION '+signature+' RENAME TO '+temporary)
   try{await assert.rejects(grant(target,app),/REVOCATION_(CONTRACT_)?UNAVAILABLE/)}finally{await admin.query('ALTER FUNCTION '+schema+'.'+temporary+'(text) RENAME TO '+name)}
   assert.deepEqual(await artifact(),original);assert.deepEqual(await fences(),snapshot)
  }
  for(const table of ['projed_administrator_reconcile_queue_v1','grease_trap_reconcile_queue_v1'])assert.equal((await admin.query('SELECT count(*)::int n FROM orgmaster_core.'+table)).rows[0].n,0)
 })
 console.log(JSON.stringify({check:'reconciliation-fences-107',sourceSha256:createHash('sha256').update(migration.replaceAll('\r\n','\n')).digest('hex'),nativePeople:4,oracle:'literal installed pre-107 functions and canonical role/grant views',sharedDatabaseMutation:false,productionCpuConclusion:'NOT_MEASURED'}))
}
