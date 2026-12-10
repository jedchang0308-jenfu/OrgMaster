import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { assertStagingTestEmployeeTarget } from './dev024-staging-test-employee-migration.mjs'

export const STAGING_LIFECYCLE_WORKLOAD_MIGRATION = Object.freeze({
 version:'dev024-staging-lifecycle-003',name:'003_dev024_staging_lifecycle_workloads.sql',
 path:'db/migrations/staging/003_dev024_staging_lifecycle_workloads.sql',
})
const fail=code=>{throw Object.assign(new Error(code),{code})}

export async function applyStagingLifecycleWorkloadMigration({database,projectId,sourceRevision,sourceRoot=new URL('../',import.meta.url)}){
 if(!/^[a-f0-9]{40}$/.test(sourceRevision??''))fail('STAGING_LIFECYCLE_SOURCE_REVISION_INVALID')
 const sql=await readFile(new URL(STAGING_LIFECYCLE_WORKLOAD_MIGRATION.path,sourceRoot))
 const sourceSha256=createHash('sha256').update(sql).digest('hex')
 const target=(await database.query(`SELECT current_database() database,SESSION_USER::text AS "sessionUser",
 current_setting('server_version_num')::integer AS "postgresVersionNum",
 shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') marker`)).rows[0]
 assertStagingTestEmployeeTarget({projectId,...target})
 await database.query('BEGIN')
 try{
  await database.query("SELECT pg_advisory_xact_lock(hashtext('dev024-staging-lifecycle-workloads'),hashtext(current_database()))")
  const prior=(await database.query('SELECT name,trim(source_sha256) source_sha256,trim(source_revision) source_revision FROM orgmaster_core.staging_schema_migrations WHERE version=$1',[STAGING_LIFECYCLE_WORKLOAD_MIGRATION.version])).rows
  let status='PRESENT'
  if(prior.length){
   if(prior.length!==1||prior[0].name!==STAGING_LIFECYCLE_WORKLOAD_MIGRATION.name||prior[0].source_sha256!==sourceSha256||prior[0].source_revision!==sourceRevision)fail('STAGING_LIFECYCLE_LEDGER_MISMATCH')
  }else{
   await database.query(sql.toString('utf8'))
   await database.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',[STAGING_LIFECYCLE_WORKLOAD_MIGRATION.version,STAGING_LIFECYCLE_WORKLOAD_MIGRATION.name,sourceSha256,sourceRevision])
   status='APPLIED'
  }
  const rows=(await database.query(`SELECT owner,purpose,provider_subject,binding_version::text,db_session_user,enabled
   FROM orgmaster_contract.v_workload_principals_v1 ORDER BY owner`)).rows
  const expected=[['orgmaster','managed-identity-lifecycle','115705907875929824238','dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam'],['platform','principal-lifecycle-invalidation','105366197582286091124','dev010-stg-platform-runtime@jenfu-platform-nonprod.iam']]
  if(rows.length!==2||expected.some(([owner,purpose,subject,login],i)=>rows[i].owner!==owner||rows[i].purpose!==purpose||rows[i].provider_subject!==subject||rows[i].db_session_user!==login||rows[i].binding_version!=='2'||rows[i].enabled!==true))fail('STAGING_LIFECYCLE_BINDING_READBACK_INVALID')
  await database.query('COMMIT')
  return{status,...STAGING_LIFECYCLE_WORKLOAD_MIGRATION,sourceSha256,bindings:rows}
 }catch(error){await database.query('ROLLBACK').catch(()=>{});throw error}
}
