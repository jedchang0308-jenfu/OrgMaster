import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {readFileSync as read,writeFileSync as write} from 'node:fs'
import assert from 'node:assert/strict'
import {unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'

// Caller must supply the task-owned disposable cluster, never a URL.
export async function compareCurrentGovernance(handle,b,output,{install=false}={}) {
assert.equal(handle.targetClass,'task-owned-local')
assert.equal(handle.host,'127.0.0.1')
assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
const c=handle.client
const q=async(sql,v)=>(await c.query(sql,v)).rows
const [target]=await q('select current_database() db,inet_server_port() port')
assert.equal(target.db,handle.databaseName)
assert.equal(target.port,handle.port)
const hash=value=>createHash('sha256').update(value).digest('hex')
const cases=[
 ['pair','select * from orgmaster_contract.read_orgmaster_session_principals_for_identity_v1($1,$2)',[b.identityIssuer,b.identitySubject]],
 ['map','select * from orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',[b.principalId,b.identityIssuer,b.identitySubject]],
 ['admin','select * from orgmaster_contract.read_administration_state_v1() s left join orgmaster_contract.v_platform_administrator_grants_v1 r on r.principal_id=$1 and r.employee_id=$2',[b.principalId,b.employeeId]],
 ...['ai-pdm','financial-management-system','grease-trap'].map(app=>[app,'select * from orgmaster_contract.read_portal_target_visibility_v1($1,$2)',[b.principalId,app]]),
 ...[null,'ai-pdm','orgmaster','financial-management-system','projed'].map(app=>['users-'+(app??'all'),'select orgmaster_core.read_user_directory_v2($1,$2) as directory',[b.actor,app]]),
 ['accounts','select * from orgmaster_contract.v_active_principal_accounts_v1'],
 ['mappings','select * from orgmaster_contract.v_active_principal_mappings_v1'],
 ['root','select * from orgmaster_contract.v_platform_administrator_grants_v1'],
 ['app','select * from orgmaster_contract.v_application_administrator_grants_v1'],
 ['session','select * from orgmaster_core.read_user_directory_orgmaster_principals_v1()'],
 ['orgmaster','select * from orgmaster_contract.read_portal_orgmaster_visibility_v1($1,$2)',[b.identityIssuer,b.identitySubject]],
 ['relationship','select * from orgmaster_contract.read_principal_employee_relationship_v1($1)',[b.principalId]],
 ['relationships','select * from orgmaster_contract.read_principal_employee_relationships_v1(array(select principal_id from orgmaster_core.principal_owners_v2))'],
 ['point-admin','select * from orgmaster_core.read_portal_application_admin_for_principal_v1($1)',[b.principalId]],
 ['fms-v4','select * from orgmaster_contract.v_fms_authority_v4'],
 ['fms-v2','select * from orgmaster_contract.v_fms_authority_v2'],
 ['pdm','select * from orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()'],
]

const sql=read('db/migrations/115_dev057_current_governance_inputs.sql','utf8').replaceAll('\r','')
const results={migration:hash(sql),before:[],after:[]}
const measure=async phase=>{
 for(const [label,statement,values] of cases){
  const t=performance.now()
  const rows=await q(phase==='after' && label.startsWith('fms-v')
      ? 'select * from orgmaster_core.'+(label==='fms-v4'?'current_directory_fms_v4()':'current_fms_authority_v2(NULL,true)') : statement,values)
  const ms=performance.now()-t
  const data=rows.map(({observed_at,...rest})=>JSON.stringify(rest)).sort()
  const item={label,ms,rows:rows[0]?.directory?.users.length??rows.length,hash:hash(JSON.stringify(data))}
  results[phase].push(item)
  console.log(phase,label,item.rows,Math.round(ms))
 }
}
await q("LOAD 'auto_explain'")
await q('BEGIN ISOLATION LEVEL REPEATABLE READ')
try{
 await measure('before')
 results.baselinePlans=await capturePlans(c,cases.slice(0,8))
 await q(unwrapMigrationTransaction(sql))
 await q('RESET ROLE')
 await q("SET LOCAL statement_timeout='30s'")
 await measure('after')
 for(const [index,item] of results.after.entries())assert.equal(item.hash,results.before[index].hash,item.label)
 results.plans=await capturePlans(c,cases.slice(0,8))
 await q(install?'COMMIT':'ROLLBACK')
 results.equal=true
}finally{
 if (!results.equal) await q('ROLLBACK')
 write(output,JSON.stringify(results,null,2),{flag:'wx'})
}
}


export async function measureGrowth(handle,b,output,rounds=2) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
  const admin=handle.client
  const target=(await admin.query('select current_database() db,inet_server_port() port')).rows[0]
  assert.equal(target.db,handle.databaseName)
  assert.equal(target.port,handle.port)
  const runs=[]
  let reference
  for(const group of ['base','history','users']) {
    await admin.query('BEGIN')
    const record={group,samples:[]}
    runs.push(record)
    try{
      if (group!=='base') await grow(admin,group)
      const stats=await admin.query(`SELECT jsonb_array_length(payload->'publishedVersions')-1 AS history,
        (SELECT count(*)::int FROM orgmaster_core.current_identity_links_v1) links,
        (SELECT count(*)::int FROM orgmaster_core.principal_owners_v2) owners
        FROM orgmaster_core.persistence_artifacts WHERE artifact_kind='governance'
          AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`)
      Object.assign(record,stats.rows[0])
      if(group==='history') assert.equal(record.history,10*runs[0].history)
      if(group==='users') assert.equal(record.owners,runs[0].owners+2040)
      for (let i=0;i<=rounds;i++){
        const start=performance.now()
        const rows=(await admin.query('select * from orgmaster_contract.read_orgmaster_session_principals_for_identity_v1($1,$2)',[b.identityIssuer,b.identitySubject])).rows
        const ms=performance.now()-start
        assert.equal(rows.length,1)
        reference??=rows
        assert.deepEqual(rows,reference)
        if(i)record.samples.push(ms)
        else record.first=ms
      }
      const directory=await admin.query("select jsonb_array_length(orgmaster_core.read_user_directory_v2($1,'ai-pdm')->'users') rows",[b.actor])
      record.directory=directory.rows[0].rows
      assert.equal(record.directory,group==='users'?2550:510)
      record.pass=true
    }catch(e){record.error=e.code??e.name;console.log(group,record.error,e.message.slice(0,100))}
    finally{await admin.query('ROLLBACK')}
  }
  write(output,JSON.stringify(runs,null,2),{flag:'wx'})
  assert.ok(runs.every(r=>r.pass))
}

