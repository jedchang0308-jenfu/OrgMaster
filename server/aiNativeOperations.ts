import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { Connect } from 'vite'
import { z } from 'zod'
import { createInputSchema, editorDocumentSchema } from '../src/managementMethods/schema'
import { currentDutiesMine, currentEmploymentMine } from './aiCurrentDuties'
import { AiAppError, recordSchema, pageSchema, validated } from './aiAppContract'
import type { OrgmasterSession } from './orgmasterSessionRepository'
import { setVerifiedRequestIdentity, setTrustedRequestIdentityRevalidator } from './orgmasterRequestIdentity'
import { getWorkspaceIndex, openWorkspace } from './orgmasterWorkspaceStore'
import { WORKBENCH_PREFERENCE_MODULES } from './workbenchPreferenceRepository'

const object = z.record(z.string(), z.unknown())
const empty = z.object({}).strict()
const idBody = recordSchema.extend({ body: object }).strict()
const view = z.enum(['readable','draft']).default('readable')
export type NativeOperation = { name: string; kind: 'query' | 'command' | 'attachment'; resourceType: string; description: string;
  permission: string; input: z.ZodType; route?: (input: any) => { path: string; method?: string; body?: unknown; rawBody?:Buffer; headers?:Record<string,string> }; pending?: string }
