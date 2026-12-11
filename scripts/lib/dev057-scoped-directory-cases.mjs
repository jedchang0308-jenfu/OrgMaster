import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

// Called after the native multi-App fixture is installed. Uses its real owner
// readers and verified administrator actor, never a production connection.
export async function verifyScopedUserDirectory({admin,runtime,connect,handle,actor,check}) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  runtime??=await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  if(process.argv.includes('--directory-browser')) {
    // Additional personal identities exercise active/inactive ProJED accounts,
    // unqualified App rows and central nonemployee classification at one scale.
    await admin.query(`INSERT INTO orgmaster_core.principal_owners_v2
      SELECT 'directory-personal-'||n,'personal',NULL,'human_personal',clock_timestamp(),'isolated-directory-fixture' FROM generate_series(1,24) n;
      INSERT INTO orgmaster_core.principal_subjects_v2
      SELECT 'https://accounts.google.com','directory-google-'||n,'directory-personal-'||n,'personal',NULL,clock_timestamp(),'isolated-directory-fixture' FROM generate_series(1,24) n;
      INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status)
      SELECT 'directory-personal-'||n,'directory-google-'||n,CASE WHEN n%2=0 THEN 'active' ELSE 'inactive' END FROM generate_series(1,24) n;`)
  }
  const params=[JSON.stringify(actor)]
  const read=async(app)=> (await runtime.query('SELECT orgmaster_core.read_user_directory_v2($1::jsonb,$2::text) result',[...params,app??null])).rows[0].result
  const legacy=async()=> (await runtime.query('SELECT orgmaster_core.read_user_directory_v1($1::jsonb) result',params)).rows[0].result
  const normalize=value=>({...value,systems:[...value.systems].sort((a,b)=>a.applicationId.localeCompare(b.applicationId)),users:[...value.users].sort((a,b)=>a.id.localeCompare(b.id))})
  const before=await legacy()
  const legacyDefinition=(await admin.query("SELECT pg_get_functiondef('orgmaster_core.read_user_directory_v1(jsonb)'::regprocedure) definition")).rows[0].definition
  const baselinePlan=(await runtime.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT orgmaster_core.read_user_directory_v1($1::jsonb)',params)).rows[0]['QUERY PLAN'][0]
  console.log(JSON.stringify({check:'DEV057-directory-plan',name:'baseline-all-apps',users:before.users.length,
    executionMs:baselinePlan['Execution Time'],rows:baselinePlan.Plan['Actual Rows'],
    tempReadBlocks:baselinePlan.Plan['Temp Read Blocks'],tempWrittenBlocks:baselinePlan.Plan['Temp Written Blocks']}))
  await check('DEV-057 directory migration preserves the complete legacy result',async()=>{
    await admin.query(await readFile(new URL('../../db/migrations/097_dev057_scoped_user_directory.sql',import.meta.url),'utf8'))
    assert.deepEqual(normalize(await legacy()),normalize(before))
    assert.deepEqual(normalize(await read()),normalize(before))
  })
  await check('DEV-057 every selected App retains its names, identities and qualification facts',async()=>{
    for(const app of ['orgmaster','ai-pdm','financial-management-system','projed']) {
      const selected=await read(app)
      assert.deepEqual(selected.systems,before.systems.filter(source=>source.applicationId===app))
      const expected=before.users.filter(user=>user.systems.some(source=>source.applicationId===app))
        .map(user=>({...user,systems:user.systems.filter(source=>source.applicationId===app)}))
      // The independent ProJED route already uses the ProJED source's own names;
      // its aggregated central name can differ without changing identity/status.
      const compare=users=>users.map(({displayName:_name,email:_email,kind:_kind,...user})=>user).sort((a,b)=>a.id.localeCompare(b.id))
      if(app==='projed')assert.deepEqual(compare(selected.users),compare(expected))
      else assert.deepEqual(normalize({...selected,users:selected.users}).users,normalize({...selected,users:expected}).users)
    }
  })
  await check('DEV-057 batch relationships equal scalar results for unique targets including missing accounts',async()=>{
    const principals=[...new Set(before.users.flatMap(user=>user.principalId?[user.principalId]:[])),'no-such-directory-principal']
    const batch=(await runtime.query('SELECT * FROM orgmaster_contract.read_principal_employee_relationships_v1($1::text[])',[[...principals,...principals]])).rows
    assert.equal(batch.length,principals.length)
    const values=rows=>rows.map(({observed_at:_observed,...row})=>row).sort((a,b)=>a.principal_id.localeCompare(b.principal_id))
    const scalar=[]
    for(const principal of principals)scalar.push(...(await runtime.query('SELECT * FROM orgmaster_contract.read_principal_employee_relationship_v1($1)',[principal])).rows)
    assert.deepEqual(values(batch),values(scalar))
    assert.deepEqual((await runtime.query('SELECT * FROM orgmaster_contract.read_principal_employee_relationships_v1($1::text[])',[[]])).rows,[])
  })
  await check('DEV-057 AI-PDM selected directory does not enter other App qualification readers',async()=>{
    await admin.query('BEGIN')
    try {
      // Function OIDs stay in existing views. All instrumentation is rolled
      // back; the counter is only for the selected qualification entrypoints.
      await admin.query('CREATE TABLE orgmaster_core.directory_reader_probe_v1(app text); GRANT INSERT,SELECT ON orgmaster_core.directory_reader_probe_v1 TO jenfu_orgmaster_migrator')
      for(const [name,app] of [['orgmaster_contract.read_orgmaster_session_principals_administration_v1','orgmaster'],['orgmaster_core.projed_user_directory_v1','projed']]) {
        const meta=(await admin.query('SELECT pg_get_functiondef($1::regprocedure) AS definition,pg_get_function_result($1::regprocedure) AS result',[name+'()'])).rows[0]
        const backup=name+'_directory_probe_original'
        await admin.query(meta.definition.replace(name+'()',backup+'()'))
        await admin.query(`CREATE OR REPLACE FUNCTION ${name}() RETURNS ${meta.result}
          LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $probe$
          BEGIN INSERT INTO orgmaster_core.directory_reader_probe_v1 VALUES('${app}');
          ${app==='projed'?'RETURN '+backup+'();':'RETURN QUERY SELECT * FROM '+backup+'();'} END; $probe$`)
      }
      // A FMS view can be probed without changing its columns or evaluator.
      const fms=(await admin.query("SELECT pg_get_viewdef('orgmaster_contract.v_fms_authority_v4'::regclass,true) definition")).rows[0].definition.replace(/;\s*$/u,'')
      await admin.query(`CREATE FUNCTION orgmaster_core.directory_fms_probe_v1() RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $probe$ BEGIN INSERT INTO orgmaster_core.directory_reader_probe_v1 VALUES('financial-management-system'); RETURN true; END; $probe$;
        CREATE OR REPLACE VIEW orgmaster_contract.v_fms_authority_v4 WITH(security_barrier=true) AS SELECT original.* FROM (${fms}) original WHERE orgmaster_core.directory_fms_probe_v1()`)
      const selected=(await admin.query('SELECT orgmaster_core.read_user_directory_v2($1::jsonb,\'ai-pdm\') result',params)).rows[0].result
      assert.deepEqual(selected.systems,[{applicationId:'ai-pdm',state:'READY'}])
      assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.directory_reader_probe_v1')).rows,[])
    } finally {await admin.query('ROLLBACK')}
  })
  await check('DEV-057 empty, unavailable and invalid identity remain distinct',async()=>{
    await assert.rejects(runtime.query("SELECT orgmaster_core.read_user_directory_v2('{}','ai-pdm')"),/IDENTITY_CONTEXT_REQUIRED/u)
    await admin.query('BEGIN')
    try {
      await admin.query(`CREATE OR REPLACE FUNCTION orgmaster_core.projed_user_directory_v1() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT '{"contractVersion":"orgmaster.projed-users.v1","users":[]}'::jsonb $$`)
      const empty=(await admin.query("SELECT orgmaster_core.read_user_directory_v2($1::jsonb,'projed') result",params)).rows[0].result
      assert.deepEqual(empty,{contractVersion:'orgmaster.users.v1',systems:[{applicationId:'projed',state:'READY'}],users:[]})
      await admin.query(`CREATE OR REPLACE FUNCTION orgmaster_core.projed_user_directory_v1() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'source unavailable' USING ERRCODE='42501'; END; $$`)
      const unavailable=(await admin.query("SELECT orgmaster_core.read_user_directory_v2($1::jsonb,'projed') result",params)).rows[0].result
      assert.deepEqual(unavailable,{contractVersion:'orgmaster.users.v1',systems:[{applicationId:'projed',state:'UNAVAILABLE'}],users:[]})
    } finally {await admin.query('ROLLBACK')}
  })
  await check('DEV-057 selected directory and batch relationships have inspectable real query plans',async()=>{
    for(const [name,sql,args] of [
      ['ai-pdm',"SELECT orgmaster_core.read_user_directory_v2($1::jsonb,'ai-pdm')",params],
      ['employee-batch','SELECT * FROM orgmaster_contract.read_principal_employee_relationships_v1($1::text[])',[[...new Set(before.users.flatMap(user=>user.principalId?[user.principalId]:[]))]]],
    ]) {
      const plan=(await runtime.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sql,args)).rows[0]['QUERY PLAN'][0]
      console.log(JSON.stringify({check:'DEV057-directory-plan',name,executionMs:plan['Execution Time'],rows:plan.Plan['Actual Rows'],tempReadBlocks:plan.Plan['Temp Read Blocks'],tempWrittenBlocks:plan.Plan['Temp Written Blocks']}))
    }
  })
  if(process.argv.includes('--directory-browser')) {
    await admin.query(legacyDefinition.replace('orgmaster_core.read_user_directory_v1(', 'orgmaster_core.directory_baseline_fixture_v1('))
    await admin.query('REVOKE ALL ON FUNCTION orgmaster_core.directory_baseline_fixture_v1(jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION orgmaster_core.directory_baseline_fixture_v1(jsonb) TO jenfu_orgmaster_runtime')
    const {verifyDirectoryHttpAndBrowser}=await import('./dev057-directory-browser-cases.mjs')
    await verifyDirectoryHttpAndBrowser({admin,runtime,connect,handle,actor,check,before})
  }
}
