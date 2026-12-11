import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {createAdditionalAdministrationTargetFixture,drainAdministrationFixtureEvents} from './dev070-administration-postgres-fixture.mjs'

export async function verifyPrincipalPortalVisibility(fixture) {
  const {admin,platform,runtime,handle,actor,check,human,adapter}=fixture
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  for(const name of ['102_dev038_scoped_grease_trap_grants.sql','103_dev057_managed_refresh_relationship_fence.sql']) {
    await admin.query(await readFile(new URL('../../db/migrations/'+name,import.meta.url),'utf8'))
  }
  const withErp=process.argv.includes('--portal-with-erp')
  if(withErp) {
    // Only the already-versioned READ contracts and 093 Portal composition are
    // installed in this disposable fixture. No ERP owner hooks or deployment.
    await admin.query(await readFile(new URL('../../db/migrations/097_dev057_scoped_user_directory.sql',import.meta.url),'utf8'))
    await admin.query('CREATE ROLE jenfu_erp_runtime NOLOGIN')
    const erp=await readFile(new URL('../../db/migrations/090_dev057_erp_expense_authority.sql',import.meta.url),'utf8')
    const start=erp.indexOf('CREATE TABLE orgmaster_core.erp_assignment_versions_v1 ('),end=erp.indexOf('-- Capture before the first mutation')
    assert.ok(start>=0&&end>start)
    await admin.query('SET ROLE jenfu_orgmaster_migrator')
    try {await admin.query(erp.slice(start,end))} finally {await admin.query('RESET ROLE')}
    await admin.query(await readFile(new URL('../../db/migrations/093_dev057_erp_portal_visibility.sql',import.meta.url),'utf8'))
  }
  const session=(await runtime.query('SELECT * FROM orgmaster_core.app_sessions WHERE id=$1',[actor.sessionId])).rows[0]
  const params=[session.principal_id,session.identity_issuer,session.identity_subject]
  const order=rows=>[...rows].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
  const old=async(pair=params)=>order((await platform.query('SELECT * FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE principal_issuer=$1 AND principal_subject=$2',[pair[1],pair[2]])).rows)
  const current=async(pair=params)=>order((await platform.query('SELECT * FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',pair)).rows)
  const before=await old()
  await check('DEV-057 104 installs additively and retains every existing Portal tuple for the same Principal/provider',async()=>{
    await admin.query(await readFile(new URL('../../db/migrations/104_dev057_principal_portal_visibility.sql',import.meta.url),'utf8'))
    assert.deepEqual(await old(),before);assert.deepEqual(await current(),before)
    assert.ok(before.some(row=>row.application_id==='orgmaster'),'Root/OrgMaster source must be represented')
    assert.equal((await admin.query("SELECT to_regprocedure('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)') IS NOT NULL present")).rows[0].present,withErp)
  })
  await check('DEV-057 complete Portal reader rejects missing or mismatched identity and preserves consumer ACL',async()=>{
    for(const pair of [['unknown-principal',params[1],params[2]],[params[0],params[1],params[2]+'-wrong'],[params[0],'wrong-issuer',params[2]],
      [null,params[1],params[2]],[params[0],null,params[2]],[params[0],params[1],null],['',params[1],params[2]]])assert.deepEqual(await current(pair),[])
    await assert.rejects(runtime.query('SELECT * FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',params),{code:'42501'})
    await assert.rejects(platform.query('SELECT * FROM orgmaster_core.read_portal_list_for_principal_v1($1)',[params[0]]),{code:'42501'})
  })
  await check('DEV-057 old PDM V4 ordinary visibility is preserved when V6 login eligibility independently rejects',async()=>{
    const legacy=(await admin.query('SELECT * FROM orgmaster_contract.v_ai_pdm_principal_effective_grants_v4 WHERE principal_id=$1',[params[0]])).rows
    assert.ok(legacy.length>0,'A real old-V4 ordinary PDM assignment is required')
    assert.deepEqual(order((await admin.query('SELECT * FROM orgmaster_core.read_portal_pdm_v4_for_principal_v1($1)',[params[0]])).rows),order(legacy))
    const user=randomUUID(),type=(await admin.query('SELECT account_type FROM orgmaster_core.read_ai_pdm_principal_accounts_v1($1,NULL,NULL,false) LIMIT 1',[params[0]])).rows[0].account_type
    await admin.query("INSERT INTO ai_pdm_core.users(id,company_id,display_name,role,account_status,system_role_enabled) VALUES($1,'company-jenfu','Portal V4/V6 fixture','Engineer','active',1)",[user])
    await admin.query("INSERT INTO ai_pdm_core.principal_accounts(principal_id,pdm_user_id,employee_id,account_type,company_id,account_status,system_role_enabled) VALUES($1,$2,$3,$4,'company-jenfu','suspended',true)",[params[0],user,session.employee_id,type])
    assert.equal((await admin.query('SELECT * FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6($1,$2)',[params[0],session.employee_id])).rows.length,0)
    assert.deepEqual((await current()).filter(row=>row.application_id==='ai-pdm'),(await old()).filter(row=>row.application_id==='ai-pdm'))
    assert.ok((await current()).some(row=>row.application_id==='ai-pdm'))
  })
  await check('DEV-057 exact old FMS V2 authority source is preserved rather than substituting V5',async()=>{
    const legacy=(await admin.query('SELECT * FROM orgmaster_contract.v_fms_authority_v2 WHERE principal_id=$1',[params[0]])).rows
    assert.deepEqual(order((await admin.query('SELECT * FROM orgmaster_core.read_portal_fms_v2_for_principal_v1($1)',[params[0]])).rows),order(legacy))
  })
  await admin.query('CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract; GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator')
  for(const name of ['001_cases.sql','002_platform_sessions.sql','003_session_scope_audit.sql'])await admin.query(await readFile(resolve('C:/VIBE CODING/Grease-Trap-Design-System/db/migrations',name),'utf8'))
  await check('DEV-057 legacy grease user qualification versions, expiry, future starts and retirement match the old complete list',async()=>{
    await admin.query("INSERT INTO orgmaster_core.grease_trap_qualifications_v1(principal_id,employee_id,status,assignment_version,valid_from,valid_until,updated_by,reason,assignment_role) VALUES($1,$2,'active',7,'2020-01-01',NULL,'isolated-portal-test','Legacy Portal oracle','user')",[params[0],session.employee_id])
    assert.deepEqual(await current(),await old())
    assert.equal((await current()).find(row=>row.application_id==='grease-trap').assignment_version,'7')
    for(const update of ["valid_until=clock_timestamp()-interval '1 second'","valid_until=NULL,valid_from=clock_timestamp()+interval '1 day'","valid_from='2020-01-01',status='retired'"]) {
      await admin.query('UPDATE orgmaster_core.grease_trap_qualifications_v1 SET '+update+' WHERE principal_id=$1',[params[0]])
      assert.deepEqual(await current(),await old());assert.equal((await current()).some(row=>row.application_id==='grease-trap'),false)
    }
  })
  const dispatch=adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle})
  const drain=()=>drainAdministrationFixtureEvents(fixture,dispatch)
  const target=await createAdditionalAdministrationTargetFixture(fixture)
  await drain();await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:target.principalId})
  const targetPair=(await admin.query('SELECT principal_id,principal_issuer,principal_subject FROM orgmaster_core.read_ai_pdm_principal_accounts_v1($1,NULL,NULL,false) LIMIT 1',[target.principalId])).rows[0]
  const selected=[targetPair.principal_id,targetPair.principal_issuer,targetPair.principal_subject]
  const definitions=JSON.parse(await readFile(new URL('../../contracts/orgmaster-administration/v4/administrative-definitions.json',import.meta.url),'utf8')).definitions
  await check('DEV-057 all direct App administrator paths and revocation match the old complete list',async()=>{
    for(const app of ['orgmaster','ai-pdm','financial-management-system','projed','grease-trap']) {
      const definition=definitions.find(value=>value.applicationId===app)
      const binding={catalogVersion:definition.definitionVersion,contentSha256:definition.definitionSha256,stableRoleId:definition.profileId,roleDefinitionHash:definition.definitionSha256}
      const command=await human.command('grant_application_administrator',{target:{principalId:target.principalId,employeeId:target.employeeId,applicationId:app,validFrom:'2020-01-01T00:00:00.000Z',validTo:null},catalogBindings:{[app]:binding}})
      await human.commit(command);await drain()
      assert.deepEqual(await current(selected),await old(selected))
      assert.ok((await current(selected)).some(row=>row.application_id===app),'Missing '+app+' administration row')
    }
    const grant=(await admin.query("SELECT grant_payload FROM orgmaster_core.read_target_app_administration_v1($1,$2,'projed')",[target.principalId,target.employeeId])).rows[0].grant_payload
    await human.commit(await human.command('revoke_application_administrator',{grantId:grant.id}));await drain()
    assert.deepEqual(await current(selected),await old(selected));assert.equal((await current(selected)).some(row=>row.application_id==='projed'),false)
  })
  if(withErp)await check('DEV-057 existing ERP Portal qualification, pinned version and missing rights match 093 without installing ERP',async()=>{
    assert.deepEqual(await current(selected),await old(selected))
    assert.equal((await current(selected)).some(row=>row.application_id==='erp-hcm'),false)
    const stored=(await admin.query("SELECT payload FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-governance.v3.json')")).rows[0].payload
    const publication=stored.publishedVersions.find(value=>value.id===stored.activePolicyVersionId)
    const role={id:'portal-erp-fixture',applicationId:'erp-hcm',employeeId:target.employeeId,roleId:'role-erp-applicant',roleCodeSnapshot:'ERP_APPLICANT',
      catalogVersion:'erp-hcm.expenses.v1',status:'active',validFrom:'2020-01-01T00:00:00.000Z',validTo:null,basis:'manual',sources:[],
      scope:{kind:'global'},subjectKind:'employee',targetPrincipalId:null}
    publication.policy.roleAssignments.push(role)
    await admin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET payload=jsonb_set(artifact.payload,'{state,employees}',
      (SELECT jsonb_agg(person||CASE WHEN person->>'id'=$1 THEN jsonb_build_object('name','ERP Portal Employee') ELSE '{}'::jsonb END)
        FROM jsonb_array_elements(artifact.payload#>'{state,employees}') person))
      WHERE artifact.batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact.artifact_key='orgmaster-versions/current.json'`,[target.employeeId])
    const publish=()=>admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
      WHERE artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`,[JSON.stringify(stored)])
    await publish()
    await admin.query('INSERT INTO orgmaster_core.erp_assignment_versions_v1(principal_id,revision) VALUES($1,99)',[target.principalId])
    assert.deepEqual(await current(selected),await old(selected))
    const allowed=(await current(selected)).filter(row=>row.application_id==='erp-hcm')
    assert.equal(allowed.length,1);assert.equal(allowed[0].assignment_version,'99')
    // The original caller has no ERP appointment; another employee's new role
    // must not make it visible on this caller's Portal.
    assert.deepEqual(await current(),await old());assert.equal((await current()).some(row=>row.application_id==='erp-hcm'),false)
    for(const update of [{validTo:'2020-01-02T00:00:00.000Z'},{validFrom:'2099-01-01T00:00:00.000Z',validTo:null},{status:'revoked'}]) {
      Object.assign(role,update);await publish()
      assert.deepEqual(await current(selected),await old(selected));assert.equal((await current(selected)).some(row=>row.application_id==='erp-hcm'),false)
    }
    console.log(JSON.stringify({check:'DEV057-portal-erp',existingContract:true,authorizedRows:allowed.length,assignmentVersion:allowed[0].assignment_version,noRightsRows:0}))
  })
  await check('DEV-057 the complete list never re-enters an all-Principal typed-account or mapping reader',async()=>{
    const expected=await current()
    await admin.query('BEGIN')
    try {
      await admin.query('CREATE TABLE orgmaster_core.portal_scope_probe_v1(expected text,called text,reader text); GRANT SELECT,INSERT ON orgmaster_core.portal_scope_probe_v1 TO jenfu_orgmaster_migrator')
      await admin.query("INSERT INTO orgmaster_core.portal_scope_probe_v1(expected) VALUES($1)",[params[0]])
      for(const [name,signature,argumentsList,returnType,callArguments,principalName] of [
        ['read_ai_pdm_principal_accounts_v1','text,text,text,boolean','p_principal_id text,p_issuer text,p_subject text,p_all boolean DEFAULT false','orgmaster_contract.v_active_principal_accounts_v1','p_principal_id,p_issuer,p_subject,p_all','p_principal_id'],
        ['read_employee_mappings_at_v1','text,timestamptz,boolean','p_principal text,p_at timestamptz,p_publication boolean DEFAULT false','orgmaster_contract.v_active_principal_mappings_v1','p_principal,p_at,p_publication','p_principal'],
      ]) {
        const qualified='orgmaster_core.'+name,backup=qualified+'_portal_probe_original'
        const definition=(await admin.query('SELECT pg_get_functiondef($1::regprocedure) definition',[qualified+'('+signature+')'])).rows[0].definition
        await admin.query(definition.replace(qualified+'(',backup+'('))
        await admin.query(`CREATE OR REPLACE FUNCTION ${qualified}(${argumentsList}) RETURNS SETOF ${returnType}
          LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $probe$
          BEGIN
            IF ${name==='read_ai_pdm_principal_accounts_v1'?'p_all OR ':''}NOT EXISTS(SELECT FROM orgmaster_core.portal_scope_probe_v1 WHERE expected=${principalName}) THEN RAISE EXCEPTION 'PORTAL_UNSCOPED_PRINCIPAL_READ'; END IF;
            INSERT INTO orgmaster_core.portal_scope_probe_v1(called,reader) VALUES(${principalName},'${name}');
            RETURN QUERY SELECT * FROM ${backup}(${callArguments});
          END; $probe$`)
      }
      // Uncommitted test wrappers must be exercised on this same connection;
      // its owner privileges change neither the function bodies nor targets.
      assert.deepEqual(order((await admin.query('SELECT * FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',params)).rows),expected)
      const calls=(await admin.query('SELECT called,reader FROM orgmaster_core.portal_scope_probe_v1 WHERE reader IS NOT NULL')).rows
      assert.ok(calls.length>0);assert.ok(calls.every(call=>call.called===params[0]))
      console.log(JSON.stringify({check:'DEV057-portal-principal-scope',calls:calls.length,distinctPrincipals:new Set(calls.map(call=>call.called)).size,unscopedReads:0}))
    } finally {await admin.query('ROLLBACK')}
  })
  await check('DEV-057 complete Principal Portal reader has a comparable inspectable real query plan',async()=>{
    for(const [name,sql,values] of [
      ['legacy-full-map','SELECT * FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE principal_issuer=$1 AND principal_subject=$2',[params[1],params[2]]],
      ['principal-map','SELECT * FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',params],
    ]) {
      const plan=(await platform.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sql,values)).rows[0]['QUERY PLAN'][0]
      console.log(JSON.stringify({check:'DEV057-portal-map-plan',name,rows:plan.Plan['Actual Rows'],executionMs:plan['Execution Time'],tempReadBlocks:plan.Plan['Temp Read Blocks'],tempWrittenBlocks:plan.Plan['Temp Written Blocks']}))
    }
  })
}
