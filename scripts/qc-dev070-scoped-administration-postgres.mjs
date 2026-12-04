import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import pg from 'pg'

// Owner RD regression against an already migrated disposable database. Every
// synthetic lifecycle input is rolled back and is ineligible for real delivery.
const raw=process.env.DEV070_SCOPED_DATABASE_URL
const expectedDatabase=process.env.DEV070_SCOPED_DISPOSABLE_DATABASE
if(!raw||!expectedDatabase)throw new Error('DEV070_SCOPED_DISPOSABLE_DATABASE_REQUIRED')
const target=new URL(raw)
if(target.hostname!=='127.0.0.1'||decodeURIComponent(target.pathname.slice(1))!==expectedDatabase
 ||!/^jenfu_local_[a-z0-9_]+$/.test(expectedDatabase)||process.env.K_SERVICE||process.env.K_REVISION)
 throw new Error('DEV070_SCOPED_TARGET_INVALID')
const principal=process.env.DEV070_SCOPED_PRINCIPAL??'local-active'
const apps=['ai-pdm','financial-management-system','orgmaster','projed','grease-trap']
const client=new pg.Client({connectionString:raw,ssl:false})
await client.connect()
const result={database:expectedDatabase,principal,cases:[]}
try{
 const owned=(await client.query('SELECT current_database() database,host(inet_server_addr()) host')).rows[0]
 assert.equal(owned.database,expectedDatabase);assert.equal(owned.host,'127.0.0.1')
 const profile=JSON.parse(await readFile(new URL('../config/release/dev040-orgmaster-independent-production-v3.json',import.meta.url),'utf8'))
 for(const entry of profile.migrations.entries.filter(entry=>entry.order>=79)){
  const installed=(await client.query('SELECT trim(checksum_sha256) hash FROM orgmaster_core.schema_migrations WHERE version=$1',[entry.version])).rows
  assert.deepEqual(installed,[{hash:entry.appliedSha256}],'exact current native migration required')
 }
 const account=(await client.query("SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 AND principal_issuer='urn:jenfu:local-principal-sandbox'",[principal])).rows
 assert.equal(account.length,1,'one real named central-test Principal/Employee fixture required')
 const identity=account[0]
 const baseline=(await client.query("SELECT * FROM orgmaster_contract.read_fms_authority_for_principal_v5($1,'financial-management-system')",[principal])).rowCount
 assert.equal(baseline,1,'ordinary native FMS authority is the unaffected-App positive control')
 for(const scope of [...apps.map(app=>[app]),['unknown-app'],[],['orgmaster','orgmaster'],null]){
  await client.query('BEGIN')
  try{
   const eventId=randomUUID(),valid=scope!==null&&scope.length===1&&apps.includes(scope[0])
   const person={principalId:principal,employeeId:identity.employee_id,accountType:identity.account_type,
    pairs:[{issuer:identity.principal_issuer,subject:identity.principal_subject}],
    ...(scope===null?{}:{affectedApplicationIds:scope})}
   const snapshot={contractVersion:'orgmaster.principal-lifecycle.v2',eventId,
    operationId:'isolated-scope-negative:'+eventId,sourceRevision:'isolated-synthetic-scope-negative',
    reasonCode:'administration_changed',originatingPrincipalId:'isolated-owner-fixture',initiatingPrincipalId:null,principals:[person]}
   await client.query(`INSERT INTO orgmaster_core.principal_lifecycle_events_v2
    (event_id,operation_id,source_revision,originating_principal_id,reason_code,snapshot_text,snapshot_hash)
    VALUES($1,$2,$3,$4,$5,$6,encode(public.digest($6,'sha256'),'hex'))`,
   [eventId,snapshot.operationId,snapshot.sourceRevision,snapshot.originatingPrincipalId,snapshot.reasonCode,JSON.stringify(snapshot)])
   await client.query('INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id) VALUES($1)',[eventId])
   const blocks={}
   for(const app of [null,...apps])blocks[app??'canonical']=(await client.query('SELECT orgmaster_core.lifecycle_blocks_application_v1($1,$2,$3) blocks',[eventId,principal,app])).rows[0].blocks
   assert.equal(blocks.canonical,!valid)
   for(const app of apps)assert.equal(blocks[app],!valid||scope.includes(app))
   const fms=(await client.query("SELECT * FROM orgmaster_contract.read_fms_authority_for_principal_v5($1,'financial-management-system')",[principal])).rowCount
   assert.equal(fms,valid&&!scope.includes('financial-management-system')?1:0)
   const eligible=(await client.query('SELECT orgmaster_core.administration_lifecycle_event_eligible_v1($1,trim(snapshot_hash)) allowed FROM orgmaster_core.principal_lifecycle_events_v2 WHERE event_id=$1',[eventId])).rows[0].allowed
   assert.equal(eligible,false)
   result.cases.push({scope,valid,blocks,fmsAuthorityRows:fms,syntheticEventEligible:eligible})
  }finally{await client.query('ROLLBACK')}
 }
 await mkdir('output/dev060-local-host',{recursive:true})
 await writeFile('output/dev060-local-host/five-app-scope-native.json',JSON.stringify(result,null,2)+'\n')
 console.log(JSON.stringify({status:'PASS',database:expectedDatabase,cases:result.cases.length,syntheticTransactions:'ROLLED_BACK'}))
}finally{await client.end()}
