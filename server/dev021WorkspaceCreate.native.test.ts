import fs from 'node:fs'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {PassThrough} from 'node:stream'
import {afterAll,expect,it,vi} from 'vitest'
import {createStandaloneAuth} from './orgmasterStandaloneAuth'
import {createOrgmasterApiMiddleware} from './orgmasterApi'
import * as persistence from './orgmasterPersistenceRepository'

// In-process native HTTP replay: no listener exists or is adopted. The listener
// fingerprint is the sole transport fixture; native session/DB/writer guards run.
vi.mock('./orgmasterLocalSandboxListener.mjs',()=>({createOrgmasterLocalListenerVerifier:()=>async()=>{}}))
const filename=process.env.DEV021_NATIVE_WORKSPACE_CONFIG
let auth:ReturnType<typeof createStandaloneAuth>|undefined
afterAll(async()=>{await auth?.close();await persistence.closeOrgmasterPersistencePool();vi.restoreAllMocks()})
it.skipIf(!filename)('replays native standalone create against the exact disposable copy, retaining commit/readback evidence',async()=>{
 const config=JSON.parse(fs.readFileSync(filename!,'utf8'))
 expect(new URL(config.databaseUrl).pathname).toMatch(/^\/jenfu_local_dev021_workspace_[a-f0-9]{12}$/)
 const env:NodeJS.ProcessEnv={...process.env,NODE_ENV:'development',JENFU_LOCAL_HOST_MODE:'standalone',ORGMASTER_LOCAL_HOST_CONFIG:filename}
 delete env.K_SERVICE;delete env.K_REVISION
 auth=createStandaloneAuth(env)
 const api=createOrgmasterApiMiddleware(process.cwd()),failures:Array<Record<string,unknown>>=[]
 const realTransaction=persistence.withPersistenceTransaction
 vi.spyOn(persistence,'withPersistenceTransaction').mockImplementation(async run=>{
  try{return await realTransaction(run)}catch(error){const x=error as Error&{code?:string};failures.push({name:x.name,code:x.code,category:x.message==='Query read timeout'?'QUERY_READ_TIMEOUT':x.message==='Connection terminated unexpectedly'?'CONNECTION_TERMINATED':undefined,frames:x.stack?.split('\n').slice(1,5).map(s=>s.replaceAll('\\','/').replace(/.*\//,''))});throw error}
 })
 let cookie=''
 async function call(method:string,url:string,body?:unknown){
  const request=new PassThrough() as PassThrough&IncomingMessage;request.method=method;request.url=url
  request.headers={host:new URL(config.origin).host,origin:config.origin,'content-type':'application/json',...(cookie?{cookie}:{})}
  let done!:(r:{status:number;body:any})=>void;const completed=new Promise<{status:number;body:any}>(r=>{done=r})
  const headers:Record<string,string>={}
  const response={statusCode:200,setHeader:(name:string,value:string)=>{headers[name.toLowerCase()]=value},end(value:string){if(headers['set-cookie'])cookie=headers['set-cookie'].split(';')[0];done({status:this.statusCode,body:JSON.parse(value)})}} as unknown as ServerResponse
  auth!.middleware(request,response,()=>api(request,response,()=>{throw Error('UNEXPECTED_NEXT')}))
  request.end(body?JSON.stringify(body):undefined);return completed
 }
 const login=await call('POST','/api/auth/development/session',{profileId:'administrator'});expect(login.status).toBe(200)
 const before=await call('GET','/api/orgmaster/workspace');expect(before.status).toBe(200)
 const current=await call('GET','/api/orgmaster/workspace/versions/'+before.body.currentVersionId);expect(current.status).toBe(200)
 const creationRequestId=crypto.randomUUID()
 const created=await call('POST','/api/orgmaster/workspace/versions',{sourceVersionId:before.body.currentVersionId,name:'DEV021 native replay '+Date.now(),expectedManifestRevision:before.body.manifestRevision,creationRequestId,createdByPrincipalId:'forged-other-principal'})
 const after=await call('GET','/api/orgmaster/workspace');expect(after.status).toBe(200)
 const currentAfter=await call('GET','/api/orgmaster/workspace/versions/'+before.body.currentVersionId)
 const entry=after.body.versions.find((v:{id:string})=>v.id==='draft-'+creationRequestId)
 const report={at:new Date().toISOString(),scope:'nonce DB only; listener transport fixture, native session/SQL/API guards',createStatus:created.status,error:created.body.error,newDrafts:after.body.versions.filter((v:{id:string})=>!before.body.versions.some((b:{id:string})=>b.id===v.id)).map((v:{id:string;loadStatus:string})=>({id:v.id,loadStatus:v.loadStatus})),currentUnchanged:JSON.stringify(currentAfter.body.document)===JSON.stringify(current.body.document),creationCorrelation:{requestMatches:entry?.creationRequestId===creationRequestId,actorMatches:entry?.createdByPrincipalId===login.body.user.principalId,readerMatches:after.body.actorPrincipalId===login.body.user.principalId},failures}
 fs.writeFileSync(process.env.DEV021_NATIVE_WORKSPACE_REPORT!,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify(report));await call('POST','/api/auth/logout',{})
 expect(created.status).toBe(201);expect(report.newDrafts).toHaveLength(1);expect(report.currentUnchanged).toBe(true)
 expect(entry.creationRequestId).toBe(creationRequestId)
 expect(entry.createdByPrincipalId).toBe(login.body.user.principalId)
 expect(after.body.actorPrincipalId).toBe(login.body.user.principalId)
},60000)
