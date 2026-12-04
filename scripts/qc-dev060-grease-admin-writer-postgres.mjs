import assert from 'node:assert/strict'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { withAdministrationPostgresFixture,prepareAdministrationInitializationFixture,
 drainAdministrationFixtureEvents,createAdministrativeHumanFixture,createAdditionalAdministrationTargetFixture } from './lib/dev070-administration-postgres-fixture.mjs'
const args=process.argv.slice(2),option=name=>args[args.indexOf(name)+1]
const platformRoot=option('--platform-root'),greaseRoot=option('--grease-root')
assert(args.includes('--platform-root')&&path.isAbsolute(platformRoot??''));assert(args.includes('--grease-root')&&path.isAbsolute(greaseRoot??''))
const fixtureRoot=path.resolve('.codex-tmp/grease-admin-writer-fixtures');await mkdir(fixtureRoot,{recursive:true})
// The existing manager verifies and removes only its exact task-created tree.
process.env.TEMP=fixtureRoot;process.env.TMP=fixtureRoot
const adapter=await import(pathToFileURL(path.join(platformRoot,'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
const result={scope:'native owner commands + stored synthetic verified-session fixture; no provider/UI claim',cases:[],cleanup:'existing disposable PG manager owns exact cluster and port'}
try{
 await withAdministrationPostgresFixture(async fixture=>{
  const {admin,connect,handle}=fixture;result.database=handle.databaseName;result.port=handle.port
  await admin.query('CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE SCHEMA grease_trap_core; CREATE SCHEMA grease_trap_contract; GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator')
  for(const name of ['001_cases.sql','002_platform_sessions.sql','003_session_scope_audit.sql'])await admin.query(await readFile(path.join(greaseRoot,'db/migrations',name),'utf8'))
  for(const name of ['079_dev038_grease_trap_administrator.sql','080_dev070_administration_session_lifetime.sql','081_dev070_grease_trap_change_log.sql',
   '082_dev070_application_admin_full_compatibility.sql','083_dev070_scoped_administration_admission.sql','084_dev070_fms_scoped_lifecycle_targets.sql','085_dev070_platform_scoped_identity_reader_acl.sql',
   ...(args.includes('--forward')?['086_dev070_grease_admin_qualification_writer.sql']:[])])await admin.query(await readFile(path.join('db/migrations',name),'utf8'))
  const initialization=await prepareAdministrationInitializationFixture(fixture)
  await initialization.initialize()
  const platform=await connect('platform-prod-runtime@jenfu-platform-prod.iam'),dispatch=adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle})
  await drainAdministrationFixtureEvents(fixture,dispatch)
  await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:'principal-legacy'})
  const root=await createAdministrativeHumanFixture(fixture),person=await createAdditionalAdministrationTargetFixture(fixture)
  await drainAdministrationFixtureEvents(fixture,dispatch)
  await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId:person.principalId})
  const ordinary=await createAdministrativeHumanFixture(fixture,{principalId:person.principalId})
  await assert.rejects(ordinary.runtime.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,NULL)',[{...ordinary.actor,principalId:person.principalId}]),/GREASE_TRAP_ADMIN_REQUIRED/)
  result.cases.push('ordinary exact active Principal with a live session and no grease appointment remains denied')
  const definitions=JSON.parse(await readFile('contracts/orgmaster-administration/v4/administrative-definitions.json','utf8')).definitions
  const bindings=Object.fromEntries(definitions.map(d=>[d.applicationId,{catalogVersion:d.definitionVersion,contentSha256:d.definitionSha256,stableRoleId:d.profileId,roleDefinitionHash:d.definitionSha256}]))
  const appoint=async app=>{const command=await root.command('grant_application_administrator',{target:{principalId:person.principalId,employeeId:person.employeeId,applicationId:app,validFrom:'2026-01-01T00:00:00.000Z',validTo:null},catalogBindings:{[app]:bindings[app]}});const receipt=await root.commit(command);await drainAdministrationFixtureEvents(fixture,dispatch);return receipt}
  const grantReceipt=await appoint('grease-trap');result.grantCommandId=grantReceipt.commandId
  const human=await createAdministrativeHumanFixture(fixture,{principalId:person.principalId}),actor={...human.actor,principalId:person.principalId}
  const manage=async command=>(await human.runtime.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1::jsonb,$2::jsonb) result',[actor,command??null])).rows[0].result
  result.projection={root:(await admin.query('SELECT count(*)::int n FROM orgmaster_contract.v_platform_administrator_grants_v1 WHERE principal_id=$1',[person.principalId])).rows[0].n,
   legacy:(await admin.query("SELECT count(*)::int n FROM orgmaster_core.v_grease_trap_effective_roles_v1 WHERE principal_id=$1 AND assignment_role='administrator'",[person.principalId])).rows[0].n,
   current:(await admin.query("SELECT count(*)::int n FROM orgmaster_core.v_grease_trap_effective_roles_v2 WHERE principal_id=$1 AND assignment_role='administrator'",[person.principalId])).rows[0].n}
  assert.deepEqual(result.projection,{root:0,legacy:0,current:1})
  result.cases.push('normal owner grant and native lifecycle ACK; exact live restricted-runtime session; zero global/legacy grease administrator')
  const directory=await manage();assert.equal(directory.canAppointAdministrators,false)
  assert.equal(directory.administrators.find(row=>row.principalId===person.principalId).eligible,true)
  await human.runtime.query('SELECT orgmaster_core.read_grease_trap_changes_v1($1,0)',[actor])
  result.cases.push('exact generic grease App administrator reads effective directory and audited history')
  await assert.rejects(human.runtime.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,NULL)',[{...actor,principalAuthEpoch:actor.principalAuthEpoch+1}]),/IDENTITY_CONTEXT_REQUIRED/)
  result.cases.push('effective App role never bypasses the native session/epoch guard')
  const target=directory.users.find(row=>row.principalId===root.principalId);assert(target)
  const command={contractVersion:'orgmaster.grease-trap-command.v1',commandId:randomUUID(),principalId:target.principalId,employeeId:target.employeeId,
   expectedRevision:target.revision,status:'active',validFrom:'2026-01-01T00:00:00.000Z',validUntil:null,reason:'task disposable native App administrator qualification test'}
  await manage(command);await manage(command)
  await assert.rejects(manage({...command,commandId:randomUUID()}),/GREASE_TRAP_CONFLICT/)
  await assert.rejects(manage({...command,commandId:randomUUID(),assignmentRole:'administrator'}),/GREASE_TRAP_ADMIN_REQUIRED/)
  result.cases.push('normal user appointment and replay allowed; stale CAS and central administrator appointment denied')
  const publication=(await admin.query('SELECT orgmaster_core.read_administration_publication_v1() p')).rows[0].p
  const grant=publication.policy.administration.grants.find(g=>g.principalId===person.principalId&&g.applicationId==='grease-trap'&&g.status==='active');assert(grant)
  await root.commit(await root.command('revoke_application_administrator',{grantId:grant.id,catalogBindings:{'grease-trap':bindings['grease-trap']}}))
  await drainAdministrationFixtureEvents(fixture,dispatch)
  await assert.rejects(manage(),/GREASE_TRAP_ADMIN_REQUIRED|IDENTITY_CONTEXT_REQUIRED/)
  result.cases.push('revoked grease App administrator cannot manage qualifications')
  await appoint('ai-pdm')
  const other=await createAdministrativeHumanFixture(fixture,{principalId:person.principalId})
  await assert.rejects(other.runtime.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1,NULL)',[{...other.actor,principalId:person.principalId}]),/GREASE_TRAP_ADMIN_REQUIRED/)
  result.cases.push('fresh live session with only another App administration grant remains denied')
 },{platformRoot,includeFullAccess:true})
 result.result='PASS'
}catch(error){result.result='FAIL';result.error={code:error.code,message:String(error.message).split('\n')[0]};process.exitCode=1}
finally{result.completedAt=new Date().toISOString();await writeFile('output/dev060-local-host/grease-admin-writer-'+(args.includes('--forward')?'forward':'before')+'.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result))}
