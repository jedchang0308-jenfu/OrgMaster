import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'

export async function verifyDirectoryDisplayMetadata({admin,runtime,handle,actor,check}){
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  const output=new URL('../../output/dev057-directory-metadata/',import.meta.url);await mkdir(output,{recursive:true})
  const migration=await readFile(new URL('../../db/migrations/110_dev057_directory_display_metadata.sql',import.meta.url),'utf8')
  const read=app=>admin.query('SELECT orgmaster_core.read_user_directory_v2($1,$2) result',[JSON.stringify(actor),app]).then(r=>r.rows[0].result)
  const projection=(value,app)=>({...value,systems:value.systems.filter(v=>v.applicationId===app),users:value.users.filter(v=>v.systems.some(s=>s.applicationId===app)).map(v=>({...v,systems:v.systems.filter(s=>s.applicationId===app)})).sort((a,b)=>a.id.localeCompare(b.id))})
  const ordered=v=>({...v,users:[...v.users].sort((a,b)=>a.id.localeCompare(b.id))})
  await admin.query(`INSERT INTO orgmaster_core.principal_owners_v2 SELECT 'metadata-person-'||n,'personal',NULL,'human_personal',clock_timestamp(),'isolated-metadata-500' FROM generate_series(0,499) n;
    INSERT INTO orgmaster_core.principal_subjects_v2 SELECT 'https://accounts.google.com','metadata-google-'||n,'metadata-person-'||n,'personal',NULL,clock_timestamp(),'isolated-metadata-500' FROM generate_series(0,5) n;
    INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) SELECT 'metadata-person-'||n,'metadata-google-'||n,CASE WHEN n=3 THEN 'inactive' ELSE 'active' END FROM generate_series(0,5) n;
    INSERT INTO projed_core.profiles(id,email,display_name) SELECT ('11110000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'metadata-'||n||'@example.invalid',CASE WHEN n<4 THEN 'metadata-name-'||n ELSE NULL END FROM generate_series(0,5) n;
    INSERT INTO projed_core.google_identity_proofs(google_subject,local_user_id) SELECT 'metadata-google-'||n,('11110000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(0,5) n;
    INSERT INTO projed_core.account_authorization_guards(local_user_id,active,revision) SELECT ('11110000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,n<>2,1 FROM generate_series(0,5) n;`)
  const beforeAll=await read(null),beforeProjed=await read('projed'),beforePdm=await read('ai-pdm')
  const changes=beforePdm.users.filter(v=>v.principalId?.startsWith('metadata-person-')).map(v=>({v,old:beforeAll.users.find(a=>a.id===v.id)}))
  assert.equal(changes.filter(({v,old})=>v.email!==old.email).length,6)
  assert.equal(changes.filter(({v,old})=>v.displayName!==old.displayName).length,4)
  await check('110 restores the exact six emails and four names without changing complete or ProJED directories',async()=>{
    await admin.query(migration)
    assert.deepEqual(await read(null),beforeAll);assert.deepEqual(await read('projed'),beforeProjed)
    for(const app of ['ai-pdm','orgmaster','financial-management-system'])assert.deepEqual(ordered(await read(app)),projection(beforeAll,app))
    const users=(await read('ai-pdm')).users
    assert.equal(users.filter(v=>v.principalId?.startsWith('metadata-person-')).length,500)
    assert.ok(users.filter(v=>v.principalId?.startsWith('metadata-person-')).every(v=>v.systems[0].status==='INELIGIBLE'))
  })
  await check('110 central employee name stays authoritative and account-less or disabled admissions retain metadata semantics',async()=>{
    await admin.query('BEGIN')
    try{
      const doc=(await admin.query("SELECT artifact_key,payload FROM orgmaster_core.persistence_artifacts WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_kind='workspace-version' AND payload->>'kind'='document' LIMIT 1")).rows[0]
      doc.payload.state.employees.find(v=>v.id==='employee-legacy').name='Authoritative central name'
      await admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE artifact_key=$2 AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)",[JSON.stringify(doc.payload),doc.artifact_key])
      await admin.query("INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) VALUES('principal-legacy','synthetic-google-b','active'); INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) VALUES('metadata-person-6','metadata-admission-no-account','inactive')")
      const selected=await read('ai-pdm'),all=await read(null)
      assert.deepEqual(ordered(selected),projection(all,'ai-pdm'))
      const central=selected.users.find(v=>v.principalId==='principal-legacy')
      assert.equal(central.displayName,'Authoritative central name');assert.equal(central.email,'b@example.invalid')
      const absent=selected.users.find(v=>v.principalId==='metadata-person-6');assert.equal(absent.email,null);assert.equal(absent.displayName,null)
      const disabled=selected.users.find(v=>v.principalId==='metadata-person-2');assert.equal(disabled.email,'metadata-2@example.invalid');assert.equal(disabled.displayName,'metadata-name-2')
    }finally{await admin.query('ROLLBACK')}
  })
  await check('110 uses the same first-account ordering when the raw contract exposes multiple account rows',async()=>{
    await admin.query('BEGIN')
    try{
      const meta=(await admin.query("SELECT pg_get_functiondef('projed_contract.read_user_directory_v1()'::regprocedure) definition")).rows[0]
      await admin.query(meta.definition.replace('projed_contract.read_user_directory_v1()','projed_contract.metadata_raw_original_v1()'))
      await admin.query(`CREATE OR REPLACE FUNCTION projed_contract.read_user_directory_v1() RETURNS TABLE(account_id uuid,google_subject text,email text,display_name text,active boolean,revision bigint)
        LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $raw$
        SELECT * FROM projed_contract.metadata_raw_original_v1() UNION ALL
        SELECT '22220000-0000-4000-8000-000000000000'::uuid,'metadata-google-0','aaa-first@example.invalid','First raw alias',false,9 $raw$;
        GRANT EXECUTE ON FUNCTION projed_contract.metadata_raw_original_v1() TO jenfu_orgmaster_migrator;`)
      assert.deepEqual(ordered(await read('ai-pdm')),projection(await read(null),'ai-pdm'))
      const first=(await read('ai-pdm')).users.find(v=>v.principalId==='metadata-person-0')
      assert.equal(first.email,'aaa-first@example.invalid');assert.equal(first.displayName,'First raw alias')
    }finally{await admin.query('ROLLBACK')}
  })
  await check('110 selected pages read raw metadata once and execute no ProJED qualification or employee-link reader',async()=>{
    await admin.query('BEGIN')
    try{
      await admin.query('CREATE TABLE orgmaster_core.metadata_reader_probe_v1(kind text); GRANT INSERT,SELECT ON orgmaster_core.metadata_reader_probe_v1 TO jenfu_orgmaster_migrator')
      const raw=(await admin.query("SELECT pg_get_functiondef('projed_contract.read_user_directory_v1()'::regprocedure) definition")).rows[0].definition
      await admin.query(raw.replace('projed_contract.read_user_directory_v1()','projed_contract.metadata_probe_original_v1()'))
      await admin.query(`GRANT EXECUTE ON FUNCTION projed_contract.metadata_probe_original_v1() TO jenfu_orgmaster_migrator;
        CREATE OR REPLACE FUNCTION projed_contract.read_user_directory_v1() RETURNS TABLE(account_id uuid,google_subject text,email text,display_name text,active boolean,revision bigint)
        LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $p$ BEGIN INSERT INTO orgmaster_core.metadata_reader_probe_v1 VALUES('raw'); RETURN QUERY SELECT * FROM projed_contract.metadata_probe_original_v1(); END; $p$;
        CREATE OR REPLACE FUNCTION orgmaster_core.projed_user_directory_v1() RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $p$ BEGIN INSERT INTO orgmaster_core.metadata_reader_probe_v1 VALUES('qualification'); RETURN '{}'::jsonb; END; $p$;`)
      for(const name of ['orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text)','orgmaster_contract.read_projed_employee_link_v1(text,text)']){
        const meta=(await admin.query('SELECT pg_get_function_arguments($1::regprocedure) args,pg_get_function_result($1::regprocedure) result',[name])).rows[0]
        await admin.query(`CREATE OR REPLACE FUNCTION ${name.split('(')[0]}(${meta.args}) RETURNS ${meta.result} LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $p$ BEGIN INSERT INTO orgmaster_core.metadata_reader_probe_v1 VALUES('qualification'); RAISE EXCEPTION 'METADATA_ENTERED_QUALIFICATION'; END; $p$`)
      }
      const result=await read('ai-pdm');assert.equal(result.users.filter(v=>v.principalId?.startsWith('metadata-person-')).length,500)
      assert.deepEqual(ordered(result),projection(beforeAll,'ai-pdm'))
      assert.deepEqual((await admin.query('SELECT kind,count(*)::integer count FROM orgmaster_core.metadata_reader_probe_v1 GROUP BY kind')).rows,[{kind:'raw',count:1}])
    }finally{await admin.query('ROLLBACK')}
  })
  await check('110 unknown and admission-less targets never enter or plan the optional raw source',async()=>{
    await admin.query('BEGIN')
    try{
      await admin.query(`CREATE OR REPLACE FUNCTION projed_contract.read_user_directory_v1() RETURNS TABLE(account_id uuid,google_subject text,email text,display_name text,active boolean,revision bigint)
        LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $p$ BEGIN RAISE EXCEPTION 'UNNEEDED_RAW_DIRECTORY_READ'; END; $p$`)
      for(const targets of [null,[],['unknown-not-a-principal'],['metadata-person-499'],['unknown-not-a-principal','metadata-person-499'],[null,'']])
        assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1($1)',[targets])).rows,[])
      // Prove the probe is active for a Principal that genuinely needs it.
      await admin.query('SAVEPOINT known_admission')
      await assert.rejects(admin.query("SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(ARRAY['metadata-person-0'])"),/UNNEEDED_RAW_DIRECTORY_READ/)
      await admin.query('ROLLBACK TO SAVEPOINT known_admission')
    }finally{await admin.query('ROLLBACK')}
  })
  await check('110 optional raw schema view function and permission failures preserve all users and nullable selected metadata',async()=>{
    for(const change of ['ALTER SCHEMA projed_contract RENAME TO directory_metadata_hidden_contract','DROP FUNCTION projed_contract.read_user_directory_v1()','DROP VIEW projed_contract.v_user_directory_v1','REVOKE EXECUTE ON FUNCTION projed_contract.read_user_directory_v1() FROM jenfu_orgmaster_migrator','REVOKE SELECT ON projed_contract.v_user_directory_v1 FROM jenfu_orgmaster_migrator']){
      await admin.query('BEGIN')
      try{
        await admin.query(change)
        if(change.startsWith('ALTER SCHEMA')){
          assert.equal((await admin.query("SELECT count(*) FROM pg_namespace WHERE nspname='projed_contract'")).rows[0].count,'0')
          assert.deepEqual((await admin.query("SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(ARRAY['metadata-person-0'])")).rows,[])
          assert.deepEqual((await admin.query("SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(ARRAY['metadata-person-499','unknown-not-a-principal'])")).rows,[])
        }
        const selected=await read('ai-pdm')
        assert.deepEqual(selected,beforePdm)
      }finally{await admin.query('ROLLBACK')}
    }
  })
  await check('110 private helper ACL and unknown targets do not widen the directory source',async()=>{
    await assert.rejects(runtime.query("SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(ARRAY['metadata-person-0'])"),{code:'42501'})
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1($1)',[[]])).rows,[])
    assert.deepEqual((await admin.query('SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1($1)',[['unknown-not-a-principal']])).rows,[])
    const plan=(await admin.query("EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) SELECT * FROM orgmaster_core.read_user_directory_metadata_batch_v1(ARRAY(SELECT principal_id FROM orgmaster_core.principal_owners_v2 WHERE account_type<>'service'))")).rows[0]['QUERY PLAN'][0]
    await writeFile(new URL('metadata-plan.json',output),JSON.stringify(plan,null,2))
    await writeFile(new URL('result.json',output),JSON.stringify({synthetic:true,additionalUsers:500,correctedEmails:6,correctedDisplayNames:4,metadataExecutionMs:plan['Execution Time'],qualificationReaderCalls:0,rawMetadataCalls:1},null,2))
    console.log(JSON.stringify({check:'DEV057-directory-metadata',users:(await read('ai-pdm')).users.length,metadataExecutionMs:plan['Execution Time'],qualificationReaderCalls:0,rawMetadataCalls:1}))
  })
}
