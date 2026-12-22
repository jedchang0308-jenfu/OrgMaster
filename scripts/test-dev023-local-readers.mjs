import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { readFile,readdir } from 'node:fs/promises'
import { withAdministrationPostgresFixture } from './lib/dev070-administration-postgres-fixture.mjs'
const platformRoot = process.env.ORGMASTER_DEV057_PLATFORM_ROOT ?? 'C:/VIBE CODING/Jenfu-Platform'
const projedRoot = process.env.ORGMASTER_DEV057_PROJED_ROOT
assert.ok(projedRoot, 'An explicit registered ProJED source checkout is required')
await withAdministrationPostgresFixture(async fixture => {
 const { admin, handle } = fixture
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
 assert.equal(handle.targetClass,'task-owned-local')
 assert.equal(handle.host,'127.0.0.1')
 const {installPdmNativeFixture}=await import('./lib/dev057-pdm-native-fixture.mjs')
 await installPdmNativeFixture({admin,handle,pdmRoot:process.env.ORGMASTER_DEV057_PDM_ROOT})
 for(const file of ['082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql','084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql','086_dev070_grease_admin_qualification_writer.sql','087_dev070_projed_owner_admission.sql','090_dev057_unified_pdm_qualification.sql']){
  await admin.query((await readFile(resolve('db/migrations',file),'utf8')).replaceAll('\r\n','\n'))
 }
 const ddl=await readFile('db/migrations/staging/009_dev023_staging_app_readers.sql','utf8')
 await admin.query(`ALTER ROLE projed_runtime_disposable NOLOGIN; DO $$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='fms_runtime') THEN ALTER ROLE fms_runtime NOLOGIN; ELSE CREATE ROLE fms_runtime NOLOGIN; END IF;END $$;`)
 await admin.query("BEGIN;SET LOCAL ROLE jenfu_orgmaster_migrator;"+ddl.slice(ddl.indexOf('-- Reuse 096')))
 console.log('Readers installed')
 const readers=await admin.query("SELECT has_function_privilege('projed_runtime_disposable','orgmaster_contract.read_projed_application_administrators_v1(text,text)','EXECUTE') AS ok,has_schema_privilege('projed_runtime_disposable','orgmaster_core','USAGE') AS core")
 assert.equal(readers.rows[0].ok,true);assert.equal(readers.rows[0].core,false)
 const rows=await admin.query("SELECT * FROM orgmaster_contract.read_projed_application_administrators_v1('missing','missing')")
 assert.equal(rows.rowCount,0)

 assert.equal((await admin.query("SELECT has_function_privilege('projed_runtime_disposable','orgmaster_contract.read_fms_session_publication_epoch_v1()','EXECUTE') AS cross_access")).rows[0].cross_access,false)
 const auth=await readFile('db/migrations/staging/010_dev023_staging_ai_login.sql','utf8')
 await admin.query(auth.slice(auth.indexOf('-- 092_dev057')))
 await admin.query("RESET ROLE; SET LOCAL ROLE jenfu_platform_runtime")
 assert.equal((await admin.query("SELECT * FROM orgmaster_contract.read_principal_login_eligibility_v1('synthetic','unknown')")).rowCount,0)
 await admin.query("RESET ROLE; SET LOCAL ROLE jenfu_orgmaster_runtime")
 await assert.rejects(admin.query("SELECT orgmaster_core.begin_ai_connection_guard_v1(repeat('a',64),gen_random_uuid(),1,'staging')"),/IDENTITY_CONTEXT_REQUIRED/)
 await admin.query("ROLLBACK")
 console.log('STG_READERS_AND_LOGIN_PASS')
}, {platformRoot,maxConnections:16})