// Reuse the growth population without enabling admission or replacing a
// provider pair. The caller owns the transaction on this disposable cluster.
export async function addConcurrentLoginEmployees(handle) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
  const [target]=(await handle.client.query('select current_database() db,inet_server_port() port')).rows
  assert.equal(target.db,handle.databaseName)
  assert.equal(target.port,handle.port)
  const authority=await handle.client.query('SELECT admission_enabled FROM orgmaster_core.managed_identity_admission_authority WHERE singleton')
  assert.equal(authority.rows[0]?.admission_enabled,true)
  await grow(handle.client,'concurrent')
  // DEV-015 initializes the epoch only for a complete, unambiguous provider
  // history. Use the managed reservation trigger on these ten new pairs.
  const pairs=await handle.client.query(`INSERT INTO orgmaster_core.principal_identity_reservations(
      principal_issuer,principal_subject,employee_id,first_seen_at,source_kind,source_revision,principal_id)
    SELECT auth_issuer,auth_subject,employee_id,bound_at,'managed','managed:'||identity_record_id::text,principal_id
    FROM orgmaster_core.managed_daily_identities
    WHERE employee_id=ANY($1::text[]) AND auth_issuer='https://securetoken.google.com/isolated-native-project'`,
    [Array.from({length:10},(_,i)=>'scaled-employee-'+(500+i))])
  assert.equal(pairs.rowCount,10)
}

