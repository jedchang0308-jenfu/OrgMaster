import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import pg from 'pg'
import {unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
const args=process.argv.slice(2),option=n=>args[args.indexOf(n)+1]
const configPath=option('--config'),proofPath=option('--provider-proof')
assert(path.isAbsolute(configPath??'')&&path.isAbsolute(proofPath??''))
const config=JSON.parse(await readFile(configPath,'utf8')),proof=JSON.parse(await readFile(proofPath,'utf8')),url=new URL(config.migratorUrl)
assert.equal(config.mode,'integrated');assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'53461');assert.equal(url.pathname,'/jenfu_local_dev021_admin082c')
const sqlBytes=await readFile(new URL('../db/migrations/local/058_dev021_google_test_person.sql',import.meta.url),'utf8')
const result={database:url.pathname.slice(1),rollback:true,scope:'native SQL owner preauthorization only; existing provider metadata reused; no ADC/provider request or interactive login',
 sourceSha256:createHash('sha256').update(sqlBytes.replaceAll('\r\n','\n')).digest('hex'),cases:[]}
const db=new pg.Client({connectionString:config.migratorUrl});await db.connect()
try{
 assert.equal(path.resolve((await db.query('SHOW data_directory')).rows[0].data_directory).toLowerCase(),path.resolve(config.disposableDataDirectory).toLowerCase())
 await db.query('BEGIN');await db.query(unwrapMigrationTransaction(sqlBytes))
 await db.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
 const artifacts=async()=>(await db.query(`SELECT a.artifact_key,a.payload FROM orgmaster_core.persistence_authority p
 JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton`)).rows
 const before=await artifacts(),commandId=randomUUID(),call=(p=proof,id=commandId)=>db.query('SELECT orgmaster_core.initialize_local_google_person_v1($1,$2) result',[id,p])
 const receipt=(await call()).rows[0].result;assert.equal(receipt.interactiveGoogleLogin,'NOT_VERIFIED');assert.equal(receipt.status,'preauthorized')
 assert.deepEqual((await call()).rows[0].result,receipt);result.cases.push('same owner command replays immutable preauthorization receipt; never claims Google login')
 const after=await artifacts(),old=before.find(a=>a.artifact_key==='orgmaster-governance.v3.json').payload,doc=after.find(a=>a.artifact_key==='orgmaster-governance.v3.json').payload
 const publication=doc.publishedVersions.find(p=>p.id===doc.activePolicyVersionId),previous=old.publishedVersions.find(p=>p.id===old.activePolicyVersionId)
 for(const key of Object.keys(previous.policy))if(['identityLinks','principalAdmissions'].includes(key))assert.deepEqual(publication.policy[key].slice(0,previous.policy[key].length),previous.policy[key]);else assert.deepEqual(publication.policy[key],previous.policy[key])
 assert.deepEqual(doc.publishedVersions.slice(0,old.publishedVersions.length),old.publishedVersions)
 result.cases.push('all original business/management/administration grants and historical publications preserved; zero new App/root grant')
 const link=publication.policy.identityLinks.find(p=>p.principalId==='local-dev021-google-suite');assert(link)
 assert.equal(link.issuer,proof.issuer);assert.equal(link.subject,proof.subject);assert.equal(link.employeeId,'employee-local-dev021-google-suite');assert.notEqual(link.issuer,'urn:jenfu:local-principal-sandbox')
 result.cases.push('exact real nonproduction issuer/UID pair; fixed independent Principal/Employee; no email or URN substitution')
 const canonical=await db.query("SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id='local-dev021-google-suite'")
 assert.equal(canonical.rowCount,0)
 const events=(await db.query(`SELECT snapshot_text::jsonb payload FROM orgmaster_core.principal_lifecycle_events_v2 WHERE snapshot_text::jsonb->'principals' @> '[{"principalId":"local-dev021-google-suite"}]'::jsonb`)).rows
 assert.equal(events.length,1);assert.deepEqual(events[0].payload.principals.map(p=>p.principalId),['local-dev021-google-suite'])
 result.cases.push('only this new identity enters native frozen lifecycle; canonical mapping remains unavailable before real ACK')
 const workspace=after.find(a=>a.artifact_key==='orgmaster-versions/'+publication.organizationSnapshot.workspaceVersionId+'.json')
 const oldWorkspace=before.find(a=>a.artifact_key===workspace.artifact_key)
 assert.deepEqual(workspace.payload.state.employees.slice(0,oldWorkspace.payload.state.employees.length),oldWorkspace.payload.state.employees)
 for(const key of Object.keys(oldWorkspace.payload.state))if(key!=='employees')assert.deepEqual(workspace.payload.state[key],oldWorkspace.payload.state[key])
 result.cases.push('all old employees and unrelated organization data preserved')
 await db.query('SAVEPOINT denial')
 const deny=async(p,id,pattern)=>{await assert.rejects(call(p,id),pattern);await db.query('ROLLBACK TO SAVEPOINT denial')}
 for(const invalid of [{...proof,projectId:'production-forbidden'},{...proof,issuer:'urn:jenfu:local-principal-sandbox'},
  {...proof,subject:'another-uid'},{...proof,emailVerified:false},{...proof,disabled:true},{...proof,unexpected:'field'}])await deny(invalid,randomUUID(),/LOCAL_GOOGLE_PROVIDER_INVALID/)
 result.cases.push('wrong project/issuer/UID, disabled/unverified provider and extra fields rejected')
 await deny({...proof,readbackRecordedAt:new Date(Date.now()+120000).toISOString()},randomUUID(),/LOCAL_GOOGLE_PROVIDER_TIME_INVALID/)
 await deny({...proof,sourceRefSha256:'0'.repeat(64)},commandId,/LOCAL_GOOGLE_COMMAND_CONFLICT/)
 await deny(proof,randomUUID(),/LOCAL_GOOGLE_PERSON_ALREADY_EXISTS/)
 result.cases.push('future time, changed same-command proof and duplicate identity rejected; original verified metadata remains reusable')
 await db.query('SET SESSION AUTHORIZATION local_orgmaster_runtime_d060_20261029')
 await assert.rejects(call(),e=>e.code==='42501')
 result.cases.push('actual runtime cannot execute the owner preauthorization adapter')
 result.result='PASS'
}catch(error){result.result='FAIL';result.errorCode=error.code??'ASSERTION_FAILED';if(/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message??''))result.reason=error.message;process.exitCode=1}
finally{await db.query('ROLLBACK');await db.end();await writeFile('output/dev060-local-host/google-person-native-rollback.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result))}
