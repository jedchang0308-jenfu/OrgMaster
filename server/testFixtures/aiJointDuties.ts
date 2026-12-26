import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createAiAppMiddleware, type AiAuthority } from '../aiAppApi'
import { AiAppError } from '../aiAppContract'
import { createNativeCall } from '../aiNativeOperations'
import { createOrgmasterApiMiddleware } from '../orgmasterApi'
import { dutyWorkspace, isolatedStore } from './aiDutyWorkspace'
import { signLocalAiRequest, verifyLocalAiRequest } from '../../contracts/ai-app/v1/local-workload.mjs'

// Local file-backed native workspace. Only the session store and policy are synthetic.
export async function withJointDuties<T>(
  exchange:(code:string)=>Promise<unknown>,
  run:(call:(route:string,body?:Record<string,unknown>,token?:string)=>Promise<{status:number;body:unknown}>)=>Promise<T>,
) {
  assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION)
  const closes:Array<()=>Promise<void>>=[]
  const key=generateKeyPairSync('ed25519')
  const privateKey=key.privateKey.export({type:'pkcs8',format:'pem'}).toString()
  const publicKey=key.publicKey.export({type:'spki',format:'pem'}).toString()
  const server=createServer()
  try {
    const {root}=await dutyWorkspace(closes,'employee-a')
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const addr=server.address()
    assert(addr && typeof addr!=='string')
    const origin='http://127.0.0.1:'+addr.port
    const policy:AiAuthority={version:'joint-reader',allowed:op=>op.name==='duties.current.mine'}
    const middleware=createAiAppMiddleware({
      root,origin,environment:'local',store:isolatedStore(),exchange,
      native:createNativeCall([createOrgmasterApiMiddleware(root)],origin),
      async resolve(proof){
        const p=proof.principal
        if(p.employeeId!=='employee-a'||p.principalId!=='principal:a'||p.identitySubject!=='firebase-a'||
          p.identityIssuer!=='https://securetoken.google.com/local-test') throw new AiAppError(403,'forbidden')
        return policy
      },
      async authority(){return policy},
      async verifyWorkload(req,raw){
        const header=req.headers.authorization
        if(!header?.startsWith('JenfuLocal '))throw new AiAppError(401,'unauthenticated')
        verifyLocalAiRequest({proof:header.slice(11),publicKey,subject:'platform',audience:origin,
          method:req.method!,url:origin+req.url,body:raw})
      },
    })
    server.on('request',(req,res)=>middleware(req,res,()=>res.writeHead(404).end()))
    return await run(async(route,body,token)=>{
      const url=origin+'/api/ai/v1/'+route
      const method=body?'POST':'GET',raw=body?JSON.stringify(body):''
      const proof=signLocalAiRequest({privateKey,subject:'platform',audience:origin,method,url,body:raw})
      const response=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{authorization:'JenfuLocal '+proof,'x-request-id':String(body?.requestId??randomUUID()),
          ...(body?{'content-type':'application/json'}:{}),...(token?{'x-jenfu-ai-session':token}:{})},
        body:body?raw:undefined})
      return {status:response.status,body:await response.json()}
    })
  } finally {
    try {
      if(server.listening)await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()))
      assert.equal(server.address(),null)
    } finally {for(const close of closes.reverse())await close()}
  }
}