const workspace = '/api/orgmaster/workspace'
const methods = '/api/orgmaster/management-methods'
const governance = '/api/orgmaster/governance'
const id = (value: string) => encodeURIComponent(value)
/** Closed mappings to native operations. No caller supplied URL, method, SQL or actor. */
export const nativeOperations: NativeOperation[] = [
  { name:'duties.current.mine',kind:'query',resourceType:'duty',description:'本人在現行版、台灣當日有效任職的職掌；含所有責任類型及穩定關聯',permission:'self_current',input:pageSchema },
  { name:'employment.current.mine',kind:'query',resourceType:'employment',description:'本人現行Employee、有效任職及職位/部門；即使未配置職掌也可核對身分與任職',permission:'self_current',input:pageSchema },
  { name:'workspace.index',kind:'query',resourceType:'workspace',description:'現行、草稿及封存版本索引；loadStatus failed 不代表空資料',permission:'workspace',input:pageSchema,route:()=>({path:workspace}) },
  { name:'workspace.version.read',kind:'query',resourceType:'workspace',description:'指定版本全部組織資料、員工、部門、任職、職掌、流程、風險、圖形及關聯',permission:'workspace',input:recordSchema,route:v=>({path:`${workspace}/versions/${id(v.id)}`}) },
  { name:'workspace.draft.create',kind:'command',resourceType:'workspace',description:'沿原生 CAS 從版本建立規劃草稿',permission:'orgmaster.governance.manage',input:object,route:v=>({path:workspace+'/versions',method:'POST',body:v}) },
  { name:'workspace.version.save',kind:'command',resourceType:'workspace',description:'沿原生完整性、CAS 及先撤後發布儲存整份版本；支援所有組織新增修改刪除',permission:'orgmaster.governance.manage',input:idBody,route:v=>({path:`${workspace}/versions/${id(v.id)}`,method:'PUT',body:v.body}) },
  { name:'workspace.version.update',kind:'command',resourceType:'workspace',description:'沿原生 CAS 重新命名、封存或還原草稿',permission:'orgmaster.governance.manage',input:idBody,route:v=>({path:`${workspace}/versions/${id(v.id)}`,method:'PATCH',body:v.body}) },
  ...(['readable','draft'] as const).flatMap(selected=>[
    { name:`methods.${selected}.list`,kind:'query' as const,resourceType:'management_method',description:`完整${selected==='draft'?'草稿':'公司閱讀版'}管理辦法索引`,permission:`orgmaster.management_method.read_${selected}`,input:pageSchema.extend({q:z.string().max(120).optional()}).strict(),route:(v:any)=>({path:`${methods}?view=${selected}&q=${id(v.q??'')}`}) },
    { name:`methods.${selected}.read`,kind:'query' as const,resourceType:'management_method',description:'管理辦法全文、歷程、章節及可見附件關聯',permission:`orgmaster.management_method.read_${selected}`,input:recordSchema,route:(v:any)=>({path:`${methods}/${id(v.id)}?view=${selected}`}) },
  ]),
  { name:'methods.attachment.read',kind:'attachment',resourceType:'attachment',description:'沿所屬辦法及 draft/readable 權限讀取原生媒體；最大 8MiB',permission:'method_attachment',input:z.object({id:z.string().min(1).describe('附件媒體 ID，從對應 view 的 methods.draft.read 或 methods.readable.read 取得。'),resourceId:z.string().min(1).describe('所屬管理辦法的 method.id。'),view,action:z.enum(['preview','download'])}).strict(),route:v=>({path:`${methods}/media/${id(v.id)}?methodId=${id(v.resourceId)}&view=${v.view}`}) },
  {name:'methods.create',kind:'command',resourceType:'management_method',description:'用工具本人額度產生的正文或人工正文建立原生辦法；不呼叫公司模型',permission:'orgmaster.management_method.create',input:z.object({input:createInputSchema,title:z.string().trim().min(1).max(120),body:editorDocumentSchema}).strict(),route:v=>({path:methods+'/manual',method:'POST',body:v})},
  {name:'methods.attachment.upload',kind:'command',resourceType:'attachment',description:'沿原生辦法媒體上傳、所屬辦法與 MIME 檢查，最大8MiB',permission:'orgmaster.management_method.edit_draft',input:z.object({resourceId:z.string().min(1).describe('從 methods.draft.read 取得所屬管理辦法的 method.id。'),mimeType:z.string().min(1).max(100),content:z.string().regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/).max(12*1024*1024),altText:z.string().max(300).default('')}).strict(),route:v=>({path:methods+'/media?methodId='+id(v.resourceId),method:'POST',rawBody:Buffer.from(v.content,'base64'),headers:{'content-type':v.mimeType,'x-orgmaster-media-alt':encodeURIComponent(v.altText)}})},
  ...([
    ['draft.save','draft','PATCH','edit_draft'], ['metadata.update','metadata','PATCH','manage_metadata'],
    ['readable.provide','readable','POST','manage_read_availability'],['readable.stop','readable','DELETE','manage_read_availability'],
    ['draft.restore','restore','POST','edit_draft'],
  ] as const).map(([name,path,method,permission])=>({name:'methods.'+name,kind:'command' as const,resourceType:'management_method',description:'沿原生管理辦法命令、CAS、版本歷程與 audit',permission:'orgmaster.management_method.'+permission,input:idBody,route:(v:any)=>({path:`${methods}/${id(v.id)}/${path}`,method,body:v.body})})),
  { name:'governance.read',kind:'query',resourceType:'governance',description:'原生可見治理政策、草稿、全部角色與任用、委派及發布索引',permission:'workspace',input:empty,route:()=>({path:governance}) },
  {name:'governance.session.read',kind:'query',resourceType:'governance',description:'本人原生權限投影與治理入口能力',permission:'authenticated',input:empty,route:()=>({path:governance+'/session'})},
  {name:'methods.session.read',kind:'query',resourceType:'management_method',description:'本人原生辦法能力及可用狀態',permission:'authenticated',input:empty,route:()=>({path:methods+'/session'})},
  {name:'governance.employee_recommendations.read',kind:'query',resourceType:'governance',description:'原生任用建議規則與證據；不呼叫公司模型，語意補充由工具使用本人額度',permission:'orgmaster.governance.manage',input:object,route:v=>({path:governance+'/employee-recommendations',method:'POST',body:v})},
  { name:'governance.version.read',kind:'query',resourceType:'governance',description:'原生已發布歷史政策全文',permission:'workspace',input:recordSchema,route:v=>({path:`${governance}/versions/${id(v.id)}`}) },
  { name:'governance.audit.read',kind:'query',resourceType:'audit',description:'原生完整治理歷程，以本人與來源版本綁定的游標分頁',permission:'workspace',input:pageSchema,route:()=>({path:governance}) },
  { name:'duties.map.read',kind:'query',resourceType:'duty_map',description:'指定版本的完整職掌心智圖、成長飛輪及可見管理辦法關聯',permission:'workspace',input:recordSchema,route:v=>({path:`/api/orgmaster/duty-map?versionId=${id(v.id)}`}) },
  { name:'duties.method_links.read',kind:'query',resourceType:'duty_map',description:'依原生工作區與辦法權限反查職掌關聯',permission:'workspace',input:z.object({versionId:z.string().min(1),methodId:z.string().min(1)}).strict(),route:v=>({path:`/api/orgmaster/duty-map/method-links?versionId=${id(v.versionId)}&methodId=${id(v.methodId)}`}) },
  { name:'users.read',kind:'query',resourceType:'identity',description:'原生整合使用者清單與精確 Principal／Employee 映射',permission:'native_admin',input:empty,route:()=>({path:'/api/orgmaster/users/v1'}) },
  { name:'identity.employee.read',kind:'query',resourceType:'identity',description:'原生員工帳號、Directory 觀測與關聯紀錄',permission:'orgmaster.identity.view',input:recordSchema,route:v=>({path:`/api/orgmaster/employees/${id(v.id)}/managed-identity`}) },
  { name:'identity.employee_numbers.read',kind:'query',resourceType:'identity',description:'原生員工編號登記與歷史',permission:'orgmaster.identity.view',input:empty,route:()=>({path:'/api/orgmaster/employee-numbers'}) },
  ...([
    ['employee_number.assign','employee-number','PUT','orgmaster.employee-number.manage'],
    ['candidate.create','managed-identity/candidate','POST','orgmaster.identity.link'],
    ['candidate.confirm','managed-identity/confirm','POST','orgmaster.identity.link'],
    ['refresh','managed-identity/refresh','POST','orgmaster.identity.refresh'],
  ] as const).map(([name,path,method,permission])=>({name:'identity.'+name,kind:'command' as const,resourceType:'identity',description:'沿原生verified-session身分管理命令、CAS與Directory前提',permission,input:idBody,route:(v:any)=>({path:'/api/orgmaster/employees/'+id(v.id)+'/'+path,method,body:v.body})})),
  {name:'identity.activation.read',kind:'query',resourceType:'identity',description:'原生帳號啟用前提檢查；workspaceRevision 取 workspace.version.read.version.revision，不建立或修改帳號',permission:'orgmaster.identity.view',input:recordSchema.extend({workspaceRevision:z.string().min(1)}).strict(),route:v=>({path:'/api/orgmaster/employees/'+id(v.id)+'/activation-check',method:'POST',body:{workspaceRevision:v.workspaceRevision}})},
  { name:'administration.read',kind:'query',resourceType:'administration',description:'原生平台／各 App 精確管理任用、能力定義及版本',permission:'platform_admin',input:empty,route:()=>({path:governance+'/administrators'}) },
  { name:'administration.preview',kind:'query',resourceType:'administration',description:'原生管理任用預覽；近期本人核身條件不變',permission:'platform_admin',input:object,route:v=>({path:governance+'/administrators/preview',method:'POST',body:v}) },
  { name:'administration.command',kind:'command',resourceType:'administration',description:'原生新增／撤銷管理任用；先撤後發布與受控 lifecycle',permission:'platform_admin',input:object,route:v=>({path:governance+'/administrators/commands',method:'POST',body:v}) },
  { name:'administration.command.read',kind:'query',resourceType:'administration',description:'原生管理任用命令收據',permission:'platform_admin',input:recordSchema,route:v=>({path:governance+'/administrators/commands/'+id(v.id)}) },
  ...([
    ['projed.users','/api/orgmaster/projed-users/v1'],['projed.external','/api/orgmaster/projed-external-requests/v1'],
    ['grease.qualifications','/api/orgmaster/grease-trap-qualifications/v1'],
  ] as const).flatMap(([name,path])=>[
    {name:name+'.read',kind:'query' as const,resourceType:'application_qualification',description:'原生跨系統資格與可見帳號；以 owner SQL 逐項判權',permission:'native_admin',input:empty,route:()=>({path})},
    {name:name+'.command',kind:'command' as const,resourceType:'application_qualification',description:'原生資格設定／撤銷／員工關聯命令，保留 Principal 與既有業務資料',permission:'native_admin',input:object,route:(v:any)=>({path,method:'POST',body:v})},
  ]),
  ...([
    ['employees','employees'],['assignments','role-assignments'],['management_grants','management-grants'],['catalog','catalog/activation'],
  ] as const).map(([name,path])=>({name:'financial.'+name+'.read',kind:'query' as const,resourceType:'financial_authority',description:'OrgMaster 擁有的財務任用／管理／目錄治理資料；不是 FMS 業務 core',permission:'orgmaster.governance.manage',input:empty,route:()=>({path:governance+'/applications/financial-management-system/'+path})})),
  ...([
    ['assignments','role-assignments'],['management_grants','management-grants'],['initial_authority','initial-authority'],['catalog','catalog/activation'],
  ] as const).flatMap(([name,path])=>[
    {name:'financial.'+name+'.preview',kind:'query' as const,resourceType:'financial_authority',description:'原生財務權限變更預覽',permission:'orgmaster.governance.manage',input:object,route:(v:any)=>({path:governance+'/applications/financial-management-system/'+path+'/preview',method:'POST',body:v})},
    {name:'financial.'+name+'.publish',kind:'command' as const,resourceType:'financial_authority',description:'原生財務權限變更與撤權發布',permission:'orgmaster.governance.publish',input:object,route:(v:any)=>({path:governance+'/applications/financial-management-system/'+path+(name==='catalog'?'/activate':'/publish'),method:'POST',body:v})},
  ]),
  {name:'pdm.role_capabilities.read',kind:'query',resourceType:'pdm_authority',description:'OrgMaster 擁有的 PDM 角色能力及 catalog provenance',permission:'authenticated',input:empty,route:()=>({path:governance+'/applications/ai-pdm/role-capabilities'})},
  {name:'pdm.role_capability.read',kind:'query',resourceType:'pdm_authority',description:'原生指定 PDM 角色能力與版本',permission:'authenticated',input:recordSchema,route:v=>({path:governance+'/applications/ai-pdm/role-capabilities/'+id(v.id)})},
  ...(['preview','publish'] as const).map(action=>({name:'pdm.role_capability.'+action,kind:action==='publish'?'command' as const:'query' as const,resourceType:'pdm_authority',description:'沿原生 PDM 角色能力命令與撤權／發布規則',permission:action==='publish'?'orgmaster.governance.publish':'orgmaster.governance.manage',input:idBody,route:(v:any)=>({path:governance+'/applications/ai-pdm/role-capabilities/'+id(v.id)+'/'+action,method:'POST',body:v.body})})),
  {name:'pdm.command.read',kind:'query',resourceType:'pdm_authority',description:'原生 PDM 角色命令收據',permission:'authenticated',input:recordSchema,route:v=>({path:governance+'/applications/ai-pdm/commands/'+id(v.id)})},
  {name:'pdm.change_feed.read',kind:'query',resourceType:'pdm_authority',description:'原生可見角色能力變更流；保留來源retention拒絕與本人游標',permission:'authenticated',input:pageSchema.extend({after:z.number().int().nonnegative().default(0)}).strict(),route:v=>({path:governance+'/applications/ai-pdm/change-feed?after='+v.after+'&limit='+Math.min(v.pageSize,100)})},
  ...([['catalog','catalog/activation'],['initial_authority','initial-authority'],['assignments','role-assignments'],['management_grants','management-grants']] as const).map(([name,path])=>({name:'financial.'+name+'.command.read',kind:'query' as const,resourceType:'financial_authority',description:'原生財務目錄／任用命令收據，保留原本人判權與not_found',permission:'workspace',input:recordSchema,route:(v:any)=>({path:governance+'/applications/financial-management-system/'+path+'/commands/'+id(v.id)})})),
  {name:'pdm.command.resolve',kind:'command',resourceType:'pdm_authority',description:'沿原生未知命令結果處理',permission:'orgmaster.governance.manage',input:idBody,route:v=>({path:governance+'/applications/ai-pdm/commands/'+id(v.id)+'/resolve-unknown',method:'POST',body:v.body})},
  {name:'governance.command.read',kind:'query',resourceType:'governance',description:'原生治理命令結果',permission:'workspace',input:recordSchema,route:v=>({path:governance+'/commands/'+id(v.id)})},
  {name:'identity.current_link.command',kind:'command',resourceType:'identity',description:'原生目前登入身分連結命令，仍沿exact verified Principal',permission:'orgmaster.governance.manage',input:object,route:v=>({path:governance+'/identity-links/current',method:'POST',body:v})},
  {name:'preferences.read',kind:'query',resourceType:'preference',description:'本人原生工作台欄寬偏好',permission:'authenticated',input:empty,route:()=>({path:'/api/orgmaster/preferences/workbench'})},
  {name:'preferences.update',kind:'command',resourceType:'preference',description:'本人工作台偏好更新；原生原子檔案保存意圖、效果與可讀回收據',permission:'authenticated',input:z.object({moduleId:z.enum(WORKBENCH_PREFERENCE_MODULES),listWidthPx:z.number().int()}).strict(),route:v=>({path:'/api/orgmaster/preferences/workbench/'+v.moduleId,method:'PUT',body:{version:1,listWidthPx:v.listWidthPx}})},
  {name:'account_enrollment.read',kind:'query',resourceType:'account_enrollment',description:'舊帳號邀請與申請紀錄',permission:'orgmaster.identity.view',input:recordSchema,pending:'native-disabled：正常server預設accountEnrollmentEnabled=false；DEV045僅Vite隔離deterministic fixture，非本候選已啟用產品資料'},
  {name:'account_enrollment.command',kind:'command',resourceType:'account_enrollment',description:'原生帳號邀請、建立、取消與處理',permission:'orgmaster.identity.invite',input:object,pending:'native-disabled：原生非development provider=null且ledger commit拒絕；沿DEV045 Production Provisioning Gated，不由AI啟用fake provider或正式建帳'},
  {name:'organization_scenario.read',kind:'query',resourceType:'organization_scenario',description:'DEV-073組織與辦法聯合試排',permission:'workspace',input:recordSchema,pending:'原工作區DEV-073尚未納入本候選基底；保持該未提交工作，不把缺少來源視為空資料'},
  {name:'privileged_assignments.read',kind:'query',resourceType:'privileged_assignment',description:'原生高權限任用與版本',permission:'orgmaster.governance.manage',input:empty,route:()=>({path:governance+'/privileged-assignments?applicationId=ai-pdm&stableRoleId=role-system-admin'})},
  {name:'privileged_assignments.command.read',kind:'query',resourceType:'privileged_assignment',description:'原生高權限任用命令收據',permission:'workspace',input:recordSchema,route:v=>({path:governance+'/privileged-assignments/commands/'+id(v.id)})},
  ...(['preview','publish'] as const).map(action=>({name:'privileged_assignments.'+action,kind:action==='publish'?'command' as const:'query' as const,resourceType:'privileged_assignment',description:'原生高權限任用預覽／發布',permission:action==='publish'?'orgmaster.governance.publish':'orgmaster.governance.manage',input:object,route:(v:any)=>({path:governance+'/privileged-assignments/'+action,method:'POST',body:v})})),
  ...([['draft.update','/draft','PATCH'],['changes.apply','/changes','POST'],['version.publish','/versions','POST'],['assignment.validate','/validate/assignment','POST']] as const)
    .map(([name,path,method])=>({name:'governance.'+name,kind:'command' as const,resourceType:'governance',description:'沿原生治理命令、verified-session writer、CAS、撤權與 audit',permission:name==='version.publish'?'orgmaster.governance.publish':name==='assignment.validate'?'orgmaster.governance.simulate':'orgmaster.governance.manage',input:object,route:(v:any)=>({path:governance+path,method,body:v})})),
]

