import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {installPdmNativeFixture} from './dev057-pdm-native-fixture.mjs'

// Stage the producer before directory reads, then verify the resulting employee links.
// Registry facts are synthetic; all OrgMaster readers and the PDM status
// contract below are the actual migrations. No production identity is issued.
export async function verifyUnifiedPdmQualification({admin,connect,handle,actor,principal,subject,employeeId,check,businessSnapshot}) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const pdmRoot=process.env.ORGMASTER_DEV057_PDM_ROOT
  assert.ok(pdmRoot,'Explicit AI-PDM checkout required')
  await installPdmNativeFixture({admin,handle,pdmRoot})
  await admin.query(`CREATE TABLE ai_pdm_contract.unified_catalog_fixture AS SELECT * FROM ai_pdm_contract.v_application_role_catalog_v1;
    CREATE OR REPLACE VIEW ai_pdm_contract.v_application_role_catalog_v1 AS SELECT * FROM ai_pdm_contract.unified_catalog_fixture;
    GRANT SELECT ON ai_pdm_contract.unified_catalog_fixture TO jenfu_orgmaster_migrator,jenfu_platform_migrator;`)
  const role=(await admin.query('SELECT * FROM ai_pdm_contract.unified_catalog_fixture LIMIT 1')).rows[0]
  await admin.query('INSERT INTO ai_pdm_contract.unified_catalog_fixture SELECT * FROM jsonb_populate_record(NULL::ai_pdm_contract.unified_catalog_fixture,$1)',[
    JSON.stringify({...role,contract_version:'jenfu.platform-entitlement.v1',stable_role_id:'role-manufacturing',role_code:'manufacturing',display_name:'生產人員'})])
  const policyWhere="artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)"
  const document=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyWhere)).rows[0].payload
  const publication=document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
  const assignment={id:'unified-manufacturing',applicationId:'ai-pdm',employeeId,roleId:'role-manufacturing',
    roleCodeSnapshot:'manufacturing',roleNameSnapshot:'生產人員',catalogVersion:role.catalog_version,
    scope:{kind:'workspace',value:'company-jenfu'},status:'active',validFrom:'2020-01-01T00:00:00.000Z',validTo:null,
    basis:'manual',subjectKind:'employee',targetPrincipalId:null,sources:[]}
  publication.policy.roleAssignments.push(assignment)
  const publish=()=>admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE '+policyWhere,[JSON.stringify(document)])
  await publish()
  const originalBusiness=await businessSnapshot()
  const ownership=(await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[principal])).rows
  const pdmUserId=randomUUID()
  await admin.query("INSERT INTO ai_pdm_core.users(id,company_id,display_name,role,account_status,system_role_enabled) VALUES($1,'company-jenfu','Existing PDM user','Engineer','active',1)",[pdmUserId])
  await admin.query("INSERT INTO ai_pdm_core.principal_accounts(principal_id,pdm_user_id,employee_id,account_type,company_id,account_status,system_role_enabled) VALUES($1,$2,$3,'human_personal','company-jenfu','active',true)",[principal,pdmUserId,employeeId])
  const originalPdmProfile=(await admin.query('SELECT * FROM ai_pdm_core.users WHERE id=$1',[pdmUserId])).rows
  await check('unified PDM migration installs without rewriting Principal or business data',async()=>{
    for(const name of ['082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql',
      '084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql',
      '086_dev070_grease_admin_qualification_writer.sql','087_dev070_projed_owner_admission.sql']){
      await admin.query((await readFile(resolve('db/migrations',name),'utf8')).replace(/\r\n/gu,'\n'))
    }
    await admin.query((await readFile(resolve('db/migrations/090_dev057_unified_pdm_qualification.sql'),'utf8')).replace(/\r\n/gu,'\n'))
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[principal])).rows,ownership)
    assert.deepEqual(await businessSnapshot(),originalBusiness)
  })
  await check('ProJet admission uses the exact Principal without spilling inactive publication history', async () => {
    const candidate = 'principal-scoped-projet:' + randomUUID()
    const googleSubject = 'scoped-projet-' + randomUUID()
    const issuer = 'https://accounts.google.com'
    const alias = {id:'scoped-projet-legacy',principalId:candidate,employeeId,issuer,subject:googleSubject,status:'active',
      validFrom:'2020-01-01T00:00:00.000Z',validTo:null}
    const histories = Array.from({length:8},(_,index)=>({...publication,id:'scoped-history-'+index,padding:'x'.repeat(256*1024)}))
    const migration = (await readFile(resolve('db/migrations/092_dev057_projet_scoped_principal_admission.sql'),'utf8')).replace(/\r\n/gu,'\n')
    await admin.query('BEGIN')
    publication.policy.identityLinks.push(alias)
    document.publishedVersions.push(...histories)
    try {
      await admin.query("INSERT INTO orgmaster_core.principal_owners_v2 VALUES ($1,'employee',$2,'human_personal',clock_timestamp(),'scoped-fixture')",[candidate,employeeId])
      await admin.query("INSERT INTO orgmaster_core.principal_subjects_v2 VALUES ($1,$2,$3,'employee',$4,clock_timestamp(),'scoped-fixture')",[issuer,googleSubject,candidate,employeeId])
      await admin.query("INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) VALUES ($1,$2,'active')",[candidate,googleSubject])
      await publish()
      await admin.query("SET LOCAL work_mem='128kB'; SET LOCAL statement_timeout='2s'")
      const select = 'SELECT * FROM orgmaster_contract.v_projed_principal_admissions_v1 WHERE principal_issuer=$1 AND principal_subject=$2 AND principal_id=$3'
      const params = [issuer,googleSubject,candidate]
      const appAdmin = "SELECT * FROM orgmaster_contract.v_projed_application_administrators_v1 WHERE principal_id=$1 AND application_id='projed'"
      const baselineAdministrators = (await admin.query(appAdmin,[principal])).rows
      const baseline = (await admin.query(select,params)).rows
      assert.equal(baseline.length,1)
      assert.equal(baseline[0].employee_id,employeeId)
      const plan = async()=> (await admin.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+select,params)).rows[0]['QUERY PLAN'][0].Plan
      assert.ok((await plan())['Temp Written Blocks'] > 0,'The 090 baseline must reproduce the spill')
      await admin.query(migration.replace(/^BEGIN;\s*$/mu,'').replace(/^COMMIT;\s*$/mu,''))
      await admin.query("RESET ROLE; SET LOCAL statement_timeout='2s'")
      assert.deepEqual((await admin.query(select,params)).rows,baseline)
      assert.equal((await plan())['Temp Written Blocks'],0)
      assert.deepEqual((await admin.query(appAdmin,[principal])).rows,baselineAdministrators)
      const administratorPlan = (await admin.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+appAdmin,[principal])).rows[0]['QUERY PLAN'][0].Plan
      assert.equal(administratorPlan['Temp Written Blocks'],0)
      assert.deepEqual((await admin.query(select,[issuer,googleSubject+'-wrong',candidate])).rows,[])
      assert.deepEqual((await admin.query(select,[issuer,googleSubject,principal])).rows,[])
      const deadlineMigration = await readFile(resolve('db/migrations/093_dev057_scoped_employee_relationship_deadlines.sql'),'utf8')
      await admin.query(deadlineMigration.replace(/^BEGIN;\s*$/mu,'').replace(/^COMMIT;\s*$/mu,''))
      await admin.query("RESET ROLE; SET LOCAL statement_timeout='2s'")
      const employment = 'SELECT status,valid_until FROM orgmaster_contract.read_projed_employee_relationship_v1($1,$2)'
      const relationship = async () => (await admin.query(employment,[candidate,googleSubject])).rows[0]
      const boundary = days => new Date(Date.now() + days * 86400000).toISOString()
      const ends = boundary(20), starts = boundary(10), unrelated = boundary(2)
      alias.validTo = ends
      publication.policy.identityLinks.push({...alias,id:'other-person',principalId:'other-person',validTo:unrelated})
      histories[0].policy = {...publication.policy,identityLinks:[{...alias,validTo:unrelated}]}
      await publish()
      assert.deepEqual(await relationship(),{status:'ACTIVE',valid_until:new Date(ends)})
      const deadlinePlan = await admin.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+employment,[candidate,googleSubject])
      assert.equal(deadlinePlan.rows[0]['QUERY PLAN'][0].Plan['Temp Written Blocks'],0)
      publication.policy.identityLinks.push({...alias,id:'scheduled-link',validFrom:starts,validTo:null})
      await publish()
      assert.deepEqual(await relationship(),{status:'ACTIVE',valid_until:new Date(starts)})
      publication.policy.identityLinks.pop()
      alias.validTo = boundary(-1)
      await publish()
      assert.deepEqual(await relationship(),{status:'NONE',valid_until:null})
      alias.validTo = null
      await publish()
      assert.deepEqual(await relationship(),{status:'ACTIVE',valid_until:null})
      publication.policy.identityLinks.pop() // unrelated principal
      publication.policy.identityLinks.pop()
      await publish()
      assert.deepEqual((await admin.query(select,params)).rows,[])
      assert.deepEqual(await relationship(),{status:'NONE',valid_until:null})
    } finally {
      await admin.query('ROLLBACK')
      publication.policy.identityLinks = publication.policy.identityLinks.filter(link=>link!==alias)
      publication.policy.identityLinks = publication.policy.identityLinks.filter(link=>!['other-person','scheduled-link'].includes(link.id))
      document.publishedVersions.splice(document.publishedVersions.length-histories.length,histories.length)
    }
    await admin.query(migration)
    await admin.query(await readFile(resolve('db/migrations/093_dev057_scoped_employee_relationship_deadlines.sql'),'utf8'))
  })
  await admin.query((await readFile(resolve('db/migrations/097_dev057_scoped_user_directory.sql'),'utf8')).replaceAll('\r\n','\n'))
  return () => verifyAfterEmployeeLinks({admin,connect,actor,principal,subject,employeeId,check,businessSnapshot,
    pdmRoot,policyWhere,ownership,pdmUserId,originalPdmProfile})
}

