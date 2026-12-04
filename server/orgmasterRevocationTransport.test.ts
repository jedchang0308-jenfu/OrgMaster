import {afterEach,describe,expect,it,vi} from 'vitest'
vi.mock('../contracts/local-host-handoff/v1/relay.mjs',()=>({relayToken:()=> 'task-relay-token'}))
import {createOrgmasterRevocationTransport,orgmasterRevocationRequestTimeout} from './orgmasterRevocationTransport'

const local={NODE_ENV:'development',JENFU_LOCAL_HOST_MODE:'integrated',JENFU_LOCAL_HOST_RELAY_FILE:'private-task-relay.json',ORGMASTER_LOCAL_REVOCATION_TIMEOUT_MS:'20000'}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs()})
describe('bounded task-local revocation wait',()=>{
 it('keeps the existing production and unconfigured local defaults',()=>{
  expect(orgmasterRevocationRequestTimeout({NODE_ENV:'production'},'https://official.example')).toBe(5000)
  expect(orgmasterRevocationRequestTimeout({...local,ORGMASTER_LOCAL_REVOCATION_TIMEOUT_MS:undefined},'http://localhost:12000')).toBe(5000)
 })
 it('admits only the explicit development integrated loopback override',()=>{
  for(const origin of ['http://localhost:12000','http://127.0.0.1:12000','http://[::1]:12000'])expect(orgmasterRevocationRequestTimeout(local,origin)).toBe(20000)
  for(const value of ['18000','19000'])expect(orgmasterRevocationRequestTimeout({...local,ORGMASTER_LOCAL_REVOCATION_TIMEOUT_MS:value},'http://localhost:12000')).toBeGreaterThanOrEqual(2*8000+2000)
 })
 it('rejects nonlocal, production, standalone, Cloud Run and missing private relay context',()=>{
  for(const change of [{NODE_ENV:'production'},{JENFU_LOCAL_HOST_MODE:'standalone'},{JENFU_LOCAL_HOST_RELAY_FILE:''},{K_SERVICE:'service'},{K_REVISION:'revision'}])expect(()=>orgmasterRevocationRequestTimeout({...local,...change},'http://localhost:12000')).toThrow('TIMEOUT_FORBIDDEN')
  for(const origin of ['https://official.example','http://other.example:12000','http://localhost:12000/path','http://user:password@localhost:12000'])expect(()=>orgmasterRevocationRequestTimeout(local,origin)).toThrow()
 })
 it('rejects unbounded, malformed and out-of-range values',()=>{
  for(const value of ['0','5000','10000','17999','20001','999999','5e3','20000.0','',' 20000'])expect(()=>orgmasterRevocationRequestTimeout({...local,ORGMASTER_LOCAL_REVOCATION_TIMEOUT_MS:value},'http://localhost:12000')).toThrow()
 })
 it('uses one bounded signal for the actual local authenticated dispatch and unknown-response readback',async()=>{
  for(const [key,value]of Object.entries(local))vi.stubEnv(key,value)
  vi.stubEnv('ORGMASTER_JENFU_SSO_BROKER_ORIGIN','http://localhost:12000');vi.stubEnv('ORGMASTER_PUBLIC_BASE_URL','http://localhost:12010')
  const timeout=vi.spyOn(AbortSignal,'timeout'),fetch=vi.fn().mockRejectedValueOnce(new Error('unknown write response')).mockResolvedValueOnce(Response.json({receipt:'stored'}))
  const client=createOrgmasterRevocationTransport({path:'/typed',invalidReceipt:'invalid',unavailable:'unavailable',conflict:'conflict',parseReceipt:value=>value},{fetch})
  // Initial readback is absent; dispatch fails ambiguously; frozen command is read back.
  fetch.mockReset().mockResolvedValueOnce(new Response(null,{status:404})).mockRejectedValueOnce(new Error('unknown write response')).mockResolvedValueOnce(Response.json({receipt:'stored'}))
  const command={eventId:'same-frozen-event'}
  await expect(client.dispatch(command)).resolves.toEqual({receipt:'stored'})
  expect(timeout.mock.calls.map(call=>call[0])).toEqual([20000,20000,20000])
  expect(fetch.mock.calls.map(call=>JSON.parse(call[1].body))).toEqual([command,command,command])
  expect(fetch.mock.calls.every(call=>call[1].headers['X-Jenfu-Local-Relay']==='jenfu.local-host-relay.v1')).toBe(true)
 })
})
