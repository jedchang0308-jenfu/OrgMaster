import path from 'node:path'
import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {randomUUID,createHash} from 'node:crypto'
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export async function verifyGreaseUserWriter(fixture){
 const {admin,handle,human,check}=fixture
 assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
 const nativeRoot = process.env.ORGMASTER_DEV057_GREASE_ROOT ?? path.resolve(import.meta.dirname, '../../../Grease-Trap-Design-System')
 assert.ok(path.isAbsolute(nativeRoot), 'ORGMASTER_DEV057_GREASE_ROOT must be absolute')
 const migrations = await Promise.all(['001_cases.sql','002_platform_sessions.sql','003_session_scope_audit.sql']
   .map(file => readFile(path.join(nativeRoot, 'db/migrations', file), 'utf8')))
 const output=new URL('../../output/dev057-grease-writer-gate/',import.meta.url);await mkdir(output,{recursive:true})
 await admin.query('CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract; GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator')
 // Load the native owner's existing fixture schema. Never arrange native core business rows.
 for (const sql of migrations) await admin.query(sql)
 const runtime=human.runtime,actor={...human.actor,principalId:human.principalId}
 await runtime.query("SET statement_timeout='30s'")
 assert.equal((await runtime.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')
 const live=JSON.parse(await readFile(new URL('live-functions.json',output),'utf8'))
 const signatures=live.map(f=>f.signature)
 const actual=(await admin.query('SELECT p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,p.proconfig configuration FROM pg_proc p WHERE p.oid=ANY($1::regprocedure[]) ORDER BY 1',[signatures])).rows
 for(const row of actual){const expected=live.find(f=>f.signature===row.signature);assert.equal(row.definition.replaceAll('\r\n','\n'),expected.definition.replaceAll('\r\n','\n'));assert.deepEqual(row.configuration,expected.configuration)}
 const policyBefore=(await admin.query("SELECT canonical_sha256 FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.persistence_authority t ON t.active_batch_id=a.batch_id WHERE artifact_key='orgmaster-governance.v3.json'")).rows[0].canonical_sha256
 const result={scope:'task-owned 500-person managed fixture; normal verified-session manager; no shared write',samples:[],functionDefinitionsMatchShared:true,statementTimeout:'30s',planCacheMode:'auto'}
 const manage=async(command,who=actor)=>{
  // Match the mixed point-account prefix already observed before the failed target check.
  for(let n=0;n<8;n++)await runtime.query('SELECT count(*) FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)',[human.principalId])
  const started=performance.now(),response=(await runtime.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1::jsonb,$2::jsonb) result',[JSON.stringify(who),command?JSON.stringify(command):null])).rows[0].result
  result.samples.push({commandId:command?.commandId??null,status:command?.status??'directory',elapsedMs:performance.now()-started,users:response.users.length,administrators:response.administrators.length});return response
 }
 const baseline=await manage(null);assert.ok(baseline.users.length>=500);assert.equal(baseline.canAppointAdministrators,true)
 const target=baseline.users.find(row=>row.principalId==='principal-managed:00000000-0000-4000-8000-000000000000');assert.ok(target);assert.equal(target.status,'unassigned');assert.equal(target.revision,'0')
 const command=(status,expectedRevision)=>({contractVersion:'orgmaster.grease-trap-command.v1',commandId:randomUUID(),principalId:target.principalId,employeeId:target.employeeId,expectedRevision,status,validFrom:new Date(Date.now()-1000).toISOString(),validUntil:new Date(Date.now()+120000).toISOString(),reason:'DEV057 isolated ordinary grease user writer gate'})
 const grant=command('active','0');let grantResult
 await check('Grease 500-person normal grant-user completes within unchanged 30s SQL deadline with full return',async()=>{
  grantResult=await manage(grant);assert.equal(grantResult.users.length,baseline.users.length);assert.equal(grantResult.administrators.length,baseline.administrators.length)
  const row=grantResult.users.find(row=>row.principalId===target.principalId);assert.equal(row.revision,'1');assert.equal(row.status,'active');assert.equal(row.eligible,true)
  const stored=(await admin.query('SELECT request,result FROM orgmaster_core.grease_trap_commands_v1 WHERE command_id=$1',[grant.commandId])).rows;assert.equal(stored.length,1);assert.deepEqual(stored[0].request,grant);assert.deepEqual(stored[0].result,grantResult)
 })
 await check('Grease grant-user replay preserves once-only receipt and full current directory',async()=>{
  assert.deepEqual(await manage(grant),grantResult)
  assert.equal((await admin.query('SELECT count(*)::int n FROM orgmaster_core.grease_trap_commands_v1 WHERE command_id=$1',[grant.commandId])).rows[0].n,1)
 })
 await check('Grease stale CAS unknown target and wrong actor epoch remain denied without receipts',async()=>{
  const stale=command('retired','0'),unknown={...command('active','0'),principalId:'unknown-grease-target'}
  await assert.rejects(manage(stale),/GREASE_TRAP_CONFLICT/)
  await assert.rejects(manage(unknown),/GREASE_TRAP_TARGET_INACTIVE/)
  await assert.rejects(manage(null,{...actor,principalAuthEpoch:actor.principalAuthEpoch+1}),/IDENTITY_CONTEXT_REQUIRED/)
  assert.equal((await admin.query('SELECT count(*)::int n FROM orgmaster_core.grease_trap_commands_v1 WHERE command_id=ANY($1::uuid[])',[[stale.commandId,unknown.commandId]])).rows[0].n,0)
 })
 await check('Grease normal retire and restore preserve complete tuple ordering and original immutable result',async()=>{
  const retired=await manage(command('retired','1')),off=retired.users.find(row=>row.principalId===target.principalId);assert.equal(off.revision,'2');assert.equal(off.eligible,false)
  assert.deepEqual((await admin.query('SELECT * FROM orgmaster_contract.read_grease_trap_grant_v2($1,$2)',[target.principalId,target.employeeId])).rows,[])
  const restored=await manage(command('active','2')),on=restored.users.find(row=>row.principalId===target.principalId);assert.equal(on.revision,'3');assert.equal(on.eligible,true)
  assert.equal((await admin.query('SELECT * FROM orgmaster_contract.read_grease_trap_grant_v2($1,$2)',[target.principalId,target.employeeId])).rows.length,1)
  const others=doc=>doc.users.filter(row=>row.principalId!==target.principalId);assert.deepEqual(others(restored),others(baseline));assert.deepEqual(restored.administrators,baseline.administrators)
  assert.deepEqual((await admin.query('SELECT result FROM orgmaster_core.grease_trap_commands_v1 WHERE command_id=$1',[grant.commandId])).rows[0].result,grantResult)
  const revision=(await admin.query("SELECT canonical_sha256 FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.persistence_authority t ON t.active_batch_id=a.batch_id WHERE artifact_key='orgmaster-governance.v3.json'")).rows[0].canonical_sha256;assert.equal(revision,policyBefore)
  assert.equal((await runtime.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')
  const queues=(await admin.query('SELECT (SELECT count(*)::int FROM orgmaster_core.grease_trap_reconcile_queue_v1) grease,(SELECT count(*)::int FROM orgmaster_core.projed_administrator_reconcile_queue_v1) projed')).rows[0];assert.deepEqual(queues,{grease:0,projed:0})
  result.baselineSha256=hash(baseline);result.finalSha256=hash(restored);result.eligibleListUntruncated=true;result.result='PASS'
 })
 await writeFile(new URL('own-postgres-user-writer.json',output),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
}
