import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createAdditionalAdministrationTargetFixture, drainAdministrationFixtureEvents } from './dev070-administration-postgres-fixture.mjs'
import { installPdmNativeFixture } from './dev057-pdm-native-fixture.mjs'
import { verifyScopedUserDirectory } from './dev057-scoped-directory-cases.mjs'

async function verifyDirectoryQualificationInNativeFixture(fixture){
  const {admin,handle}=fixture
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  const apply=async name=>admin.query(await readFile(new URL('../../db/migrations/'+name,import.meta.url),'utf8'))
  if(!(await admin.query("SELECT to_regprocedure('orgmaster_core.read_user_directory_v2(jsonb,text)') function")).rows[0].function)
    await apply('097_dev057_scoped_user_directory.sql')
  if(!(await admin.query("SELECT strpos(prosrc,'mapping_counts AS MATERIALIZED')>0 installed FROM pg_proc WHERE oid='orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure")).rows[0].installed)
    await apply('108_dev057_bulk_pdm_mapping_cardinality.sql')
  if(!(await admin.query("SELECT COALESCE('plan_cache_mode=force_custom_plan'=ANY(proconfig),false) installed FROM pg_proc WHERE oid='orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure")).rows[0].installed)
    await apply('109_dev057_accounts_function_plan_cache.sql')
  if(!(await admin.query("SELECT to_regprocedure('orgmaster_core.read_user_directory_metadata_batch_v1(text[])') function")).rows[0].function)
    await apply('110_dev057_directory_display_metadata.sql')
  if(!(await admin.query("SELECT to_regprocedure('orgmaster_core.read_user_directory_orgmaster_principals_v1()') function")).rows[0].function)
    await apply('112_dev057_directory_orgmaster_qualification.sql')
  // Native owner rows deliberately have no appointment/mapping: every existing
  // directory must keep them visible and INELIGIBLE rather than reducing rows.
  await admin.query("INSERT INTO orgmaster_core.principal_owners_v2 SELECT 'qualification-unappointed-'||n,'personal',NULL,'human_personal',clock_timestamp(),'isolated-directory-contract' FROM generate_series(0,499) n ON CONFLICT DO NOTHING")
  const {verifyDirectoryQualificationSnapshot}=await import('./dev057-directory-qualification-cases.mjs')
  await verifyDirectoryQualificationSnapshot(fixture)
}

