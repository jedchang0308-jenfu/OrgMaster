import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'

export const stagingCatalogRepair = Object.freeze({
 version:'dev024-staging-catalog-007',name:'007_dev024_legacy_system_catalog_repair.sql',
 path:'db/migrations/staging/007_dev024_legacy_system_catalog_repair.sql',
 sha256:'93855d83673cf6961a2246d96d17fa00dec0ee732d6fac78fb52e32aa091973c',predecessorSha256:'26df786da07eb8a49cd8f2c2ae63ecc4a2abaf7bc38d444c42882ea746232fe6',
 login:'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
})
const hash=x=>createHash('sha256').update(x).digest('hex')
const fail=code=>{throw Object.assign(new Error(code),{code})}

export async function repairStagingSystemCatalog({client,projectId,sourceRevision,sourceRoot,commandId,expectedRevision,action='plan'}){
 if(projectId!=='jenfu-platform-nonprod'||!/^[a-f0-9]{40}$/.test(sourceRevision??'')||
  !/^[a-f0-9-]{36}$/.test(commandId??'')||!/^[a-f0-9]{64}$/.test(expectedRevision??'')||!['plan','apply'].includes(action))fail('STAGING_CATALOG_INPUT_INVALID')
 const sql=(await readFile(new URL(stagingCatalogRepair.path,sourceRoot),'utf8')).replace(/\r\n/g,'\n')
 if(hash(sql)!==stagingCatalogRepair.sha256)fail('STAGING_CATALOG_SOURCE_CHANGED')
 await client.query(action==='plan'?'BEGIN READ ONLY':'BEGIN ISOLATION LEVEL SERIALIZABLE')
 try{
  const target=(await client.query(`SELECT current_database() database,SESSION_USER::text login,current_setting('server_version_num')::int version,
   shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') marker`)).rows[0]
  if(target?.database!=='jenfu_stg'||target.login!==stagingCatalogRepair.login||target.version!==170010||
   target.marker!=='JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C')fail('STAGING_CATALOG_TARGET_INVALID')
  await client.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
  const ledger=async()=> (await client.query('SELECT version,name,trim(source_sha256) checksum,trim(source_revision) source_revision FROM orgmaster_core.staging_schema_migrations ORDER BY version')).rows
  const history=async()=> (await client.query('SELECT version,name,trim(checksum_sha256) checksum,source_revision FROM orgmaster_core.schema_migrations ORDER BY version')).rows
  const before=await ledger(),ordinaryBefore=await history()
  const predecessor=before.filter(x=>x.version==='dev024-staging-mainline-006')
  if(predecessor.length!==1||predecessor[0].name!=='006_dev024_mainline_20261210.sql'||predecessor[0].checksum!==stagingCatalogRepair.predecessorSha256)fail('STAGING_CATALOG_PREDECESSOR_DRIFT')
  const prior=before.filter(x=>x.version===stagingCatalogRepair.version)
  if(prior.length&&(prior.length!==1||prior[0].name!==stagingCatalogRepair.name||prior[0].checksum!==stagingCatalogRepair.sha256))fail('STAGING_CATALOG_RECEIPT_DRIFT')
  let receipt=null
  const current=(await client.query(`SELECT trim(a.canonical_sha256) revision FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton AND a.artifact_key='orgmaster-governance.v3.json'`)).rows[0]
  if(!current)fail('STAGING_CATALOG_ARTIFACT_MISSING')
  if(prior.length){
   const receipts=(await client.query('SELECT command_id,trim(before_sha256) before_hash,trim(after_sha256) after_hash,result FROM orgmaster_core.staging_system_catalog_repair_receipt_v1 WHERE singleton')).rows
   if(receipts.length!==1||receipts[0].command_id!==commandId||receipts[0].before_hash!==expectedRevision||receipts[0].after_hash!==current.revision)fail('STAGING_CATALOG_COMMITTED_READBACK_DRIFT')
   receipt=receipts[0].result
  }else{
   if(current.revision!==expectedRevision)fail('STAGING_CATALOG_REVISION_CONFLICT')
   if(action==='apply'){
    await client.query(sql)
    receipt=(await client.query('SELECT orgmaster_core.repair_staging_system_catalog_v1($1::uuid,$2) result',[commandId,expectedRevision])).rows[0].result
    await client.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',[stagingCatalogRepair.version,stagingCatalogRepair.name,stagingCatalogRepair.sha256,sourceRevision])
    if(receipt.beforeSha256!==expectedRevision||receipt.permissionKindsChanged!==3||receipt.administrationPreserved!==true||receipt.historyPreserved!==true)fail('STAGING_CATALOG_RESULT_INVALID')
   }
  }
  const after=await ledger()
  if(JSON.stringify(after.filter(x=>x.version!==stagingCatalogRepair.version))!==JSON.stringify(before.filter(x=>x.version!==stagingCatalogRepair.version))||JSON.stringify(await history())!==JSON.stringify(ordinaryBefore))fail('STAGING_CATALOG_HISTORY_CHANGED')
  const result={status:prior.length?'PRESENT':receipt?'APPLIED':'PENDING',migration:stagingCatalogRepair.version,sourceSha256:stagingCatalogRepair.sha256,receipt,applied:!prior.length&&receipt?1:0}
  await client.query(action==='plan'?'ROLLBACK':'COMMIT')
  return result
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
}