async function verifyAfterEmployeeLinks({admin,connect,actor,principal,subject,employeeId,check,businessSnapshot,
  pdmRoot,policyWhere,ownership,pdmUserId,originalPdmProfile}) {
  // Reload after the intervening employee-link tests changed the policy and boards.
  const originalBusiness=await businessSnapshot()
  const document=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyWhere)).rows[0].payload
  const publication=document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
  const assignment=publication.policy.roleAssignments.find(row=>row.id==='unified-manufacturing')
  assert.ok(assignment)
  const publish=()=>admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE '+policyWhere,[JSON.stringify(document)])
  const runtime=await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  const pdm=await connect('unified_pdm_runtime')
  const {JenfuPrincipalAccountRepository}=await import(pathToFileURL(resolve(pdmRoot,'src/lib/jenfu-principal-account-repository.ts')).href)
  const accounts=new JenfuPrincipalAccountRepository({kind:'postgres',queryOne:async(sql,{principalId})=>{
    try{return (await pdm.query(sql.replaceAll(':principalId','$1'),[principalId])).rows[0]??null}
    catch(error){console.error('NATIVE_PDM_QUERY_FAILED',error.message);throw error}
  }})
  const authority=async()=> (await pdm.query('SELECT * FROM orgmaster_contract.read_ai_pdm_session_authority_v1($1,$2)',[principal,employeeId])).rows[0]
  const directory=async()=>{
    const value=(await runtime.query('SELECT orgmaster_core.read_user_directory_v1($1::jsonb) result',[JSON.stringify(actor)])).rows[0].result
    assert.equal(value.systems.find(s=>s.applicationId==='ai-pdm').state,'READY')
    return value.users.find(u=>u.principalId===principal).systems.find(s=>s.applicationId==='ai-pdm').status
  }
  const agree=async expected=>{
    const value=await authority()
    assert.equal(value.grants.some(g=>g.role_code==='manufacturing'),expected)
    assert.equal(await directory(),expected?'ELIGIBLE':'INELIGIBLE')
    assert.equal((await admin.query('SELECT pdm_user_id FROM ai_pdm_core.principal_accounts WHERE principal_id=$1',[principal])).rows[0].pdm_user_id,pdmUserId)
    return value
  }
  await check('confirmed Han-equivalent personal account resolves the existing manufacturing role in both consumers',async()=>{
    const value=await agree(true)
    assert.ok(value.accounts.some(a=>a.principal_id===principal&&a.employee_id===employeeId&&a.principal_subject===subject))
    const mapping=(await pdm.query('SELECT * FROM orgmaster_contract.read_ai_pdm_active_principal_identity_v1($1,$2)',['https://accounts.google.com',subject])).rows
    assert.equal(mapping.length,1);assert.equal(mapping[0].principal_id,principal)
  })
  await check('actual PDM native login read and replay retain the existing account UUID',async()=>{
    for(let i=0;i<2;i++){
      const value=await accounts.requireActive(principal)
      assert.equal(value.pdmUserId,pdmUserId)
      const mapping=(await pdm.query('SELECT identity.*,identity.published_at::text AS published_at FROM orgmaster_contract.read_ai_pdm_active_principal_identity_v1($1,$2) identity',['https://accounts.google.com',subject])).rows[0]
      const receipt=(await pdm.query('SELECT ai_pdm_core.ensure_principal_session_account_v2($1,$2,$3,$4,$5,$6,$7,$8) receipt',[
        mapping.principal_issuer,mapping.principal_subject,principal,employeeId,mapping.account_type,
        mapping.mapping_version,mapping.published_at,'synthetic-han@example.invalid'])).rows[0].receipt
      assert.equal(receipt.created,false);assert.equal(receipt.pdmUserId,pdmUserId)
      assert.ok(receipt.authority.grants.some(g=>g.role_code==='manufacturing'))
    }
  })
  await check('native central employment and a confirmed relationship to the same Employee produce one qualification',async()=>{
    const central={id:'unified-central-employment',principalId:principal,employeeId,
      issuer:'https://accounts.google.com',subject,status:'active',
      validFrom:'2020-01-01T00:00:00.000Z',validTo:null}
    publication.policy.identityLinks.push(central);await publish()
    await agree(true)
    const mappings=(await admin.query('SELECT * FROM orgmaster_core.read_employee_mappings_at_v1($1,transaction_timestamp(),false)',[principal])).rows
    assert.equal(mappings.length,1)
    const otherEmployee=(await admin.query('SELECT employee_id FROM orgmaster_core.v_current_workspace_employees_v1 WHERE employee_id<>$1 LIMIT 1',[employeeId])).rows[0].employee_id
    central.employeeId=otherEmployee;await publish();await agree(false)
    assert.equal((await runtime.query('SELECT * FROM orgmaster_contract.read_principal_employee_relationship_v1($1)',[principal])).rows[0].status,'CONFLICT')
    central.employeeId=employeeId;await publish();await agree(true)
    await admin.query("UPDATE orgmaster_core.projed_employee_links_v1 SET status='inactive',revision=revision+1 WHERE principal_id=$1",[principal])
    await agree(true)
    assert.equal((await runtime.query('SELECT * FROM orgmaster_contract.read_principal_employee_relationship_v1($1)',[principal])).rows[0].relationship_source,'CENTRAL')
    publication.policy.identityLinks=publication.policy.identityLinks.filter(link=>link!==central);await publish()
    await admin.query("UPDATE orgmaster_core.projed_employee_links_v1 SET status='active',revision=revision+1 WHERE principal_id=$1",[principal])
    await agree(true)
  })
  await check('existing Platform SSO view and both verified provider aliases resolve the original Principal',async()=>{
    const platform=await connect('platform-prod-runtime@jenfu-platform-prod.iam')
    const issuer='https://securetoken.google.com/unified-fixture',firebaseSubject='unified-'+randomUUID()
    await admin.query("INSERT INTO orgmaster_core.principal_subjects_v2 VALUES($1,$2,$3,'personal',NULL,clock_timestamp(),'synthetic verified alias')",[issuer,firebaseSubject,principal])
    const aliases=await platform.query('SELECT * FROM orgmaster_contract.v_active_principal_mappings_v1 WHERE principal_id=$1',[principal])
    assert.equal(aliases.rows.length,2)
    const typed=await pdm.query('SELECT * FROM orgmaster_contract.read_ai_pdm_active_principal_identity_v1($1,$2)',[issuer,firebaseSubject])
    assert.equal(typed.rows.length,1);assert.equal(typed.rows[0].principal_id,principal)
    assert.equal((await agree(true)).accounts.length,2)
  })
  await check('PDM local suspension is shared and cannot be bypassed by an effective central role',async()=>{
    for(const status of ['suspended','expired','offboarded']){
      await admin.query('UPDATE ai_pdm_core.principal_accounts SET account_status=$2 WHERE principal_id=$1',[principal,status]);await agree(false)
      await assert.rejects(accounts.requireActive(principal),error=>error.code==='principal_account_inactive')
    }
    await admin.query("UPDATE ai_pdm_core.principal_accounts SET account_status='active' WHERE principal_id=$1",[principal]);await agree(true)
  })
  await check('PDM-only disable is reflected by both consumers and retains the original account',async()=>{
    await admin.query('UPDATE ai_pdm_core.principal_accounts SET system_role_enabled=false WHERE principal_id=$1',[principal]);await agree(false)
    await assert.rejects(accounts.requireActive(principal),error=>error.code==='principal_account_inactive')
    await admin.query('UPDATE ai_pdm_core.principal_accounts SET system_role_enabled=true WHERE principal_id=$1',[principal]);await agree(true)
  })
  await check('ProJED-only disabling does not remove central employment or PDM access',async()=>{
    await admin.query("UPDATE orgmaster_core.projed_principal_admissions SET status='inactive' WHERE principal_id=$1",[principal]);await agree(true)
    await admin.query("UPDATE orgmaster_core.projed_principal_admissions SET status='active' WHERE principal_id=$1",[principal])
  })
  await check('role expiry and revocation deny both readers without changing PDM UUID',async()=>{
    assignment.validTo='2021-01-01T00:00:00.000Z';await publish();await agree(false)
    assignment.validTo=null;assignment.status='revoked';await publish();await agree(false)
    assignment.status='active';await publish();await agree(true)
  })
  await check('future expiry bounds login snapshots and is evaluated by the same temporal role reader',async()=>{
    assignment.validTo=new Date(Date.now()+60_000).toISOString();await publish()
    const value=await agree(true)
    assert.equal(new Date(value.next_boundary).toISOString(),assignment.validTo)
    const expired=await admin.query('SELECT * FROM orgmaster_core.read_ai_pdm_principal_grants_at_v1($1,$2,false,$3::timestamptz)',[principal,employeeId,new Date(Date.parse(assignment.validTo)+1).toISOString()])
    assert.ok(!expired.rows.some(g=>g.role_code==='manufacturing'))
    assignment.validTo=null;await publish()
  })
  await check('publication impact includes the original personal Principal',async()=>{
    const impact=await runtime.query('SELECT * FROM orgmaster_core.read_pdm_session_impact_v1(transaction_timestamp(),$1)',[[principal]])
    assert.equal(impact.rows.length,1);assert.equal(impact.rows[0].principal_id,principal)
  })
  await check('Directory suspension denies central relationship, directory and login source together',async()=>{
    const identity=(await admin.query('SELECT identity_record_id FROM orgmaster_core.projed_employee_links_v1 WHERE principal_id=$1',[principal])).rows[0]
    await admin.query("UPDATE orgmaster_core.managed_identity_observations SET directory_state='suspended' WHERE identity_record_id=$1",[identity.identity_record_id]);await agree(false)
    await admin.query("UPDATE orgmaster_core.managed_identity_observations SET directory_state='present' WHERE identity_record_id=$1",[identity.identity_record_id])
  })
  const {verifyPdmNativeRevocation}=await import('./dev057-pdm-native-revocation-cases.mjs')
  await verifyPdmNativeRevocation({admin,runtime,pdm,connect,actor,principal,subject,employeeId,check,agree,restoreForErp:Boolean(process.env.ORGMASTER_DEV057_ERP_ROOT)})
  await check('final readback preserves the original PDM profile, Principal, UUID, board permissions and business data',async()=>{
    assert.deepEqual((await admin.query('SELECT * FROM ai_pdm_core.users WHERE id=$1',[pdmUserId])).rows,originalPdmProfile)
    const account=(await admin.query('SELECT principal_id,pdm_user_id,employee_id,account_type,company_id FROM ai_pdm_core.principal_accounts WHERE principal_id=$1',[principal])).rows
    assert.deepEqual(account,[{principal_id:principal,pdm_user_id:pdmUserId,employee_id:employeeId,account_type:'human_personal',company_id:'company-jenfu'}])
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.principal_owners_v2 WHERE principal_id=$1',[principal])).rows,ownership)
    assert.deepEqual(await businessSnapshot(),originalBusiness)
  })
}
