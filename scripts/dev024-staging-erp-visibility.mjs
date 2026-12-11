import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
const digest=value=>createHash('sha256').update(value).digest('hex')
const version='dev024-staging-erp-visibility-008'
const path='db/migrations/staging/008_dev024_erp_portal_visibility.sql'
const fixPath='db/migrations/093_dev057_erp_portal_visibility.sql'
const body=sql=>sql.match(/AS \$visibility\$([\s\S]*?)\$visibility\$/)?.[1]??null
const fail=code=>{throw Object.assign(new Error(code),{code})}

export async function applyStagingErpVisibility({client,projectId,sourceRevision,sourceRoot,action='plan'}){
 if(projectId!=='jenfu-platform-nonprod'||!/^[a-f0-9]{40}$/.test(sourceRevision??'')||!['plan','apply'].includes(action))fail('STAGING_VISIBILITY_INPUT_INVALID')
 const read=async name=>(await readFile(new URL(name,sourceRoot),'utf8')).replace(/\r\n/g,'\n')
 const [guard,fix,predecessor]=await Promise.all([read(path),read(fixPath),read('db/migrations/090_dev057_erp_expense_authority.sql')])
 const oldBody=body(predecessor),nextBody=body(fix),checksum=digest(guard+'\n'+fix)
 if(!oldBody||!nextBody||oldBody===nextBody)fail('STAGING_VISIBILITY_SOURCE_INVALID')
 await client.query(action==='plan'?'BEGIN READ ONLY':'BEGIN ISOLATION LEVEL SERIALIZABLE')
 try{
  await client.query(guard.split('-- Ledger extension')[0])
  await client.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
  const ledger=async()=> (await client.query('SELECT version,name,trim(source_sha256) checksum,trim(source_revision) source_revision FROM orgmaster_core.staging_schema_migrations ORDER BY version')).rows
  const ordinary=async()=> (await client.query('SELECT version,name,trim(checksum_sha256) checksum,source_revision FROM orgmaster_core.schema_migrations ORDER BY version')).rows
  const currentBody=async()=> (await client.query("SELECT prosrc FROM pg_proc WHERE oid='orgmaster_contract.read_portal_app_visibility_administration_v1()'::regprocedure")).rows[0]?.prosrc
  const baseline=async()=> (await client.query("SELECT trim(a.canonical_sha256) revision FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton AND a.artifact_key='orgmaster-governance.v3.json'")).rows
  const before=await ledger(),ordinaryBefore=await ordinary(),dataBefore=await baseline(),actual=await currentBody()
  const prior=before.filter(row=>row.version===version)
  if(prior.length){if(prior.length!==1||prior[0].name!==path.split('/').at(-1)||prior[0].checksum!==checksum||actual!==nextBody)fail('STAGING_VISIBILITY_RECEIPT_DRIFT')}
  else if(actual!==oldBody)fail('STAGING_VISIBILITY_PREDECESSOR_DRIFT')
  if(!prior.length&&action==='apply'){
   await client.query(guard)
   await client.query(fix.replace(/^BEGIN;\s*/,'').replace(/\s*COMMIT;\s*$/,''))
   await client.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',[version,path.split('/').at(-1),checksum,sourceRevision])
   if(await currentBody()!==nextBody)fail('STAGING_VISIBILITY_READBACK_FAILED')
  }
  const after=await ledger()
  if(JSON.stringify(after.filter(row=>row.version!==version))!==JSON.stringify(before.filter(row=>row.version!==version))||JSON.stringify(await ordinary())!==JSON.stringify(ordinaryBefore)||JSON.stringify(await baseline())!==JSON.stringify(dataBefore))fail('STAGING_VISIBILITY_HISTORY_CHANGED')
  const duplicates=(await client.query('SELECT count(*)::int count FROM (SELECT application_id,principal_issuer,principal_subject FROM orgmaster_contract.v_portal_app_visibility_v1 GROUP BY application_id,principal_issuer,principal_subject HAVING count(*)>1) duplicate_rows')).rows[0].count
  if((prior.length||action==='apply')&&duplicates!==0)fail('STAGING_VISIBILITY_DUPLICATES_REMAIN')
  const result={status:prior.length?'PRESENT':action==='apply'?'APPLIED':'PENDING',migration:version,sourceSha256:checksum,definitionSha256:digest(nextBody),duplicateIdentities:duplicates,businessDataChanged:false,ordinaryLedgerChanged:false}
  await client.query(action==='plan'?'ROLLBACK':'COMMIT')
  return result
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
}