async function grow(admin,group,publish) {
  const policyWhere="artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)"
  const authority=await admin.query('SELECT admission_enabled FROM orgmaster_core.managed_identity_admission_authority WHERE singleton')
  assert.equal(authority.rows[0]?.admission_enabled,true,'Growth must not change admission policy')
  let document=(await admin.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE '+policyWhere)).rows[0].payload
  const active=document.publishedVersions.find(v=>v.id===document.activePolicyVersionId)
  const publication=publish?structuredClone(active):active
  if (group==='users'||group==='concurrent') {
  const version=(await admin.query(`SELECT artifact_key,payload FROM orgmaster_core.persistence_artifacts WHERE batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton) AND artifact_kind='workspace-version' AND artifact_key='orgmaster-versions/'||(SELECT payload->>'currentVersionId' FROM orgmaster_core.persistence_artifacts WHERE artifact_kind='workspace-manifest' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton))||'.json'`)).rows[0]
  const identity=publication.policy.identityLinks.find(v=>v.principalId==='principal-legacy')
  assert.ok(identity)
  const seedEmployee=version.payload.state.employees.find(v=>v.id==='employee-legacy')
  const count=group==='concurrent'?10:2040, last=499+count
  const employees=Array.from({length:count},(_,i)=>{const n=i+500;return {...seedEmployee,id:'scaled-employee-'+n,name:'隔離員工'+n,status:'active'}})
  const principal=n=>'principal-managed:00000000-0000-4000-8000-'+String(n).padStart(12,'0')
  version.payload.state.employees.push(...employees)
  const alias=group==='concurrent'?1:0
  for(let n=500;n<=last;n++){
    const id=`scaled-link-${n}-${alias}`
    publication.policy.identityLinks.push({...identity,id,principalId:principal(n),employeeId:'scaled-employee-'+n,
      issuer:alias===0?'https://accounts.google.com':'https://securetoken.google.com/isolated-native-project',subject:`scaled-subject-${n}-${alias}`})
    publication.policy.principalAdmissions.push({id:'scaled-admission-'+n+'-'+alias,identityLinkId:id,accountType:'human_personal',status:'active'})
  }
    await admin.query(`INSERT INTO orgmaster_core.principal_ownership_reservations SELECT 'principal-managed:00000000-0000-4000-8000-'||lpad(n::text,12,'0'),'scaled-employee-'||n,'human_personal',clock_timestamp(),'isolated-500' FROM generate_series(500,${last}) n;
      INSERT INTO orgmaster_core.principal_subjects_v2 SELECT CASE WHEN alias=0 THEN 'https://accounts.google.com' ELSE 'https://securetoken.google.com/isolated-native-project' END,'scaled-subject-'||n||'-'||alias,'principal-managed:00000000-0000-4000-8000-'||lpad(n::text,12,'0'),'employee','scaled-employee-'||n,clock_timestamp(),'isolated-500' FROM generate_series(500,${last}) n CROSS JOIN generate_series(${alias},1) alias;
      INSERT INTO orgmaster_core.managed_daily_identities(identity_record_id,employee_id,principal_id,directory_customer_id,directory_user_id,last_verified_primary_email,auth_issuer,auth_subject,bound_at,link_state,admission_revision,admission_changed_at,created_by,updated_by)
      SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'scaled-employee-'||n,'principal-managed:00000000-0000-4000-8000-'||lpad(n::text,12,'0'),'isolated-500','scaled-subject-'||n||'-0','scaled-'||n||'@example.invalid','https://securetoken.google.com/isolated-native-project','scaled-subject-'||n||'-1',CURRENT_TIMESTAMP,'active',1,CURRENT_TIMESTAMP,'isolated-500','isolated-500' FROM generate_series(500,${last}) n;
      INSERT INTO orgmaster_core.managed_identity_observations(identity_record_id,primary_email,directory_state,adapter_outcome,trusted_observed_at,last_attempt_at,freshness)
      SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'scaled-'||n||'@example.invalid','present','success',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,'fresh' FROM generate_series(500,${last}) n;`)
    await admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE artifact_key=$2 AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)',[JSON.stringify(version.payload),version.artifact_key])
  }
  if(publish)document=publish(document,publication)
  if(group==='history'){
    const prior=document.publishedVersions.filter(v=>v.id!==document.activePolicyVersionId)
    for(let i=0;i<9;i++)for(const v of prior)document.publishedVersions.push({...v,id:'history-'+i+'-'+v.id})
  }
  const save=()=>admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1,canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE '+policyWhere,[JSON.stringify(document)])
  if(group!=='history'||!publish){await save();return}
  // Only building the synthetic 290-version document (about 74 MB) and
  // its original canonical digest. Never carry this timeout into ANALYZE,
  // owner commands, runtime connections, login or any measured statement.
  const timeout=async()=>(await admin.query('SHOW statement_timeout')).rows[0].statement_timeout
  const previous=await timeout()
  const started=performance.now()
  await admin.query('SAVEPOINT history_fixture')
  try{
    await admin.query("SET LOCAL statement_timeout='120s'")
    const {rowCount}=await save()
    assert.equal(rowCount,1)
    await admin.query("SELECT set_config('statement_timeout',$1,true)",[previous])
  }catch(error){
    await admin.query('ROLLBACK TO history_fixture')
    assert.equal(await timeout(),previous)
    throw error
  }
  const restored=await timeout()
  assert.equal(restored,previous)
  await admin.query('RELEASE history_fixture')
  return {previous,buildLimitMs:120000,restored,buildMs:Math.round(performance.now()-started)}
}