export async function verifyGovernanceReaders(fixture) {
  const { admin, handle, runtime, platform, projed, actor, check, human, adapter } = fixture
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  await installPdmNativeFixture({ admin, handle, pdmRoot: process.env.ORGMASTER_DEV057_PDM_ROOT })
  for (const name of [
    '082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql',
    '084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql',
    '086_dev070_grease_admin_qualification_writer.sql','087_dev070_projed_owner_admission.sql',
    '090_dev057_unified_pdm_qualification.sql','092_dev057_projet_scoped_principal_admission.sql',
    '093_dev057_scoped_employee_relationship_deadlines.sql','096_dev057_target_login_readers.sql',
    '099_dev057_managed_refresh_impact.sql',
    ...(!process.argv.includes('--directory-only') || process.argv.includes('--directory-after-point') ? ['100_dev057_confirmed_employee_point_lookup.sql'] : []),
  ]) {
    await admin.query((await readFile(new URL('../../db/migrations/' + name, import.meta.url), 'utf8')).replaceAll('\r\n','\n'))
  }
  const principal = human.principalId
  if(process.argv.includes('--staging-directory')) {
    const {verifyStagingDirectory}=await import('./dev075-staging-directory-cases.mjs')
    return check('STG directory reader parity and denials',()=>verifyStagingDirectory(fixture))
  }
  if(process.argv.includes('--directory-qualification-only'))return verifyDirectoryQualificationInNativeFixture(fixture)
  if (process.argv.includes('--scaled-directory-only') || process.argv.includes('--directory-metadata-only')) {
    for (const name of [
      '097_dev057_scoped_user_directory.sql','101_dev057_session_admission_snapshot.sql',
      '102_dev038_scoped_grease_trap_grants.sql','103_dev057_managed_refresh_relationship_fence.sql',
      '105_dev070_scoped_pdm_manager_accounts.sql','106_dev070_scoped_administration_identity.sql',
      '107_dev057_scoped_deferred_administration_fences.sql',
    ]) await admin.query(await readFile(new URL('../../db/migrations/'+name,import.meta.url),'utf8'))
    if (process.argv.includes('--directory-metadata-only')) {
      for (const name of ['108_dev057_bulk_pdm_mapping_cardinality.sql','109_dev057_accounts_function_plan_cache.sql'])
        await admin.query(await readFile(new URL('../../db/migrations/'+name,import.meta.url),'utf8'))
      const {verifyDirectoryDisplayMetadata}=await import('./dev057-directory-metadata-cases.mjs')
      return verifyDirectoryDisplayMetadata(fixture)
    }
    const {verifyScaledUserDirectory}=await import('./dev057-scaled-directory-cases.mjs')
    return verifyScaledUserDirectory(fixture)
  }
  if (process.argv.includes('--portal-principal-only')) {
    const {verifyPrincipalPortalVisibility}=await import('./dev057-principal-portal-cases.mjs')
    return verifyPrincipalPortalVisibility(fixture)
  }
  if (process.argv.includes('--relationship-fence-only')) {
    const {verifyManagedRefreshRelationshipFence}=await import('./dev057-relationship-fence-cases.mjs')
    return verifyManagedRefreshRelationshipFence(fixture)
  }
  if (process.argv.includes('--session-snapshot-only')) {
    const {verifySessionAdmissionSnapshots}=await import('./dev057-session-snapshot-cases.mjs')
    return verifySessionAdmissionSnapshots(fixture)
  }
  if(process.argv.includes('--session-principal-only')){
    const {verifyScopedSessionPrincipalPairs}=await import('./dev057-session-principal-pair-cases.mjs')
    await verifyScopedSessionPrincipalPairs(fixture)
    return verifyLoginReuse(fixture)
  }
  if (process.argv.includes('--directory-only')) return verifyScopedUserDirectory(fixture)
  const employee = (await runtime.query('SELECT employee_id FROM orgmaster_core.app_sessions WHERE id=$1',[actor.sessionId])).rows[0].employee_id
  const lookup = (id, app) => platform.query('SELECT * FROM orgmaster_contract.read_portal_target_visibility_v1($1,$2)', [id,app]).then(result => result.rows)
  const readAdmin = (id, employeeId) => projed.query('SELECT * FROM orgmaster_contract.read_projed_application_administrators_v1($1,$2)', [id,employeeId]).then(result => result.rows)
  await check('formal session storage works without the local-only 091 columns and bounds heartbeat writes',async()=>{
    const {createOrgmasterSessionRepository}=await import('../../server/orgmasterSessionRepository.ts')
    const repository=createOrgmasterSessionRepository(runtime)
    const row=(await runtime.query('SELECT * FROM orgmaster_core.app_sessions WHERE id=$1',[actor.sessionId])).rows[0]
    const hash='a'.repeat(64)
    const created=await repository.create({sessionIdHash:hash,identityIssuer:row.identity_issuer,identitySubject:row.identity_subject,
      principalId:principal,employeeId:employee,authEpoch:0,sessionSchemaVersion:2,epochKind:'principal',
      principalAuthEpoch:Number(row.principal_auth_epoch),issuedAt:new Date().toISOString(),authenticatedAt:row.authenticated_at.toISOString(),
      expiresAt:new Date(Date.now()+3600000).toISOString(),assuranceLevel:'aal1'})
    const before=(await runtime.query('SELECT updated_at FROM orgmaster_core.app_sessions WHERE id=$1',[created.id])).rows[0].updated_at
    assert.equal((await repository.findByHash(hash)).id,created.id)
    assert.equal((await repository.findByHash(hash)).id,created.id)
    const after=(await runtime.query('SELECT updated_at FROM orgmaster_core.app_sessions WHERE id=$1',[created.id])).rows[0].updated_at
    assert.deepEqual(after,before)
    await repository.revokeByHash(hash,'isolated-test')
    assert.ok((await repository.findByHash(hash)).revokedAt)
  })
  await check('Platform scoped target reader rejects absent principals and unsupported targets', async () => {
    for (const app of ['ai-pdm','grease-trap','financial-management-system','other']) {
      assert.deepEqual(await lookup('unknown-synthetic-principal',app),[])
    }
    assert.deepEqual(await lookup(principal,'projed'),[])
  })
  await check('ProJED point reader matches the old projection with or without employee', async () => {
    for (const employeeId of [null, employee,'other-employee']) {
      const old = await projed.query('SELECT * FROM orgmaster_contract.v_projed_application_administrators_v1 WHERE principal_id=$1 AND ($2::text IS NULL OR employee_id=$2)',[principal,employeeId])
      assert.deepEqual(await readAdmin(principal,employeeId),old.rows)
    }
  })
  await check('consumer roles cannot call the other reader or the private authorization helper',async () => {
    await assert.rejects(projed.query("SELECT * FROM orgmaster_contract.read_portal_target_visibility_v1('x','ai-pdm')"), {code:'42501'})
    await assert.rejects(platform.query("SELECT * FROM orgmaster_contract.read_projed_application_administrators_v1('x',NULL)"), {code:'42501'})
    await assert.rejects(platform.query("SELECT * FROM orgmaster_core.read_target_app_administration_v1('x',NULL,'projed')"), {code:'42501'})
  })
  for (const app of ['ai-pdm','financial-management-system','grease-trap']) {
    const rows = await lookup(principal,app)
    for (const row of rows) {
      assert.equal(row.application_id,app)
      assert.match(row.authorization_version,/^[a-f0-9]{64}$/)
      assert.ok(Number.isSafeInteger(Number(row.assignment_version)) && Number(row.assignment_version)>0)
      assert.equal(row.visibility_state,'visible')
    }
    console.log('Scoped launch fixture:',app,rows.length)
  }
  const dispatch = adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle})
  const drain = () => drainAdministrationFixtureEvents(fixture,dispatch)
  await admin.query('CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract; GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator')
  for(const name of ['001_cases.sql','002_platform_sessions.sql','003_session_scope_audit.sql']) {
    await admin.query(await readFile(resolve('C:/VIBE CODING/Grease-Trap-Design-System/db/migrations',name),'utf8'))
  }
  const target = await createAdditionalAdministrationTargetFixture(fixture)
  await drain()
  await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:target.principalId})
  const source = JSON.parse(await readFile(new URL('../../contracts/orgmaster-administration/v4/administrative-definitions.json',import.meta.url),'utf8'))
  async function appoint(app, grantId=null, validTo=null) {
    const d = source.definitions.find(item=>item.applicationId===app)
    const binding = {catalogVersion:d.definitionVersion,contentSha256:d.definitionSha256,stableRoleId:d.profileId,roleDefinitionHash:d.definitionSha256}
    const command = await human.command(grantId?'replace_application_administrator':'grant_application_administrator',{grantId,target:{principalId:target.principalId,employeeId:target.employeeId,applicationId:app,validFrom:'2020-01-01T00:00:00.000Z',validTo},catalogBindings:{[app]:binding}})
    await human.commit(command)
    await drain()
  }
  if(process.argv.includes('--reconciliation-fences-only')){
    const {verifyReconciliationFences}=await import('./dev057-reconciliation-fence-cases.mjs')
    return verifyReconciliationFences({...fixture,target,drain})
  }
  const {verifyScopedPdmManagerAccounts}=await import('./dev057-pdm-manager-accounts-cases.mjs')
  await verifyScopedPdmManagerAccounts({...fixture,target,drain})
  if(process.argv.includes('--pdm-manager-only'))return
  await check('managed refresh uses actual workload binding, rejects foreign role and preserves fallback',async()=>{
    await admin.query("INSERT INTO orgmaster_core.employee_number_assignments(employee_id,employee_number,revision,assigned_at,assigned_by,updated_at,updated_by) VALUES($1,'JFS8199',1,now(),'isolated-test',now(),'isolated-test') ON CONFLICT(employee_id) DO NOTHING",[target.employeeId])
    const key = (await admin.query('SELECT directory_customer_id,directory_user_id FROM orgmaster_core.managed_daily_identities WHERE principal_id=$1',[target.principalId])).rows[0]
    const statement = 'SELECT orgmaster_core.read_managed_refresh_impact_v1($1,$2) AS ids'
    const params = [key.directory_customer_id,key.directory_user_id]
    assert.ok((await runtime.query(statement,params)).rows[0].ids.includes(target.principalId))
    assert.equal((await runtime.query(statement,['missing-customer','missing-user'])).rows[0].ids,null)
    await assert.rejects(platform.query(statement,params),{code:'42501'})
  })
  await check('ProJED candidate consumes the single active administration row and rejects employee mismatch',async()=>{
    await appoint('projed')
    const client = await import(pathToFileURL(resolve(process.env.ORGMASTER_DEV057_PROJED_ROOT,'server/applicationAdministration.ts')).href)
    const expected = (await projed.query('SELECT * FROM orgmaster_contract.v_projed_application_administrators_v1 WHERE principal_id=$1',[target.principalId])).rows
    assert.equal(expected.length,1)
    assert.deepEqual(await readAdmin(target.principalId,target.employeeId),expected)
    assert.deepEqual(await readAdmin(target.principalId,null),expected)
    assert.deepEqual(await readAdmin(target.principalId,'mismatched-employee'),[])
    assert.equal((await client.readApplicationAdministrator(projed,target)).grantId,expected[0].grant_id)
    for(const [name,sql,params] of [
      ['legacy-projed',"SELECT * FROM orgmaster_contract.v_projed_application_administrators_v1 WHERE principal_id=$1 AND employee_id=$2",[target.principalId,target.employeeId]],
      ['point-projed','SELECT * FROM orgmaster_contract.read_projed_application_administrators_v1($1,$2)',[target.principalId,target.employeeId]],
    ]) {
      const plan=(await projed.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sql,params)).rows[0]['QUERY PLAN'][0]
      console.log(JSON.stringify({name,executionMs:plan['Execution Time'],rows:plan.Plan['Actual Rows'],
        tempReadBlocks:plan.Plan['Temp Read Blocks'],tempWrittenBlocks:plan.Plan['Temp Written Blocks']}))
    }
  })
  await check('FMS effective administrator is versioned across its own grant lifetime',async()=>{
    const beforePdm = await lookup(target.principalId,'ai-pdm')
    await appoint('financial-management-system')
    const rows = await lookup(target.principalId,'financial-management-system')
    assert.equal(rows.length,1)
    const native = (await admin.query('SELECT full_access_grant IS NOT NULL AS full FROM orgmaster_contract.read_fms_authority_for_principal_v5($1,$2)',[target.principalId,'financial-management-system'])).rows
    console.log('FMS administrator inputs:',JSON.stringify({authorityRows:native.length,fullAccess:native.some(row=>row.full)}))
    assert.deepEqual((await lookup(target.principalId,'ai-pdm')).map(row=>row.authorization_version),beforePdm.map(row=>row.authorization_version))
  })
  await check('launch digest changes on target expiry and survives an unrelated App change',async()=>{
    await appoint('grease-trap')
    const apps=['ai-pdm','financial-management-system','grease-trap']
    const before={}
    for(const app of apps) before[app]=await lookup(target.principalId,app)
    assert.equal(before['grease-trap'].length,1)

    const grants=(await admin.query("SELECT grant_payload FROM orgmaster_core.read_target_app_administration_v1($1,$2,'financial-management-system')",[target.principalId,target.employeeId])).rows
    await appoint('financial-management-system',grants[0].grant_payload.id,'2098-01-01T00:00:00.000Z')
    const fms=await lookup(target.principalId,'financial-management-system')
    assert.equal(fms.length,1)
    assert.notEqual(fms[0].authorization_version,before['financial-management-system'][0].authorization_version)
    for(const app of ['ai-pdm','grease-trap']) {
      const rows=await lookup(target.principalId,app)
      assert.deepEqual(rows.map(r=>r.authorization_version),before[app].map(r=>r.authorization_version))
    }

  })
  await check('revoked ProJED administrator loses point and legacy eligibility together',async()=>{
    const prior=await readAdmin(target.principalId,target.employeeId)
    const command=await human.command('revoke_application_administrator',{grantId:prior[0].grant_id})
    await human.commit(command)
    await drain()
    assert.deepEqual(await readAdmin(target.principalId,null),[])
    assert.deepEqual((await projed.query('SELECT * FROM orgmaster_contract.v_projed_application_administrators_v1 WHERE principal_id=$1',[target.principalId])).rows,[])
  })
  await check('grease existing v1/v2 ABI preserves scoped administrator rights and actual query plans',async()=>{
    const params=[target.principalId,target.employeeId]
    await admin.query('CREATE ROLE grease_point_probe LOGIN; GRANT jenfu_grease_trap_runtime TO grease_point_probe')
    const grease=await fixture.connect('grease_point_probe')
    const statement=n=>'SELECT * FROM orgmaster_contract.read_grease_trap_grant_v'+n+'($1,$2)'
    const before={}
    for(const n of [1,2]) before[n]=(await grease.query(statement(n),params)).rows
    const priorPlan=(await grease.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+statement(1),params)).rows[0]['QUERY PLAN'][0]
    await admin.query(await readFile(new URL('../../db/migrations/102_dev038_scoped_grease_trap_grants.sql',import.meta.url),'utf8'))
    for(const n of [1,2]) {
      assert.deepEqual((await grease.query(statement(n),params)).rows,before[n])
      assert.deepEqual((await grease.query(statement(n),[target.principalId,'wrong-employee'])).rows,[])
      assert.deepEqual((await grease.query(statement(n),['unknown-principal',target.employeeId])).rows,[])
      assert.deepEqual((await grease.query(statement(n),[target.principalId,null])).rows,[])
      assert.deepEqual((await grease.query(statement(n),[null,target.employeeId])).rows,[])
    }
    const afterPlan=(await grease.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+statement(1),params)).rows[0]['QUERY PLAN'][0]
    for(const [variant,plan] of [['legacy',priorPlan],['scoped',afterPlan]]) console.log(JSON.stringify({
      check:'grease-point-plan',variant,executionMs:plan['Execution Time'],rows:plan.Plan['Actual Rows'],
      tempReadBlocks:plan.Plan['Temp Read Blocks'],tempWrittenBlocks:plan.Plan['Temp Written Blocks']}))
    assert.equal(before[1].length,1)
    assert.equal(before[2][0].application_admin,true)
    const grant=(await admin.query("SELECT grant_payload FROM orgmaster_core.read_target_app_administration_v1($1,$2,'grease-trap')",params)).rows[0].grant_payload
    await admin.query("INSERT INTO orgmaster_core.grease_trap_qualifications_v1(principal_id,employee_id,status,assignment_version,valid_from,valid_until,updated_by,reason,assignment_role) VALUES($1,$2,'active',7,'2020-01-01',NULL,'isolated-test','Legacy user oracle','user')",params)
    const revoke=await human.command('revoke_application_administrator',{grantId:grant.id})
    await human.commit(revoke)
    await drain()
    const oracle=async()=> (await admin.query('SELECT principal_id,employee_id,assignment_version,valid_until FROM orgmaster_core.v_grease_trap_effective_grants_v1 WHERE principal_id=$1 AND employee_id=$2',params)).rows
    assert.deepEqual((await grease.query(statement(1),params)).rows,await oracle())
    const user=(await grease.query(statement(2),params)).rows
    assert.equal(user.length,1)
    assert.equal(user[0].application_admin,false)
    assert.equal(Number(user[0].assignment_version),7)
    for(const update of [
      "valid_until=clock_timestamp()-interval '1 second'",
      "valid_until=NULL,valid_from=clock_timestamp()+interval '1 day'",
      "valid_from='2020-01-01',status='retired'",
    ]) {
      await admin.query('UPDATE orgmaster_core.grease_trap_qualifications_v1 SET '+update+' WHERE principal_id=$1 AND employee_id=$2',params)
      assert.deepEqual((await grease.query(statement(1),params)).rows,await oracle())
      assert.deepEqual((await grease.query(statement(1),params)).rows,[])
    }
  })
  // Keep the directory clone on the same canonical native contract regression
  // path, so future administration/identity edits cannot silently drift it.
  await verifyDirectoryQualificationInNativeFixture(fixture)
}