export type NativeResult = { status: number; data: any; headers: Record<string,string>; bytes: Buffer }
export type NativeCall = (route: {path:string;method?:string;body?:unknown;rawBody?:Buffer;headers?:Record<string,string>}, session: OrgmasterSession, revalidate:()=>Promise<OrgmasterSession>)=>Promise<NativeResult>
/** Execute the same middleware as a human request, with the verified native session bound by the auth adapter. */
export function createNativeCall(middlewares: Connect.NextHandleFunction[], origin: string): NativeCall {
  return async (route, session, revalidate) => new Promise((resolve, reject) => {
    const raw = route.rawBody ?? (route.body === undefined ? undefined : Buffer.from(JSON.stringify(route.body)))
    const request = Readable.from(raw ? [raw] : []) as unknown as IncomingMessage
    request.url=route.path;request.method=route.method??'GET'
    request.headers={host:new URL(origin).host,origin,'content-type':'application/json',...route.headers,...(raw?{'content-length':String(raw.length)}:{})}
    setVerifiedRequestIdentity(request, session);setTrustedRequestIdentityRevalidator(request,revalidate)
    const response = new EventEmitter() as ServerResponse
    const headers:Record<string,string>={};let ended=false
    Object.defineProperties(response,{writableEnded:{get:()=>ended},destroyed:{value:false}})
    response.statusCode=200
    response.setHeader=((name:string,value:unknown)=>{headers[name.toLowerCase()]=String(value);return response}) as ServerResponse['setHeader']
    response.getHeader=((name:string)=>headers[name.toLowerCase()]) as ServerResponse['getHeader']
    response.end=((body?:string|Buffer)=>{ended=true;const bytes=Buffer.from(body??'');let data:unknown
      try{data=JSON.parse(bytes.toString('utf8'))}catch{data=undefined}
      resolve({status:response.statusCode,data,headers,bytes});response.emit('finish');return response}) as ServerResponse['end']
    let index=0
    const next:Connect.NextFunction=(error?:unknown)=>{if(error)return reject(error);const middleware=middlewares[index++];if(!middleware)return reject(new AiAppError(404,'not_found'));try{middleware(request,response,next)}catch(error){reject(error)}}
    next()
  })
}

