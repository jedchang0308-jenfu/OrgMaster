import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'

// Invoke only after the owner has applied candidate 112 to an independently
// owned fixture. This module never applies product migrations or writes rows
// in authorization/business tables. All test-only DDL/probes are rolled back.
export async function verifyDirectoryQualificationSnapshot({admin,runtime,handle,actor,check}){
  assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
  const output=new URL('../../output/dev057-directory-qualification/',import.meta.url);await mkdir(output,{recursive:true})
  const signature='orgmaster_core.read_user_directory_orgmaster_principals_v1()'
  assert.ok((await admin.query('SELECT to_regprocedure($1)::text function',[signature])).rows[0].function,'Owner must apply candidate 112 before invoking these cases')
  const tuples=rows=>rows.map(v=>JSON.stringify(v)).sort()
  const read=async(old,app)=> (await admin.query(`SELECT orgmaster_core.${old?'directory_112_before_v1':'read_user_directory_v2'}($1,$2) result`,[JSON.stringify(actor),app])).rows[0].result
  await admin.query('BEGIN')
  try{
    const current=(await admin.query("SELECT pg_get_functiondef('orgmaster_core.read_user_directory_v2(jsonb,text)'::regprocedure) definition")).rows[0].definition
    assert.equal(current.split('FROM orgmaster_core.read_user_directory_orgmaster_principals_v1();').length,2)
    await admin.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    try{await admin.query(current.replace('orgmaster_core.read_user_directory_v2(','orgmaster_core.directory_112_before_v1(').replace('FROM orgmaster_core.read_user_directory_orgmaster_principals_v1();','FROM orgmaster_contract.v_orgmaster_session_principals_v2;'))}
    finally{await admin.query('RESET ROLE')}
    await admin.query('REVOKE ALL ON FUNCTION orgmaster_core.directory_112_before_v1(jsonb,text) FROM PUBLIC')
    await check('112 preserves the complete ordinary App-admin root and legacy qualification tuple',async()=>{
      const old=(await admin.query('SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_administration_v1()')).rows
      const candidate=(await admin.query('SELECT * FROM '+signature)).rows
      assert.deepEqual(tuples(candidate),tuples(old))
      await writeFile(new URL('tuple-oracle.json',output),JSON.stringify({old,candidate},null,2))
    })
    await check('112 retains root-only App-only revoked future and expired administration semantics',async()=>{
      const publication=(await admin.query('SELECT orgmaster_core.read_administration_publication_v1() publication')).rows[0].publication
      const grants=publication.policy.administration.grants
      const variants=[
        ['ordinary-only',[]],
        ['root-only',grants.filter(v=>v.roleCode==='platform_super_admin')],
        ['application-only',grants.filter(v=>v.roleCode==='application_system_admin')],
        ['revoked',grants.map(v=>({...v,status:'revoked'}))],
        ['future',grants.map(v=>({...v,validFrom:'2100-01-01T00:00:00.000Z',validTo:null}))],
        ['expired',grants.map(v=>v.roleCode==='platform_super_admin'?{...v,status:'revoked'}:{...v,validFrom:'2020-01-01T00:00:00.000Z',validTo:'2021-01-01T00:00:00.000Z'})],
      ]
      const counts=[]
      for(const[label,changed]of variants){
        await admin.query('SAVEPOINT administration_variant')
        try{
          const value=structuredClone(publication);value.policy.administration.grants=changed
          const literal=(await admin.query('SELECT quote_literal($1::text) literal',[JSON.stringify(value)])).rows[0].literal
          await admin.query('CREATE OR REPLACE FUNCTION orgmaster_core.read_administration_publication_v1() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS '+(await admin.query('SELECT quote_literal($1) literal',['SELECT '+literal+'::jsonb'])).rows[0].literal)
          const old=(await admin.query('SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_administration_v1()')).rows
          const candidate=(await admin.query('SELECT * FROM '+signature)).rows
          assert.deepEqual(tuples(candidate),tuples(old));counts.push({label,rows:old.length})
        }finally{await admin.query('ROLLBACK TO SAVEPOINT administration_variant')}
      }
      await writeFile(new URL('administration-variants.json',output),JSON.stringify(counts,null,2))
    })
    await check('112 preserves the original ordinary branch when native typed administration is absent',async()=>{
      await admin.query('SAVEPOINT native_absent')
      try{
        const meta=(await admin.query("SELECT pg_get_functiondef('orgmaster_contract.read_active_principal_accounts_v2()'::regprocedure) definition,pg_get_function_result('orgmaster_contract.read_active_principal_accounts_v2()'::regprocedure) result")).rows[0]
        await admin.query(meta.definition.replace('orgmaster_contract.read_active_principal_accounts_v2()','orgmaster_contract.directory_112_native_original_v1()'))
        await admin.query(`CREATE OR REPLACE FUNCTION orgmaster_contract.read_active_principal_accounts_v2() RETURNS ${meta.result} LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT * FROM orgmaster_contract.directory_112_native_original_v1() WHERE false $$`)
        assert.deepEqual(tuples((await admin.query('SELECT * FROM '+signature)).rows),tuples((await admin.query('SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_administration_v1()')).rows))
      }finally{await admin.query('ROLLBACK TO SAVEPOINT native_absent')}
    })
    await check('112 preserves complete all and selected directories including every ineligible user and display field',async()=>{
      const sizes={}
      for(const app of [null,'orgmaster','ai-pdm','financial-management-system','projed']){
        const old=await read(true,app),candidate=await read(false,app)
        assert.deepEqual(candidate,old);sizes[app??'all']=candidate.users.length
      }
      assert.ok(sizes.all>=500);await writeFile(new URL('directory-sizes.json',output),JSON.stringify(sizes,null,2))
    })
    await check('112 same-transaction before after timing uses identical capacity statistics and complete results',async()=>{
      const environment=(await admin.query("SELECT current_setting('max_connections') max_connections,current_setting('jit') jit,current_setting('plan_cache_mode') plan_cache_mode,current_setting('work_mem') work_mem,current_setting('transaction_isolation') isolation,transaction_timestamp() snapshot_at")).rows[0]
      const rounds=[];let oracle
      for(const phase of ['before','after','after','before']){
        const start=performance.now(),result=await read(phase==='before',null)
        if(oracle)assert.deepEqual(result,oracle);else oracle=result
        rounds.push({phase,ms:performance.now()-start,users:result.users.length})
      }
      await writeFile(new URL('same-transaction-timing.json',output),JSON.stringify({scope:'owner-context SQL; same native function owner; HTTP runtime timings are separate',environment,rounds},null,2))
      console.log(JSON.stringify({check:'112-same-transaction-timing',environment,rounds}))
    })
    await check('112 leaves verified-session and explicit OrgMaster management gates unchanged',async()=>{
      for(const fn of ['directory_112_before_v1','read_user_directory_v2']){
        await admin.query('SAVEPOINT bad_actor')
        await assert.rejects(admin.query(`SELECT orgmaster_core.${fn}('{}','orgmaster')`),/IDENTITY_CONTEXT_REQUIRED/)
        await admin.query('ROLLBACK TO SAVEPOINT bad_actor')
      }
      await admin.query('SAVEPOINT denied_gate')
      try{
        const prior=(await admin.query("SELECT pg_get_viewdef('orgmaster_contract.v_application_administrator_grants_v1'::regclass,true) definition")).rows[0].definition.replace(/;\s*$/u,'')
        await admin.query('CREATE OR REPLACE VIEW orgmaster_contract.v_application_administrator_grants_v1 WITH(security_barrier=true) AS SELECT source.* FROM ('+prior+') source WHERE false')
        for(const fn of ['directory_112_before_v1','read_user_directory_v2']){
          await admin.query('SAVEPOINT denied_call')
          await assert.rejects(admin.query(`SELECT orgmaster_core.${fn}($1,NULL)`,[JSON.stringify(actor)]),/USER_DIRECTORY_ADMIN_REQUIRED/)
          await admin.query('ROLLBACK TO SAVEPOINT denied_call')
        }
      }finally{await admin.query('ROLLBACK TO SAVEPOINT denied_gate')}
    })
    await check('112 retains unavailable contract classification and global dependency errors',async()=>{
      for(const view of ['v_orgmaster_session_principals_v2','v_platform_administrator_grants_v1']){
        await admin.query('SAVEPOINT missing_contract')
        try{
          await admin.query('DROP VIEW orgmaster_contract.'+view+' CASCADE')
          const old=await read(true,null),candidate=await read(false,null)
          assert.deepEqual(candidate,old)
          assert.equal(candidate.systems.find(v=>v.applicationId==='orgmaster').state,'UNAVAILABLE')
        }finally{await admin.query('ROLLBACK TO SAVEPOINT missing_contract')}
      }
      await admin.query('SAVEPOINT global_dependency')
      try{
        await admin.query("CREATE OR REPLACE FUNCTION orgmaster_core.read_administration_publication_v1() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'DIRECTORY_GLOBAL_DEPENDENCY_INVALID'; END; $$")
        for(const sql of ['SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_administration_v1()','SELECT * FROM '+signature]){
          await admin.query('SAVEPOINT dependency_call')
          await assert.rejects(admin.query(sql),/DIRECTORY_GLOBAL_DEPENDENCY_INVALID/)
          await admin.query('ROLLBACK TO SAVEPOINT dependency_call')
        }
      }finally{await admin.query('ROLLBACK TO SAVEPOINT global_dependency')}
    })
    await check('112 evaluates shared mappings once and does not multiply native administrative qualification',async()=>{
      await admin.query('SAVEPOINT count_sources')
      try{
        await admin.query('CREATE TABLE orgmaster_core.directory_112_probe_v1(kind text); GRANT INSERT,SELECT ON orgmaster_core.directory_112_probe_v1 TO jenfu_orgmaster_migrator')
        for(const [name,kind]of [['read_active_principal_mappings_v2','mapping'],['read_active_principal_accounts_v2','account']]){
          const meta=(await admin.query('SELECT pg_get_functiondef($1::regprocedure) definition,pg_get_function_result($1::regprocedure) result',['orgmaster_contract.'+name+'()'])).rows[0]
          await admin.query(meta.definition.replace('orgmaster_contract.'+name+'()','orgmaster_contract.directory_112_original_'+kind+'()'))
          await admin.query(`CREATE OR REPLACE FUNCTION orgmaster_contract.${name}() RETURNS ${meta.result} LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $p$ BEGIN INSERT INTO orgmaster_core.directory_112_probe_v1 VALUES('${kind}'); RETURN QUERY SELECT * FROM orgmaster_contract.directory_112_original_${kind}(); END; $p$`)
        }
        const point=(await admin.query("SELECT pg_get_functiondef('orgmaster_core.read_ai_pdm_principal_accounts_v1(text,text,text,boolean)'::regprocedure) definition,pg_get_function_result('orgmaster_core.read_ai_pdm_principal_accounts_v1(text,text,text,boolean)'::regprocedure) result")).rows[0]
        await admin.query(point.definition.replace('orgmaster_core.read_ai_pdm_principal_accounts_v1(','orgmaster_core.directory_112_original_point_v1('))
        await admin.query(`CREATE OR REPLACE FUNCTION orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal_id text,p_issuer text,p_subject text,p_all boolean DEFAULT false) RETURNS ${point.result} LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $p$ BEGIN INSERT INTO orgmaster_core.directory_112_probe_v1 VALUES('point'); RETURN QUERY SELECT * FROM orgmaster_core.directory_112_original_point_v1(p_principal_id,p_issuer,p_subject,p_all); END; $p$`)
        const publication=(await admin.query("SELECT pg_get_functiondef('orgmaster_core.read_administration_publication_v1()'::regprocedure) definition")).rows[0].definition
        await admin.query(publication.replace('orgmaster_core.read_administration_publication_v1()','orgmaster_core.directory_112_original_publication_v1()'))
        // Keep the publication reader STABLE so the probe itself does not
        // force its parent CTE to materialize and alter the measured plan.
        await admin.query(`CREATE FUNCTION orgmaster_core.directory_112_count_publication_v1() RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $p$ BEGIN INSERT INTO orgmaster_core.directory_112_probe_v1 VALUES('publication'); END; $p$;
          CREATE OR REPLACE FUNCTION orgmaster_core.read_administration_publication_v1() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $p$ BEGIN PERFORM orgmaster_core.directory_112_count_publication_v1(); RETURN orgmaster_core.directory_112_original_publication_v1(); END; $p$`)
        const counters={}
        for(const[phase,sql]of [['before','SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_administration_v1()'],['after','SELECT * FROM '+signature]]){
          await admin.query('TRUNCATE orgmaster_core.directory_112_probe_v1')
          const rows=(await admin.query(sql)).rows
          counters[phase]=Object.fromEntries((await admin.query('SELECT kind,count(*)::integer count FROM orgmaster_core.directory_112_probe_v1 GROUP BY kind')).rows.map(v=>[v.kind,v.count]))
          if(phase==='before')counters.tupleOracle=tuples(rows);else assert.deepEqual(tuples(rows),counters.tupleOracle)
        }
        assert.equal(counters.before.mapping,3);assert.equal(counters.after.mapping,1)
        assert.ok((counters.after.account??0)<=(counters.before.account??0));assert.ok((counters.after.point??0)<=(counters.before.point??0))
        assert.ok(counters.after.publication<=counters.before.publication)
        delete counters.tupleOracle;await writeFile(new URL('source-counts.json',output),JSON.stringify(counters,null,2));console.log(JSON.stringify({check:'112-native-source-counts',...counters}))
      }finally{await admin.query('ROLLBACK TO SAVEPOINT count_sources')}
    })
  }finally{await admin.query('ROLLBACK')}
  await check('112 keeps its directory-only snapshot inaccessible to runtime callers',async()=>{
    await assert.rejects(runtime.query('SELECT * FROM '+signature),{code:'42501'})
  })
}