// Exercise the real session, list and target readers on the same transaction
// timestamp. Compare the complete multiset, including assignment versions.
export async function verifyLoginReuse({admin,handle,check,human}) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const sql = async file => (await readFile(new URL('../../db/migrations/'+file,import.meta.url),'utf8')).replaceAll('\r\n','\n')
  for (const file of ['097_dev057_scoped_user_directory.sql','108_dev057_bulk_pdm_mapping_cardinality.sql','109_dev057_accounts_function_plan_cache.sql','112_dev057_directory_orgmaster_qualification.sql']) {
    await admin.query(await sql(file))
  }
  const {rows} = await admin.query('SELECT * FROM orgmaster_contract.v_orgmaster_session_principals_v2 WHERE principal_id=$1',[human.principalId])
  assert.ok(rows.length)
  const row = rows[0]
  const principal = row.principal_id, pair = [row.principal_issuer,row.principal_subject]
  const sample = async () => {
    const out = []
    const collect = async (fn,args) => {
      const result = await admin.query('SELECT to_jsonb(t) AS tuple FROM orgmaster_contract.'+fn+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') t ORDER BY 1',args)
      out.push(result.rows)
    }
    for (const id of [principal,'missing-login-principal']) {
      await collect('read_orgmaster_session_principals_for_identity_v1',id===principal ? pair : ['unknown','unknown'])
      await collect('read_portal_principal_visibility_v1',[id,...pair])
      for (const app of ['ai-pdm','financial-management-system','grease-trap','unknown']) {
        await collect('read_portal_target_visibility_v1',[id,app])
      }
      await collect('read_ai_pdm_session_authority_v1',[id,row.employee_id])
    }
    for (const view of ['v_active_principal_mappings_v1','v_active_principal_accounts_v1',
        'v_application_administrator_grants_v1','v_platform_administrator_grants_v1']) {
      out.push((await admin.query('SELECT to_jsonb(t) AS tuple FROM orgmaster_contract.'+view+' t ORDER BY 1')).rows)
    }
    out.push((await admin.query('SELECT to_jsonb(t) AS tuple FROM orgmaster_core.read_user_directory_orgmaster_principals_v1() t ORDER BY 1')).rows)
    return out
  }
  await check('113/114 preserve login rows, versions, empty and denied targets and private ACL',async()=>{
    await admin.query('BEGIN')
    try {
      const before = await sample()
      assert.equal(before[0].length,1)
      assert.ok(before[1].length)
      assert.deepEqual(before[5],[])
      for(const denied of before.slice(7,13)) assert.deepEqual(denied,[])
      await admin.query((await sql('113_dev057_login_statement_reuse.sql')).replace('BEGIN;','').replace('COMMIT;',''))
      await admin.query('RESET ROLE')
      assert.deepEqual(await sample(),before)
      await admin.query((await sql('114_dev057_directory_login_inputs.sql')).replace('BEGIN;','').replace('COMMIT;',''))
      await admin.query('RESET ROLE')
      assert.deepEqual(await sample(),before)
      const acl = await admin.query(`SELECT has_function_privilege(role_name,
        'orgmaster_core.read_login_app_admin_v1(text,text,text,orgmaster_contract.v_active_principal_accounts_v1[])',
        'EXECUTE') AS allowed FROM (VALUES ('jenfu_orgmaster_runtime'),('jenfu_platform_runtime')) roles(role_name)`)
      assert.deepEqual(acl.rows.map(r=>r.allowed),[false,false])
    } finally {
      await admin.query('ROLLBACK')
    }
  })
}
