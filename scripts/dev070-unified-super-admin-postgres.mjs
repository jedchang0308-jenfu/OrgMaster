import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { readFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { withAdministrationPostgresFixture, createAdditionalAdministrationTargetFixture, prepareAdministrationInitializationFixture,
  drainAdministrationFixtureEvents, createAdministrativeHumanFixture } from './lib/dev070-administration-postgres-fixture.mjs'
import { installPdmNativeFixture } from './lib/dev057-pdm-native-fixture.mjs'

// Compose the owner fixture in its nonce cluster only. Never accept a database URL.
export async function withUnifiedAdministration(callback, {
  platformRoot = resolve(process.env.DEV070_PLATFORM_FIXTURE_ROOT ?? '../dev022-super-admin-spec-1221'),
  greaseRoot = resolve(process.env.DEV070_GREASE_FIXTURE_ROOT ?? '../022-Grease-Trap-Design-System'),
  projedRoot = resolve(process.env.ORGMASTER_DEV057_PROJED_ROOT ?? '../022-ProJED'),
  pdmRoot = resolve(process.env.ORGMASTER_DEV057_PDM_ROOT ?? '../022-AI_PDM'),
  erpRoot = resolve(process.env.ORGMASTER_DEV057_ERP_ROOT ?? '../022-erp'),
} = {}) {
  await withAdministrationPostgresFixture(async fixture => {
    const {admin,handle} = fixture
    assert.match(handle.databaseName, /^dev014_[a-f0-9]{20}$/)
    assert.equal(handle.host, '127.0.0.1')
    console.log('DEV070 isolated cluster', {pid:handle.process.pid,port:handle.port})
    await admin.query("SET work_mem='1MB'; SET max_parallel_workers_per_gather=0; SET jit=off")
    await admin.query(`CREATE ROLE projed_owner_disposable NOLOGIN;
      CREATE ROLE projed_runtime_disposable LOGIN;
      CREATE ROLE projed_importer_disposable NOLOGIN;
      CREATE ROLE jenfu_grease_trap_runtime NOLOGIN;
      CREATE ROLE jenfu_grease_trap_migrator NOLOGIN;
      CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract;
      GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime;
      GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator;
      CREATE ROLE jenfu_erp_runtime NOLOGIN;
      CREATE ROLE jenfu_erp_authority_reader NOLOGIN;
      GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_erp_authority_reader,jenfu_erp_runtime;
      CREATE ROLE jenfu_projed_runtime NOLOGIN`)
    const apply = async (root,file) => {
      try { await admin.query((await readFile(resolve(root,'db/migrations',file),'utf8')).replaceAll('\r\n','\n')) }
      catch (error) {
        await admin.query('ROLLBACK')
        throw new Error(file+': '+error.message+' '+(error.where??'')+' '+(error.position??''),{cause:error})
      }
    }
    const all=(await readdir('db/migrations')).filter(name=>/^\d{3}_.*\.sql$/.test(name)).sort()
    for(const file of all.filter(name=>name>='051' && name<'070')) await apply('.',file)
    await admin.query(`GRANT CREATE ON DATABASE "${handle.databaseName}" TO projed_owner_disposable; SET ROLE projed_owner_disposable`)
    try {
      for(const file of (await readdir(resolve(projedRoot,'db/migrations'))).filter(n=>/^\d{4}_.*\.sql$/.test(n)).sort()) await apply(projedRoot,file)
    } finally { await admin.query('RESET ROLE') }
    for(const file of all.filter(name=>name>='070' && name<'079')) await apply('.',file)
    for(const file of ['001_cases.sql','002_platform_sessions.sql','003_session_scope_audit.sql','004_local_persistent_sessions.sql']) await apply(greaseRoot,file)
    const profile=JSON.parse(await readFile('config/release/dev040-orgmaster-independent-production-v3.json','utf8'))
    const files=profile.migrations.entries.map(entry=>entry.path.slice('db/migrations/'.length)).filter(file=>file>='079' && file<'124')
    for(const file of files) {
      if(file.startsWith('090_dev057_unified')) await installPdmNativeFixture({admin,handle,pdmRoot})
      await apply('.',file)
    }
    await admin.query(`CREATE ROLE erp_fixture_owner NOLOGIN;
      GRANT CREATE ON DATABASE "${handle.databaseName}" TO erp_fixture_owner; SET ROLE erp_fixture_owner`)
    try {
      for(const name of ['erp-schema.sql','erp-lifecycle.sql']) await admin.query(await readFile(resolve(erpRoot,'integration',name),'utf8'))
    } finally { await admin.query('RESET ROLE') }
    await admin.query('DROP FUNCTION IF EXISTS platform_contract.read_projed_principal_state_v1(text,text,text); ALTER ROLE projed_runtime_disposable NOLOGIN')
    for(const file of (await readdir(resolve(platformRoot,'db/migrations'))).filter(n=>/^\d{3}_.*\.sql$/.test(n)&&n>='012'&&n<'030').sort()) await apply(platformRoot,file)
    for(const file of ['030_dev015_target_authorization_version.sql','031_dev015_portal_session_policy_storage_compatibility.sql','032_dev007_projed_portal_source.sql']) await apply(platformRoot,file)
    const {ERP_EXPENSE_ENTRIES}=await import('./lib/dev057-erp-expense-migration.mjs')
    for(const entry of ERP_EXPENSE_ENTRIES) await apply('.',entry.path.slice('db/migrations/'.length))
    await apply('.','137_projed_employee_name.sql')
    await apply('.','138_dev070_unified_platform_super_admin.sql')
    await apply('.','139_dev070_pdm_session_erp_handoff.sql')
    await apply('.','140_dev070_consistent_employee_publication.sql')
    await callback({...fixture,platformRoot})
  },{platformRoot,maxConnections:24,httpsIssuer:true})
}

export async function loadFinancialCatalog() {
  const fmsRoot=resolve(process.env.DEV070_FMS_FIXTURE_ROOT??'../022-fms').replaceAll('\\','/')
  const loader=await createServer({root:process.cwd(),configFile:false,appType:'custom',logLevel:'silent',
    resolve:{alias:{'@':fmsRoot}},server:{middlewareMode:true,watch:null},optimizeDeps:{noDiscovery:true}})
  try {
    const {validateAndNormalizeFinancialCatalogRelease}=await loader.ssrLoadModule('/server/financialCatalogReleaseStore.ts')
    const {createLocalSandboxFmsCatalog}=await loader.ssrLoadModule('/@fs/'+fmsRoot+'/lib/server/integration/local-sandbox-catalog.ts')
    const {release,catalog}=await createLocalSandboxFmsCatalog({catalogSeedId:'dev070-unified-admin'})
    return validateAndNormalizeFinancialCatalogRelease(release,
      {...catalog.publishedBy,issuer:'isolated-unified-admin',subject:'isolated-unified-admin',bootstrap:false})
  } finally { await loader.close() }
}

const lifecycleContext=new WeakMap()
export async function prepareUnifiedUsers(fixture) {
  const {admin,handle,connect,platformRoot}=fixture
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
  const adapter=await import(pathToFileURL(resolve(platformRoot,'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
  const platform=await connect('platform-prod-runtime@jenfu-platform-prod.iam')
  const dispatch=adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle})
  const drain=()=>drainAdministrationFixtureEvents(fixture,dispatch)
  const snapshot=await loadFinancialCatalog()
  await admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=jsonb_set(payload,'{state,employees}',
    (SELECT jsonb_agg(person || jsonb_build_object('name','Synthetic '||(person->>'id')) ORDER BY ord)
     FROM jsonb_array_elements(payload#>'{state,employees}') WITH ORDINALITY employee(person,ord)))
    WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)
    AND artifact_key='orgmaster-versions/current.json'`)
  const init=await prepareAdministrationInitializationFixture(fixture,{acceptedCatalogs:[snapshot]})
  const second=await createAdditionalAdministrationTargetFixture(fixture)
  const third=await createAdditionalAdministrationTargetFixture(fixture,{employeeId:'employee-three',email:'third@example.invalid'})
  await init.initialize()
  await drain()
  for(const principalId of ['principal-legacy',second.principalId,third.principalId])
    await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId})
  let first=await createAdministrativeHumanFixture(fixture)
  const deliveries=[]
  const dispatchAndRecord=async input=>{
    const receipt=await dispatch(input)
    deliveries.push({input,receipt})
    return receipt
  }
  const run=async(operation,params)=>{
    const response=await first.commit(await first.command(operation,params))
    assert.equal(response.result,'applied')
    await drainAdministrationFixtureEvents(fixture,dispatchAndRecord)
  }
  await run('grant_platform_administrator',{target:{principalId:second.principalId,employeeId:second.employeeId,
    applicationId:null,validFrom:'2026-01-01T00:00:00.000Z',validTo:null}})
  // Apply to two existing grants. No projection until the normal worker acknowledges.
  const activation=await readFile(resolve(import.meta.dirname,'../db/migrations/141_dev070_first_activation.sql'),'utf8')
  const stale=await first.command('grant_platform_administrator',{target:{principalId:third.principalId,
    employeeId:third.employeeId,applicationId:null,validFrom:'2026-01-01T00:00:00.000Z',validTo:null}})
  await admin.query(activation)
  await assert.rejects(first.commit(stale),/IDENTITY_CONTEXT_REQUIRED/)
  await first.runtime.end()
  const inheritedCount=async()=>Number((await admin.query(
    "SELECT count(*) n FROM orgmaster_core.super_admin_for_app_v1(NULL,NULL)")).rows[0].n)
  assert.equal(await inheritedCount(),0)
  await drain()
  assert.equal(await inheritedCount(),12)
  first=await createAdministrativeHumanFixture(fixture)
  const user=async id=>{
    const {rows}=await admin.query(`SELECT principal_id "principalId",employee_id "employeeId",
      principal_issuer issuer,principal_subject subject FROM orgmaster_contract.v_active_principal_accounts_v1
      WHERE principal_id=$1 ORDER BY principal_issuer LIMIT 1`,[id])
    assert.equal(rows.length,1)
    return rows[0]
  }
  const alpha=await user('principal-legacy'), beta=await user(second.principalId), ordinary=await user(third.principalId)
  const grantId=(await admin.query('SELECT grant_id FROM orgmaster_contract.v_platform_administrator_grants_v1 WHERE principal_id=$1',[second.principalId])).rows[0].grant_id
  const users={alpha,beta,ordinary,revokeBeta:()=>run('revoke_platform_administrator',{grantId})}
  lifecycleContext.set(users,{first,dispatch,drain,deliveries})
  return users
}

// Run only after the original grant + revoke and all consumers' old-session probes.
export async function verifyLifecycle(fixture,users) {
  const {admin,handle}=fixture
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
  const {alpha,beta,ordinary}=users
  const {first,dispatch,drain,deliveries}=lifecycleContext.get(users)
  const proof=async (user,app='orgmaster')=>(await admin.query(
    'SELECT grant_id,administration_version FROM orgmaster_contract.read_platform_super_admin_v1($1,$2,$3)',
    [user.principalId,user.employeeId,app])).rows
  const direct=async ()=>(await admin.query(
    "SELECT grant_id FROM orgmaster_contract.v_application_administrator_grants_v1 WHERE principal_id=$1 AND application_id='orgmaster'",
    [alpha.principalId])).rows
  const initialRoot=(await proof(alpha))[0]
  assert.ok(initialRoot)
  const pdmAuthority=async (user,inheritedId)=>{
    const {rows:[snapshot]}=await admin.query(
      'SELECT source_version,grants FROM orgmaster_contract.read_ai_pdm_session_authority_v1($1,$2)',
      [user.principalId,user.employeeId])
    const marked=snapshot.grants.filter(grant=>Object.hasOwn(grant,'platform_super_admin'))
    assert.deepEqual(marked.map(grant=>[grant.platform_super_admin,grant.source_grant_id,grant.stable_role_id]),
      inheritedId?[[true,inheritedId,'role-application-system-admin']]:[])
    return BigInt(snapshot.source_version)
  }
  const alphaVersion=await pdmAuthority(alpha,initialRoot.grant_id)
  const betaVersion=await pdmAuthority(beta)
  await pdmAuthority(ordinary)
  const {rows:[schedule]}=await admin.query(`
    WITH bounds AS (SELECT CURRENT_TIMESTAMP+interval '1 day' at_time)
    SELECT orgmaster_core.read_ai_pdm_next_session_boundary_v1($1,$2,
      jsonb_build_object('policy',jsonb_build_object('administration',jsonb_build_object('grants',
        jsonb_build_array(jsonb_build_object('principalId',$1::text,'employeeId',$2::text,
          'roleCode','platform_super_admin','applicationId',NULL,'status','active',
          'validFrom',CURRENT_TIMESTAMP,'validTo',at_time))))),'{}'::jsonb)=at_time AS exact
    FROM bounds`,[alpha.principalId,alpha.employeeId])
  assert.equal(schedule.exact,true)
  assert.deepEqual(await proof(beta),[])
  // Re-deliver the newer revoke and then the old grant. A receipt is a record
  // of the original delivery, never an instruction to publish a stale grant.
  assert.equal(deliveries.length,2)
  for(const {input,receipt} of [...deliveries].reverse()){
    assert.equal((await dispatch(input)).receiptId,receipt.receiptId)
    assert.deepEqual(await proof(beta),[])
  }
  const target=(user,applicationId=null)=>({principalId:user.principalId,employeeId:user.employeeId,
    applicationId,validFrom:'2026-01-01T00:00:00.000Z',validTo:null})
  const submit=async (human,operation,params)=>{
    const command=await human.command(operation,params)
    const receipt=await human.commit(command)
    assert.equal(receipt.result,'applied')
    return {command,receipt}
  }
  const normal=await createAdministrativeHumanFixture(fixture,{principalId:ordinary.principalId})
  try {
    const request=await normal.command('grant_platform_administrator',{target:target(ordinary)})
    await assert.rejects(normal.commit(request),/PLATFORM_ADMIN_REQUIRED/)
  } finally { await normal.runtime.end() }
  // Simulate a missing consumer by withholding acknowledgment. The root is
  // published only after the actual Platform consumer has committed its receipt.
  const appointment=await submit(first,'grant_platform_administrator',{target:target(beta)})
  assert.deepEqual(await proof(beta),[])
  assert.equal((await proof(alpha))[0].grant_id,initialRoot.grant_id)
  assert.deepEqual(await first.commit(appointment.command),appointment.receipt)
  assert.equal((await drain()).length,1)
  const secondRoot=(await proof(beta))[0]
  assert.ok(secondRoot)
  assert.ok(await pdmAuthority(beta,secondRoot.grant_id)>betaVersion)
  assert.notEqual(secondRoot.grant_id,initialRoot.grant_id)

  // Register only a synthetic site definition, in a rolled-back transaction.
  // No person or grant is added. Reuse the production projection and ACL logic.
  const site='dev022-isolated-site'
  assert.deepEqual(await proof(alpha,site),[])
  await admin.query('BEGIN')
  try {
    const {rows:[{definition}]}=await admin.query(
      "SELECT pg_get_functiondef('orgmaster_core.super_admin_apps_v1()'::regprocedure) definition")
    const needle='FROM (VALUES'
    assert.ok(definition.includes(needle))
    await admin.query(definition.replace(needle,needle+
      " ('dev022-isolated-site','catalog-v1',repeat('c',64),'site-admin','jenfu_orgmaster_runtime'),"))
    // The uncommitted definition is intentionally visible to this connection
    // only. Check both session_user and EXECUTE under the real fixture login.
    await admin.query('SET LOCAL SESSION AUTHORIZATION "orgmaster-prod-runtime@jenfu-platform-prod.iam"')
    for(const subject of [alpha,beta,ordinary]){
      const scoped=await proof(subject,site)
      assert.deepEqual(scoped,await proof(subject))
      assert.equal(scoped.length,subject===ordinary?0:1)
      assert.deepEqual(await proof(subject,'ai-pdm'),[])
    }
  } finally { await admin.query('ROLLBACK') }
  assert.deepEqual(await proof(alpha,site),[])
  const second=await createAdministrativeHumanFixture(fixture,{principalId:beta.principalId})
  try {
    const [seat]=await direct()
    assert.ok(seat)
    await submit(second,'revoke_application_administrator',{grantId:seat.grant_id})
    await drain()
    assert.deepEqual(await direct(),[])
    assert.equal((await proof(alpha))[0].grant_id,initialRoot.grant_id)
    const {rows:[{binding}]}=await admin.query("SELECT binding FROM orgmaster_core.super_admin_apps_v1() WHERE app='orgmaster'")
    await submit(second,'grant_application_administrator',{target:target(alpha,'orgmaster'),catalogBindings:{orgmaster:binding}})
    await drain()
    const [retained]=await direct()
    assert.ok(retained)
    assert.notEqual(retained.grant_id,seat.grant_id)
    const old=await createAdministrativeHumanFixture(fixture,{principalId:alpha.principalId})
    try {
      const stale=await old.command('grant_platform_administrator',{target:target(ordinary)})
      await submit(second,'revoke_platform_administrator',{grantId:initialRoot.grant_id})
      assert.deepEqual(await proof(alpha),[])
      const revoked=await admin.query('SELECT revoked_at FROM orgmaster_core.app_sessions WHERE id=$1',[old.sessionId])
      assert.ok(revoked.rows[0].revoked_at)
      await assert.rejects(old.commit(stale),/IDENTITY_CONTEXT_REQUIRED/)
      await drain()
    } finally { await old.runtime.end() }
    assert.deepEqual(await direct(),[retained])
    assert.ok(await pdmAuthority(alpha)>alphaVersion)
    await pdmAuthority(beta,secondRoot.grant_id)
    assert.deepEqual(await proof(alpha),[])
    assert.deepEqual(await proof(ordinary),[])
    assert.equal((await proof(beta))[0].grant_id,secondRoot.grant_id)
    const effective=await second.runtime.query(
      'SELECT grant_id FROM orgmaster_contract.v_application_administrator_effective_grants_v2 WHERE principal_id=$1',
      [alpha.principalId])
    assert.deepEqual(effective.rows,[retained])
    await verifyEmployeePublication(fixture,users)
    console.log('DEV-022 OrgMaster appointment, pending delivery, reordered replay, isolated site, overlap and downgrade passed')
  } finally { await second.runtime.end() }
}

// Use the owner writer on the disposable cluster, never mutate a shared DB.
// Read ProJet guards through the two versioned contract views, not private tables.
async function verifyEmployeePublication({admin,handle},{alpha,beta}) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const one=async (sql,params=[])=>{
    const result=await admin.query(sql,params)
    assert.equal(result.rowCount,1,sql)
    return result.rows[0]
  }
  const guard=async user=>{
    const {google_subject}=await one("SELECT google_subject FROM orgmaster_core.projed_principal_admissions WHERE principal_id=$1 AND status='active'",[user.principalId])
    await admin.query("SELECT set_config('projed.revocation_google_subject',$1,true)",[google_subject])
    const {local_user_id}=await one('SELECT local_user_id FROM projed_contract.v_google_session_accounts_v1 WHERE google_subject=$1',[google_subject])
    await admin.query("SELECT set_config('projed.revocation_local_user_id',$1,true)",[local_user_id])
    return BigInt((await one('SELECT revision FROM projed_contract.v_account_session_guards_v1 WHERE local_user_id=$1',[local_user_id])).revision)
  }
  const relation=async user=>(await one('SELECT status FROM orgmaster_contract.read_principal_employee_relationship_v1($1)',[user.principalId])).status
  const state=()=>one(`SELECT b.id,b.artifact_count,b.media_count,a.authority_version,
      p.artifact_key,p.artifact_kind,p.payload,trim(p.canonical_sha256) revision,
      (SELECT count(*)::int FROM orgmaster_core.persistence_artifacts f WHERE f.batch_id=b.id) actual_count
      FROM orgmaster_core.persistence_authority a JOIN orgmaster_core.persistence_batches b
        ON b.id=a.active_batch_id AND b.status='active'
      JOIN orgmaster_core.persistence_artifacts p ON p.batch_id=b.id
      WHERE a.singleton AND p.artifact_key='orgmaster-versions/current.json'`)
  const publish=async (source,status,mode)=>{
    const payload=structuredClone(source.payload)
    payload.state.employees.find(e=>e.id===alpha.employeeId).status=status
    const text=JSON.stringify(payload)
    const hash=createHash('sha256').update(text).digest('hex')
    const item={artifactKey:source.artifact_key,artifactKind:source.artifact_kind,payload,
      expectedCanonicalSha256:mode==='stale'?'0'.repeat(64):source.revision,nextCanonicalSha256:hash,
      sourceSha256:hash,sourceBytes:Buffer.byteLength(text)}
    await admin.query("SELECT * FROM orgmaster_core.write_active_persistence_artifacts_v1($1::jsonb,$2,'isolated-employee','employee-status')",
      [JSON.stringify(mode==='duplicate'?[item,item]:[item]),hash])
  }
  await admin.query('BEGIN')
  try {
    const initial=await state()
    const first=await guard(alpha), second=await guard(beta)
    assert.equal(await relation(alpha),'ACTIVE')
    assert.equal(await relation(beta),'ACTIVE')
    for(const [mode,error] of [['stale',/PERSISTENCE_REVISION_CONFLICT/],['duplicate',/PERSISTENCE_CHANGE_KEY_DUPLICATE/]]){
      await admin.query('SAVEPOINT invalid_publication')
      await assert.rejects(publish(initial,'inactive',mode),error)
      await admin.query('ROLLBACK TO SAVEPOINT invalid_publication')
      assert.deepEqual(await state(),initial)
    }
    await publish(initial,'active')
    const same=await state()
    assert.notEqual(same.id,initial.id)
    assert.equal(BigInt(same.authority_version),BigInt(initial.authority_version)+1n)
    assert.equal(await guard(alpha),first)
    assert.equal(await guard(beta),second)
    await publish(same,'inactive')
    const inactive=await state()
    for(const output of [same,inactive]){
      assert.equal(output.actual_count,initial.actual_count)
      assert.equal(Number(output.artifact_count),initial.actual_count)
      assert.equal(output.media_count,initial.media_count)
    }
    assert.equal(await relation(alpha),'NONE')
    assert.equal(await relation(beta),'ACTIVE')
    assert.ok(await guard(alpha)>first)
    assert.equal(await guard(beta),second)
    console.log('DEV-022 publication CAS, duplicate keys, counts, unchanged sessions and actual employee deactivation passed')
  } finally { await admin.query('ROLLBACK') }
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  await withUnifiedAdministration(async fixture => {
    const {admin}=fixture
    const {rows}=await admin.query("SELECT * FROM orgmaster_contract.read_platform_super_admin_v1('missing','missing','ai-pdm')")
    assert.deepEqual(rows,[])
    console.log('DEV070 isolated migration and missing-principal denial OK')
    const {alpha,beta,ordinary,revokeBeta}=await prepareUnifiedUsers(fixture)
    for(const u of [alpha,beta,ordinary]) {
      const {rows}=await admin.query('SELECT application_id FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',[u.principalId,u.issuer,u.subject])
      assert.deepEqual(rows.map(x=>x.application_id).sort(),u===ordinary?[]:
        ['ai-pdm','erp-hcm','financial-management-system','grease-trap','orgmaster','projed'])
      const proof=await admin.query("SELECT grant_id FROM orgmaster_contract.read_platform_super_admin_v1($1,$2,'financial-management-system')",[u.principalId,u.employeeId])
      assert.equal(proof.rowCount,u===ordinary?0:1)
      assert.equal((await admin.query("SELECT * FROM orgmaster_contract.read_platform_super_admin_v1($1,'wrong','financial-management-system')",[u.principalId])).rowCount,0)
      if(u===ordinary) continue
      for(const [key,sql,bind] of [
        ['effective','select application_id from orgmaster_contract.v_application_administrator_effective_grants_v2 where principal_id=$1',[u.principalId]],
        ['portal-candidate',"select grant_payload->>'applicationId' as id from orgmaster_core.read_portal_effective_admin_for_principal_v1($1)",[u.principalId]],
        ['erp','select role_codes from orgmaster_contract.read_erp_session_authority_v2($1,$2,$3,$4)',[u.principalId,u.employeeId,u.issuer,u.subject]],
        ['display','select employee_name from orgmaster_contract.v_principal_display_profiles_v1 where principal_id=$1',[u.principalId]],
        ['pdm','select role_code from orgmaster_contract.read_ai_pdm_principal_effective_grants_v6($1,$2)',[u.principalId,u.employeeId]],
        ['fms',"select full_access_grant->>'grantId' as id from orgmaster_contract.read_fms_authority_for_principal_v5($1,'financial-management-system')",[u.principalId]],
        ['projed',"select grant_id from orgmaster_contract.read_projed_application_administrators_v1($1,$2)",[u.principalId,u.employeeId]],
        ['target',"select t.application_id from unnest(array['ai-pdm','financial-management-system','grease-trap']) a cross join lateral orgmaster_contract.read_portal_target_visibility_v1($1,a) t",[u.principalId]]
      ]) {
        const result=(await admin.query(sql,bind)).rows
        assert.ok(result.length>0,key)
        if(key==='erp') assert.ok(result[0].role_codes.includes('ERP_ADMINISTRATOR'))
        if(key==='target') assert.equal(result.length,3)
        if(key==='fms') assert.deepEqual(result,[{id:proof.rows[0].grant_id}])
        if(key==='projed') assert.deepEqual(result,[{grant_id:proof.rows[0].grant_id}])
      }
    }
    await revokeBeta()
    assert.equal((await admin.query("SELECT * FROM orgmaster_contract.read_platform_super_admin_v1($1,$2,'ai-pdm')",[beta.principalId,beta.employeeId])).rowCount,0)
  })
}
