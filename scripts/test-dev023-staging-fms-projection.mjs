import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { withAdministrationPostgresFixture,prepareAdministrationInitializationFixture,drainAdministrationFixtureEvents } from './lib/dev070-administration-postgres-fixture.mjs'
import { loadFinancialCatalog } from './dev070-unified-super-admin-postgres.mjs'

const platformRoot = process.env.ORGMASTER_DEV057_PLATFORM_ROOT ?? 'C:/VIBE CODING/Jenfu-Platform'
const adapter = await import(pathToFileURL(resolve(platformRoot,'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
const read = async file => (await readFile(resolve('db/migrations',file),'utf8')).replaceAll('\r\n','\n')
const original = await read('138_dev070_unified_platform_super_admin.sql')
const scope = await read('083_dev070_scoped_administration_admission.sql')
const points = await read('staging/009_dev023_staging_app_readers.sql')
const projection = await read('staging/014_dev023_staging_fms_projection.sql')
assert.equal(projection.slice(projection.indexOf('-- v5 FMS proofs'),projection.indexOf('-- Keep the 077')).trim(),original.slice(original.indexOf('-- v5 FMS proofs'),original.indexOf('-- Ratification')).trim())
const application='financial-management-system'
const snapshot=await loadFinancialCatalog()
const guardFrom=async path=>{
  const text=(await readFile(path,'utf8')).replaceAll('\r\n','\n')
  const match=text.match(/EXISTS \(SELECT FROM pg_catalog\.pg_proc p[\s\S]*?has_function_privilege\(SESSION_USER,p\.oid,'EXECUTE'\)\)/)
  assert.ok(match)
  return match[0]
}
const catalogGuard=await guardFrom('server/stagingFinancialCatalog.ts')
assert.equal(await guardFrom('scripts/dev023-staging-first-preflight.mjs'),catalogGuard)
for (const hasCatalog of [false,true]) {
  await withAdministrationPostgresFixture(async fixture=>{
    const {admin,handle,connect}=fixture
    assert.equal(handle.targetClass,'task-owned-local')
    assert.equal(handle.host,'127.0.0.1')
    const platform=await connect('platform-prod-runtime@jenfu-platform-prod.iam')
    const init=await prepareAdministrationInitializationFixture(fixture,{acceptedCatalogs:hasCatalog?[snapshot]:[]})
    await init.initialize()
    await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle}))
    const fms=await connect('fms_runtime')
    const runtime=await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
    const checkGuard=async expected=>assert.equal((await runtime.query('SELECT '+catalogGuard+' AS safe')).rows[0].safe,expected)
    await checkGuard(false)
    const readPoint=async principal=>(await fms.query('SELECT * FROM orgmaster_contract.read_fms_authority_for_principal_v5($1,$2)',[principal,application])).rows
    const identity='principal-legacy'
    const noProof=async()=>assert.ok((await readPoint(identity)).every(row=>!row.full_access_grant))
    await noProof()
    await admin.query('BEGIN')
    await assert.rejects(admin.query(projection),/STAGING_FMS_PROJECTION_TARGET_INVALID/)
    await admin.query('ROLLBACK')
    await admin.query(`BEGIN;SET LOCAL ROLE jenfu_orgmaster_migrator;
      ${scope.slice(scope.indexOf('CREATE FUNCTION orgmaster_core.lifecycle_blocks_application_v1'),scope.indexOf('GRANT EXECUTE ON FUNCTION orgmaster_core.lifecycle_blocks_application_v1'))}
      ${points.slice(points.indexOf('CREATE FUNCTION orgmaster_core.super_admin_apps_v1'),points.indexOf('DO $roles$'))}
      CREATE TABLE orgmaster_core.staging_schema_migrations(version text,name text,CONSTRAINT staging_migration_name_pair_v13 CHECK (true));
      INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-notification-013','013_dev023_staging_notification.sql');
      ${projection.slice(projection.indexOf('-- Ledger extension'))}
      INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-fms-projection-014','014_dev023_staging_fms_projection.sql');
      COMMIT;`)
    await checkGuard(true)
    await admin.query('GRANT EXECUTE ON FUNCTION orgmaster_core.fms_login_admin_v1(text,timestamptz) TO jenfu_orgmaster_runtime')
    await checkGuard(false)
    await admin.query('REVOKE EXECUTE ON FUNCTION orgmaster_core.fms_login_admin_v1(text,timestamptz) FROM jenfu_orgmaster_runtime')
    await checkGuard(true)
    await assert.rejects(fms.query("SELECT * FROM orgmaster_core.fms_login_admin_v1('missing',now())"),{code:'42501'})
    assert.equal((await readPoint('unknown')).length,0)
    const proof=(await admin.query("SELECT grant_payload->>'id' id FROM orgmaster_core.super_admin_for_app_v1($1,$2)",[identity,application])).rows
    assert.equal(proof.length,1)
    if (hasCatalog) {
      const rows=await readPoint(identity)
      assert.equal(rows.length,1)
      assert.equal(rows[0].full_access_grant?.grantId,proof[0].id)
      assert.equal(rows[0].full_access_grant?.principalId,identity)
      assert.deepEqual(rows[0].assignments,[])
      const candidates=await fms.query('SELECT * FROM orgmaster_contract.read_fms_candidate_authorities_v5($1) WHERE principal_id=$2',[application,identity])
      assert.equal(candidates.rows.length,1)
      assert.deepEqual(candidates.rows[0].full_access_grant,rows[0].full_access_grant)
      assert.equal((await fms.query("SELECT * FROM orgmaster_contract.read_fms_candidate_authorities_v5('ai-pdm')")).rowCount,0)
      const reviewer = () => fms.query('SELECT * FROM orgmaster_contract.read_fms_reviewer_snapshot_v2()')
      assert.equal((await reviewer()).rowCount,0)
      await admin.query("SELECT orgmaster_core.transition_fms_session_publication_v1(0,true,repeat('a',64),now()+interval '60 seconds')")
      const timeline=(await reviewer()).rows[0].authority_timeline
      assert.equal(timeline.find(item=>item.principal_id===identity).intervals[0].authorities[0].full_access_grant.grantId,proof[0].id)
      assert.equal((await admin.query("SELECT * FROM orgmaster_core.read_fms_session_impact_v1(now(),ARRAY['unknown'])")).rowCount,0)
    } else await noProof()
    console.log('STAGING_014_PASS', {hasCatalog})
  },{platformRoot,includeFullAccess:true})
}