// Current-only native projection. Neither version nor actor can come from tool input.
export async function readMine(root:string, session: OrgmasterSession, revalidate:()=>Promise<OrgmasterSession>, now: string) {
  const {index,opening:selected}=await openWorkspace(root,'')
  if(!selected || selected.version.id!==index.currentVersionId)throw new AiAppError(503,'source_unavailable')
  const check=await getWorkspaceIndex(root)
  if(check.currentVersionId!==selected.version.id || check.manifestRevision!==index.manifestRevision)throw new AiAppError(409,'cursor_stale')
  const verified=await revalidate()
  if(!session.employeeId || !session.principalId || verified.employeeId!==session.employeeId ||
    verified.principalId!==session.principalId || verified.principalAuthEpoch!==session.principalAuthEpoch)
    throw new AiAppError(403,'identity_unmapped')
  try{return {rows:currentDutiesMine(selected,session,now),employment:currentEmploymentMine(selected,session,now),version:selected.version}}
  catch(error){throw new AiAppError(error instanceof Error&&error.message==='IDENTITY_UNMAPPED'?403:503,error instanceof Error&&error.message==='IDENTITY_UNMAPPED'?'identity_unmapped':'source_unavailable')}
}

export function assertNativeSuccess(result: NativeResult, writing=false) {
  if(result.status<400)return
  const code=String(result.data?.error??result.data?.code??'')
  const invalid=result.status===400||result.status===405||writing&&result.status===422
  throw new AiAppError(invalid?400:[401,403,404,409,413,429].includes(result.status)?result.status:503,
    invalid?'invalid_request':/ASSURANCE|REAUTH|AUTH_RECENT/.test(code)?'reauthentication_required':result.status===401?'unauthenticated':result.status===403?'forbidden':result.status===404?'not_found':result.status===409?'operation_conflict':result.status===413?'limit_exceeded':result.status===429?'limit_exceeded':'source_unavailable')
}

export function operationInput(operation: NativeOperation, input: unknown) {return validated(operation.input,input) as Record<string,any>}

export function nativeSourceUrl(operation:NativeOperation,input:Record<string,any>) {
  if(operation.resourceType==='management_method'||operation.resourceType==='attachment')return input.id&&operation.resourceType==='management_method'
    ?`/management-methods/${id(input.id)}?view=${operation.name.includes('.readable.')?'readable':'draft'}`:'/management-methods'
  if(operation.resourceType==='duty_map')return '/?panels=duty-map'
  if(operation.resourceType==='workspace')return '/?panels=organization'
  if(operation.resourceType==='preference')return '/?panels='+id(input.moduleId??'employees')
  if(operation.resourceType==='identity')return '/?panels=governance&governanceSection=users'
  if(operation.resourceType==='administration')return '/?panels=governance&governanceSection=administrators'
  return '/?panels=governance'
}

export const workspaceDataCategories=['employees','departments','roles','positions','assignments','members','roleCombinationRiskRules','organizationLevels','organizationLayout','duties','dutyPositionRelations','processes','processNodes','processEdges','processNodeDutyLinks','dutyMap'] as const
