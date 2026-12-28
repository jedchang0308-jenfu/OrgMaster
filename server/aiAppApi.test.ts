import * as persistence from './orgmasterPersistenceRepository'
import * as governance from './orgmasterGovernanceStore'
import staging from '../config/ai-app/staging-v1.json'
import { nativeOperations } from './aiNativeOperations'
import { selfVersion } from './aiAppStore'
import { createServer, type Server } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { dutyWorkspace, isolatedStore } from './testFixtures/aiDutyWorkspace'
import { join } from 'node:path'
import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAiAppMiddleware, type AiAppRuntime } from './aiAppApi'
import { AI_CONTRACT, AiAppError, type AiHandoff } from './aiAppContract'
import { allowsCurrentSelf, createAiAppRuntime } from './aiAppRuntime'
import { createNativeCall } from './aiNativeOperations'
import { createOrgmasterApiMiddleware } from './orgmasterApi'
import { createOrgDocumentFile } from '../src/documentStorage'
import { currentDutiesMine } from './aiCurrentDuties'
import { signLocalAiRequest, verifyLocalAiRequest } from '../contracts/ai-app/v1/local-workload.mjs'
import { buildAiOwnerFixture } from './testFixtures/aiSyntheticFixture'
import { createOrgmasterManagementMethodMiddleware } from './managementMethodApi'
import { createWorkbenchPreferenceMiddleware } from './workbenchPreferenceApi'
import { createOrgmasterGovernanceMiddleware } from './orgmasterGovernanceApi'

const model=vi.hoisted(()=>({constructed:vi.fn()}))
vi.mock('openai',()=>({default:class{constructor(){model.constructed()}responses={create:vi.fn()}}}))

const closes:Array<()=>Promise<void>>=[]
afterEach(async()=>{for(const close of closes.splice(0).reverse())await close();vi.unstubAllEnvs();vi.clearAllMocks()})
const principal={principalId:'principal-employee',employeeId:'employee-one',identityIssuer:'urn:test:verified',identitySubject:'subject-one'}
const now=()=>new Date().toISOString()
const handoff=(connectionId=randomUUID()):AiHandoff=>({contractVersion:AI_CONTRACT,appKey:'orgmaster',environment:'local',connectionId,connectionGeneration:1,principal,loginSource:'portal',authEpoch:7,authentication:{authenticatedAt:now(),assuranceLevel:'aal1',context:'isolated-fixture'},expiresAt:new Date(Date.now()+3600000).toISOString()})

async function listen(runtime:AiAppRuntime) {
  const middleware=createAiAppMiddleware(runtime)
  const server=createServer((req,res)=>middleware(req,res,()=>{res.statusCode=404;res.end()}))
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));closes.push(()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())))
  const origin='http://127.0.0.1:'+(server.address() as {port:number}).port
  return async(path:string,body?:unknown,token?:string,extra:Record<string,string>={})=>{
    const requestId=(body as any)?.requestId??randomUUID()
    const response=await fetch(origin+'/api/ai/v1/'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'test-verified-workload','x-request-id':requestId,...(body===undefined?{}:{'content-type':'application/json'}),...(token?{'x-jenfu-ai-session':token}:{}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})})
    return {status:response.status,body:await response.json() as any}
  }
}
function request(operation:string,input:unknown={},operationId?:string) {return {contractVersion:AI_CONTRACT,requestId:randomUUID(),operation,input,...(operationId?{operationId}:{})}}
async function setup() {
  const {root,state}=await dutyWorkspace(closes),store=isolatedStore(),proof=handoff()
  let version='policy-one',permitted=true
  const runtime:AiAppRuntime={root,origin:'http://127.0.0.1:12123',environment:'local',store,native:createNativeCall([createWorkbenchPreferenceMiddleware(root),createOrgmasterApiMiddleware(root)],'http://127.0.0.1:12123'),
    verifyWorkload:async(req)=>{if(req.headers.authorization!=='test-verified-workload')throw new AiAppError(401,'unauthenticated')},exchange:vi.fn(async()=>proof),
    resolve:async()=>({version,allowed:()=>permitted}),authority:async()=>({version,allowed:()=>permitted})}
  const call=await listen(runtime),session=await store.create(proof,version)
  return {root,state,proof,store,runtime,call,token:session.sessionToken,setVersion:(value:string)=>version=value,setPermitted:(value:boolean)=>permitted=value}
}

