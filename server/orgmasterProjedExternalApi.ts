import type { createGreaseTrapQualificationService } from './orgmasterGreaseTrap'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import type { ManagedLoginCallerVerifier } from './orgmasterManagedLoginApi'
import { verifiedGovernanceActor } from './orgmasterRequestIdentity'
import { ProjedExternalError, type ProjedExternalService } from './orgmasterProjedExternal'
import type { createProjedUsersService } from './orgmasterProjedUsers'
import { verifyLocalAiRequest } from '../contracts/ai-app/v1/local-workload.mjs'
import { localAiWorkloadOrigin } from './orgmasterLocalAiWorkload'

export const PROJED_EXTERNAL_NOTIFICATION_PATH = '/api/internal/projed-external-requests/v1'
export const PROJED_EXTERNAL_READBACK_PATH = PROJED_EXTERNAL_NOTIFICATION_PATH+'/readback'
export const PROJED_EXTERNAL_MANAGEMENT_PATH = '/api/orgmaster/projed-external-requests/v1'
export const PROJED_USERS_MANAGEMENT_PATH = '/api/orgmaster/projed-users/v1'
export const GREASE_TRAP_MANAGEMENT_PATH = '/api/orgmaster/grease-trap-qualifications/v1'
async function rawBody(request: IncomingMessage) {
  if (String(request.headers['content-type']).split(';')[0].trim() !== 'application/json') throw new ProjedExternalError(400, 'EXTERNAL_REQUEST_INVALID')
  let size = 0; const chunks: Buffer[] = []
  for await (const part of request) {
    const chunk = Buffer.from(part); size += chunk.length
    if (size > 12_000) throw new ProjedExternalError(400, 'EXTERNAL_REQUEST_INVALID')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
function parseBody(raw:string){
  try { return JSON.parse(raw) as unknown }
  catch { throw new ProjedExternalError(400, 'EXTERNAL_REQUEST_INVALID') }
}
async function body(request:IncomingMessage){return parseBody(await rawBody(request))}
function verifyLocalProjed(request:IncomingMessage,raw:string){
  try{
    if(!localAiWorkloadOrigin())throw Error()
    const origin=process.env.ORGMASTER_AI_ORIGIN!,url=new URL(origin),key=JSON.parse(process.env.JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON??'{}').projed
    if(url.origin!==origin||url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||request.headers.host!==url.host||request.headers.forwarded||request.headers['x-forwarded-host']||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.socket.remoteAddress??'')||typeof key!=='string')throw Error()
    verifyLocalAiRequest({proof:request.headers.authorization!.slice(11),publicKey:key,subject:'projed',audience:origin,method:request.method??'GET',url:new URL(request.url??'/',origin).href,body:raw})
  }catch{throw new ProjedExternalError(401,'EXTERNAL_CALLER_INVALID')}
}
function send(response: ServerResponse, status: number, value: unknown) {
  response.statusCode = status; response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'private, no-store'); response.end(JSON.stringify(value))
}
const ownerErrorStatuses: Record<string, number> = {
  EXTERNAL_REQUEST_INVALID: 400, EXTERNAL_CALLER_INVALID: 401, IDENTITY_CONTEXT_REQUIRED: 401,
  EXTERNAL_ADMIN_REQUIRED: 403, EXTERNAL_ORIGIN_INVALID: 403, EXTERNAL_NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405, EXTERNAL_CONFLICT: 409, EXTERNAL_IDENTITY_CONFLICT: 409,
  EXTERNAL_QUALIFICATION_UNAVAILABLE: 503,
  PROJED_USER_REQUEST_INVALID: 400, PROJED_USER_ADMIN_REQUIRED: 403, PROJED_USER_NOT_FOUND: 404,
  AUTH_RECENT_REQUIRED:403,GREASE_TRAP_ADMIN_REQUIRED:403,GREASE_TRAP_REQUEST_INVALID:400,GREASE_TRAP_TARGET_INACTIVE:409,GREASE_TRAP_CONFLICT:409,GREASE_TRAP_QUALIFICATION_UNAVAILABLE:503,
  PROJED_USER_CONFLICT: 409, PROJED_USER_DIRECTORY_UNAVAILABLE: 503,
  PROJED_EMPLOYEE_LINK_TARGET_INVALID: 409, PROJED_EMPLOYEE_LINK_PROOF_INVALID: 409,
  PROJED_EMPLOYEE_LINK_CONFLICT: 409, PROJED_EMPLOYEE_DIRECTORY_UNAVAILABLE: 503,
}
function ownerFailure(error: unknown) {
  // An injected owner service and a compiled HTTP server need not share a class
  // constructor. Preserve only exact code/status pairs from the owner protocol.
  if (error && typeof error === 'object' && 'code' in error && 'status' in error
    && typeof error.code === 'string' && Object.hasOwn(ownerErrorStatuses, error.code)
    && error.status === ownerErrorStatuses[error.code]) return { status: error.status, code: error.code }
  return { status: 503, code: 'EXTERNAL_QUALIFICATION_UNAVAILABLE' }
}
export function createProjedExternalMiddleware(service?: ProjedExternalService | ReturnType<typeof createProjedUsersService> | ReturnType<typeof createGreaseTrapQualificationService>, verifier?: ManagedLoginCallerVerifier, mode: 'internal' | 'management' | 'users' | 'grease-trap' = 'management'): Connect.NextHandleFunction {
  return (request, response, next) => {
    const url = new URL(request.url ?? '/', 'http://orgmaster.local')
    const history = mode === 'grease-trap' && url.pathname === GREASE_TRAP_MANAGEMENT_PATH + '/changes'
    const readback=mode==='internal'&&url.pathname===PROJED_EXTERNAL_READBACK_PATH
    if (!history && !readback && url.pathname !== (mode === 'internal' ? PROJED_EXTERNAL_NOTIFICATION_PATH : mode === 'grease-trap' ? GREASE_TRAP_MANAGEMENT_PATH : mode === 'users' ? PROJED_USERS_MANAGEMENT_PATH : PROJED_EXTERNAL_MANAGEMENT_PATH)) return next()
    const handle = async () => {
      if (!service) throw new ProjedExternalError(503, 'EXTERNAL_QUALIFICATION_UNAVAILABLE')
      if (url.search && (!history || [...url.searchParams.keys()].some(key => key !== 'cursor') || url.searchParams.getAll('cursor').length !== 1 || !/^[0-9]{1,7}$/.test(url.searchParams.get('cursor') ?? ''))) throw new ProjedExternalError(400, 'EXTERNAL_REQUEST_INVALID')
      if (mode==='internal') {
        if (request.method !== 'POST' || request.headers.cookie || request.headers.origin) throw new ProjedExternalError(400, 'EXTERNAL_REQUEST_INVALID')
        const authorization = request.headers.authorization
        let value:unknown
        if(authorization?.startsWith('JenfuLocal ')){
          const raw=await rawBody(request);verifyLocalProjed(request,raw);value=parseBody(raw)
        }else{
          if (!verifier) throw new ProjedExternalError(503, 'EXTERNAL_QUALIFICATION_UNAVAILABLE')
          if (!authorization?.startsWith('Bearer ') || authorization.length > 16384) throw new ProjedExternalError(401, 'EXTERNAL_CALLER_INVALID')
          await verifier.verify(authorization.slice(7)).catch(() => { throw new ProjedExternalError(401, 'EXTERNAL_CALLER_INVALID') })
          value=await body(request)
        }
        if (!('notify' in service)) throw new ProjedExternalError(503, 'EXTERNAL_QUALIFICATION_UNAVAILABLE')
        if(readback){if(!service.readback)throw new ProjedExternalError(503,'EXTERNAL_QUALIFICATION_UNAVAILABLE');return service.readback(value)}
        return service.notify(value)
      }
      const actor = verifiedGovernanceActor(request)
      if (!actor) throw new ProjedExternalError(401, 'IDENTITY_CONTEXT_REQUIRED')
      if (history) {
        if (request.method !== 'GET') throw new ProjedExternalError(405, 'METHOD_NOT_ALLOWED')
        if (!('history' in service)) throw new ProjedExternalError(503, 'EXTERNAL_QUALIFICATION_UNAVAILABLE')
        return service.history(actor, Number(url.searchParams.get('cursor') ?? 0))
      }
      if (request.method === 'GET') return service.manage(actor)
      if (request.method !== 'POST') throw new ProjedExternalError(405, 'METHOD_NOT_ALLOWED')
      try {
        const origin = new URL(String(request.headers.origin ?? ''))
        if (!['https:', 'http:'].includes(origin.protocol) || origin.host !== request.headers.host || request.headers['sec-fetch-site'] === 'cross-site') throw new Error()
      } catch { throw new ProjedExternalError(403, 'EXTERNAL_ORIGIN_INVALID') }
      return service.manage(actor, await body(request))
    }
    void handle().then(value => send(response, 200, value)).catch(error => {
      request.resume()
      const failure = ownerFailure(error)
      send(response, failure.status, { code: failure.code })
    })
  }
}
export function projedExternalApiPlugin(mode: 'internal' | 'management' | 'users' | 'grease-trap', runtime: () => { projedExternal?: ProjedExternalService; projedUsers?: ReturnType<typeof createProjedUsersService>; greaseTrapQualifications?: ReturnType<typeof createGreaseTrapQualificationService>; projedExternalCallerVerifier?: ManagedLoginCallerVerifier }): Plugin {
  const use = (server: { middlewares: { use: (middleware: Connect.NextHandleFunction) => unknown } }) => {
    const value = runtime(); server.middlewares.use(createProjedExternalMiddleware(mode === 'grease-trap' ? value.greaseTrapQualifications : mode === 'users' ? value.projedUsers : value.projedExternal, value.projedExternalCallerVerifier, mode))
  }
  return { name: `orgmaster-projed-external-${mode}-api`, configureServer: use, configurePreviewServer: use }
}
