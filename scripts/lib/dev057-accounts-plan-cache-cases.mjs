import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const signature='orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'
const aggregate=`SELECT principal_id AS "principalId",min(employee_id) AS "employeeId",min(account_type) AS "accountType",'active' AS status FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE employee_status='active' AND account_type IN('human_personal','human_privileged') GROUP BY principal_id HAVING count(DISTINCT employee_id)=1 AND count(DISTINCT account_type)=1`
const role='orgmaster-prod-runtime@jenfu-platform-prod.iam'
const ordered=rows=>rows.map(row=>JSON.stringify(row,Object.keys(row).sort())).sort()
export async function verifyAccountsPlanCache(fixture){
 const {admin,handle,connect,check}=fixture,principal=fixture.human?.principalId??fixture.actor.principalId
 assert.equal(handle.targetClass,'task-owned-local');assert.equal(handle.host,'127.0.0.1')
 const facts=async()=> (await admin.query(`SELECT pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.proconfig configuration,p.prosecdef security_definer,p.provolatile volatility FROM pg_proc p WHERE p.oid=$1::regprocedure`,[signature])).rows[0]
 const before=await facts(),beforeConfigs=before.configuration??[]
 assert.ok(!beforeConfigs.some(value=>value.startsWith('plan_cache_mode=')))
 const oracle=await connect(role);let originalRows,originalList,originalPoint
 try{
  assert.equal((await oracle.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')
  originalRows=(await oracle.query('SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1')).rows
  originalList=(await oracle.query(aggregate)).rows
  originalPoint=(await oracle.query('SELECT * FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)',[principal])).rows
 }finally{await oracle.end()}
 assert.ok(originalRows.length>=1000);assert.ok(originalList.length>=500)
 const continuityOracle=await connect(role);let originalState
 try{originalState=(await continuityOracle.query('SELECT * FROM orgmaster_contract.read_administration_state_v1()')).rows}finally{await continuityOracle.end()}
 const warm=async(db)=>{for(let n=0;n<8;n++)await db.query('SELECT count(*) FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)',[principal])}
 await check('109 pre-change default runtime records bounded point-warmed bulk behavior without changing the eligible list',async()=>{
  const db=await connect(role)
  try{
   await db.query('BEGIN READ ONLY');await db.query("SET LOCAL statement_timeout='3s'")
   assert.equal((await db.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')
   await warm(db);const started=performance.now()
   let reproduced=false
   try{assert.deepEqual(ordered((await db.query(aggregate)).rows),ordered(originalList))}catch(error){if(error.code!=='57014')throw error;reproduced=true}
   console.log(JSON.stringify({check:'109-predecessor-point-warmed-all',elapsedMs:performance.now()-started,timeoutReproduced:reproduced,timeoutMs:3000,sharedReproduction:'separate same-runtime eight-point prefix 30009ms cancellation vs force_custom 661ms'}))
  }finally{await db.query('ROLLBACK').catch(()=>{});await db.end()}
 })
 const bytes=await readFile(new URL('../../db/migrations/109_dev057_accounts_function_plan_cache.sql',import.meta.url),'utf8')
 await check('109 changes only evidenced evaluator local plan mode and retains body owner ACL security and other config',async()=>{
  await admin.query(bytes)
  const after=await facts(),setting=" SET plan_cache_mode TO 'force_custom_plan'\n"
  assert.equal(after.definition.split(setting).length,2)
  assert.equal(after.definition.replace(setting,''),before.definition)
  assert.deepEqual({...after,definition:undefined,configuration:undefined},{...before,definition:undefined,configuration:undefined})
  assert.deepEqual(after.configuration,[...beforeConfigs,'plan_cache_mode=force_custom_plan'])
 })
 await check('109 default runtime point then all keeps the full eligible list raw tuples and unknown Principal denial',async()=>{
  const db=await connect(role)
  try{
   await db.query('BEGIN READ ONLY');assert.equal((await db.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')
   await warm(db);const started=performance.now(),all=(await db.query(aggregate)).rows
   assert.deepEqual(ordered(all),ordered(originalList))
   const mixed=[]
   for(let round=0;round<3;round++){await warm(db);const nextStart=performance.now();const next=(await db.query(aggregate)).rows;assert.deepEqual(ordered(next),ordered(originalList));mixed.push({round:round+1,elapsedMs:performance.now()-nextStart,rows:next.length})}
   assert.deepEqual(ordered((await db.query('SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1')).rows),ordered(originalRows))
   assert.deepEqual(ordered((await db.query('SELECT * FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)',[principal])).rows),ordered(originalPoint))
   assert.deepEqual((await db.query('SELECT * FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)',['no-such-109-principal'])).rows,[])
   await db.query('SET LOCAL plan_cache_mode=force_generic_plan');await warm(db)
   assert.deepEqual(ordered((await db.query(aggregate)).rows),ordered(originalList))
   assert.equal((await db.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'force_generic_plan')
   await db.query('SET LOCAL plan_cache_mode=auto')
   assert.equal((await db.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')
   console.log(JSON.stringify({check:'109-default-runtime-point-warmed-all',elapsedMs:performance.now()-started,eligiblePrincipals:all.length,mixedRounds:mixed,accountTuples:originalRows.length,globalPlanCacheMode:'auto',sourceSha256:createHash('sha256').update(bytes.replaceAll('\r\n','\n')).digest('hex')}))
  }finally{await db.query('ROLLBACK');await db.end()}
 })
 await check('109 point-warmed continuity caller retains its exact administration state',async()=>{
  const db=await connect(role)
  try{await db.query('BEGIN READ ONLY');await warm(db);for(let round=0;round<3;round++){const started=performance.now();assert.deepEqual(ordered((await db.query('SELECT * FROM orgmaster_contract.read_administration_state_v1()')).rows),ordered(originalState));console.log(JSON.stringify({check:'109-point-warmed-administration-state',round:round+1,elapsedMs:performance.now()-started}));await warm(db)}assert.equal((await db.query('SHOW plan_cache_mode')).rows[0].plan_cache_mode,'auto')}finally{await db.query('ROLLBACK');await db.end()}
  // The private assertion remains owner-only and exercises the same state rule.
  await admin.query('BEGIN READ ONLY');try{await warm(admin);await admin.query('SELECT orgmaster_core.assert_administration_continuity_v1()')}finally{await admin.query('ROLLBACK')}
 })
 await check('109 preserves private evaluator ACL and rejects unexpected config predecessor without writes',async()=>{
  const db=await connect(role)
  try{await assert.rejects(db.query('SELECT * FROM '+signature.split('(')[0]+'(NULL,NULL,NULL,true,CURRENT_TIMESTAMP,false)'),{code:'42501'})}finally{await db.end()}
  const expected=await facts()
  await assert.rejects(admin.query(bytes),/DEV057_ACCOUNTS_PLAN_PREDECESSOR_DRIFT/)
  await admin.query('ROLLBACK')
  assert.deepEqual(await facts(),expected)
 })
}