describe('DEV-074 AI owner / native projections',()=>{
  it('fails closed against a producer that does not bind a login source',async()=>{
    const f=await setup()
    vi.mocked(f.runtime.exchange).mockResolvedValueOnce({...f.proof,loginSource:undefined})
    const create=vi.spyOn(f.store,'create')
    expect((await f.call('sessions',{contractVersion:AI_CONTRACT,requestId:randomUUID(),handoffCode:'test'})).status).toBe(503)
    expect(create).not.toHaveBeenCalled()
  })
  it('reports reached phases only and isolates diagnostics from admission',async()=>{
    const f=await setup()
    const log=vi.spyOn(console,'info').mockImplementation(()=>{})
    try {
      for(const phase of ['workload','exchange','authority','establish','ok','sink']){
        const body={contractVersion:AI_CONTRACT,requestId:randomUUID(),handoffCode:'private-code'}
        if(phase==='exchange')vi.mocked(f.runtime.exchange).mockRejectedValueOnce(new AiAppError(401,'unauthenticated'))
        if(phase==='authority')vi.spyOn(f.runtime,'resolve').mockRejectedValueOnce(new Error('private-authority'))
        if(phase==='establish')vi.spyOn(f.runtime.store,'create').mockRejectedValueOnce(new Error('private-store'))
        if(phase==='sink')log.mockImplementationOnce(()=>{throw Error('diagnostics')})
        const result=await f.call('sessions',body,undefined,phase==='workload'?{authorization:'invalid'}:{})
        const success=phase==='ok'||phase==='sink'
        expect(result.status).toBe(success?200:['workload','exchange'].includes(phase)?401:503)
        const raw=log.mock.calls.at(-1)?.[0]
        expect(raw).not.toMatch(/private-|subject-one|principal-employee|sessionToken|test-verified-workload/)
        const event=JSON.parse(raw)
        const phases=['input','workload','contract','exchange','authority','establish']
        expect(event).toMatchObject({event:'orgmaster_ai_admission',requestId:body.requestId,
          phase:success?'establish':phase,status:result.status,outcome:success?'ok':result.body.error.code})
        expect(Object.keys(event.elapsedMs)).toEqual(phases.slice(0,phases.indexOf(event.phase)+1))
        for(const ms of Object.values<number>(event.elapsedMs))expect(Number.isInteger(ms)&&ms>=0).toBe(true)
      }
      await f.call('describe',undefined,f.token)
      expect(log).toHaveBeenCalledTimes(6)
    }finally{log.mockRestore()}
  })
  it('serves native command schemas with required CAS and preview proof on authenticated describe',async()=>{
    const f=await setup()
    const resolveAuthority=vi.spyOn(f.runtime,'authority')
    const result=await f.call('describe',undefined,f.token)
    expect(resolveAuthority).toHaveBeenCalledTimes(1)
    expect(result.status).toBe(200)
    expect(result.body.checkedInvoke).toBe(true)
    expect(result.body.descriptorVersion).toMatch(/^orgmaster\.ai\.v5\.[a-f0-9]{64}$/)
    expect(result.body.operations).toHaveLength(80)
    expect(result.body.operations.every((row:any)=>row.inputSchema.type==='object')).toBe(true)
    const operation=(name:string)=>result.body.operations.find((row:any)=>row.name===name)
    expect(operation('administration.command').inputSchema.anyOf.every((variant:any)=>variant.required.includes('previewHash'))).toBe(true)
    expect(operation('workspace.version.save').inputSchema.properties.body.required).toContain('expectedVersionRevision')
    expect(operation('identity.activation.read').inputSchema.required).toContain('workspaceRevision')
    expect(operation('account_enrollment.command')).toBeUndefined()
  })
  it('reads native session/privileged/change-feed routes and keeps native recommendations off the company model budget',async()=>{
    const f=await setup(),fixture=buildAiOwnerFixture()
    for(const [key,,payload]of fixture.artifacts){const path=join(f.root,'data',key);await mkdir(join(path,'..'),{recursive:true});await writeFile(path,JSON.stringify(payload))}
    const session=await f.store.create({...handoff(),principal:{principalId:'principal-legacy',employeeId:'employee-legacy',identityIssuer:'issuer-legacy',identitySubject:'subject-legacy'}},'policy-one')
    f.runtime.native=createNativeCall([createWorkbenchPreferenceMiddleware(f.root),createOrgmasterApiMiddleware(f.root),createOrgmasterGovernanceMiddleware(f.root),createOrgmasterManagementMethodMiddleware(f.root)],f.runtime.origin)
    for(const name of ['governance.session.read','methods.session.read','privileged_assignments.read','pdm.change_feed.read']){
      const result=await f.call('invoke',request(name),session.sessionToken)
      expect(result.status,name+JSON.stringify(result.body.error)).toBe(200)
    }
    const governance=(await f.call('invoke',request('governance.read'),session.sessionToken)).body.data
    const workspace=(await f.call('invoke',request('workspace.version.read',{id:'current'}),session.sessionToken)).body.data
    const catalog=governance.catalogs.find((row:any)=>row.applicationId==='ai-pdm')
    vi.stubEnv('OPENAI_API_KEY','isolated-key-not-a-real-provider-credential');vi.stubEnv('ORGMASTER_EMPLOYEE_RECOMMENDATION_MODEL','isolated-model')
    const result=await f.call('invoke',request('governance.employee_recommendations.read',{applicationId:'ai-pdm',roleId:'role-rd',expectedRevision:governance.revision,expectedOrganizationVersionId:'current',expectedOrganizationRevision:workspace.version.revision,expectedCatalogVersion:catalog.catalogVersion,expectedCatalogPayloadHash:catalog.payloadHash,scope:{kind:'workspace',value:'company-jenfu'},validFrom:'2026-12-04T00:00:00.000Z',validTo:null}),session.sessionToken)
    expect(result.status,JSON.stringify(result.body)).toBe(200);expect(result.body.data).toMatchObject({method:'rules',fallback:'external-tool-model'})
    expect(model.constructed).not.toHaveBeenCalled()
  })
  it('signs native change-feed pagination for the exact caller and rejects source drift',async()=>{
    const f=await setup();let revision='feed-one',organization='org-one'
    const source=f.runtime.native
    f.runtime.native=async(route,...args)=>route.path.includes('/change-feed?')?{status:200,data:{...(route.path.includes('after=1&')?{items:[{cursor:2}],hasMore:false,nextCursor:null}:{items:[{cursor:1}],hasMore:true,nextCursor:1}),currentOrganizationRevision:organization},headers:{'x-orgmaster-governance-revision':revision},bytes:Buffer.alloc(0)}:source(route,...args)
    const first=await f.call('invoke',request('pdm.change_feed.read',{pageSize:1}),f.token)
    expect(first.status).toBe(200);expect(first.body.completeness.state).toBe('page')
    const cursor=first.body.completeness.nextCursor
    expect(cursor).not.toBe('1')
    const next=await f.call('invoke',request('pdm.change_feed.read',{pageSize:1,cursor}),f.token)
    expect(next.status).toBe(200);expect(next.body.data.items[0].cursor).toBe(2);expect(next.body.completeness.state).toBe('complete')
    const other=await f.store.create(handoff(),'policy-one')
    expect((await f.call('invoke',request('pdm.change_feed.read',{pageSize:1,cursor}),other.sessionToken)).status).toBe(409)
    revision='feed-two';expect((await f.call('invoke',request('pdm.change_feed.read',{pageSize:1,cursor}),f.token)).body.error.code).toBe('cursor_stale')
    revision='feed-one';organization='org-two';expect((await f.call('invoke',request('pdm.change_feed.read',{pageSize:1,cursor}),f.token)).body.error.code).toBe('cursor_stale')
  })
  it('reads the atomic native preference receipt after SQL receipt failure and never replays its effect',async()=>{
    const f=await setup(),operationId=randomUUID(),commit=f.store.commit
    f.store.commit=async()=>{throw Error('isolated SQL index failure')}
    const first=await f.call('invoke',request('preferences.update',{moduleId:'employees',listWidthPx:286},operationId),f.token)
    expect(first.status).toBe(503);expect(first.body.error).toMatchObject({code:'operation_unknown',operationId,retryable:false})
    const read=await f.call('operations/readback',{contractVersion:AI_CONTRACT,requestId:randomUUID(),operationId},f.token)
    expect(read.status).toBe(200);expect(read.body).toMatchObject({state:'committed',result:{data:{moduleId:'employees',listWidth:{preferredPx:286}}}})
    const projection=read.body.result.data.listWidth
    f.store.commit=commit
    const replay=await f.call('invoke',request('preferences.update',{moduleId:'employees',listWidthPx:286},operationId),f.token)
    expect(replay.status).toBe(200);expect(replay.body.data.listWidth).toEqual(projection)
    expect((await f.call('invoke',request('preferences.update',{moduleId:'employees',listWidthPx:300},operationId),f.token)).status).toBe(409)
    expect((await f.call('invoke',request('workspace.version.save',{id:'draft',body:{}},operationId),f.token)).status).toBe(409)
  })
  it('exposes only personal tools through actual admission when the workspace has no role',async()=>{
    for (const [key,value] of Object.entries(staging)) vi.stubEnv(key,value)
    vi.stubEnv('ORGMASTER_SESSION_HASH_PEPPER','s'.repeat(40))
    const resolveActivePrincipal=vi.fn().mockRejectedValue({code:'principal_not_active'})
    const runtime=createAiAppRuntime('.', {principals:{resolveActivePrincipal}} as never)!
    const proof={...handoff(),environment:runtime.environment}
    const query=vi.fn().mockResolvedValue({rows:[{contract_version:'organization.active-principal.v1',
      principal_id:principal.principalId,employee_id:principal.employeeId,employee_status:'active',mapping_version:'7'}]})
    const app={id:'orgmaster',status:'active'}
    const document={activePolicyVersionId:'v',publishedVersions:[{id:'v',kind:'assignment-governance-v3',policy:{applications:[app]}}]}
    const db=vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockReturnValue({query})
    const policy=vi.spyOn(governance,'readStoredGovernanceDocument').mockResolvedValue({document} as never)
    try {
      const result=await runtime.resolve(proof)
      expect(nativeOperations.filter(result.allowed).map(op=>op.name).sort()).toEqual(['duties.current.mine','employment.current.mine'])
      expect(result.version).toMatch(/^self-v1:/)
      expect(resolveActivePrincipal).toHaveBeenCalledWith(principal.identityIssuer,principal.identitySubject)
      app.status='disabled'
      await expect(runtime.resolve(proof)).rejects.toMatchObject({status:403})
      app.status='active'
      for(const [code,status] of [['principal_ambiguous',403],['principal_directory_unavailable',503],['auth_contract_mismatch',409]]){
        resolveActivePrincipal.mockRejectedValueOnce({code})
        await expect(runtime.resolve(proof)).rejects.toMatchObject({status})
      }
      expect(query).toHaveBeenCalledTimes(1)
    } finally {policy.mockRestore();db.mockRestore()}
  })
  it('requires one exact active employee mapping and binds its revision and epoch',async()=>{
    const row={contract_version:'organization.active-principal.v1',principal_id:principal.principalId,
      employee_id:principal.employeeId,employee_status:'active',mapping_version:'7'}
    const lookup=async(rows:unknown[],epoch=1)=>{
      const query=vi.fn().mockResolvedValue({rows})
      const version=await selfVersion(principal,epoch,{query})
      expect(query).toHaveBeenCalledWith(expect.stringContaining('v_active_principal_mappings_v1'),[principal.identityIssuer,principal.identitySubject])
      return version
    }
    const version=await lookup([row])
    expect(version).toMatch(/^self-v1:/)
    expect(await lookup([row],2)).not.toBe(version)
    expect(await lookup([{...row,mapping_version:'8'}])).not.toBe(version)
    for(const rows of [[],[row,row],[{...row,employee_status:'inactive'}],[{...row,employee_id:'other'}],
      [{...row,principal_id:'other'}],[{...row,mapping_version:null}],[{...row,contract_version:'unknown'}]]){
      await expect(lookup(rows)).rejects.toMatchObject({status:403})
    }
    const f=await setup()
    const session=await f.store.create(f.proof,version)
    f.setVersion(version)
    expect((await f.call('operations/readback',{contractVersion:AI_CONTRACT,requestId:randomUUID(),operationId:randomUUID()},session.sessionToken)).status).toBe(403)
  })
  it('derives my current effective duties by stable Employee, excluding same-name and expired assignments and draft',async()=>{
    const f=await setup(),result=await f.call('invoke',request('duties.current.mine'),f.token)
    expect(result.status).toBe(200);expect(result.body.data.map((row:any)=>row.id)).toEqual(['duty-one','duty-two'])
    expect(result.body.data[0]).toMatchObject({employeeId:principal.employeeId,principalId:principal.principalId,versionId:'current',title:'duty-one'})
    expect(result.body.data[0].assignments[0].id).toBe('assignment-one');expect(result.body.completeness.state).toBe('complete')
    expect(f.runtime.exchange).not.toHaveBeenCalled()
  })
  it('DEV-075 limits a self-only employee to current projections without session metadata',async()=>{
    const f=await setup()
    let active=true
    f.runtime.authority=async()=>({version:'policy-one',allowed:op=>allowsCurrentSelf(op,principal,active)})
    const describe=async()=> (await f.call('describe',undefined,f.token)).body
    const catalog=await describe()
    expect(catalog.operations.map((o:{name:string})=>o.name).sort()).toEqual(['duties.current.mine','employment.current.mine'])
    const checked=(name:string,input={})=>f.call('invoke-checked',{...request(name,input),expectedDescriptorVersion:catalog.descriptorVersion,expectedKind:'query'},f.token)
    const result=await checked('employment.current.mine')
    expect(result.status).toBe(200)
    expect(Object.keys(result.body.data[0]).sort()).toEqual(['assignments','departments','employee','employeeId','positions','principalId','revision','updatedAt','versionId'])
    expect((await checked('duties.current.mine')).status).toBe(200)
    for(const name of ['workspace.index','workspace.version.read','governance.audit.read','duties.map.read']){
      expect((await checked(name,name.endsWith('.read')&&name!=='governance.audit.read'?{id:'current'}:{})).status).toBe(403)
    }
    expect((await checked('employment.current.mine',{employeeId:'employee-other'})).status).toBe(400)
    f.runtime.authority=async()=>({version:'policy-one',allowed:op=>allowsCurrentSelf(op,{...principal,employeeId:''},true)})
    expect((await describe()).operations).toEqual([])
    expect((await checked('duties.current.mine')).status).toBe(403)
    f.runtime.authority=async()=>({version:'policy-one',allowed:op=>allowsCurrentSelf(op,principal,active)})
    active=false
    expect((await describe()).operations).toEqual([])
    expect((await checked('employment.current.mine')).status).toBe(403)
  })
  it('DEV-075 isolates current duties across departments and ends only the temporary assignment',async()=>{
    const f=await setup()
    const {state}=f
    state.departments=[...state.departments,
      {id:'department-a',name:'測試主管組',parentId:null},
      {id:'department-b',name:'跨部門協作組',parentId:null},
    ]
    Object.assign(state.positions[0],{title:'組長',departmentId:'department-a'})
    Object.assign(state.positions[2],{title:'協作員',departmentId:'department-b'})
    state.positions.push({...state.positions[0],id:'position-support',title:'跨部門支援'})
    state.members.push({...state.members[0],id:'position-support',order:3})
    state.assignments.push({...state.assignments[2],id:'assignment-support',positionId:'position-support',assignmentType:'acting'})
    state.duties.push({id:'duty-support',title:'支援協作',description:'跨部門支援工作'})
    state.dutyPositionRelations.push({...state.dutyPositionRelations[0],id:'relation-support',dutyId:'duty-support',
      target:{kind:'position',positionId:'position-support'}})
    const publish=()=>writeFile(join(f.root,'data','orgmaster-versions','current.json'),
      JSON.stringify(createOrgDocumentFile(state,'document',now())))
    await publish()
    const other={...principal,principalId:'principal-other',employeeId:'employee-other',identitySubject:'subject-other'}
    const collaborator=(await f.store.create({...handoff(),principal:other},'policy-one')).sessionToken
    async function mine(token:string){
      const [employment,duties]=await Promise.all(['employment.current.mine','duties.current.mine']
        .map(name=>f.call('invoke',request(name),token)))
      expect([employment.status,duties.status]).toEqual([200,200])
      expect(employment.body.data).toHaveLength(1)
      const [row]=employment.body.data
      return {employee:row.employeeId,departments:row.departments.map((d:{id:string})=>d.id),
        titles:row.positions.map((p:{title:string})=>p.title),duties:duties.body.data.map((d:{id:string})=>d.id)}
    }
    const peer={employee:'employee-other',departments:['department-a','department-b'],titles:['協作員','跨部門支援'],duties:['duty-other','duty-support']}
    expect(await Promise.all([mine(f.token),mine(collaborator)])).toEqual([
      {employee:'employee-one',departments:['department-a'],titles:['組長'],duties:['duty-one','duty-two']},peer])
    const impersonation=await f.call('invoke',request('duties.current.mine',{employeeId:other.employeeId}),f.token)
    expect(impersonation.status).toBe(400)
    expect(impersonation.body.data).toBeUndefined()
    state.assignments[0].validTo='2025-01-01'
    await publish()
    expect(await Promise.all([mine(f.token),mine(collaborator)])).toEqual([
      {employee:'employee-one',departments:[],titles:[],duties:[]},peer])
    state.assignments[3].validTo='2025-01-01'
    await publish()
    expect(await mine(collaborator)).toEqual({employee:'employee-other',departments:['department-b'],titles:['協作員'],duties:['duty-other']})
  })
  it('serves explicit draft and whole native document independently of first question',async()=>{
    const f=await setup(),result=await f.call('invoke',request('workspace.version.read',{id:'draft'}),f.token)
    expect(result.status).toBe(200);expect(result.body.data.document.state.duties[0].title).toBe('草稿不得當現行')
  })
  it('binds pagination to Principal, connection, page size and source snapshot',async()=>{
    const f=await setup(),first=await f.call('invoke',request('duties.current.mine',{pageSize:1}),f.token)
    const cursor=first.body.completeness.nextCursor;expect(cursor).toBeTypeOf('string')
    const second=await f.call('invoke',request('duties.current.mine',{pageSize:1,cursor}),f.token)
    expect(second.body.data.map((row:any)=>row.id)).toEqual(['duty-two']);expect(second.body.completeness.state).toBe('complete')
    const other=await f.store.create(handoff(),'policy-one')
    expect((await f.call('invoke',request('duties.current.mine',{pageSize:1,cursor}),other.sessionToken)).body.error.code).toBe('cursor_stale')
    expect((await f.call('invoke',request('duties.current.mine',{pageSize:2,cursor}),f.token)).body.error.code).toBe('cursor_stale')
    const path=join(f.root,'data','orgmaster-versions','current.json');f.state.duties[0].title='changed'
    await writeFile(path,JSON.stringify(createOrgDocumentFile(f.state,'document',now())))
    expect((await f.call('invoke',request('duties.current.mine',{pageSize:1,cursor}),f.token)).body.error.code).toBe('cursor_stale')
  })
  it('revokes one connection persistently and refuses delayed session creation; other tool remains valid',async()=>{
    const f=await setup(),other=await f.store.create(handoff(),'policy-one')
    const payload={contractVersion:AI_CONTRACT,requestId:randomUUID(),connectionId:f.proof.connectionId,connectionGeneration:1}
    const first=await f.call('connections/revoke',payload),again=await f.call('connections/revoke',{...payload,requestId:randomUUID()})
    expect(first.body.receiptId).toBe(again.body.receiptId)
    expect((await f.call('invoke',request('duties.current.mine'),f.token)).body.error.code).toBe('connection_revoked')
    await expect(f.store.create(f.proof,'policy-one')).rejects.toMatchObject({code:'connection_revoked'})
    expect((await f.call('invoke',request('duties.current.mine'),other.sessionToken)).status).toBe(200)
  })
  it('does not turn denied authority or missing source into successful empty data',async()=>{
    const f=await setup();f.setPermitted(false)
    expect((await f.call('invoke',request('duties.current.mine'),f.token)).status).toBe(403)
    f.setPermitted(true);f.setVersion('changed')
    expect((await f.call('invoke',request('duties.current.mine'),f.token)).status).toBe(401)
  })
  it('rejects forged identity inputs, wrong contract, wrong workload and mismatched request IDs',async()=>{
    const f=await setup()
    expect((await f.call('invoke',request('duties.current.mine',{employeeId:'employee-other'}),f.token)).status).toBe(400)
    expect((await f.call('invoke',{...request('duties.current.mine'),contractVersion:'wrong'},f.token)).status).toBe(409)
    expect((await f.call('describe',undefined,f.token,{authorization:'forged'})).status).toBe(401)
    expect((await f.call('invoke',request('duties.current.mine'),f.token,{'x-request-id':randomUUID()})).status).toBe(400)
  })
  it('rejects stale or inaccessible checked commands before native work and receipt writes',async()=>{
    const f=await setup(),operationId=randomUUID()
    const {descriptorVersion}=(await f.call('describe',undefined,f.token)).body
    const native=vi.spyOn(f.runtime,'native'),commit=vi.spyOn(f.store,'commit'),receipt=vi.spyOn(f.store,'receipt')
    const original=request('workspace.version.save',{id:'draft',body:{expectedVersionRevision:'rev',document:{}}},operationId)
    const payload={...original,expectedKind:'command',expectedDescriptorVersion:descriptorVersion}
    for(const change of [{expectedDescriptorVersion:descriptorVersion+'x',input:{}},{expectedKind:'query',operationId:undefined}]){
      const result=await f.call('invoke-checked',{...payload,...change},f.token)
      expect(result).toMatchObject({status:409,body:{error:{code:'descriptor_changed',retryable:false}}})
    }
    expect((await f.call('invoke-checked',original,f.token)).status).toBe(400)
    for(const expectedDescriptorVersion of ['', 'v'.repeat(129)]){
      expect((await f.call('invoke-checked',{...payload,expectedDescriptorVersion},f.token)).status).toBe(400)
    }
    expect((await f.call('invoke',payload,f.token)).status).toBe(400)
    f.setPermitted(false)
    expect((await f.call('invoke-checked',payload,f.token)).status).toBe(403)
    expect((await f.call('invoke-checked',{...payload,expectedKind:'query'},f.token)).status).toBe(403)
    f.setPermitted(true);f.setVersion('policy-two')
    expect((await f.call('invoke-checked',payload,f.token)).status).toBe(401)
    expect(native).not.toHaveBeenCalled()
    expect(receipt).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
  })
  it.runIf(process.env.DEV023_LOST_FINAL_CHECK==="1")('recovers the OrgMaster receipt after Platform loses its final check',async()=>{
    const root=process.env.DEV023_PLATFORM_QA_ROOT!.replaceAll('\\','/')
    const {lostFinalCheck}=await import(/* @vite-ignore */ root+'/scripts/dev023-lost-final-check.ts')
    const f=await setup(),operationId=randomUUID()
    const commit=vi.spyOn(f.store,'commit')
    const {descriptorVersion}=(await f.call('describe',undefined,f.token)).body
    const receipt=await lostFinalCheck({...principal,appKey:'orgmaster',
      command:{...request('preferences.update',{moduleId:'employees',listWidthPx:286},operationId),
        expectedKind:'command',expectedDescriptorVersion:descriptorVersion},
      dispatch:(route:string,body:Record<string,unknown>)=>f.call(route,body,f.token)})
    expect(receipt.result).toMatchObject({data:{moduleId:'employees',listWidth:{preferredPx:286}}})
    expect(commit).toHaveBeenCalledTimes(1)
  },60000)
  it('executes checked reads and shares command receipts with legacy invoke',async()=>{
    const f=await setup(),operationId=randomUUID()
    const {descriptorVersion:expectedDescriptorVersion}=(await f.call('describe',undefined,f.token)).body
    const query={...request('duties.current.mine'),expectedDescriptorVersion,expectedKind:'query'}
    expect((await f.call('invoke-checked',query,f.token)).status).toBe(200)
    f.setPermitted(false)
    const restricted=await f.call('describe',undefined,f.token)
    expect(restricted.body.descriptorVersion).toBe(expectedDescriptorVersion)
    expect(restricted.body.operations).toEqual([])
    expect((await f.call('invoke-checked',query,f.token)).status).toBe(403)
    f.setPermitted(true)
    const original=request('preferences.update',{moduleId:'employees',listWidthPx:286},operationId)
    const commit=vi.spyOn(f.store,'commit')
    const first=await f.call('invoke-checked',{...original,expectedDescriptorVersion,expectedKind:'command'},f.token)
    expect(first.status).toBe(200)
    const replay=await f.call('invoke',original,f.token)
    expect(replay.body).toEqual(first.body)
    const read=await f.call('operations/readback',{contractVersion:AI_CONTRACT,requestId:randomUUID(),operationId},f.token)
    expect(read.body.state).toBe('committed')
    expect(commit).toHaveBeenCalledTimes(1)
  })
  it('atomically identifies command intent and reads back original result without replaying effects',async()=>{
    const f=await setup(),operationId=randomUUID(),effect=vi.fn(async()=>({status:200,data:{result:'committed'},headers:{},bytes:Buffer.alloc(0)}))
    const source=f.runtime.native;f.runtime.native=(route,...args)=>route.path.includes('/preferences/workbench/commands/')?source(route,...args):effect()
    const first=await f.call('invoke',request('workspace.version.save',{id:'draft',body:{expectedVersionRevision:'rev',document:{}}},operationId),f.token)
    expect(first.status).toBe(200)
    const again=await f.call('invoke',request('workspace.version.save',{id:'draft',body:{document:{},expectedVersionRevision:'rev'}},operationId),f.token)
    expect(again.status).toBe(200);expect(effect).toHaveBeenCalledTimes(1)
    const changed=await f.call('invoke',request('workspace.version.save',{id:'draft',body:{document:{different:true}}},operationId),f.token)
    expect(changed.status).toBe(409)
    const read=await f.call('operations/readback',{contractVersion:AI_CONTRACT,requestId:randomUUID(),operationId},f.token)
    expect(read.body.state).toBe('committed');expect(effect).toHaveBeenCalledTimes(1)
    f.setPermitted(false);expect((await f.call('operations/readback',{contractVersion:AI_CONTRACT,requestId:randomUUID(),operationId},f.token)).status).toBe(403)
  })
  it('keeps the original operation ID and forbids automatic retry after an ambiguous native failure',async()=>{
    const f=await setup(),operationId=randomUUID(),native=vi.fn(async()=>{throw Error('transport-result-not-confirmed')})
    const source=f.runtime.native;f.runtime.native=(route,...args)=>route.path.includes('/preferences/workbench/commands/')?source(route,...args):native()
    const result=await f.call('invoke',request('workspace.version.save',{id:'draft',body:{document:{},expectedVersionRevision:'revision'}},operationId),f.token)
    expect(result.status).toBe(503);expect(result.body.error).toMatchObject({code:'operation_unknown',operationId,retryable:false})
    expect(native).toHaveBeenCalledTimes(1)
  })
  it('uses the shared local Ed25519 exact target/method/body transport',()=>{
    const pair=generateKeyPairSync('ed25519'),privateKey=pair.privateKey.export({type:'pkcs8',format:'pem'}).toString(),publicKey=pair.publicKey.export({type:'spki',format:'pem'}).toString()
    const input={privateKey,subject:'platform',audience:'http://127.0.0.1:12123',method:'POST',url:'http://127.0.0.1:12123/api/ai/v1/invoke',body:'{}'}
    const proof=signLocalAiRequest(input)
    expect(verifyLocalAiRequest({...input,proof,publicKey}).jti).toBeTypeOf('string')
    expect(()=>verifyLocalAiRequest({...input,proof,publicKey,body:'{"forged":true}'})).toThrow()
    expect(()=>verifyLocalAiRequest({...input,proof,publicKey,subject:'projed'})).toThrow()
  })
  it('creates supplied method content through the native handler with zero company model calls',async()=>{
    const f=await setup(),fixture=buildAiOwnerFixture()
    for(const [key,,payload] of fixture.artifacts){const path=join(f.root,'data',key);await mkdir(join(path,'..'),{recursive:true});await writeFile(path,JSON.stringify(payload))}
    const ceo={...handoff(),principal:{principalId:'principal-legacy',employeeId:'employee-legacy',identityIssuer:'issuer-legacy',identitySubject:'subject-legacy'}}
    const session=await f.store.create(ceo,'policy-one')
    f.runtime.native=createNativeCall([createWorkbenchPreferenceMiddleware(f.root),createOrgmasterManagementMethodMiddleware(f.root)],f.runtime.origin)
    const operationId=randomUUID(),body={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'本人工具提供的正文，未呼叫公司模型。'}]}]}
    const result=await f.call('invoke',request('methods.create',{input:{creationRequestId:operationId,goalAndPurpose:'隔離測試'},title:'手動提供正文',body},operationId),session.sessionToken)
    expect(result.status).toBe(200);expect(result.body.data.method.generationMeta.provider).toBe('manual')
    expect(result.body.data.method.workingDraft.body).toEqual(body);expect(model.constructed).not.toHaveBeenCalled()
    const read=await f.call('invoke',request('methods.draft.read',{id:result.body.data.method.id}),session.sessionToken)
    expect(read.status).toBe(200);expect(read.body.data.method.id).toBe(result.body.data.method.id)
  })
})
