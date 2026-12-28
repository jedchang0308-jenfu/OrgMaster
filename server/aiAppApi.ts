import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect } from 'vite'
import { z } from 'zod'
import { nativeInputJsonSchema } from './aiNativeInputSchemas'
import { AI_APP, AI_CONTRACT, AiAppError, handoffSchema, invokeSchema, pageSchema, uuid, validated, type AiHandoff } from './aiAppContract'
import { assertNativeSuccess, nativeOperations, nativeSourceUrl, operationInput, readMine, workspaceDataCategories, type NativeCall, type NativeOperation } from './aiNativeOperations'
import { intentHash, isSelfSession, type AiAppStore, type AiSession } from './aiAppStore'
import { withOrgmasterAiPublication, withPersistenceActor } from './orgmasterPersistenceRepository'
import { aiPublicationOptions } from './aiPublicationOptions'
import type { WorkbenchPreferenceReceipt } from './workbenchPreferenceRepository'
import { withExternalToolModelBudget } from './externalToolModelBudget'

export type AiAuthority = {version:string; equivalentVersions?:string[]; allowed:(operation:NativeOperation)=>boolean}
export type AiAppRuntime = {
  root:string; store:AiAppStore; native:NativeCall; origin:string; environment:string
  verifyWorkload(request:IncomingMessage,raw:string):Promise<void>
  exchange(handoffCode:string):Promise<unknown>
  resolve(handoff:AiHandoff):Promise<AiAuthority>
  authority(session:AiSession):Promise<AiAuthority>
  scope?<T>(run:()=>Promise<T>):Promise<T>
}
const base={contractVersion:AI_CONTRACT,appKey:AI_APP}
const checkedInvoke=invokeSchema.extend({
  expectedDescriptorVersion:z.string().min(1).max(128),
  expectedKind:z.enum(['query','command','attachment']),
}).strict()

