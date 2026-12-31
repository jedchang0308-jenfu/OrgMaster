import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { withAdministrationPostgresFixture } from './lib/dev070-administration-postgres-fixture.mjs'
import { executeMigration } from './lib/dev060-local-native-bootstrap-owner.mjs'
import { sourceSha256, unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'

// Existing manager owns one nonce loopback cluster and removes only that cluster.
const platformRoot=process.env.DEV070_PLATFORM_FIXTURE_ROOT??path.resolve(import.meta.dirname, '../../Jenfu-Platform')
const greaseRoot=process.env.DEV070_GREASE_FIXTURE_ROOT??path.resolve(import.meta.dirname, '../../Grease-Trap-Design-System')
assert.ok(path.isAbsolute(platformRoot) && path.isAbsolute(greaseRoot), 'Absolute fixture sources required')
const root=path.resolve('.codex-tmp/projed-admission-fixtures');await mkdir(root,{recursive:true})
process.env.TEMP=root;process.env.TMP=root
const report={scope:'nonce task-owned PG; synthetic pending transactions always rolled back; no product/provider proof',cases:[]}
await withAdministrationPostgresFixture(async({admin:initialAdmin,handle})=>{
 // Clone only this manager's generated fixture within its nonce cluster. The
 // native local installer deliberately admits jenfu_local_* databases only.
 const database='jenfu_local_projed_'+randomUUID().replaceAll('-','').slice(0,12)
 assert(/^dev014_[a-f0-9]{20}$/.test(handle.databaseName));assert.equal(handle.host,'127.0.0.1')
 await initialAdmin.end()
 const connection={host:handle.host,port:handle.port,user:'postgres',ssl:false}
 const control=new pg.Client({...connection,database:'postgres'});await control.connect()
 try{await control.query(`CREATE DATABASE "${database}" TEMPLATE "${handle.databaseName}"`)}finally{await control.end()}
 const admin=new pg.Client({...connection,database});await admin.connect()
 const clients=[]
 const connect=async user=>{const client=new pg.Client({...connection,database,user});await client.connect();clients.push(client);return client}
 try{
 report.database=database;report.port=handle.port
 await admin.query('CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract; GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator')
 for(const name of ['001_cases.sql','002_platform_sessions.sql','003_session_scope_audit.sql'])await admin.query(await readFile(path.join(greaseRoot,'db/migrations',name),'utf8'))
 for(const name of ['079_dev038_grease_trap_administrator.sql','080_dev070_administration_session_lifetime.sql','081_dev070_grease_trap_change_log.sql','082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql','084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql','086_dev070_grease_admin_qualification_writer.sql'])await admin.query(await readFile(path.join('db/migrations',name),'utf8'))
 await admin.query('CREATE ROLE projed_migrator_disposable LOGIN; CREATE ROLE projed_runtime_disposable LOGIN; CREATE ROLE projed_importer_disposable LOGIN; GRANT USAGE ON SCHEMA orgmaster_contract TO projed_runtime_disposable,projed_importer_disposable')
 const source=await readFile('db/migrations/087_dev070_projed_owner_admission.sql'),sql=unwrapMigrationTransaction(source)
 const entry={owner:'orgmaster',version:'dev070-orgmaster-087',name:'087_dev070_projed_owner_admission.sql',path:'db/migrations/087_dev070_projed_owner_admission.sql',sql:sql.toString(),sourceSha256:sourceSha256(source),appliedSha256:sourceSha256(sql)}
 const revision='0'.repeat(40)
 assert.equal((await executeMigration(admin,entry,revision)).reused,false)
 assert.equal((await executeMigration(admin,entry,revision)).reused,true)
 report.replay='exact native ledger replay reused'
 const signature='orgmaster_contract.read_projed_authority_admission_v1(text)'
 for(const [role,allowed] of [['projed_migrator_disposable',true],['projed_runtime_disposable',false],['projed_importer_disposable',false],['jenfu_orgmaster_runtime',false],['jenfu_platform_runtime',false],['jenfu_ai_pdm_runtime',false],['jenfu_grease_trap_runtime',false],['fms_runtime',false]]){
  assert.equal((await admin.query('SELECT has_function_privilege($1,$2,\'EXECUTE\') allowed',[role,signature])).rows[0].allowed,allowed,role)
 }
 const owner=await connect('projed_migrator_disposable'),runtime=await connect('projed_runtime_disposable')
 async function read(db,p='principal-legacy'){const rows=(await db.query('SELECT * FROM orgmaster_contract.read_projed_authority_admission_v1($1)',[p])).rows;assert.equal(rows.length,1);assert.equal(rows[0].contract_version,'orgmaster.projed-authority-admission.v1');assert.equal(rows[0].application_id,'projed');assert.equal(rows[0].principal_id,p);return rows[0]}
 assert.equal((await read(owner)).ready,true)
 await assert.rejects(()=>read(runtime),error=>error.code==='42501')
 await assert.rejects(()=>owner.query('SELECT * FROM orgmaster_core.principal_lifecycle_delivery_v2'),error=>error.code==='42501')
 report.cases.push({name:'exact migrator reader permitted; runtime/importer/sibling runtime denied; core remains denied'})
 for(const p of [null,'','absent-'+randomUUID()])assert.equal((await read(owner,p)).ready,false)
 for(const apps of [['projed'],['grease-trap'],['ai-pdm'],['financial-management-system'],['orgmaster'],[],['projed','projed'],['unknown-app'],null]){
  await admin.query('BEGIN')
  try{
   const eventId=randomUUID(),person={principalId:'principal-legacy',employeeId:'employee-legacy',accountType:'human_personal',pairs:[{issuer:'fixture',subject:'principal-legacy'}],...(apps===null?{}:{affectedApplicationIds:apps})}
   const snapshot={contractVersion:'orgmaster.principal-lifecycle.v2',eventId,operationId:'nonce-admission:'+eventId,sourceRevision:'nonce-isolated',reasonCode:'administration_changed',originatingPrincipalId:'nonce-owner',initiatingPrincipalId:null,principals:[person]}
   await admin.query(`INSERT INTO orgmaster_core.principal_lifecycle_events_v2(event_id,operation_id,source_revision,originating_principal_id,reason_code,snapshot_text,snapshot_hash) VALUES($1,$2,$3,$4,$5,$6,encode(public.digest($6,'sha256'),'hex'))`,[eventId,snapshot.operationId,snapshot.sourceRevision,snapshot.originatingPrincipalId,snapshot.reasonCode,JSON.stringify(snapshot)])
   await admin.query('INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id) VALUES($1)',[eventId])
   const value=await read(admin),valid=apps!==null&&apps.length===1&&['projed','grease-trap','ai-pdm','financial-management-system','orgmaster'].includes(apps[0])
   assert.equal(value.global_pending,!valid)
   assert.equal(value.application_pending,valid&&apps[0]==='projed')
   assert.equal(value.ready,valid&&apps[0]!=='projed')
   assert.equal((await admin.query('SELECT orgmaster_core.administration_lifecycle_event_eligible_v1($1,trim(snapshot_hash)) eligible FROM orgmaster_core.principal_lifecycle_events_v2 WHERE event_id=$1',[eventId])).rows[0].eligible,false)
   report.cases.push({apps,...value,syntheticEventEligible:false})
  }finally{await admin.query('ROLLBACK')}
  assert.equal((await read(owner)).ready,true,'rolled-back nonce cannot leave a barrier')
 }
 report.migration={sourceSha256:entry.sourceSha256,appliedSha256:entry.appliedSha256};report.cleanup='existing manager stops and removes nonce cluster'
 }finally{await Promise.allSettled(clients.map(client=>client.end()));await admin.end()}
},{platformRoot,includeFullAccess:true})
await mkdir('output/dev060-local-host',{recursive:true});await writeFile('output/dev060-local-host/projed-owner-admission-native.json',JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({result:'PASS',database:report.database,port:report.port,cases:report.cases.length,replay:report.replay,cleanup:report.cleanup}))
