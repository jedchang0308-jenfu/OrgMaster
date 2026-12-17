/** @vitest-environment jsdom */
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {act} from 'react'
import {createRoot} from 'react-dom/client'
import {expect,it,vi} from 'vitest'
import {createAdministrationStore,acceptedAdministrativeCatalogBindings} from './orgmasterAdministrationStore'
import {createAdministrationRequestHandler} from './orgmasterAdministrationApi'
import {setVerifiedRequestIdentity} from './orgmasterRequestIdentity'
import {GovernanceAdministrators} from '../src/components/GovernanceAdministrators'
// The disposable cluster and all owner SQL remain in the owner fixture module.
const {createAdditionalAdministrationTargetFixture,withAdministrationPostgresFixture,prepareAdministrationInitializationFixture,drainAdministrationFixtureEvents,createAdministrativeHumanFixture,readAdministrationStoreFixtureSnapshot}=createRequire(import.meta.url)(resolve(process.cwd(),'scripts/lib/dev070-administration-postgres-fixture.mjs'))

it.skipIf(process.env.DEV070_RUN_POSTGRES!=='1')('runs the management component through real HTTP, production store and restricted PostgreSQL commands',async()=>{
 const modulePath=process.env.DEV070_PLATFORM_FIXTURE_MODULE
 if(!modulePath)throw new Error('DEV070_PLATFORM_OWNER_FIXTURE_MODULE_REQUIRED')
 const adapter=createRequire(import.meta.url)(modulePath)
 await withAdministrationPostgresFixture(async(fixture:any)=>{
  // The production store's scoped target reader requires the runtime ACL from 106.
  for (const name of [
   '079_dev038_grease_trap_administrator.sql','080_dev070_administration_session_lifetime.sql',
   '081_dev070_grease_trap_change_log.sql','082_dev070_application_admin_full_compatibility.sql',
   '106_dev070_scoped_administration_identity.sql',
  ]) await fixture.admin.query((await readFile(resolve('db/migrations',name),'utf8')).replaceAll('\r\n','\n'))
  const initialization=await prepareAdministrationInitializationFixture(fixture)
  await initialization.initialize()
  const platform=await fixture.connect('platform-prod-runtime@jenfu-platform-prod.iam')
  await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle:fixture.handle}))
  await adapter.initializePrincipalForAdministrationFixture({database:platform,handle:fixture.handle,principalId:'principal-legacy'})
  const additional=await createAdditionalAdministrationTargetFixture(fixture)
  const human=await createAdministrativeHumanFixture(fixture)
  const store=createAdministrationStore({database:human.runtime,readSnapshot:async()=>{
   const snapshot=await readAdministrationStoreFixtureSnapshot(fixture)
   return {...snapshot,catalogBindings:acceptedAdministrativeCatalogBindings(snapshot.document)}
  }})
  const handler=createAdministrationRequestHandler({
   readAdministrationWorkspace:async(_root,actor)=>store.workspace(actor),
   previewAdministrationCommand:async(_root,actor,command)=>store.preview(actor,command),
   commitAdministrationCommand:async(_root,actor,command)=>store.commit(actor,command),
   readAdministrationCommand:async(_root,actor,id)=>store.status(actor,id),
  })
  const session=(await fixture.admin.query('SELECT * FROM orgmaster_core.app_sessions WHERE id=$1',[human.sessionId])).rows[0]
  const server=createServer(async(request,response)=>{
   // The isolated HTTP boundary starts after the normal verified-session
   // middleware. This is a real stored session, not a Google/provider proof.
   if(request.headers.authorization==='Fixture dev070')setVerifiedRequestIdentity(request,{
    id:human.sessionId,principalId:human.principalId,employeeId:human.employeeId,
    identityIssuer:session.identity_issuer,identitySubject:session.identity_subject,
    authenticatedAt:session.authenticated_at.toISOString(),assuranceLevel:session.assurance_level,principalAuthEpoch:Number(session.principal_auth_epoch),
   } as never)
   const readBody=async()=>{let body='';for await(const chunk of request)body+=chunk;return JSON.parse(body)}
   await handler(request,response,'isolated-fixture',request.url!.replace('/api/orgmaster/governance',''),readBody)
  })
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  const address=server.address();if(!address||typeof address==='string')throw new Error('HTTP_FIXTURE_LISTEN_FAILED')
  const origin=`http://127.0.0.1:${address.port}`,nativeFetch=globalThis.fetch
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host)
  const until=async(predicate:()=>boolean)=>{for(let attempt=0;attempt<80&&!predicate();attempt++)await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25))});expect(predicate()).toBe(true)}
  try{
   expect((await nativeFetch(`${origin}/api/orgmaster/governance/administrators`)).status).toBe(401)
   expect((await nativeFetch(`${origin}/api/orgmaster/governance/administrators/commands`,{method:'POST',headers:{authorization:'Fixture dev070',origin:'http://other.invalid'}})).status).toBe(403)
   vi.stubGlobal('fetch',((path:RequestInfo|URL,init?:RequestInit)=>nativeFetch(new URL(String(path),origin),{...init,headers:{...init?.headers,authorization:'Fixture dev070',origin}})) as typeof fetch)
   // Exercise both wire generations on one transaction, then restore the UI baseline.
   for (const recipient of [additional,human]) {
    await human.runtime.query('BEGIN')
    try {
     const path='/api/orgmaster/governance/administrators'
     const workspace=await (await fetch(path,{headers:{'x-orgmaster-contract':'orgmaster.administration-workspace.v2'}})).json()
     expect(workspace.catalogBindings.projet).toBeDefined()
     expect(workspace.catalogBindings.projed).toBeUndefined()
     const {governanceRevision,organizationRevision,administrationVersion}=workspace
     const next={contractVersion:'orgmaster.administration-batch-command.v3',commandId:crypto.randomUUID(),
      operation:'grant_application_administrators_batch',reason:'ProJet',grantId:null,applications:['projet'],
      target:{principalId:recipient.principalId,employeeId:recipient.employeeId,applicationId:null,validFrom:new Date().toISOString(),validTo:null},
      catalogBindings:{projet:workspace.catalogBindings.projet},expected:{governanceRevision,organizationRevision,administrationVersion}}
     const post=async(route:string,body:unknown)=> (await fetch(path+route,{method:'POST',body:JSON.stringify(body)})).json()
     expect((await post('/preview',{...next,applications:['projed','projet']})).code).toBe('ADMIN_TARGET_INVALID')
     const preview=await post('/preview',next)
     expect(preview.diff?.applicationIds).toEqual(['projet'])
     const command={...next,previewHash:preview.previewHash}
     const receipt=await post('/commands',command)
     expect(receipt).toMatchObject({result:'applied',commandId:next.commandId})
     const replay=await post('/commands',{...command,contractVersion:'orgmaster.administration-batch-command.v2',
      applications:['projed'],catalogBindings:{projed:workspace.catalogBindings.projet}})
     if (recipient===human) expect(replay.code).toBe('IDENTITY_CONTEXT_REQUIRED')
     else expect(replay).toMatchObject({commandId:next.commandId,grantIds:receipt.grantIds})
     expect(receipt.grantIds).toHaveLength(1)
    } finally { await human.runtime.query('ROLLBACK') }
   }
   ;(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true
   await act(async()=>root.render(<GovernanceAdministrators employees={[{id:'employee-legacy',name:'張仕杰'}] as never}/>))
   await until(()=>host.textContent!.includes('升級為全權管理員'))
   await act(async()=>[...host.querySelectorAll('button')].find(button=>button.textContent==='升級為全權管理員')!.click())
   const reason=host.querySelector<HTMLInputElement>('input:not([type="datetime-local"])')!
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(reason,'實際HTTP與SQL管理授權驗證');reason.dispatchEvent(new Event('input',{bubbles:true}))})
   await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})))
   await until(()=>host.textContent!.includes('確認並發布'))
   await act(async()=>[...host.querySelectorAll('button')].find(button=>button.textContent==='確認並發布')!.click())
   await until(()=>host.textContent!.includes('管理授權已提交（版本 2）'))
   const receipt=(await fixture.admin.query("SELECT result FROM orgmaster_core.administrative_command_receipts_v1 WHERE operation='replace_application_administrator'")).rows[0].result
   expect(receipt.result).toBe('applied');expect(receipt.activation).toBe('pending')
   await drainAdministrationFixtureEvents(fixture,adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle:fixture.handle}))
   // Epoch consumption invalidates this original session. Recovery fails closed.
   const status=await nativeFetch(`${origin}/api/orgmaster/governance/administrators/commands/${receipt.commandId}`,{headers:{authorization:'Fixture dev070'}})
   expect(status.status).toBe(401)
   expect((await status.json()).code).toBe('IDENTITY_CONTEXT_REQUIRED')
  }finally{
   await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals()
   await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))
  }
 }, { includeFullAccess:true })
},120000)