// Only immutable schema data is shared. The caller's visible set is resolved
// against the current native authority on every describe and execution.
const operationSchemas=new Map(nativeOperations.filter(op=>!op.pending).map(op=>[op,{
  name:op.name,kind:op.kind,resourceType:op.resourceType,description:op.description,
  inputSchema:nativeInputJsonSchema(op),outputSchema:{type:'object'},
}]))
// Bump the dispatch revision for semantic changes without a schema change.
const descriptorVersion='orgmaster.ai.v5.'+intentHash({
  ...base,operations:[...operationSchemas.values()],workspaceDataCategories,
  pending:nativeOperations.filter(op=>op.pending).map(({name,resourceType,pending})=>({name,resourceType,pending})),
})
const version=z.literal(AI_CONTRACT)
const establish=z.object({contractVersion:version,requestId:uuid,handoffCode:z.string().min(1).max(8192)}).strict()
const revoke=z.object({contractVersion:version,requestId:uuid,connectionId:uuid,connectionGeneration:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).strict()
const readback=z.object({contractVersion:version,requestId:uuid,operationId:uuid}).strict()

async function body(request:IncomingMessage) {
  let size=0;const chunks:Buffer[]=[]
  for await(const chunk of request){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>12*1024*1024)throw new AiAppError(413,'limit_exceeded');chunks.push(bytes)}
  return Buffer.concat(chunks).toString('utf8')
}
function json(raw:string) {try{return JSON.parse(raw)}catch{throw new AiAppError(400,'invalid_request')}}
function send(response:ServerResponse,status:number,value:unknown) {
  if(response.destroyed||response.writableEnded)return
  response.statusCode=status;response.setHeader('Content-Type','application/json; charset=utf-8');response.setHeader('Cache-Control','no-store');response.end(JSON.stringify(value))
}
function token(request:IncomingMessage) {
  const value=request.headers['x-jenfu-ai-session']
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw new AiAppError(401,'unauthenticated')
  return value
}
function checkAuthority(authority:AiAuthority,session:AiSession,operation?:NativeOperation) {
  if(authority.version!==session.authorizationVersion&&!authority.equivalentVersions?.includes(session.authorizationVersion))throw new AiAppError(401,'unauthenticated')
  if(operation&&!authority.allowed(operation))throw new AiAppError(403,'forbidden')
}
function preferenceResult(receipt:WorkbenchPreferenceReceipt,origin:string) {
  return {...base,requestId:receipt.requestId,operationId:receipt.commandId,data:{version:1,moduleId:receipt.moduleId,listWidth:receipt.listWidth},
    provenance:{queriedAt:receipt.listWidth.updatedAt,sources:[{appKey:AI_APP,resourceType:'preference',id:'preference',url:new URL('/?panels='+receipt.moduleId,origin).href}]},completeness:{state:'complete'}}
}
function encodeCursor(value:unknown,secret:string){const payload=Buffer.from(JSON.stringify(value)).toString('base64url');return payload+'.'+createHmac('sha256',secret).update(payload).digest('base64url')}
function decodeCursor(cursor:string,secret:string):any{
  try{const [payload,mac,...extra]=cursor.split('.'),expected=createHmac('sha256',secret).update(payload).digest(),actual=Buffer.from(mac,'base64url')
    if(extra.length||actual.length!==expected.length||!timingSafeEqual(expected,actual))throw Error();return JSON.parse(Buffer.from(payload,'base64url').toString('utf8'))
  }catch{throw new AiAppError(409,'cursor_stale')}
}
function page(rows:unknown[],input:Record<string,any>,session:AiSession,secret:string,snapshot:string,operation='duties.current.mine') {
  const query=validated(pageSchema,{cursor:input.cursor,pageSize:input.pageSize}),{cursor:_cursor,...parameters}=input
  const binding=intentHash({principal:session.native.principalId,employee:session.native.employeeId,connection:session.connectionId,generation:session.generation,operation,snapshot,parameters})
  let offset=0
  if(query.cursor){
    try{const [payload,mac,...extra]=query.cursor.split('.');const expected=createHmac('sha256',secret).update(payload).digest();const actual=Buffer.from(mac,'base64url')
      if(extra.length||actual.length!==expected.length||!timingSafeEqual(expected,actual))throw Error()
      const decoded=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'))
      if(decoded.binding!==binding||!Number.isSafeInteger(decoded.offset)||decoded.offset<0||decoded.offset>=rows.length)throw Error()
      offset=decoded.offset
    }catch{throw new AiAppError(409,'cursor_stale')}
  }
  const data=rows.slice(offset,offset+query.pageSize),next=offset+data.length
  const payload=Buffer.from(JSON.stringify({binding,offset:next})).toString('base64url')
  const nextCursor=next<rows.length?payload+'.'+createHmac('sha256',secret).update(payload).digest('base64url'):undefined
  return {data,completeness:{state:nextCursor?'page':'complete',...(nextCursor?{nextCursor}:{})}}
}

function admissionTiming(requestId:string) {
  type Phase='input'|'workload'|'contract'|'exchange'|'authority'|'establish'
  const elapsedMs:Partial<Record<Phase,number>>={}
  let phase:Phase='input',start=performance.now()
  function mark(next:Phase){
    const now=performance.now()
    elapsedMs[phase]=Math.round(now-start)
    start=now
    phase=next
  }
  return {mark,finish(status:number,code:string){
    mark(phase)
    const outcome=['ok','unauthenticated','invalid_request','contract_mismatch','session_expired','forbidden','source_unavailable','authorization_pending'].includes(code)?code:'other'
    try{console.info(JSON.stringify({event:'orgmaster_ai_admission',requestId,phase,status,outcome,elapsedMs}))}catch{/* Diagnostics cannot change admission. */}
  }}
}

