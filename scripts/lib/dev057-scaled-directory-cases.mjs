import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'

// A fresh disposable cluster only. Keep the complete 500-person native mapping
// source, including two provider aliases per person; no request/result cache.
export async function verifyScaledUserDirectory(fixture) {
  const {admin,runtime,handle,actor,check}=fixture
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  const output=new URL('../../output/dev057-scaled-directory/',import.meta.url)
  await mkdir(output,{recursive:true})
  const signature='orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'
  const before=(await admin.query('SELECT pg_get_functiondef($1::regprocedure) definition',[signature])).rows[0].definition
  await admin.query(before.replace('orgmaster_core.evaluate_pdm_grants_v1(','orgmaster_core.scaled_directory_before_grants_v1('))
  await admin.query('REVOKE ALL ON FUNCTION orgmaster_core.scaled_directory_before_grants_v1(text,text,boolean,timestamptz,boolean) FROM PUBLIC')
  await admin.query(await readFile(new URL('../../db/migrations/108_dev057_bulk_pdm_mapping_cardinality.sql',import.meta.url),'utf8'))
  const policyWhere="artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)"
  const document=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyWhere)).rows[0].payload
  const publication=document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
  const version=(await admin.query(`SELECT artifact_key,payload FROM orgmaster_core.persistence_artifacts WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_kind='workspace-version' AND payload->>'kind'='document' LIMIT 1`)).rows[0]
  const identity=publication.policy.identityLinks.find(v=>v.principalId==='principal-legacy')
  assert.ok(identity)
  const seedEmployee=version.payload.state.employees.find(v=>v.id==='employee-legacy')
  const employees=Array.from({length:500},(_,n)=>({...seedEmployee,id:'scaled-employee-'+n,name:'隔離員工'+n,status:'active'}))
  const principal=n=>'principal-managed:00000000-0000-4000-8000-'+String(n).padStart(12,'0')
  const principalSet=new Set(employees.map((_,n)=>principal(n)))
  version.payload.state.employees.push(...employees)
  for(let n=0;n<500;n++)for(let alias=0;alias<1;alias++){
    const id=`scaled-link-${n}-${alias}`
    publication.policy.identityLinks.push({...identity,id,principalId:principal(n),employeeId:'scaled-employee-'+n,
      issuer:alias===0?'https://accounts.google.com':'https://securetoken.google.com/isolated-native-project',subject:`scaled-subject-${n}-${alias}`})
    publication.policy.principalAdmissions.push({id:'scaled-admission-'+n+'-'+alias,identityLinkId:id,accountType:'human_personal',status:'active'})
  }
  await admin.query('BEGIN')
  try{
    await admin.query(`INSERT INTO orgmaster_core.principal_ownership_reservations SELECT 'principal-managed:00000000-0000-4000-8000-'||lpad(n::text,12,'0'),'scaled-employee-'||n,'human_personal',clock_timestamp(),'isolated-500' FROM generate_series(0,499) n;
      INSERT INTO orgmaster_core.principal_subjects_v2 SELECT CASE WHEN alias=0 THEN 'https://accounts.google.com' ELSE 'https://securetoken.google.com/isolated-native-project' END,'scaled-subject-'||n||'-'||alias,'principal-managed:00000000-0000-4000-8000-'||lpad(n::text,12,'0'),'employee','scaled-employee-'||n,clock_timestamp(),'isolated-500' FROM generate_series(0,499) n CROSS JOIN generate_series(0,1) alias;
      INSERT INTO orgmaster_core.managed_daily_identities(identity_record_id,employee_id,principal_id,directory_customer_id,directory_user_id,last_verified_primary_email,auth_issuer,auth_subject,bound_at,link_state,admission_revision,admission_changed_at,created_by,updated_by)
      SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'scaled-employee-'||n,'principal-managed:00000000-0000-4000-8000-'||lpad(n::text,12,'0'),'isolated-500','scaled-subject-'||n||'-0','scaled-'||n||'@example.invalid','https://securetoken.google.com/isolated-native-project','scaled-subject-'||n||'-1',CURRENT_TIMESTAMP,'active',1,CURRENT_TIMESTAMP,'isolated-500','isolated-500' FROM generate_series(0,499) n;
      INSERT INTO orgmaster_core.managed_identity_observations(identity_record_id,primary_email,directory_state,adapter_outcome,trusted_observed_at,last_attempt_at,freshness)
      SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'scaled-'||n||'@example.invalid','present','success',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'fresh' FROM generate_series(0,499) n;
      UPDATE orgmaster_core.managed_identity_admission_authority SET admission_enabled=true WHERE singleton;`)
    await admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE artifact_key=$2 AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)',[JSON.stringify(version.payload),version.artifact_key])
    await admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE '+policyWhere,[JSON.stringify(document)])
    await admin.query('COMMIT')
  }catch(e){await admin.query('ROLLBACK');throw e}
  if(process.argv.includes('--grease-user-writer-only')) {
    await admin.query(await readFile(new URL('../../db/migrations/109_dev057_accounts_function_plan_cache.sql',import.meta.url),'utf8'))
    const {verifyGreaseUserWriter}=await import('./dev057-grease-user-writer-cases.mjs')
    return verifyGreaseUserWriter(fixture)
  }
  const {verifyAccountsPlanCache}=await import('./dev057-accounts-plan-cache-cases.mjs')
  await verifyAccountsPlanCache(fixture)
  const at=new Date().toISOString(),normalize=rows=>rows.map(v=>JSON.stringify(v)).sort()
  const read=(name,principal=null,employee=null,all=true,time=at,publication=false)=>admin.query(`SELECT * FROM orgmaster_core.${name}($1,$2,$3,$4,$5)`,[principal,employee,all,time,publication]).then(r=>r.rows)
  await check('DEV-057 500-person native source is real and complete',async()=>{
    assert.equal(Number((await admin.query("SELECT count(*) FROM orgmaster_core.evaluate_pdm_accounts_v1(NULL,NULL,NULL,true,$1,false) WHERE principal_id LIKE 'principal-managed:00000000-0000-4000-8000-%'",[at])).rows[0].count),1000)
  })
  await check('DEV-057 500-person complete live and timeline grant tuples remain equivalent',async()=>{
    for(const [time,pub] of [[at,false],['2024-01-01T00:00:00.000Z',true],['2036-01-01T00:00:00.000Z',true]]){
      assert.deepEqual(normalize(await read('evaluate_pdm_grants_v1',null,null,true,time,pub)),normalize(await read('scaled_directory_before_grants_v1',null,null,true,time,pub)))
    }
    for(const [p,e] of [['principal-legacy','employee-legacy'],[principal(0),'scaled-employee-0'],['unknown','unknown'],['principal-legacy','wrong-employee']])
      assert.deepEqual(normalize(await read('evaluate_pdm_grants_v1',p,e,false)),normalize(await read('scaled_directory_before_grants_v1',p,e,false)))
  })
  await check('DEV-057 500-person normal selected and all directory queries complete with default JIT',async()=>{
    const settings=(await runtime.query("SELECT session_user,current_setting('jit') jit,current_setting('jit_above_cost') jit_above_cost,current_setting('work_mem') work_mem")).rows[0]
    assert.equal(settings.jit,'on')
    // Match long-lived pool connections: a sequence of point admissions must
    // not poison the subsequent complete-directory plan.
    for(let n=0;n<8;n++)await runtime.query('SELECT count(*) FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)',['principal-legacy'])
    for(const app of ['ai-pdm',null]){
      const start=performance.now()
      const result=(await runtime.query('SELECT orgmaster_core.read_user_directory_v2($1,$2) result',[JSON.stringify(actor),app])).rows[0].result
      assert.equal(result.users.filter(v=>principalSet.has(v.principalId)).length,500)
      console.log(JSON.stringify({check:'DEV057-scaled-directory-normal',app,ms:performance.now()-start,users:result.users.length,settings}))
    }
  })
  await check('DEV-057 cross-App dependency failures and global malformed source still fail closed',async()=>{
    for(const [signature,body,error] of [
      ['orgmaster_core.read_administration_publication_v1()',`BEGIN RAISE EXCEPTION 'SCALED_GLOBAL_PUBLICATION_MALFORMED'; END;`,'SCALED_GLOBAL_PUBLICATION_MALFORMED'],
      ['orgmaster_core.administrative_catalog_current_v1(text,jsonb)',`BEGIN RAISE EXCEPTION 'SCALED_CROSS_APP_CATALOG_UNAVAILABLE'; END;`,'SCALED_CROSS_APP_CATALOG_UNAVAILABLE'],
    ]){
      await admin.query('BEGIN')
      try{
        const meta=(await admin.query('SELECT $1::regprocedure::oid oid,pg_get_function_result($1::regprocedure) result,pg_get_function_arguments($1::regprocedure) args',[signature])).rows[0]
        const name=signature.split('(')[0]
        await admin.query(`CREATE OR REPLACE FUNCTION ${name}(${meta.args}) RETURNS ${meta.result} LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $probe$ ${body} $probe$`)
        for(const fn of ['evaluate_pdm_grants_v1','scaled_directory_before_grants_v1']){
          // Savepoints keep the second differential assertion in the same
          // transaction after the expected SQL exception aborts its statement.
          await admin.query('SAVEPOINT expected_failure')
          await assert.rejects(read(fn,'unknown','unknown',false),new RegExp(error))
          await admin.query('ROLLBACK TO SAVEPOINT expected_failure')
        }
      }finally{await admin.query('ROLLBACK')}
    }
  })
  await check('DEV-057 native PDM revocation still removes the complete grant tuple',async()=>{
    await admin.query('BEGIN')
    try{
      await admin.query(`INSERT INTO ai_pdm_core.users(id,company_id,display_name,role,account_status,system_role_enabled) VALUES('scaled-native-user','company-jenfu','isolated native revoked','Engineer','suspended',0);
        INSERT INTO ai_pdm_core.principal_accounts(principal_id,pdm_user_id,employee_id,account_type,company_id,account_status,system_role_enabled)
        VALUES('principal-legacy','scaled-native-user','employee-legacy','human_personal','company-jenfu','suspended',false)`)
      const old=await read('scaled_directory_before_grants_v1','principal-legacy','employee-legacy',false)
      assert.deepEqual(old,[]);assert.deepEqual(await read('evaluate_pdm_grants_v1','principal-legacy','employee-legacy',false),old)
    }finally{await admin.query('ROLLBACK')}
  })
  await check('DEV-057 bulk mapping source executes once while point branch retains scalar semantics',async()=>{
    // The complete evaluator is also profiled below; direct mapping-count SQL
    // makes the actual source loops visible without auto_explain/global GUCs.
    const plans={}
    for(const [name,query] of [
      ['before',`WITH typed AS MATERIALIZED (SELECT * FROM orgmaster_core.evaluate_pdm_accounts_v1(NULL,NULL,NULL,true,$1,false)) SELECT principal_id FROM typed GROUP BY principal_id HAVING count(*)=(SELECT count(*) FROM orgmaster_core.read_employee_mappings_at_v1(typed.principal_id,$1,false))`],
      ['after',`WITH typed AS MATERIALIZED (SELECT * FROM orgmaster_core.evaluate_pdm_accounts_v1(NULL,NULL,NULL,true,$1,false)), mapping_counts AS MATERIALIZED(SELECT principal_id,count(*) pair_count FROM orgmaster_core.read_employee_mappings_at_v1(NULL,$1,false) GROUP BY principal_id) SELECT principal_id FROM typed GROUP BY principal_id HAVING count(*)=COALESCE((SELECT pair_count FROM mapping_counts WHERE principal_id=typed.principal_id),0)`],
    ]){
      const p=(await admin.query('EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) '+query,[at])).rows[0]['QUERY PLAN'][0]
      const nodes=[];const walk=n=>{if(n['Function Name']==='read_employee_mappings_at_v1')nodes.push(n);for(const c of n.Plans||[])walk(c)};walk(p.Plan)
      plans[name]={executionMs:p['Execution Time'],mappingLoops:nodes.map(n=>n['Actual Loops'])}
      await writeFile(new URL(name+'-mapping-plan.json',output),JSON.stringify(p,null,2))
    }
    assert.ok(plans.before.mappingLoops.some(n=>n>=500));assert.deepEqual(plans.after.mappingLoops,[1])
    await writeFile(new URL('result.json',output),JSON.stringify({synthetic:true,principals:500,aliases:1000,plans},null,2));console.log(JSON.stringify({check:'DEV057-scaled-directory-plans',...plans}))
  })
}
