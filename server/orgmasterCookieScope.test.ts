import type { IncomingMessage,ServerResponse } from 'node:http'
import { EventEmitter } from 'node:events'
import { afterEach,expect,it,vi } from 'vitest'
import { clearSessionCookie,localCookieName,readSessionToken,sessionCookie } from './orgmasterAuthCookies'
import { handleOrgmasterSsoRequest } from './orgmasterSsoHandoff'
import type { OrgmasterAuthRuntime } from './orgmasterAuthApi'

afterEach(()=>vi.unstubAllEnvs())
it('keeps local 1010/12123 browser sessions independent when both cookies are present and one logs out',()=>{
  vi.stubEnv('NODE_ENV','development')
  const a='http://localhost:1010',b='http://localhost:12123'
  const one=sessionCookie('one',false,60,a).split(';')[0],two=sessionCookie('two',false,60,b).split(';')[0]
  expect(one.split('=')[0]).not.toBe(two.split('=')[0])
  const jar=one+'; '+two+'; orgmaster_session=legacy-from-other-runtime'
  expect(readSessionToken(jar,a)).toBe('one');expect(readSessionToken(jar,b)).toBe('two')
  expect(clearSessionCookie(false,b).split('=')[0]).toBe(two.split('=')[0])
  expect(clearSessionCookie(false,b)).not.toContain(one.split('=')[0]+'=')
})
it('keeps production and non-local names compatible and never derives namespace from an untrusted host',()=>{
  expect(localCookieName('session','https://example.test',{NODE_ENV:'production'})).toBe('session')
  expect(localCookieName('session','http://example.test',{NODE_ENV:'development'})).toBe('session')
  expect(localCookieName('__Host-session','https://localhost:1010',{NODE_ENV:'development'})).not.toBe(localCookieName('__Host-session','https://localhost:12123',{NODE_ENV:'development'}))
  expect(localCookieName('session','http://localhost:1010',{NODE_ENV:'development',K_SERVICE:'cloud'})).toBe('session')
  expect(localCookieName('session','http://localhost:1010/path',{NODE_ENV:'development'})).toBe(localCookieName('session','http://localhost:1010',{NODE_ENV:'development'}))
})
it('namespaces native SSO intents and cancellation clear by canonical origin without touching the other candidate',async()=>{
  vi.stubEnv('NODE_ENV','development')
  const start=async(origin:string)=>{
    const runtime={configResult:{configured:true,config:{publicBaseUrl:new URL(origin),sessionHashPepper:'p'.repeat(32),secureCookie:false}},ssoHandoffEnabled:true,principals:{},epochs:{},sessions:{}} as unknown as OrgmasterAuthRuntime
    const invoke=async(url:string,cookie?:string)=>{
      const request={url,method:'GET',headers:cookie?{cookie}:{}} as IncomingMessage,headers:Record<string,any>={}
      const response={statusCode:200,setHeader:(key:string,value:unknown)=>{headers[key.toLowerCase()]=value},end:()=>{}} as unknown as ServerResponse
      await handleOrgmasterSsoRequest(request,response,runtime,'test-correlation',{environment:{NODE_ENV:'development',ORGMASTER_JENFU_SSO_BROKER_ORIGIN:'http://localhost:12023',ORGMASTER_JENFU_SSO_HANDOFF_MODE:'on'},now:()=>Date.parse('2026-12-04T00:00:00.000Z')})
      return {response,headers}
    }
    return {invoke,result:await invoke('/api/auth/jenfu-sso/start?returnTo=%2F')}
  }
  const a=await start('http://localhost:1010'),b=await start('http://localhost:12123')
  const one=String(a.result.headers['set-cookie']).split(';')[0],two=String(b.result.headers['set-cookie']).split(';')[0]
  expect(one).toContain('orgmaster_sso_tx_local_');expect(two.split('=')[0]).not.toBe(one.split('=')[0])
  const target=new URL(b.result.headers.location),callback=new URL('/api/auth/jenfu-sso/callback','http://localhost:12123')
  callback.searchParams.set('state',target.searchParams.get('state')!);callback.searchParams.set('iss','http://localhost:12023/api/sso');callback.searchParams.set('error','access_denied')
  const refused=await b.invoke(callback.pathname+callback.search,one+'; '+two)
  expect(refused.response.statusCode).toBe(303)
  expect(String(refused.headers['set-cookie']).split('=')[0]).toBe(two.split('=')[0])
})