it.skipIf(process.env.DEV070_RUN_POSTGRES!=='1')('admits the exact platform administrator and restores an empty application seat through the restricted writer',async()=>{
 const adapter=createRequire(import.meta.url)(process.env.DEV070_PLATFORM_FIXTURE_MODULE!)
 await withAdministrationPostgresFixture(async(fixture:any)=>{
  const {admin,connect,handle}=fixture
  const initialization=await prepareAdministrationInitializationFixture(fixture,{freshNative:true})
  const {principalId,employeeId,issuer,subject}=initialization.nativeFacts
  await initialization.initialize()
  const platform=await connect('platform-prod-runtime@jenfu-platform-prod.iam')
  const dispatch=adapter.createAdministrationLifecycleFixtureDispatch({database:platform,handle})
  const drain=()=>drainAdministrationFixtureEvents(fixture,dispatch)
  await drain()
  await adapter.initializePrincipalForAdministrationFixture({database:platform,handle,principalId})
  const initial=await createAdministrativeHumanFixture(fixture,{principalId})
  const grants=await initial.runtime.query('SELECT grant_id FROM orgmaster_contract.v_application_administrator_grants_v1 WHERE principal_id=$1',[principalId])
  expect(grants.rowCount).toBe(1)
  const vacancy=await initial.commit(await initial.command('revoke_application_administrator',{grantId:grants.rows[0].grant_id}))
  expect(vacancy.result).toBe('applied')
  await drain()
  expect((await initial.runtime.query('SELECT 1 FROM orgmaster_contract.v_application_administrator_grants_v1')).rowCount).toBe(0)
  expect((await initial.runtime.query('SELECT effective_root_count,recovery_required FROM orgmaster_contract.read_administration_state_v1()')).rows)
   .toEqual([{effective_root_count:'1',recovery_required:false}])
  const directory=await platform.query('SELECT application_id FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE principal_issuer=$1 AND principal_subject=$2',[issuer,subject])
  expect(directory.rows).toEqual([{application_id:'orgmaster'}])
  const visibility='SELECT application_id FROM orgmaster_contract.read_portal_orgmaster_visibility_v1($1,$2)'
  expect((await platform.query(visibility,[issuer,subject])).rows).toEqual(directory.rows)
  expect((await platform.query(visibility,['wrong-issuer',subject])).rows).toEqual([])
  const sessionEntry=await initial.runtime.query('SELECT principal_id,employee_id FROM orgmaster_contract.v_orgmaster_session_principals_v2 WHERE principal_issuer=$1 AND principal_subject=$2',[issuer,subject])
  expect(sessionEntry.rows).toEqual([{principal_id:principalId,employee_id:employeeId}])
  await expect(initial.status(vacancy.commandId)).rejects.toThrow('IDENTITY_CONTEXT_REQUIRED')
  const root=await createAdministrativeHumanFixture(fixture,{principalId})
  const platformGrant=(await root.runtime.query('SELECT grant_id FROM orgmaster_contract.v_platform_administrator_grants_v1 WHERE principal_id=$1',[principalId])).rows[0]
  await expect(root.commit(await root.command('revoke_platform_administrator',{grantId:platformGrant.grant_id}))).rejects.toThrow('LAST_PLATFORM_ADMIN')
  const snapshot=await readAdministrationStoreFixtureSnapshot(fixture)
  const binding=acceptedAdministrativeCatalogBindings(snapshot.document).orgmaster
  const restored=await root.commit(await root.command('grant_application_administrator',{
   target:{principalId,employeeId,applicationId:'orgmaster',validFrom:new Date().toISOString(),validTo:null},
   catalogBindings:{orgmaster:binding},
  }))
  expect(restored.result).toBe('applied')
  await drain()
  const assigned=await root.runtime.query('SELECT principal_id,employee_id,application_id FROM orgmaster_contract.v_application_administrator_grants_v1')
  expect(assigned.rows).toEqual([{principal_id:principalId,employee_id:employeeId,application_id:'orgmaster'}])
 },{includeFullAccess:true})
},120000)
