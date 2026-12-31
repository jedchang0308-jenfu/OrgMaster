import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import pg from 'pg'
import {executeMigration} from './lib/dev060-local-native-bootstrap-owner.mjs'
import {sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {validateGoogleProjedSetupConfig,GOOGLE_PROJED_LOCAL_SOURCE,GOOGLE_PROJED_TASK_DIRECTORY} from './lib/dev060-local-google-projed.mjs'

// Clone only the already authorized task DB, using its existing roles. The copy
// and dump are removed; original governance/provider/credential data is read only.
const i=process.argv.indexOf('--config'),filename=process.argv[i+1]
assert(i>=0&&path.isAbsolute(filename??''),'EXACT_TASK_CONFIG_REQUIRED')
const config=JSON.parse(fs.readFileSync(filename));validateGoogleProjedSetupConfig(config)
const platformRoot = process.env.DEV060_PLATFORM_FIXTURE_ROOT ?? path.resolve(import.meta.dirname, '../../Jenfu-Platform')
assert.ok(path.isAbsolute(platformRoot), 'DEV060_PLATFORM_FIXTURE_ROOT must be absolute')
const compatibilityOnly=process.argv.includes('--compatibility-only')
const url=new URL(config.migratorUrl),runtimeUrl=new URL(config.databaseUrl),nonce=randomUUID().replaceAll('-','')
const name='jenfu_local_dev021_google_projed_'+nonce.slice(0,12),dump=path.resolve('.codex-tmp/google-projed-'+nonce+'.dump')
fs.mkdirSync(path.dirname(dump),{recursive:true});fs.mkdirSync('output/dev060-local-host',{recursive:true})
const connection={host:'127.0.0.1',port:53461,user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),ssl:false}
const control=new pg.Client({...connection,database:'postgres'});let copy,runtime,created=false
const report={scope:'nonce task53461 copy; local preauthorization metadata only, not Google login evidence',database:name,cases:[],at:new Date().toISOString()}
try{
 await control.connect()
 assert.equal(path.resolve((await control.query('SHOW data_directory')).rows[0].data_directory).toLowerCase(),path.resolve(GOOGLE_PROJED_TASK_DIRECTORY).toLowerCase())
 assert.equal((await control.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rows.length,0)
 const env={...process.env,PGPASSWORD:connection.password}
 execFileSync('C:/Program Files/PostgreSQL/18/bin/pg_dump.exe',['--host','127.0.0.1','--port','53461','--username',connection.user,'--dbname','jenfu_local_shared_daily','--format=custom','--file',dump],{env,stdio:'pipe'})
 await control.query('CREATE DATABASE "'+name+'"');created=true
 execFileSync('C:/Program Files/PostgreSQL/18/bin/pg_restore.exe',['--host','127.0.0.1','--port','53461','--username',connection.user,'--dbname',name,'--exit-on-error',dump],{env,stdio:'pipe'})
 await control.query('COMMENT ON DATABASE "'+name+'" IS \'jenfu.local-principal-bootstrap.v1:dev021-google-projed:'+nonce+'\'')
 copy=new pg.Client({...connection,database:name});await copy.connect()
 const source=fs.readFileSync(GOOGLE_PROJED_LOCAL_SOURCE),sql=unwrapMigrationTransaction(source)
 const entry={owner:'orgmaster',localOnly:true,version:'local-dev021-orgmaster-059',name:'dev021_google_projed_preauthorization',path:GOOGLE_PROJED_LOCAL_SOURCE,
  sourceSha256:sourceSha256(source),appliedSha256:sourceSha256(sql),sql:sql.toString()}
 const revision='0'.repeat(40)
 assert.equal((await executeMigration(copy,entry,revision)).reused,false);assert.equal((await executeMigration(copy,entry,revision)).reused,true)
 report.migration={sourceSha256:entry.sourceSha256,appliedSha256:entry.appliedSha256};report.cases.push('normal local installer/replay; original applied SQL untouched')
 const originals=(await copy.query("SELECT command_id,provider_metadata->>'sourceRefSha256' source_sha,provider_metadata->>'issuer' issuer,provider_metadata->>'subject' subject,provider_metadata->>'googleSubject' google_subject FROM orgmaster_core.local_google_person_receipts_v1 WHERE result->>'principalId'='local-dev021-google-suite'")).rows
 assert.equal(originals.length,1);const original=originals[0],command=randomUUID()
 assert(original.subject!==original.google_subject,'fixture must distinguish Firebase UID and Google provider subject')
 const call=(client,id=command,person=original.command_id,sha=original.source_sha)=>client.query('SELECT orgmaster_core.initialize_local_google_projed_v1($1,$2,$3) result',[id,person,sha])
 const publication=async()=>(await copy.query('SELECT orgmaster_core.read_administration_publication_v1() p')).rows[0].p
 const compatibility=async()=>{
  const p='local-dev021-google-suite',e='employee-local-dev021-google-suite',ordered=rows=>rows.map(r=>r.value).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
  return {
   firebaseAdmission:ordered((await copy.query('SELECT to_jsonb(a) value FROM orgmaster_contract.v_active_principal_accounts_v1 a WHERE principal_issuer=$1 AND principal_subject=$2',[original.issuer,original.subject])).rows),
   fmsV5:ordered((await copy.query("SELECT to_jsonb(a)-'read_at' value FROM orgmaster_contract.read_fms_authority_for_principal_v5($1,'financial-management-system') a",[p])).rows),
   pdmV6:ordered((await copy.query('SELECT to_jsonb(a) value FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6($1,$2) a',[p,e])).rows),
   greaseV1:ordered((await copy.query('SELECT to_jsonb(a) value FROM orgmaster_contract.read_grease_trap_grant_v1($1,$2) a',[p,e])).rows)
  }
 }
 const before=await publication(),epochs=await copy.query("SELECT * FROM platform_contract.read_principal_auth_state_v3('local-dev021-google-suite')")
 const compatibilityBefore=await compatibility()
 assert.equal(compatibilityBefore.firebaseAdmission.length,1);assert.equal(compatibilityBefore.fmsV5.length,1)
 assert.equal(compatibilityBefore.greaseV1.length,1);assert(compatibilityBefore.pdmV6.length>0)
 await copy.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
 if(!compatibilityOnly){
 for(const [person,sha,code] of [[randomUUID(),original.source_sha,'PERSON_RECEIPT_REQUIRED'],[original.command_id,'0'.repeat(64),'SOURCE_MISMATCH']]){
  await assert.rejects(call(copy,randomUUID(),person,sha),new RegExp('LOCAL_GOOGLE_PROJED_'+code));report.cases.push('wrong '+code+' denied before admission')
 }
 runtime=new pg.Client({...connection,database:name,user:decodeURIComponent(runtimeUrl.username),password:decodeURIComponent(runtimeUrl.password)})
 await runtime.connect();await assert.rejects(call(runtime),error=>error.code==='42501')
 await assert.rejects(runtime.query('SELECT * FROM orgmaster_core.local_google_projed_receipts_v1'),error=>error.code==='42501')
 for(const role of ['jenfu_orgmaster_runtime','jenfu_platform_runtime','jenfu_ai_pdm_runtime','projed_migrator_disposable','projed_runtime_disposable','fms_runtime','jenfu_grease_trap_runtime'])
  assert.equal((await copy.query("SELECT has_function_privilege($1,'orgmaster_core.initialize_local_google_projed_v1(uuid,uuid,text)','EXECUTE') allowed",[role])).rows[0].allowed,false,role)
 report.cases.push('actual Org runtime denied setup/readback; other App runtimes and ProJED migrator have no new EXECUTE')
 await copy.query('BEGIN');try{
  const bad=randomUUID()
  await copy.query(`INSERT INTO orgmaster_core.local_google_person_receipts_v1(command_id,provider_fingerprint,provider_metadata,result)
   SELECT $1,orgmaster_core.administration_sha256_v1(jsonb_set(provider_metadata,'{subject}','"wrong-uid"')-'readbackRecordedAt'),
    jsonb_set(provider_metadata,'{subject}','"wrong-uid"'),result FROM orgmaster_core.local_google_person_receipts_v1 WHERE command_id=$2`,[bad,original.command_id])
  await assert.rejects(call(copy,randomUUID(),bad),/LOCAL_GOOGLE_PROJED_SOURCE_MISMATCH/)
 }finally{await copy.query('ROLLBACK')}
 report.cases.push('a different UID cannot use even a matching fixture source reference')
 for(const scope of [['projed'],null,['ai-pdm']]){
  report.currentCase='pending-scope:'+JSON.stringify(scope)
  await copy.query('BEGIN')
  try{
   const id=randomUUID(),snapshot={contractVersion:'orgmaster.principal-lifecycle.v2',eventId:id,operationId:'nonce:'+id,sourceRevision:'nonce',reasonCode:'administration_changed',originatingPrincipalId:'nonce-owner',initiatingPrincipalId:null,
    principals:[{principalId:'local-dev021-google-suite',employeeId:'employee-local-dev021-google-suite',accountType:'human_personal',pairs:[{issuer:original.issuer,subject:original.subject}],...(scope?{affectedApplicationIds:scope}:{})}]}
   await copy.query("INSERT INTO orgmaster_core.principal_lifecycle_events_v2(event_id,operation_id,source_revision,originating_principal_id,reason_code,snapshot_text,snapshot_hash) VALUES($1,$2,'nonce','nonce-owner','administration_changed',$3,encode(public.digest($3,'sha256'),'hex'))",[id,snapshot.operationId,JSON.stringify(snapshot)])
   await copy.query('INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id) VALUES($1)',[id])
   assert.equal((await copy.query("SELECT ready FROM orgmaster_contract.read_projed_authority_admission_v1('local-dev021-google-suite')")).rows[0].ready,scope?.[0]==='ai-pdm','actual typed pending target must exist before evaluating initializer')
   if(scope?.[0]==='ai-pdm')assert.equal((await call(copy)).rows[0].result.status,'preauthorized')
   else await assert.rejects(call(copy,randomUUID()),/LOCAL_GOOGLE_PROJED_TARGET_NOT_READY/)
  }finally{await copy.query('ROLLBACK')}
  report.cases.push(scope?.[0]==='ai-pdm'?'unrelated App pending does not block local ProJED admission':(scope?'ProJED':'global')+' pending owner admission rejected')
 }
 delete report.currentCase
 await copy.query('BEGIN');try{
  const other='principal-personal:'+randomUUID()
  await copy.query("INSERT INTO orgmaster_core.principal_owners_v2 VALUES($1,'personal',NULL,'human_personal',clock_timestamp(),'nonce-conflict')",[other])
  await copy.query(`INSERT INTO orgmaster_core.principal_subjects_v2
   SELECT 'https://accounts.google.com',provider_metadata->>'googleSubject',$1,'personal',NULL,clock_timestamp(),'nonce-conflict'
   FROM orgmaster_core.local_google_person_receipts_v1 WHERE command_id=$2`,[other,original.command_id])
  await assert.rejects(call(copy,randomUUID()),/LOCAL_GOOGLE_PROJED_IDENTITY_CONFLICT/)
 }finally{await copy.query('ROLLBACK')}
 report.cases.push('Google provider pair already owned by another Principal is never merged or rebound')
 }
 await copy.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
 const first=(await call(copy)).rows[0].result;assert.equal(first.status,'preauthorized');assert.equal(first.grantChanges,0);assert.equal(first.interactiveGoogleLogin,'NOT_VERIFIED')
 assert.equal(first.nativeContractVersion,'orgmaster.projed-principal.v1');assert(/^[1-9][0-9]*$/.test(first.mappingRevision))
 assert.deepEqual((await call(copy)).rows[0].result,first);report.cases.push('native exact pair admitted with sequence revision; same command replays immutable receipt')
 if(!compatibilityOnly){
 await assert.rejects(call(copy,randomUUID()),/LOCAL_GOOGLE_PROJED_ALREADY_EXISTS/)
 await copy.query('BEGIN');try{
  await copy.query("UPDATE orgmaster_core.projed_principal_admissions SET status='inactive' WHERE principal_id='local-dev021-google-suite'")
  await assert.rejects(call(copy),/LOCAL_GOOGLE_PROJED_REPLAY_STALE/)
 }finally{await copy.query('ROLLBACK')}
 report.cases.push('different command cannot replace admission; replay cannot reactivate revoked admission')
 }
 await copy.query('RESET SESSION AUTHORIZATION')
 assert.deepEqual(await publication(),before)
 assert.deepEqual((await copy.query("SELECT * FROM platform_contract.read_principal_auth_state_v3('local-dev021-google-suite')")).rows,epochs.rows)
 const compatibilityAfter=await compatibility();assert.deepEqual(compatibilityAfter,compatibilityBefore)
 report.aliasCompatibility=Object.fromEntries(Object.entries(compatibilityAfter).map(([name,rows])=>[name,{rows:rows.length,unchanged:true,sha256:sourceSha256(Buffer.from(JSON.stringify(rows)))}]))
 report.distinctUidAndGoogleSubject=true
 const native=(await copy.query("SELECT * FROM orgmaster_contract.v_projed_principal_admissions_v1 WHERE principal_id='local-dev021-google-suite' AND principal_issuer='https://securetoken.google.com/jenfu-platform-nonprod'")).rows
 assert.equal(native.length,1);assert.equal(native[0].employee_id,'employee-local-dev021-google-suite');assert.equal(native[0].mapping_revision,first.mappingRevision)
 const row=native[0],parserPath=path.join(platformRoot,'src/lib/auth/projed-principal-contract.ts')
 const {parseProjedPrincipalPublication}=await import(pathToFileURL(parserPath).href)
 const parsed=parseProjedPrincipalPublication({contractVersion:row.contract_version,principalId:row.principal_id,principalKind:row.principal_kind,employeeId:row.employee_id,
  identityIssuer:row.principal_issuer,identitySubject:row.principal_subject,googleSubject:row.google_subject,mappingRevision:String(row.mapping_revision),publishedAt:row.published_at.toISOString()})
 assert(parsed.identitySubject===original.subject&&parsed.googleSubject===original.google_subject,'consumer identity fields must remain distinct and exact')
 const platformRows=(await copy.query('SELECT * FROM platform_contract.read_projed_principal_state_v1($1,$2,$3)',[original.issuer,original.subject,'local-dev021-google-suite'])).rows
 assert.equal(platformRows.length,1);const platformState=platformRows[0]
 assert.equal(platformState.contract_version,'jenfu.platform.projed-principal-state.v1')
 assert(platformState.identity_issuer===original.issuer&&platformState.identity_subject===original.subject&&platformState.google_subject===original.google_subject,'actual Platform v4 state must bind exact distinct provider identities')
 assert.equal(platformState.principal_id,'local-dev021-google-suite');assert.equal(platformState.principal_kind,'employee')
 assert.equal(platformState.employee_id,'employee-local-dev021-google-suite');assert.equal(String(platformState.mapping_revision),first.mappingRevision)
 assert.equal(String(platformState.auth_epoch),String(epochs.rows[0].auth_epoch))
 report.native={contractVersion:parsed.contractVersion,principalKind:parsed.principalKind,employeeId:parsed.employeeId,mappingRevision:parsed.mappingRevision,consumerParserSha256:sourceSha256(fs.readFileSync(parserPath))}
 report.platformProjedState={contractVersion:platformState.contract_version,mappingRevision:String(platformState.mapping_revision),authEpoch:String(platformState.auth_epoch),rows:platformRows.length}
 report.cases.push('normal v1 reader/actual consumer parser return exact distinct UID/provider subject; other native App readers, governance/grants/global auth state unchanged')
 report.result='PASS'
}catch(error){report.result='FAIL';report.errorCode=error.databaseCode??error.code??error.name;
 if(/^[A-Z][A-Z0-9_]{1,100}$/u.test(error.message??''))report.reason=error.message;process.exitCode=1}
finally{
 await runtime?.end();await copy?.end();if(created){assert(/^jenfu_local_dev021_google_projed_[a-f0-9]{12}$/.test(name));await control.query('DROP DATABASE "'+name+'"');report.databaseRemoved=true}
 await control.end();if(fs.existsSync(dump)){fs.unlinkSync(dump);report.privateDumpRemoved=true}
 const output='output/dev060-local-host/google-projed-native-'+nonce+'.json';fs.writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify({...report,output}))
}