// Count actual nested scans without persisting actor JSON or bind parameters.
async function capturePlans(client,cases,detail=false) {
  const plans=[]
  let totals
  function notice(event) {
    const start=event.message.indexOf('{')
    if(start<0)return
    let record
    try{record=JSON.parse(event.message.slice(start))}catch{return}
    const plan=record.Plan
    if(!plan)return
    // Capture names and counters only. Query text, conditions, parameters and
    // PostgreSQL's raw context can contain identity and authentication data.
    const context=[...new Set((event.where??'').match(/\b[a-z_0-9]+_v[0-9]+(?=\()/gi)??[])]
    const sources=[...new Set((record['Query Text']??'').match(/\borgmaster_(?:core|contract)\.[a-z_0-9]+/gi)??[])]
    const scans=[]
    function walk(node) {
      const rows=node['Actual Loops']*(node['Actual Rows']+(node['Rows Removed by Filter']??0))
      if(node['Relation Name']){
        const key=node['Relation Name']+' / '+node['Node Type']
        totals.scans[key]=(totals.scans[key]??0)+rows
      }
      if(detail && node['Rows Removed by Join Filter']>0) {
        const discarded = node['Actual Loops']*node['Rows Removed by Join Filter']
        if(discarded>1000)scans.push({name:'join',type:node['Node Type'],discarded,rows,loops:node['Actual Loops']})
      }
      if(detail && (node['Relation Name'] || node['Node Type']==='Function Scan') && node['Actual Loops']>0) {
        const scan={name:node['Relation Name']??node['Function Name'],type:node['Node Type'],rows,loops:node['Actual Loops'],
          index:node['Index Name'],hits:node['Shared Hit Blocks'],reads:node['Shared Read Blocks']}
        if(scan.name==='persistence_artifacts') {
          const predicate=[node['Index Cond'],node.Filter,node['Recheck Cond']].join(' ')
          scan.kind=/workspace-manifest|orgmaster-workspace/.test(predicate)?'manifest'
            :/workspace-version|orgmaster-versions/.test(predicate)?'workspace-version'
            :/governance/.test(predicate)?'governance':'unknown'
        }
        scans.push(scan)
      }
      if(node['Node Type']==='Function Scan') totals.functionRows+=rows
      for(const child of node.Plans??[])walk(child)
    }
    walk(plan)
    totals.statements++
    // The final notice is the inclusive outer statement, never add nested I/O.
    totals.tempWritten=plan['Temp Written Blocks']
    totals.tempRead=plan['Temp Read Blocks']
    totals.sharedHits=plan['Shared Hit Blocks']
    totals.ms=Number(event.message.slice(0,start).match(/([\d.]+) ms/)?.[1])
    if(detail && scans.length) totals.nested.push({context,sources,scans,inclusiveMs:totals.ms,tempWritten:totals.tempWritten})
  }
  await client.query(`SET LOCAL auto_explain.log_analyze=on; SET LOCAL auto_explain.log_timing=off;
    SET LOCAL auto_explain.log_buffers=on; SET LOCAL auto_explain.log_format='json';
    SET LOCAL auto_explain.log_nested_statements=on; SET LOCAL auto_explain.log_level='notice';
    SET LOCAL client_min_messages='notice'; SET LOCAL auto_explain.log_min_duration=0`)
  if(detail)await client.query('SET LOCAL auto_explain.log_verbose=on; SET LOCAL auto_explain.log_parameter_max_length=0')
  client.on('notice',notice)
  try {
    for(const [label,sql,args] of cases){
      totals={label,statements:0,scans:{},functionRows:0,...detail?{nested:[]}:{}}
      if(detail) {
        // auto_explain only reports nested statements for some drivers.
        // Take the inclusive totals from an explicit outer EXPLAIN.
        const result=await client.query('EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) '+sql,args)
        const outer=result.rows[0]['QUERY PLAN'][0]
        totals.ms=outer['Execution Time']
        totals.tempWritten=outer.Plan['Temp Written Blocks']
        totals.tempRead=outer.Plan['Temp Read Blocks']
        totals.sharedHits=outer.Plan['Shared Hit Blocks']
      }else await client.query(sql,args)
      assert.ok(totals.statements>0)
      plans.push(totals)
    }
  }finally{
    client.off('notice',notice)
    await client.query('SET LOCAL auto_explain.log_min_duration=-1').catch(()=>{})
  }
  return plans
}

// Prepared once per database. The browser runs with the original runtime
// roles and no auto_explain. Only the separate profile run traces nested SQL.
export async function prepareJourneyGroup(handle,client,database,group,b,publish,profile) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(database,/^dev014_[a-f0-9]{20}$/)
  assert.ok(['base','history','users'].includes(group))
  const [actual]=(await client.query("SELECT current_database() db,inet_server_port() port,current_setting('data_directory') root")).rows
  assert.equal(actual.db,database)
  assert.equal(actual.port,handle.port)
  assert.equal(resolve(actual.root),resolve(handle.taskRoot,'cluster'))
  assert.equal(resolve(actual.root),resolve(handle.dataRoot))
  if(profile) await client.query("LOAD 'auto_explain'")
  await client.query('BEGIN')
  try {
    const historyFixture=await grow(client,group,publish)
    await client.query('ANALYZE')
    const [stats]=(await client.query(`SELECT jsonb_array_length(a.payload->'publishedVersions')-1 AS history,
      octet_length(a.payload::text) AS "governanceBytes",octet_length(i.login_payload::text) AS "loginBytes",
      (SELECT count(*)::int FROM orgmaster_core.current_identity_links_v1) links,
      (SELECT count(*)::int FROM orgmaster_core.principal_owners_v2) owners,
      (SELECT count(*)::int FROM orgmaster_core.v_current_workspace_employees_v1) employees
      FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.current_governance_input_v1 i
        ON i.batch_id=a.batch_id AND i.artifact_key=a.artifact_key
      WHERE a.artifact_kind='governance' AND a.batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)`)).rows
    assert.equal(stats.history,group==='history'?290:29)
    assert.equal(stats.owners,group==='users'?2550:510)
    assert.equal(stats.links,group==='users'?2541:501)
    assert.equal(stats.employees,group==='users'?2546:506)
    const pair=[b.identityIssuer,b.identitySubject]
    const queries=[
      ['pair','SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1($1,$2)',pair],
      ['portal-mapping',`SELECT * FROM orgmaster_contract.v_active_principal_mappings_v1
        WHERE principal_issuer=$1 AND principal_subject=$2 ORDER BY mapping_version DESC FETCH FIRST 2 ROWS ONLY`,pair],
      ['portal-target','SELECT * FROM orgmaster_contract.read_portal_orgmaster_visibility_v1($1,$2)',pair],
      ['root','SELECT * FROM orgmaster_contract.v_platform_administrator_grants_v1 WHERE principal_id=$1 AND employee_id=$2',[b.principalId,b.employeeId]],
    ]
    const hashes={}
    for(const [label,sql,args] of queries) {
      const {rows}=await client.query(sql,args)
      assert.equal(rows.length,1,label)
      assert.ok(label==='portal-target'?rows[0].application_id==='orgmaster'
        :rows[0].principal_id===b.principalId && rows[0].employee_id===b.employeeId,label)
      hashes[label]=createHash('sha256').update(JSON.stringify(rows)).digest('hex')
    }
    let comparison
    if(profile) {
      const actor=await profile()
      const directories=[null,'ai-pdm','orgmaster','financial-management-system','projed'].map(app=>['users-'+(app??'all'),
        'SELECT orgmaster_core.read_user_directory_v2($1,$2) AS directory',[actor,app]])
      const snapshot=async()=> {
        const records=[]
        for(const [label,sql,args] of directories) {
          const start=performance.now()
          const {directory}= (await client.query(sql,args)).rows[0]
          assert.ok(directory.systems.every(s=>s.state==='READY'))
          if(label==='users-all'||label==='users-ai-pdm')assert.equal(directory.users.length,stats.owners)
          records.push({label,ms:performance.now()-start,rows:directory.users.length,
            hash:createHash('sha256').update(JSON.stringify(directory)).digest('hex')})
        }
        return records
      }
      const before=await snapshot()
      await client.query(unwrapMigrationTransaction(read('db/migrations/117_dev057_current_governance_read.sql','utf8')))
      await client.query('RESET ROLE')
      const after=await snapshot()
      assert.deepEqual(after.map(r=>r.hash),before.map(r=>r.hash),'Directory drift')
      const targetIds=(await client.query(`SELECT principal_id FROM orgmaster_core.principal_owners_v2 WHERE account_type<>'service' ORDER BY principal_id`)).rows.map(row=>row.principal_id)
      const batch='SELECT * FROM orgmaster_contract.read_principal_employee_relationships_v1($1::text[]) ORDER BY principal_id'
      const mixed=[targetIds[0],targetIds.at(-1),null,targetIds[0],'','dev057-absent']
      const scope=async()=>{
        const data=[]
        for (const ids of [targetIds,mixed,[],null]) {
          const {rows}=await client.query(batch,[ids])
          assert.deepEqual(rows.map(r=>r.principal_id).sort(),[...new Set((ids??[]).filter(Boolean))].sort())
          data.push({rows:rows.length,hash:createHash('sha256').update(JSON.stringify(rows)).digest('hex')})
        }
        return data
      }
      const relationships=await scope()
      const tests=[['relationships',batch,[targetIds]],['scoped-maps',
        'SELECT * FROM orgmaster_core.read_employee_mapping_candidates_batch_v1($1::text[],CURRENT_TIMESTAMP,false)',[targetIds]]]
      const priorPlans=await capturePlans(client,tests,true)
      await client.query(unwrapMigrationTransaction(read('db/migrations/118_dev057_directory_batch_assembly.sql','utf8')))
      await client.query('RESET ROLE')
      const assembled=await snapshot()
      assert.deepEqual(assembled.map(r=>r.hash),after.map(r=>r.hash),'Directory assembly drift')
      const finalRelationships=await scope()
      assert.deepEqual(finalRelationships,relationships,'Employee relationship drift')
      const priorIdentityPlans=await capturePlans(client,queries,true)
      await client.query(unwrapMigrationTransaction(read('db/migrations/119_dev057_identity_scoped_mappings.sql','utf8')))
      await client.query('RESET ROLE')
      queries[1][1]=`SELECT * FROM orgmaster_contract.read_active_principal_mappings_for_identity_v1($1,$2)
        WHERE NOT EXISTS (SELECT 1 FROM orgmaster_contract.v_active_principal_mappings_v1 LIMIT 0)
        ORDER BY mapping_version DESC FETCH FIRST 2 ROWS ONLY`
      for(const [label,sql,args] of queries) {
        const {rows}=await client.query(sql,args)
        assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),hashes[label],label+' identity drift')
      }
      const adminProjection=async()=> {
        const full=(await client.query(`SELECT principal_id,employee_id,application_id FROM
          orgmaster_core.read_portal_application_admin_for_principal_v1($1) ORDER BY 1,2,3`,[b.principalId])).rows
        const compact=(await client.query(`SELECT grant_payload->>'principalId' principal_id,
          grant_payload->>'employeeId' employee_id,grant_payload->>'applicationId' application_id
          FROM orgmaster_core.current_session_admin_v1($1) WHERE grant_payload->>'roleCode'='application_system_admin'
          ORDER BY 1,2,3`,[b.principalId])).rows
        assert.ok(full.length>0)
        assert.equal(JSON.stringify(full)===JSON.stringify(compact),true,'Administrator projection mismatch')
        return createHash('sha256').update(JSON.stringify(full)).digest('hex')
      }
      const authority=await adminProjection()
      const priorDirectoryPlans=await capturePlans(client,directories.slice(0,2),true)
      await client.query(unwrapMigrationTransaction(read('db/migrations/120_dev057_directory_relationship_reuse.sql','utf8')))
      await client.query('RESET ROLE')
      assert.equal(await adminProjection(),authority,'Administrator authority drift')
      const legacy=await snapshot()
      assert.deepEqual(legacy.map(r=>r.hash),assembled.map(r=>r.hash),'Legacy directory drift')
      const reused=[]
      const originals=(await client.query(batch,[targetIds])).rows
      const normalize=list=>list.map(({contract_version,principal_id,employee_id,status,relationship_source,observed_at})=>
        [contract_version,principal_id,employee_id,status,relationship_source,new Date(observed_at).toISOString()])
        .sort((a,b)=>a[1].localeCompare(b[1]))
      const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
      for(const [index,[label,sql,args]] of directories.entries()) {
        args[0]={...actor,includeEmployeeRelationships:true}
        const start=performance.now()
        const {_employeeRelationships:linked,...directory}=(await client.query(sql,args)).rows[0].directory
        const ms=performance.now()-start
        assert.equal(hash(directory),assembled[index].hash,label+' directory reuse drift')
        if(label==='users-projed')assert.equal(linked,undefined)
        else assert.equal(hash(normalize(linked)),hash(normalize(originals)),label+' relationship drift')
        reused.push({label,ms,rows:directory.users.length,hash:hash(directory),linked:linked?.length,
          relationshipHash:linked?hash(normalize(linked)):undefined})
      }
      assert.deepEqual(await scope(),relationships,'Shared read relationship drift')
      const [,reader,params]=directories[1]
      await client.query('SAVEPOINT runtime_acl')
      await client.query('SET LOCAL ROLE jenfu_orgmaster_runtime')
      const runtime=(await client.query(reader,params)).rows[0].directory
      assert.equal(hash(normalize(runtime._employeeRelationships)),hash(normalize(originals)))
      await client.query('SAVEPOINT invalid_actor')
      await assert.rejects(client.query(reader,[{...params[0],principalId:'dev057-denied'},params[1]]),
        e=>e.message==='IDENTITY_CONTEXT_REQUIRED')
      await client.query('ROLLBACK TO invalid_actor')
      await client.query('RESET ROLE')
      await client.query('REVOKE EXECUTE ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) FROM jenfu_orgmaster_runtime')
      await client.query('SET LOCAL ROLE jenfu_orgmaster_runtime')
      const revoked=(await client.query(reader,params)).rows[0].directory
      assert.equal(revoked._employeeRelationships,undefined)
      assert.equal(hash(revoked),assembled[1].hash)
      await client.query('ROLLBACK TO runtime_acl')
      for(const [label,sql,args] of queries) {
        assert.equal(hash((await client.query(sql,args)).rows),hashes[label],label+' 120 drift')
      }
      comparison={before,after,assembled,relationships,finalRelationships,priorPlans,priorIdentityPlans,priorDirectoryPlans,legacy,reused,authority,invalidActorDenied:true,revokedBatchWithheld:true}
      // Same transaction, native 120 rows first. pg JSON preserves all timestamp
      // digits, nulls and duplicate rows. Only the companion set is unordered.
      const portal=[
        ['portal-list','SELECT * FROM orgmaster_contract.read_portal_principal_visibility_v1($1,$2,$3)',[b.principalId,...pair]],
        ...['ai-pdm','financial-management-system','grease-trap'].map(app=>['target-'+app,
          'SELECT * FROM orgmaster_contract.read_portal_target_visibility_v1($1,$2)',[b.principalId,app]]),
        ['state','SELECT * FROM orgmaster_contract.read_administration_state_v1()',[]],
        ['accounts','SELECT * FROM orgmaster_core.read_ai_pdm_principal_accounts_v1($1,NULL,NULL,false)',[b.principalId]],
      ]
      const native=[...queries,...portal,
        ['root-grants','SELECT * FROM orgmaster_contract.v_platform_administrator_grants_v1',[]],
        ['app-grants','SELECT * FROM orgmaster_contract.v_application_administrator_grants_v1',[]],
        ['effective','SELECT * FROM orgmaster_core.v_effective_administrative_grants_v1',[]],
        ['pdm-v6','SELECT * FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()',[]],
        ['pdm-v4','SELECT * FROM orgmaster_core.read_portal_pdm_v4_for_principal_v1($1)',[b.principalId]],
        ['ordinary','SELECT * FROM orgmaster_core.read_portal_ordinary_for_principal_v1($1)',[b.principalId]],
        ['publication','SELECT orgmaster_core.read_administration_publication_v1() active',[]]]
      const nativeRows=async()=>{
        const result=[]
        for(const [label,sql,args] of native){
          const {rows}=await client.query('SELECT to_jsonb(t)::text AS tuple FROM ('+sql+') t',args)
          result.push({label,count:rows.length,hash:hash(rows.map(r=>r.tuple).sort())})
        }
        return result
      }
      const timed=[...queries,...portal,...directories.slice(0,2)]
      const measure=async()=>{
        const times={}
        for(let n=0;n<6;n++)for(const [label,sql,args] of (n%2?[...timed].reverse():timed)){
          const start=performance.now()
          const {rows}=await client.query(sql,args)
          ;(times[label]??=[]).push(Number((performance.now()-start).toFixed(3)))
          if(label.startsWith('users-'))assert.equal(rows[0].directory.users.length,stats.owners)
        }
        return times
      }
      const prior=await measure()
      const originals120=await nativeRows()
      const priorPlans120=await capturePlans(client,timed,true)
      await client.query(unwrapMigrationTransaction(read('db/migrations/121_dev057_login_publication_inputs.sql','utf8')))
      await client.query('RESET ROLE')
      const current=await measure()
      const native121=await nativeRows()
      assert.deepEqual(native121,originals120,'121 native contract drift')
      assert.equal(await adminProjection(),authority)
      const [sizes]=(await client.query(`SELECT octet_length(payload::text) AS full_bytes,
        octet_length(login_payload::text) AS login_bytes FROM orgmaster_core.current_governance_input_v1`)).rows
      stats.loginBytes=sizes.login_bytes
      for(const [index,[label,sql,args]] of directories.entries()){
        const {_employeeRelationships:linked,...directory}=(await client.query(sql,args)).rows[0].directory
        assert.equal(hash(directory),reused[index].hash,label+' 121 directory drift')
        assert.equal(linked && hash(normalize(linked)),reused[index].relationshipHash,label+' 121 relationships drift')
      }
      assert.deepEqual(await scope(),relationships,'121 batch relationships drift')
      comparison.loginInputs={prior,current,originals120,native121,priorPlans120,sizes}
      queries.push(...portal,...directories.slice(0,2),...tests)
    }
    // Compare every original version with its own document's active ID.
    // Read the source ID once, not by detoasting 74 MB for every array row.
    const [projection]=(await client.query(`WITH source AS MATERIALIZED (
      SELECT payload,canonical_sha256,payload->>'activePolicyVersionId' AS active_id
      FROM orgmaster_core.persistence_artifacts WHERE artifact_key='orgmaster-governance.v3.json'
        AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton))
      SELECT c.revision=trim(a.canonical_sha256) AS revision,
      (a.payload-'publishedVersions')=(c.document-'publishedVersions') AS preserved,
      jsonb_array_length(c.document->'publishedVersions') AS versions,octet_length(c.document::text) AS bytes,
      (SELECT jsonb_agg(v) FROM jsonb_array_elements(a.payload->'publishedVersions') v WHERE v->>'id'=a.active_id)
      =(SELECT jsonb_agg(v) FROM jsonb_array_elements(c.document->'publishedVersions') v WHERE v->>'id'=c.document->>'activePolicyVersionId') AS active
      FROM orgmaster_core.read_current_governance_document_v1() c CROSS JOIN source a`)).rows
    assert.ok(projection.revision && projection.preserved && projection.active && [1,2].includes(projection.versions))
    const plans=profile?await capturePlans(client,queries,true):undefined
    await client.query(profile?'ROLLBACK':'COMMIT')
    return {group,database,...stats,historyFixture,hashes,plans,projection,comparison}
  }catch(error){
    await client.query('ROLLBACK')
    throw error
  }
}