export function createAiAppMiddleware(runtime:AiAppRuntime|undefined):Connect.NextHandleFunction {
  return(request,response,next)=>{
    const url=new URL(request.url??'/','http://orgmaster.local')
    if(!url.pathname.startsWith('/api/ai/'))return next()
    let requestId:string=randomUUID()
    let timing:ReturnType<typeof admissionTiming>|undefined
    let operationId:string|undefined
    const run=async()=>{
      requestId=validated(uuid,request.headers['x-request-id'])
      if(url.pathname==='/api/ai/v1/sessions'&&request.method==='POST')timing=admissionTiming(requestId)
      if(!runtime)throw new AiAppError(503,'not_onboarded')
      if(url.search||request.headers.cookie||request.headers.origin)throw new AiAppError(400,'invalid_request')
      const raw=request.method==='GET'?'':await body(request)
      timing?.mark('workload')
      await runtime.verifyWorkload(request,raw)
      timing?.mark('contract')
      if(request.method!=='GET'&&!/^application\/json(?:;|$)/i.test(String(request.headers['content-type']??'')))throw new AiAppError(400,'invalid_request')
      const input=raw?json(raw):undefined
      if(input&&typeof input==='object'&&(input as any).contractVersion!==AI_CONTRACT)throw new AiAppError(409,'contract_mismatch')
      if(input&&typeof input==='object'&&(input as any).requestId!==requestId)throw new AiAppError(400,'invalid_request')
      if(url.pathname==='/api/ai/v1/connections/revoke'&&request.method==='POST'){
        const parsed=validated(revoke,input),receiptId=await runtime.store.revoke(parsed.connectionId,parsed.connectionGeneration)
        send(response,200,{...base,connectionId:parsed.connectionId,connectionGeneration:parsed.connectionGeneration,state:'revoked',receiptId});return
      }
      if(url.pathname==='/api/ai/v1/sessions'&&request.method==='POST'){
        const parsed=validated(establish,input)
        timing?.mark('exchange')
        const proof=handoffSchema.safeParse(await runtime.exchange(parsed.handoffCode))
        if(!proof.success)throw new AiAppError(503,'source_unavailable')
        const handoff=proof.data
        if(handoff.environment!==runtime.environment)throw new AiAppError(409,'contract_mismatch')
        if(Date.parse(handoff.expiresAt)<=Date.now()||Date.parse(handoff.authentication.authenticatedAt)>Date.now()+3000)throw new AiAppError(401,'session_expired')
        timing?.mark('authority')
        const authority=await runtime.resolve(handoff)
        timing?.mark('establish')
        const session=await runtime.store.create(handoff,authority.version)
        send(response,200,{...base,...session})
        timing?.finish(200,'ok')
        return
      }
      const secret=token(request),session=await runtime.store.session(secret)
      const actor={principalId:session.native.principalId,employeeId:session.native.employeeId,issuer:session.native.identityIssuer,subject:session.native.identitySubject,bootstrap:false,sessionId:session.native.id,principalAuthEpoch:session.native.principalAuthEpoch,authenticatedAt:session.native.authenticatedAt,assuranceLevel:session.native.assuranceLevel}
      const guarded=async<T>(action:(authority:AiAuthority)=>Promise<T>)=>runtime.store.guard(session,async()=>{
        const authority=await runtime.authority(session)
        checkAuthority(authority,session)
        return withPersistenceActor(actor,()=>withExternalToolModelBudget(()=>action(authority)))
      })
      const preferenceReceipt=async(id:string)=>{
        const result=await runtime.native({path:'/api/orgmaster/preferences/workbench/commands/'+id},session.native,async()=>session.native)
        assertNativeSuccess(result,false)
        return result.data.state==='committed'?result.data.receipt as WorkbenchPreferenceReceipt:undefined
      }
      if(url.pathname==='/api/ai/v1/describe'&&request.method==='GET'){
        const description=await guarded(async authority=>{
          const visible=nativeOperations.filter(operation=>authority.allowed(operation))
          const resourceTypes=[...new Set(visible.filter(operation=>!operation.pending).map(operation=>operation.resourceType))]
          const workspaceVisible=visible.some(operation=>operation.name==='workspace.version.read')
          return {...base,descriptorVersion,checkedInvoke:true,resources:resourceTypes.map(resourceType=>({resourceType,title:resourceType,description:'OrgMaster 原生資料；日期時間 ISO8601、業務日期 Asia/Taipei，無金額欄位',fields:{type:'object',description:'原生版本化文件的完整允許欄位'},relations:resourceType==='duty'?['assignment.employeeId','assignment.positionId','relation.dutyId','workspace.versionId']:[]})),
            operations:visible.filter(operation=>!operation.pending).map(operation=>operationSchemas.get(operation)!),
            coverage:{data:[...resourceTypes.map(name=>({name,status:'available'})),...(workspaceVisible?workspaceDataCategories.map(name=>({name:'workspace.'+name,status:'available'})):[]),
              ...visible.filter(operation=>operation.pending).map(operation=>({name:operation.resourceType,status:'pending',reason:operation.pending}))],operations:visible.map(operation=>({name:operation.name,status:operation.pending?'pending':'available',...(operation.pending?{reason:operation.pending}:{})}))}}
        });send(response,200,description);return
      }
      if(url.pathname==='/api/ai/v1/operations/readback'&&request.method==='POST'){
        const parsed=validated(readback,input),result=await guarded(async()=>{
          if(isSelfSession(session.authorizationVersion)) throw new AiAppError(403,'forbidden')
          const receipt=await runtime.store.receipt(session.native.principalId,parsed.operationId)
          if(!receipt){
            // File-backed native commands have an authoritative atomic receipt
            // even when the SQL index transaction did not commit.
            const native=await preferenceReceipt(parsed.operationId)
            return native?{...base,operationId:parsed.operationId,state:'committed',result:preferenceResult(native,runtime.origin)}:{...base,operationId:parsed.operationId,state:'not_found'}
          }
          const operation=nativeOperations.find(row=>row.name===receipt.operation)
          if(!operation)throw new AiAppError(404,'not_found')
          checkAuthority(await runtime.authority(session),session,operation)
          return {...base,operationId:parsed.operationId,state:'committed',result:receipt.result}
        });send(response,200,result);return
      }
      const checked=url.pathname==='/api/ai/v1/invoke-checked'
      if((!checked&&url.pathname!=='/api/ai/v1/invoke')||request.method!=='POST')throw new AiAppError(404,'not_found')
      const expected=checked?validated(checkedInvoke,input):undefined
      const parsed=expected??validated(invokeSchema,input),operation=nativeOperations.find(row=>row.name===parsed.operation)
      operationId=parsed.operationId
      // Reject stale schemas before parsing command inputs, reserving a
      // publication, consulting a receipt or reaching any native handler.
      if(expected&&(expected.expectedDescriptorVersion!==descriptorVersion||expected.expectedKind!==operation?.kind)){
        await guarded(async authority=>{
          checkAuthority(authority,session,operation)
          throw new AiAppError(409,'descriptor_changed')
        })
      }
      if(!operation)throw new AiAppError(404,'not_found')
      const operationValue=operationInput(operation,parsed.input)
      if(operation.pending)throw new AiAppError(503,'not_onboarded')
      if(operation.kind==='command'&&!parsed.operationId)throw new AiAppError(400,'invalid_request')
      if(operation.kind!=='command'&&parsed.operationId)throw new AiAppError(400,'invalid_request')
      if(operation.kind==='command')await guarded(async()=>{checkAuthority(await runtime.authority(session),session,operation)})
      const execute=()=>guarded(async()=>{
        checkAuthority(await runtime.authority(session),session,operation)
        const fingerprint=intentHash({operation:operation.name,input:operationValue})
        if(parsed.operationId){const existing=await runtime.store.receipt(session.native.principalId,parsed.operationId)
          if(existing){if(existing.operation!==operation.name||existing.intentHash!==fingerprint)throw new AiAppError(409,'operation_conflict');return {...existing.result as object,requestId}}
          const fileReceipt=await preferenceReceipt(parsed.operationId)
          if(fileReceipt){
            if(operation.name!=='preferences.update'||fileReceipt.moduleId!==operationValue.moduleId||fileReceipt.listWidthPx!==operationValue.listWidthPx)throw new AiAppError(409,'operation_conflict')
            return {...preferenceResult(fileReceipt,runtime.origin),requestId}
          }
        }
        const revalidate=async()=>{checkAuthority(await runtime.authority(session),session,operation);return session.native}
        const queriedAt=new Date().toISOString()
        let data:unknown,completeness:unknown={state:'complete'},sourceVersion:string|undefined
        let sources:Array<{appKey:string;resourceType:string;id:string;url:string;version?:string;updatedAt?:string}>=[]
        if(operation.name==='duties.current.mine'||operation.name==='employment.current.mine'){
          const result=await readMine(runtime.root,session.native,revalidate,queriedAt)
          const rows=operation.name==='employment.current.mine'?[result.employment]:result.rows
          const paged=page(rows,operationValue,session,secret,intentHash({version:result.version,date:queriedAt.slice(0,10),rows}),operation.name)
          data=paged.data;completeness=paged.completeness;sourceVersion=result.version.revision
          sources=[{appKey:AI_APP,resourceType:'workspace',id:result.version.id,url:new URL('/?panels=organization',runtime.origin).href,version:result.version.revision,updatedAt:result.version.updatedAt},
            ...(operation.name==='employment.current.mine'?[{appKey:AI_APP,resourceType:'employee',id:session.native.employeeId,url:new URL('/?panels=employees&employee='+encodeURIComponent(session.native.employeeId),runtime.origin).href,version:result.version.revision}]:
              (paged.data as typeof result.rows).map(row=>({appKey:AI_APP,resourceType:'duty',id:row.id,url:new URL(row.sourceUrl,runtime.origin).href,version:row.revision,updatedAt:row.updatedAt})))]
        }else{
          const feed=operation.name==='pdm.change_feed.read'
          const {cursor:_cursor,...feedParameters}=operationValue
          const feedBinding=feed?intentHash({principal:session.native.principalId,employee:session.native.employeeId,connection:session.connectionId,generation:session.generation,operation:operation.name,parameters:feedParameters}):undefined
          const feedCursor=feed&&operationValue.cursor?decodeCursor(operationValue.cursor,secret):undefined
          if(feedCursor&&(feedCursor.binding!==feedBinding||!Number.isSafeInteger(feedCursor.after)||feedCursor.after<=operationValue.after))throw new AiAppError(409,'cursor_stale')
          const route=operation.route!(feedCursor?{...operationValue,after:feedCursor.after}:operationValue)
          // Bind native command IDs to the original operation ID, never accept a second intent key.
          if(parsed.operationId&&route.body&&typeof route.body==='object'){
            const original=route.body as Record<string,any>
            if(operation.name==='methods.create'){
              if(original.input.creationRequestId!==parsed.operationId)throw new AiAppError(409,'operation_conflict')
            }else{
            if(original.commandId&&original.commandId!==parsed.operationId||original.command?.commandId&&original.command.commandId!==parsed.operationId)throw new AiAppError(409,'operation_conflict')
            route.body={...original,commandId:parsed.operationId,...(original.command?{command:{...original.command,commandId:parsed.operationId}}:{})}
            if(operation.name==='preferences.update')route.body={...route.body as object,requestId}
            }
          }
          const result=await runtime.native(route,session.native,revalidate);assertNativeSuccess(result,operation.kind==='command')
          if(operation.kind==='attachment'){
            if(result.bytes.length>8*1024*1024)throw new AiAppError(413,'limit_exceeded')
            data={mimeType:result.headers['content-type']??'application/octet-stream',encoding:'base64',content:result.bytes.toString('base64'),filename:operationValue.id}
          }else data=result.data
          const listKey=operation.name==='workspace.index'?'versions':operation.name==='governance.audit.read'?'auditEvents':/^methods\.(readable|draft)\.list$/.test(operation.name)?'summaries':undefined
          if(listKey){
            const rows=listKey==='auditEvents'?[...result.data.document.auditEvents].reverse():result.data[listKey]
            if(!Array.isArray(rows))throw new AiAppError(503,'source_unavailable')
            const paged=page(rows,operationValue,session,secret,intentHash({revision:result.data.revision??result.data.manifestRevision,rows}),operation.name)
            completeness=paged.completeness
            data=listKey==='auditEvents'?{items:paged.data,revision:result.data.revision,...('nextCursor' in paged.completeness?{nextCursor:paged.completeness.nextCursor}:{})}:{...result.data,[listKey]:paged.data}
          }
          sourceVersion=result.headers['x-orgmaster-revision']??result.headers['x-orgmaster-governance-revision']??result.headers['x-orgmaster-management-method-revision']??result.data?.revision??result.data?.version?.revision
          if(feed){
            if(!Array.isArray(result.data.items)||typeof result.data.hasMore!=='boolean'||!sourceVersion)throw new AiAppError(503,'source_unavailable')
            const feedVersion=intentHash({governance:sourceVersion,organization:result.data.currentOrganizationRevision??null})
            if(feedCursor?.sourceVersion&&feedCursor.sourceVersion!==feedVersion)throw new AiAppError(409,'cursor_stale')
            const next=result.data.nextCursor
            if(result.data.hasMore&&(!Number.isSafeInteger(next)||next<=(feedCursor?.after??operationValue.after)))throw new AiAppError(503,'source_unavailable')
            const cursor=result.data.hasMore?encodeCursor({binding:feedBinding,after:next,sourceVersion:feedVersion},secret):undefined
            completeness=cursor?{state:'page',nextCursor:cursor}:{state:'complete'};data={...result.data,nextCursor:cursor??null}
          }
          sources=[{appKey:AI_APP,resourceType:operation.resourceType,id:operationValue.id??operation.resourceType,url:new URL(nativeSourceUrl(operation,operationValue),runtime.origin).href,...(sourceVersion?{version:sourceVersion}:{})}]
          // Native audit pages must not be presented as a complete history.
          if(!feed&&result.data?.nextCursor!=null)completeness={state:'page',nextCursor:String(result.data.nextCursor)}
          if(result.data?.versions?.some((row:any)=>row.loadStatus==='failed'))completeness={state:'partial',reason:'native_version_unavailable'}
        }
        // A native policy publication may intentionally invalidate this session.
        // Its own authorized transaction and receipt still commit normally.
        if(operation.kind!=='command')await revalidate()
        const result=operation.name==='preferences.update'?preferenceResult((await preferenceReceipt(parsed.operationId!))!,runtime.origin):{...base,requestId,...(parsed.operationId?{operationId:parsed.operationId}:{}),data,
          provenance:{queriedAt,...(sourceVersion?{sourceVersion}:{}),sources},completeness}
        if(parsed.operationId)await runtime.store.commit(session.native.principalId,parsed.operationId,{operation:operation.name,intentHash:fingerprint,result})
        return result
      })
      const result=operation.kind==='command'?await withPersistenceActor(actor,()=>withOrgmasterAiPublication(session.native.principalId,parsed.operationId!,{operation:operation.name,input:operationValue},execute,aiPublicationOptions(operation.name,operationValue))):await execute()
      send(response,200,result)
    }
    void (runtime?.scope?runtime.scope(run):run()).catch(error=>{
      const failure=error instanceof AiAppError?error:new AiAppError(503,operationId?'operation_unknown':'source_unavailable')
      timing?.finish(failure.status,failure.code)
      send(response,failure.status,{contractVersion:AI_CONTRACT,error:{code:failure.code,message:failure.code,requestId,retryable:failure.status===503&&!operationId,...(operationId?{operationId}:{})}})
    })
  }
}
