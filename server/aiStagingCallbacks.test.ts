import {afterEach, expect, it, vi} from 'vitest'
import { GoogleAuth, OAuth2Client } from 'google-auth-library'
import config from '../config/ai-app/staging-v1.json'
import {createAiAppRuntime} from './aiAppRuntime'
import {agentStatus} from './agentStatus'
import {handoffSchema} from './aiAppContract'
const platform = config.ORGMASTER_AI_PLATFORM_ORIGIN
const appKey = 'orgmaster'
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()})

it('binds staging handoff and site status to the same verified portal and employee',async()=>{
  for(const [key,value] of Object.entries(config)) vi.stubEnv(key,value)
  vi.stubEnv('ORGMASTER_SESSION_HASH_PEPPER','s'.repeat(40))
  const token=vi.fn().mockResolvedValue('synthetic')
  vi.spyOn(GoogleAuth.prototype,'getIdTokenClient').mockResolvedValue({idTokenProvider:{fetchIdToken:token}} as never)
  const runtime=createAiAppRuntime('.', {principals:{}} as never)!
  expect(runtime.environment).toBe('staging')
  const exchange=runtime.exchange
  const claims={iss:'https://accounts.google.com',email_verified:true,email:config.ORGMASTER_AI_PLATFORM_SERVICE_EMAIL,sub:config.ORGMASTER_AI_PLATFORM_SERVICE_SUBJECT}
  const verify=vi.spyOn(OAuth2Client.prototype,'verifyIdToken').mockResolvedValue({getPayload:()=>claims} as never)
  const request={headers:{authorization:'Bearer synthetic'}} as never
  await runtime.verifyWorkload(request,'')
  expect(verify).toHaveBeenCalledWith(expect.objectContaining({audience:config.ORGMASTER_AI_ORIGIN}))
  verify.mockResolvedValueOnce({getPayload:()=>({...claims,sub:'0'})} as never)
  await expect(runtime.verifyWorkload(request,'')).rejects.toMatchObject({status:401})
  const principal={principalId:'test',employeeId:'employee',identityIssuer:'https://accounts.google.com',identitySubject:'synthetic'}
  const grant={contractVersion:'jenfu.ai-app.v1',appKey,environment:'staging',principal,authEpoch:1,loginSource:'portal',
    connectionId:crypto.randomUUID(),connectionGeneration:1,expiresAt:new Date(Date.now()+60000).toISOString(),
    authentication:{authenticatedAt:new Date().toISOString(),assuranceLevel:'aal1',context:{}}}
  const send=vi.fn().mockResolvedValueOnce(Response.json(grant)).mockResolvedValueOnce(Response.json({status:'recent'}))
  vi.stubGlobal('fetch',send)
  const handoff=await exchange('opaque')
  expect(handoffSchema.parse(handoff)).toEqual(grant)
  await expect(agentStatus('test','employee')).resolves.toEqual({status:'recent'})
  expect(token.mock.calls).toEqual([[platform],[platform]])
  const [a,b]=send.mock.calls
  expect(a[0]).toBe(platform+'/api/ai/v1/handoffs/exchange')
  expect(b[0]).toBe(platform+'/api/ai/v1/site-status')
  for(const [,init] of [a,b]){
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('error')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer synthetic')
  }
  expect(JSON.parse(a[1].body)).toEqual({contractVersion:'jenfu.ai-app.v1',appKey,handoffCode:'opaque',loginSourceVersion:1})
  expect(JSON.parse(b[1].body)).toEqual({appKey,principalId:'test',employeeId:'employee'})
  await expect(agentStatus('test',null)).rejects.toThrow()
  expect(send).toHaveBeenCalledTimes(2)
  send.mockResolvedValueOnce(Response.json({status:'ready'},{status:503}))
  await expect(agentStatus('test','employee')).rejects.toThrow()
  send.mockResolvedValueOnce(new Response(null,{status:401}))
  await expect(exchange('invalid')).rejects.toMatchObject({status:401})
  expect(send).toHaveBeenCalledTimes(4)
  for(const [status,code,expected] of [[400,'invalid_grant',401],[400,'invalid_request',503],[503,'invalid_grant',503]] as const){
    send.mockResolvedValueOnce(Response.json({contractVersion:'jenfu.ai-app.v1',error:{code}},{status}))
    await expect(exchange('invalid')).rejects.toMatchObject({status:expected,code:expected===401?'unauthenticated':'source_unavailable'})
  }
  expect(send).toHaveBeenCalledTimes(7)
})
