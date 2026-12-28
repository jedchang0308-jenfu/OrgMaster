import {expect,it,vi} from 'vitest'
import {createAiPostgresStore} from './aiAppStore'

const {query,findByHash}=vi.hoisted(()=>({query:vi.fn(),findByHash:vi.fn()}))
vi.mock('./orgmasterPersistenceRepository',()=>({
  currentPersistenceTransactionDatabase:()=>({query}),
  withPersistenceTransaction:(run:()=>unknown)=>run(),
}))
vi.mock('./orgmasterSessionRepository',()=>({createOrgmasterSessionRepository:()=>({findByHash})}))

it.each(['portal','projed'])('checks %s login again before returning a result',async source=>{
  const store=createAiPostgresStore('test','test')
  const row={native_session_id:'native',authorization_version:source+':policy:v1',active:true,connection_id:'connection',generation:1}
  findByHash.mockResolvedValue({id:'native',sessionSchemaVersion:2,epochKind:'principal',principalAuthEpoch:7,
    principalId:'person',employeeId:'employee',authenticatedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()})
  let active:unknown=true,revoked=false
  query.mockImplementation(async(sql:string,args:unknown[])=>{
    if(sql.includes('begin_ai_connection_guard_v1'))return {rows:[{}]}
    if(sql.includes('SELECT ai.*'))return {rows:[row]}
    if(sql.includes('v_orgmaster_session_principals_v2'))return {rows:[{principal_id:'person',employee_id:'employee'}]}
    expect(sql).toContain('platform_contract.login_active_v1')
    expect(args).toEqual(['connection',1,'person',7,source])
    return {rows:[{active,revoked}]}
  })
  const session=await store.session('test')
  expect(session.authorizationVersion).toBe('policy:v1')
  await expect(store.guard(session,async()=>42)).resolves.toBe(42)
  await expect(store.guard(session,async()=>{active=false;return 42})).rejects.toMatchObject({status:401})
  await expect(store.guard(session,async()=>{active=null;return 42})).rejects.toMatchObject({status:503})
  await expect(store.guard(session,async()=>{active=true;revoked=true;return 42})).rejects.toMatchObject({code:'connection_revoked'})
  row.authorization_version='self-v1:legacy'
  await expect(store.session('test')).rejects.toMatchObject({code:'session_expired'})
})
