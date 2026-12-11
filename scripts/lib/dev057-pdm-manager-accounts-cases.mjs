import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'

const signature='orgmaster_contract.ai_pdm_role_policy_manager_eligible_v2(text,text,text,text)'
const oldName='orgmaster_contract.ai_pdm_role_policy_manager_before_105'
const newName='orgmaster_contract.ai_pdm_role_policy_manager_eligible_v2'
const prior='FROM orgmaster_contract.v_active_principal_accounts_v1 typed'
const scoped='FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,p_issuer,p_subject,false) typed'
const managerSql=name=>'SELECT '+name+'($1,$2,$3,$4) eligible'
const parameterized=body=>body.replace(/\bp_principal\b/gu,()=>'$1').replace(/\bp_employee\b/gu,()=>'$2').replace(/\bp_issuer\b/gu,()=>'$3').replace(/\bp_subject\b/gu,()=>'$4')

export async function verifyScopedPdmManagerAccounts({admin,connect,handle,human,target,drain,check}){
 assert.equal(handle.targetClass,'task-owned-local')
 assert.equal(handle.host,'127.0.0.1')
 const migration=await readFile(new URL('../../db/migrations/105_dev070_scoped_pdm_manager_accounts.sql',import.meta.url),'utf8')
 const sourceSha256=createHash('sha256').update(migration.replaceAll('\r\n','\n')).digest('hex')
 const facts=async()=> (await admin.query(`SELECT pg_get_functiondef(p.oid) definition,p.prosrc body,
  pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.prosecdef security_definer,p.proconfig configuration,
  p.provolatile volatility,p.proisstrict strict,p.proparallel parallel,p.proleakproof leakproof,
  p.prorettype::regtype::text return_type,pg_get_function_identity_arguments(p.oid) arguments
  FROM pg_proc p WHERE p.oid=$1::regprocedure`,[signature])).rows[0]
 const before=await facts()
 assert.equal(before.definition.split(prior).length-1,1)
 const clone=before.definition.replace(newName+'(',oldName+'(')
 assert.notEqual(clone,before.definition)
 await admin.query('SET ROLE jenfu_orgmaster_migrator')
 try {
  await admin.query(clone)
  await admin.query('REVOKE ALL ON FUNCTION '+oldName+'(text,text,text,text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION '+oldName+'(text,text,text,text) TO jenfu_ai_pdm_runtime')
 }finally{await admin.query('RESET ROLE')}
 const pdm=await connect('unified_pdm_runtime')
 const alias=(await admin.query('SELECT principal_issuer,principal_subject FROM orgmaster_core.read_ai_pdm_principal_accounts_v1($1,NULL,NULL,false)',[target.principalId])).rows[0]
 assert.ok(alias)
 const params=[target.principalId,target.employeeId,alias.principal_issuer,alias.principal_subject]
 const source=JSON.parse(await readFile(new URL('../../contracts/orgmaster-administration/v4/administrative-definitions.json',import.meta.url),'utf8'))
 const d=source.definitions.find(item=>item.applicationId==='ai-pdm')
 const binding={catalogVersion:d.definitionVersion,contentSha256:d.definitionSha256,stableRoleId:d.profileId,roleDefinitionHash:d.definitionSha256}
 const grantId=async()=>{
  const artifact=(await admin.query("SELECT payload FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.persistence_authority t ON t.active_batch_id=a.batch_id WHERE artifact_key='orgmaster-governance.v3.json'")).rows[0].payload
  return artifact.publishedVersions.find(v=>v.id===artifact.activePolicyVersionId).policy.administration.grants.find(g=>g.principalId===target.principalId&&g.applicationId==='ai-pdm'&&g.roleCode==='application_system_admin'&&g.status==='active')?.id
 }
 const appoint=async({from='2020-01-01T00:00:00.000Z',to=null}={})=>{
  const id=await grantId()
  await human.commit(await human.command(id?'replace_application_administrator':'grant_application_administrator',{grantId:id??null,
   target:{principalId:target.principalId,employeeId:target.employeeId,applicationId:'ai-pdm',validFrom:from,validTo:to},catalogBindings:{'ai-pdm':binding}}))
  await drain()
 }
 const paired=async(args,expected)=>{
  await pdm.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  try{
   const old=(await pdm.query(managerSql(oldName),args)).rows
   const current=(await pdm.query(managerSql(newName),args)).rows
   assert.deepEqual(current,old,'105 must match the literal pre-migration manager')
   assert.deepEqual(current,[{eligible:expected}])
  }finally{await pdm.query('ROLLBACK')}
 }
 const identityMigration=await readFile(new URL('../../db/migrations/106_dev070_scoped_administration_identity.sql',import.meta.url),'utf8')
 const identitySignatures=['orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)','orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)']
 const identityFacts=async()=> (await admin.query(`SELECT p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,
  pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.prosecdef security_definer,p.proconfig configuration,
  p.provolatile volatility,p.proisstrict strict,p.proparallel parallel FROM pg_proc p WHERE p.oid=ANY($1::regprocedure[]) ORDER BY 1`,[identitySignatures])).rows
 const identityBefore=await identityFacts()
 const normalCommand=employeeId=>human.command('grant_application_administrator',{target:{principalId:target.principalId,employeeId,applicationId:'ai-pdm',validFrom:'2020-01-01T00:00:00.000Z',validTo:null},catalogBindings:{'ai-pdm':binding}})
 const observeIdentity=async()=>{
  const observations={}
  for(const [name,change,employeeId] of [
   ['active',{},target.employeeId],['stale-epoch',{principalAuthEpoch:human.actor.principalAuthEpoch+1},target.employeeId],
   ['unknown-session',{sessionId:'00000000-0000-4000-8000-000000000106'},target.employeeId],
   ['wrong-authentication-time',{authenticatedAt:'2000-01-01T00:00:00.000Z'},target.employeeId],
   ['wrong-target-employee',{},'unrelated-employee']]){
   const command=await normalCommand(employeeId)
   await human.runtime.query('BEGIN')
   try{
    const receipt=(await human.runtime.query('SELECT orgmaster_core.apply_administration_command_v1($1::jsonb,$2::jsonb) receipt',[JSON.stringify(command),JSON.stringify({...human.actor,...change})])).rows[0].receipt
    observations[name]={result:receipt.result}
   }catch(error){observations[name]={error:error.code,message:error.message}}
   finally{await human.runtime.query('ROLLBACK')}
  }
  return observations
 }
 const identityOracle=await observeIdentity()
 await check('106 native session and target facts retain the pre-migration allow and deny oracle',async()=>{
  assert.deepEqual(identityOracle.active,{result:'applied'})
  for(const [name,value] of Object.entries(identityOracle))if(name!=='active')assert.ok(value.error,name+' must fail closed')
  await admin.query(identityMigration)
  const after=await identityFacts(),metadata=rows=>rows.map(({definition,...value})=>value)
  assert.deepEqual(metadata(after),metadata(identityBefore))
  for(const row of identityBefore){
   const expected=row.signature.startsWith('orgmaster_core.assert_')
    ?row.definition.replace('FROM orgmaster_contract.v_active_principal_accounts_v1 account','FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account')
    :row.definition.replace("FROM orgmaster_contract.v_active_principal_accounts_v1 account WHERE account.principal_id=target->>'principalId'","FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(target->>'principalId',NULL,NULL,false) account WHERE account.principal_id=target->>'principalId'")
   assert.notEqual(expected,row.definition)
   assert.equal(after.find(value=>value.signature===row.signature).definition,expected)
  }
  assert.deepEqual(await observeIdentity(),identityOracle)
  const acl=(await admin.query("SELECT has_function_privilege('jenfu_orgmaster_runtime','orgmaster_contract.read_ai_pdm_active_principal_accounts_v1(text)','EXECUTE') org,has_function_privilege('fms_runtime','orgmaster_contract.read_ai_pdm_active_principal_accounts_v1(text)','EXECUTE') fms,has_function_privilege('jenfu_orgmaster_runtime','orgmaster_core.read_ai_pdm_principal_accounts_v1(text,text,text,boolean)','EXECUTE') private")).rows[0]
  assert.deepEqual(acl,{org:true,fms:false,private:false})
  console.log(JSON.stringify({check:'administration-106',oracle:identityOracle,functionMetadataInvariant:true,sourceSha256:createHash('sha256').update(identityMigration.replaceAll('\r\n','\n')).digest('hex')}))
 })
 const plans=[]
 const plan=async(variant,body)=>{
  await admin.query('BEGIN READ ONLY')
  try{
   await admin.query("SET LOCAL ROLE jenfu_orgmaster_migrator; SET LOCAL jit=off; SET LOCAL statement_timeout='10s'")
   const value=(await admin.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+parameterized(body),params)).rows[0]['QUERY PLAN'][0]
   const nodes=[];const visit=node=>{if(node['Relation Name']||node['Function Name'])nodes.push({type:node['Node Type'],relation:node['Relation Name'],function:node['Function Name'],rows:node['Actual Rows'],loops:node['Actual Loops']});for(const child of node.Plans??[])visit(child)};visit(value.Plan)
   const summary={variant,executionMs:value['Execution Time'],planningMs:value['Planning Time'],rows:value.Plan['Actual Rows'],sharedHitBlocks:value.Plan['Shared Hit Blocks'],tempReadBlocks:value.Plan['Temp Read Blocks'],tempWrittenBlocks:value.Plan['Temp Written Blocks'],nodes}
   plans.push(summary);console.log(JSON.stringify({check:'pdm-manager-105-plan',...summary}))
  }finally{await admin.query('ROLLBACK')}
 }
 await check('105 baseline literal manager permits the native direct administrator',async()=>{
  await appoint()
  assert.deepEqual((await pdm.query(managerSql(newName),params)).rows,[{eligible:true}])
  await plan('literal-049',before.body)
 })
 await check('105 changes exactly the outer account source and retains function security metadata',async()=>{
  await admin.query(migration)
  const after=await facts()
  const metadata=({definition,body,...rest})=>rest
  assert.deepEqual(metadata(after),metadata(before))
  assert.equal(after.definition,before.definition.replace(prior,scoped))
  await plan('scoped-105',after.body)
 })
 await check('105 preserves exact positive, wrong alias/employee, unknown, null and empty predicate results',async()=>{
  await paired(params,true)
  for(const args of [[params[0],'wrong-employee',...params.slice(2)],['unknown-principal',...params.slice(1)],
   [...params.slice(0,2),'https://unrelated.invalid',params[3]],[...params.slice(0,3),'wrong-subject'],
   ...params.map((_value,index)=>params.map((value,i)=>i===index?null:value)),...params.map((_value,index)=>params.map((value,i)=>i===index?'':value))])await paired(args,false)
 })
 await check('105 preserves future and expired administrator denial, then restores current eligibility',async()=>{
  await appoint({to:'2021-01-01T00:00:00.000Z'});await paired(params,false)
  await appoint({from:'2099-01-01T00:00:00.000Z'});await paired(params,false)
  await appoint();await paired(params,true)
 })
 await check('105 preserves root-only denial and native administrative revoke',async()=>{
  const rootAlias=(await admin.query('SELECT principal_issuer,principal_subject FROM orgmaster_core.read_ai_pdm_principal_accounts_v1($1,NULL,NULL,false)',[human.principalId])).rows[0]
  await paired([human.principalId,human.employeeId,rootAlias.principal_issuer,rootAlias.principal_subject],false)
  await human.commit(await human.command('revoke_application_administrator',{grantId:await grantId()}));await drain();await paired(params,false)
 })
 await check('105 rejects a second apply and preserves the already-installed function',async()=>{
  const installed=await facts()
  try {await assert.rejects(admin.query(migration),/PDM_MANAGER_ACCOUNT_PREDECESSOR_DRIFT/)}finally{await admin.query('ROLLBACK')}
  assert.deepEqual(await facts(),installed)
 })
 console.log(JSON.stringify({check:'pdm-manager-105',sourceSha256,environment:'task-owned disposable PostgreSQL',oracle:'literal installed 049 function retained alongside 105',functionMetadataInvariant:true,plans,productionCpuConclusion:'NOT_MEASURED',sharedDatabaseMutation:false}))
}
