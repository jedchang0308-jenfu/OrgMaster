import assert from 'node:assert/strict'

const issuer='https://accounts.google.com'
const query='SELECT * FROM orgmaster_contract.read_principal_login_eligibility_v1($1,$2)'

export async function verifyLoginEligibility({admin,platform}) {
  const read=async(subject,provider=issuer)=>(await platform.query(query,[provider,subject])).rows
  const scoped=async(subject,provider,include)=> (await platform.query(
    'SELECT * FROM orgmaster_contract.read_principal_login_eligibility_v2($1,$2,$3)',[provider??issuer,subject,include])).rows
  const cases=[]
  async function check(name,subject,expected,provider) {
    const rows=await read(subject,provider)
    assert.equal(rows.length,expected ? 1 : 0,name)
    if(expected) {
      const [{observed_at,employee_valid_until,...identity}]=rows
      assert.ok(observed_at instanceof Date)
      if(expected.employee_id==='employee-a') assert.ok(employee_valid_until>observed_at)
      else assert.equal(employee_valid_until,null)
      assert.deepEqual(identity,{contract_version:'orgmaster.principal-login-eligibility.v1',
        principal_issuer:provider??issuer,principal_subject:subject,...expected},name)
    }
    // Compare the same identity, lifecycle and conflict cases under both
    // projections. An independent private admission is never an employee.
    const facts=rows=>rows.map(({observed_at,contract_version,...row})=>{
      assert.ok(observed_at instanceof Date)
      assert.equal(contract_version,'orgmaster.principal-login-eligibility.v2')
      return row
    })
    const combined=rows.map(({observed_at,contract_version,...row})=>row)
    assert.deepEqual(facts(await scoped(subject,provider,true)),combined,name+' combined')
    assert.deepEqual(facts(await scoped(subject,provider,false)),
      combined.filter(row=>row.employee_id!==null).map(row=>({...row,projed_revision:null})),name+' employee')
    cases.push(name)
  }
  const employee={principal_id:'principal-a',principal_kind:'employee',employee_id:'employee-a',mapping_version:'7',projed_revision:null}
  const personal={principal_id:'principal-b',principal_kind:'personal',employee_id:null,mapping_version:null,projed_revision:'11'}
  await check('employee with deadline','employee-a',employee)
  await check('personal only','personal-b',personal)
  await check('unknown','unpublished',null)
  await check('issuer mismatch','employee-a',null,'https://other.invalid')
  await check('no trimming',' personal-b',null)
  await check('null subject',null,null)
  // Email is deliberately not an input to the SQL contract.
  const byLogin=async login=>read(login.subject,login.issuer)
  const sameEmail={email:'shared@example.invalid',issuer}
  const first=await byLogin({...sameEmail,subject:'employee-a'})
  const second=await byLogin({...sameEmail,subject:'personal-b'})
  assert.notEqual(first[0].principal_id,second[0].principal_id)
  cases.push('same email, distinct verified subjects')
  await admin.query(`
    INSERT INTO orgmaster_core.managed_daily_identities VALUES
      ('00000000-0000-0000-0000-000000000001',NULL,NULL,NULL,'employee-b','personal-b','directory_linked_pending_auth',NULL,NULL);
    INSERT INTO orgmaster_core.managed_identity_observations VALUES ('00000000-0000-0000-0000-000000000001','present');
    INSERT INTO orgmaster_core.projed_employee_links_v1 VALUES
      ('principal-b','employee-b','00000000-0000-0000-0000-000000000001','personal-b','active',15,now());`)
  const linked={...personal,employee_id:'employee-b',mapping_version:'15'}
  await check('confirmed link, unchanged owner','personal-b',linked)
  await admin.query(`
    INSERT INTO orgmaster_core.v_current_identity_links_v1
    SELECT 'principal-b',employee_id,version_number,published_at,
      link||'{"principalId":"principal-b","subject":"another-alias"}'::jsonb
    FROM orgmaster_core.v_current_identity_links_v1 WHERE principal_id='principal-a';`)
  await check('conflicting employee on another alias','personal-b',null)
  await admin.query(`UPDATE orgmaster_core.v_current_identity_links_v1
    SET link=link||'{"subject":"employee-a"}'::jsonb WHERE principal_id='principal-b'`)
  await check('conflicting provider owners','employee-a',null)
  await admin.query(`DELETE FROM orgmaster_core.v_current_identity_links_v1 WHERE principal_id='principal-b';
    UPDATE orgmaster_core.current_employee_status_v1 SET employee_status='terminated' WHERE employee_id='employee-b'`)
  await check('private admission survives termination','personal-b',personal)
  const privateIssuer='https://securetoken.google.com/isolated'
  await admin.query(`
    INSERT INTO orgmaster_core.projed_principal_admissions VALUES ('principal-a','employee-a','active',12,now());
    INSERT INTO orgmaster_core.principal_subjects_v2 VALUES
      ('https://securetoken.google.com/isolated','private-a','principal-a','employee','employee-a',now(),'fixture');
    INSERT INTO orgmaster_core.projed_principal_publication_receipts VALUES
      ('principal-a','{"issuer":"https://securetoken.google.com/isolated","subject":"private-a","googleSubject":"employee-a"}');`)
  await check('independent employee and private proofs','employee-a',{...employee,projed_revision:'12'})
  await admin.query(`UPDATE orgmaster_core.v_current_identity_links_v1 SET link=jsonb_set(link,'{validTo}',to_jsonb(now()))`)
  await check('deadline elapsed','employee-a',null)
  await check('receipt preserves private entry only','private-a',
    {...employee,employee_id:null,mapping_version:null,projed_revision:'12'},privateIssuer)
  await admin.query("DELETE FROM orgmaster_core.projed_principal_publication_receipts")
  await check('unverified private alias','private-a',null,privateIssuer)
  await admin.query(`
    INSERT INTO orgmaster_contract.v_principal_lifecycle_targets_v2 VALUES ('principal-b','00000000-0000-0000-0000-000000000002');
    INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2 VALUES ('00000000-0000-0000-0000-000000000002','pending');`)
  await check('pending lifecycle','personal-b',null)
  await admin.query(`INSERT INTO orgmaster_core.principal_lifecycle_events_v2 VALUES
    ('00000000-0000-0000-0000-000000000002','administration_changed',
     '{"principals":[{"principalId":"principal-b","affectedApplicationIds":["ai-pdm"]}]}')`)
  await check('unrelated app transition','personal-b',personal)
  await admin.query("UPDATE orgmaster_core.principal_lifecycle_events_v2 SET snapshot_text=replace(snapshot_text,'ai-pdm','projed')")
  await check('ProJet transition','personal-b',null)
  await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='completed'")
  await check('completed lifecycle','personal-b',personal)
  await admin.query("UPDATE orgmaster_core.projed_principal_admissions SET status='inactive'")
  await check('private admission revoked','personal-b',null)
  await assert.rejects(platform.query('SELECT * FROM orgmaster_core.principal_owners_v2'),{code:'42501'})
  await assert.rejects(platform.query("SELECT * FROM orgmaster_contract.read_principal_employee_relationship_v1('principal-b')"),{code:'42501'})
  assert.equal((await admin.query(`SELECT has_function_privilege('jenfu_orgmaster_runtime',
    'orgmaster_contract.read_principal_login_eligibility_v1(text,text)','EXECUTE') allowed`)).rows[0].allowed,false)
  cases.push('no core, employee lookup or public access')
  await admin.query('REVOKE SELECT ON orgmaster_contract.v_projed_principal_admissions_v1 FROM jenfu_platform_runtime')
  await assert.rejects(read('personal-b'),{code:'42501'})
  await assert.rejects(scoped('employee-a',issuer,true),{code:'42501'})
  await admin.query(`UPDATE orgmaster_core.v_current_identity_links_v1 SET link=jsonb_set(link,'{validTo}',to_jsonb(now()+interval '1 hour'))`)
  assert.equal((await scoped('employee-a',issuer,false))[0].mapping_version,'7')
  assert.deepEqual(await scoped('personal-b',issuer,false),[])
  assert.deepEqual(await scoped('employee-a',issuer,null),[])
  assert.equal((await admin.query(`SELECT has_function_privilege('jenfu_orgmaster_runtime',
    'orgmaster_contract.read_principal_login_eligibility_v2(text,text,boolean)','EXECUTE') allowed`)).rows[0].allowed,false)
  cases.push('ProJet source ACL required only for ProJet')
  await admin.query('ALTER VIEW orgmaster_contract.v_projed_principal_admissions_v1 RENAME TO unavailable_admission_fixture')
  assert.equal((await scoped('employee-a',issuer,false))[0].mapping_version,'7')
  await assert.rejects(scoped('employee-a',issuer,true),{code:'42P01'})
  await admin.query('REVOKE EXECUTE ON FUNCTION orgmaster_contract.read_active_principal_mappings_for_identity_v1(text,text) FROM jenfu_platform_runtime')
  await assert.rejects(scoped('employee-a',issuer,false),{code:'42501'})
  cases.push('no ProJet view required, core mapping ACL still required')
  return {scope:'DEV057_LOGIN_ELIGIBILITY',cases}
}
