import assert from 'node:assert/strict'
import {readdir,readFile} from 'node:fs/promises'
import {createAdministrativeHumanFixture,createAdditionalAdministrationTargetFixture,drainAdministrationFixtureEvents} from './dev070-administration-postgres-fixture.mjs'
import {stagingDirectory,stagingPortalAdmin} from './dev075-staging-governance.mjs'

// Extend the synthetic governance fixture only. Its owner inputs include 100.
// Compare the same runtime login and data before/after the STG repair.
export async function verifyStagingDirectory(fixture){
  const {admin,runtime,handle,actor,adapter,platform}=fixture
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const {rows:[target]}=await admin.query('SELECT current_database() db,inet_server_port() port')
  assert.match(target.db,/^dev014_[a-f0-9]{20}$/)
  assert.equal(target.db,handle.databaseName)
  assert.equal(target.port,handle.port)
  const targetUser=await createAdditionalAdministrationTargetFixture(fixture)
  await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle}))
  await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:targetUser.principalId})
  const ordinary=await createAdministrativeHumanFixture(fixture,{principalId:targetUser.principalId})
  const root=new URL('../../db/migrations/',import.meta.url)
  const files=await readdir(root)
  for(const id of [97,...Array.from({length:21},(_,i)=>101+i)]){
    const names=files.filter(n=>n.startsWith(String(id).padStart(3,'0')+'_')&&n.endsWith('.sql'))
    assert.equal(names.length,1)
    await admin.query((await readFile(new URL(names[0],root),'utf8')).replaceAll('\r\n','\n'))
  }
  const q='SELECT orgmaster_core.read_user_directory_v2($1,$2) AS directory'
  const read=async app=>{
    const {directory}= (await runtime.query(q,[{...actor,includeEmployeeRelationships:true},app])).rows[0]
    assert.ok(directory.users.length)
    return JSON.stringify(directory,(k,v)=>k==='observed_at'?null:v)
  }
  // ProJet-only principals use a separate runtime call outside the directory definer.
  const readBatch=async()=> (await runtime.query(
    'SELECT principal_id FROM orgmaster_contract.read_principal_employee_relationships_v1($1::text[]) ORDER BY principal_id',
    [[targetUser.principalId]])).rows
  const expectedBatch=await readBatch()
  assert.deepEqual(expectedBatch,[{principal_id:targetUser.principalId}])
  const before=new Map()
  for(const app of [null,'orgmaster','ai-pdm','financial-management-system','projed'])before.set(app,await read(app))
  const {sql}=stagingDirectory()
  const ddl=sql.slice(sql.indexOf('CREATE FUNCTION'))
  const readers=[...ddl.matchAll(/^REVOKE ALL ON FUNCTION (orgmaster_core\.\w+\([^)]*\))/gm)].map(m=>m[1])
  assert.equal(readers.length,10)
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;'+
    readers.reverse().map(fn=>'DROP FUNCTION '+fn+';').join('\n')+
    'REVOKE EXECUTE ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) FROM jenfu_orgmaster_runtime; COMMIT')
  await assert.rejects(runtime.query(q,[actor,null]),{code:'42883'})
  await assert.rejects(readBatch(),{code:'42501'})
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;'+ddl+'COMMIT')
  assert.deepEqual(await readBatch(),expectedBatch)
  for(const [app,expected] of before)assert.ok(expected===await read(app),'Directory drift: '+app)
  await assert.rejects(runtime.query(q,[{},null]),/IDENTITY_CONTEXT_REQUIRED/)
  await assert.rejects(runtime.query('SELECT orgmaster_core.current_directory_fms_v4()'),{code:'42501'})
  await assert.rejects(runtime.query(q,[{...ordinary.actor,principalId:ordinary.principalId},null]),/USER_DIRECTORY_ADMIN_REQUIRED/)

  // Reconstruct STG 009 and the pre-ERP reader name in this disposable fixture only.
  const points=await readFile(new URL('staging/009_dev023_staging_app_readers.sql',root),'utf8')
  const start=points.indexOf('CREATE FUNCTION orgmaster_core.super_admin_apps_v1')
  const end='REVOKE ALL ON FUNCTION orgmaster_core.super_admin_for_app_v1(text,text) FROM PUBLIC;'
  assert.ok(start>=0 && points.indexOf(end)>start)
  const old=(await admin.query("SELECT pg_get_functiondef('orgmaster_contract.read_portal_app_visibility_administration_v1()'::regprocedure) ddl")).rows[0].ddl
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;'+points.slice(start,points.indexOf(end)+end.length)+
    old.replace('read_portal_app_visibility_administration_v1','read_portal_app_visibility_before_erp_v1')+
    '; REVOKE ALL ON FUNCTION orgmaster_contract.read_portal_app_visibility_before_erp_v1() FROM PUBLIC; COMMIT')
  const visible=async(who,wrong=false)=>{
    const {principal_id,identity_issuer,identity_subject}=(await runtime.query(
      'SELECT principal_id,identity_issuer,identity_subject FROM orgmaster_core.app_sessions WHERE id=$1',[who.sessionId])).rows[0]
    return (await platform.query("SELECT 1 FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3) WHERE application_id='financial-management-system'",
      [principal_id,identity_issuer,wrong?'wrong-subject':identity_subject])).rowCount
  }
  assert.equal(await visible(actor),0)
  const portal=stagingPortalAdmin().sql
  const apply=portal.slice(portal.indexOf('DO $portal$'))
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;'+apply+'COMMIT')
  assert.equal(await visible(actor),1)
  assert.equal(await visible(actor,true),0)
  assert.equal(await visible(ordinary.actor),0)
  await assert.rejects(admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;'+apply),/STAGING_PORTAL_ADMIN_ALREADY_PRESENT/)
  await admin.query('ROLLBACK')
}
