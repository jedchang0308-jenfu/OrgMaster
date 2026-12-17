import type { GovernanceActorContext } from '../src/governance/types'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {afterEach,expect,it,vi} from 'vitest'
import {createUsersService} from './orgmasterUsers'
import {createUsersMiddleware,USERS_PATH} from './orgmasterUsersApi'
import {setVerifiedRequestIdentity} from './orgmasterRequestIdentity'
const actor={principalId:'server-principal',sessionId:'11111111-1111-4111-8111-111111111111',principalAuthEpoch:3} as GovernanceActorContext
const snapshot={contractVersion:'orgmaster.users.v1',systems:[],users:[]}
it('resolves only the verified request-scoped database for each read and sends immutable actor facts',async()=>{const query=vi.fn().mockResolvedValue({rows:[{result:snapshot}]});const target=vi.fn().mockReturnValue({query}),guard=vi.fn();const service=createUsersService(target,guard);expect(await service.read(actor)).toEqual(snapshot);await service.read(actor,'ai-pdm');expect(target).toHaveBeenCalledTimes(2);expect(guard).toHaveBeenCalledTimes(2);expect(query.mock.calls[0][0]).toBe('SELECT orgmaster_core.read_user_directory_v2($1::jsonb,$2::text) AS result');expect(query.mock.calls[0][1][1]).toBeNull();expect(query.mock.calls[1][1][1]).toBe('ai-pdm');expect(JSON.parse(query.mock.calls[0][1][0])).toMatchObject({principalId:'server-principal',sessionId:actor.sessionId,principalAuthEpoch:3})})
it.each([['USER_DIRECTORY_ADMIN_REQUIRED',403],['IDENTITY_CONTEXT_REQUIRED',401],['sensitive SQL error',503]])('sanitizes reader error %s',async(message,status)=>{const service=createUsersService({query:vi.fn().mockRejectedValue(new Error(message))});await expect(service.read(actor)).rejects.toMatchObject({status,code:status===503?'USER_DIRECTORY_UNAVAILABLE':message})})
it('fails closed outside verified sandbox scope',async()=>{const service=createUsersService(()=>{throw Error('PERSISTENCE_NOT_CONFIGURED')});await expect(service.read(actor)).rejects.toMatchObject({status:503,code:'USER_DIRECTORY_UNAVAILABLE'})})
const servers:ReturnType<typeof createServer>[]=[]
afterEach(async()=>{for(const server of servers.splice(0)){server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()))}})
async function start(authenticated=true){const read=vi.fn().mockResolvedValue(snapshot),middleware=createUsersMiddleware({read});const server=createServer((request,response)=>{if(authenticated)setVerifiedRequestIdentity(request,{id:actor.sessionId,principalId:'server-principal',identityIssuer:'issuer',identitySubject:'subject',employeeId:'employee',principalAuthEpoch:3,assuranceLevel:'aal1',authenticatedAt:new Date().toISOString()} as never);middleware(request,response,()=>{response.statusCode=404;response.end()})});servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');return{read,url:'http://127.0.0.1:'+(server.address() as {port:number}).port+USERS_PATH}}
it('rejects forged browser identity without invoking the reader',async()=>{const test=await start(false);const response=await fetch(test.url,{headers:{'x-principal-id':'server-principal'}});expect(response.status).toBe(401);expect(test.read).not.toHaveBeenCalled()})
it('returns no-store metadata for a verified request',async()=>{const test=await start();const response=await fetch(test.url);expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('private, no-store');expect(test.read).toHaveBeenCalledWith(expect.objectContaining({principalId:'server-principal',sessionId:actor.sessionId}),undefined)})
it('passes only a recognized single target App to the reader',async()=>{const test=await start();expect((await fetch(test.url+'?applicationId=ai-pdm')).status).toBe(200);expect(test.read).toHaveBeenLastCalledWith(expect.objectContaining({principalId:'server-principal'}),'ai-pdm');for(const query of ['?applicationId=','?applicationId=unknown','?applicationId=ai-pdm&applicationId=projed','?applicationId=ai-pdm&principalId=forged'])expect((await fetch(test.url+query)).status).toBe(400);expect(test.read).toHaveBeenCalledOnce()})
it('does not introduce a cross-system writer or arbitrary query surface',async()=>{const test=await start();expect((await fetch(test.url,{method:'POST',body:'{}'})).status).toBe(405);expect((await fetch(test.url+'?principalId=another')).status).toBe(400);expect(test.read).not.toHaveBeenCalled()})

it('negotiates one directory identity and rejects mixed aliases',async()=>{
 const {read,url}=await start()
 const headers={'x-orgmaster-contract':'orgmaster.users.v2'}
 expect(await (await fetch(url+'?applicationId=projet',{headers})).json()).toEqual({...snapshot,contractVersion:'orgmaster.users.v2'})
 expect(read).toHaveBeenCalledWith(expect.objectContaining({principalId:'server-principal'}),'projed')
 expect((await fetch(url+'?applicationId=projed',{headers})).status).toBe(400)
 expect((await fetch(url+'?applicationId=projet')).status).toBe(400)
 expect(read).toHaveBeenCalledOnce()
})
