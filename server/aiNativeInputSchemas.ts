import { z } from 'zod'
import { administrationCommandSchema } from '../src/governance/administration'
import { editorDocumentSchema } from '../src/managementMethods/schema'
import { employeeRecommendationInputSchema } from './employeeRecommendationService'
import { greaseTrapCommandSchema } from './orgmasterGreaseTrap'
import { FINANCIAL_PROTECTED_OPERATIONS, FINANCIAL_ROLE_ASSIGNMENT_MANAGE, FINANCIAL_ROLE_ASSIGNMENT_PUBLISH } from './applicationEntitlementCommon'

/** Describe-only metadata for native handwritten parsers. Invocation still uses
 * the existing adapter and native parser, including all session/authority checks.
 * Keep field names in the native HTTP body (not an invented command envelope). */
const text = z.string().min(1)
const uuid = z.uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const instant = z.iso.datetime().describe('ISO8601 UTC instant；validTo/validUntil 必須晚於 validFrom')
const reason = z.string().trim().min(1).max(240)
const status = z.enum(['active','inactive'])
const scope = z.union([z.object({kind:z.literal('global')}),z.object({kind:z.enum(['workspace','department','project','product']),value:text})])
const app = z.enum(['orgmaster','ai-pdm','financial-management-system'])
const revisions = {expectedGovernanceRevision:text,expectedOrganizationRevision:text}
const catalogExpected = {expectedCatalogVersion:text,expectedCatalogPayloadHash:hash}
const publication = {commandId:uuid,requestHash:hash,previewHash:hash}
const withId = (body:z.ZodType) => z.object({id:text,body}).strict()
const readShape = (source:string) => z.record(z.string(),z.unknown()).describe(`完整原生物件，結構與 ${source} 相同；先讀取再保留其全部欄位、穩定 ID 與關聯，只修改目標業務欄位。`)
const workflow = '先以相同內容呼叫對應 preview，核對影響後 publish；commandId 使用 invoke.operationId，requestHash／previewHash 原樣複製 preview 回傳，CAS 版本來自對應 read。未知結果沿原 operationId readback，不更換 ID 重送。執行者由 verified session 提供，目標 Principal／Employee 欄位不授予呼叫者身分。'
const sources = '治理／組織 CAS 取對應 financial.assignments.read、financial.management_grants.read 或 financial.catalog.read 的 governanceRevision／organizationRevision；catalog CAS 取 catalogBinding.catalogVersion/catalogSha256。目標 ID、角色與 scope 必須取原生 read，不能依角色名稱或 email 推定身分。'
const metadata:Record<string,z.ZodType> = {
  'workspace.draft.create':z.object({sourceVersionId:text,name:text,expectedManifestRevision:text}).describe('sourceVersionId、expectedManifestRevision 取 workspace.index；name 是新草稿名稱。'),
  'workspace.version.save':withId(z.object({document:readShape('workspace.version.read 回傳 data.document'),expectedVersionRevision:text,mode:z.enum(['draft-edit','current-maintenance'])})).describe('id 與 expectedVersionRevision 取 workspace.version.read 的 version.id/revision；draft-edit 只改草稿，current-maintenance 沿現行版正常維護／撤權發布。'),
  'workspace.version.update':withId(z.union([
    z.object({action:z.literal('rename'),name:text,expectedManifestRevision:text}),
    z.object({action:z.enum(['archive','restore']),expectedManifestRevision:text}),
  ])).describe('id、expectedManifestRevision 取 workspace.index；只沿原生可操作版本狀態。'),
  'methods.draft.save':withId(z.object({commandId:uuid,expectedDraftRevision:text,body:editorDocumentSchema})),
  'methods.metadata.update':withId(z.object({commandId:uuid,expectedMethodRevision:text,title:z.string().trim().min(1).max(120),ownerEmployeeId:text.nullable()})),
  'methods.readable.provide':withId(z.object({commandId:uuid,expectedDraftRevision:text,expectedMethodRevision:text})),
  'methods.readable.stop':withId(z.object({commandId:uuid,expectedMethodRevision:text})),
  'methods.draft.restore':withId(z.object({commandId:uuid,expectedDraftRevision:text,expectedMethodRevision:text})),
  'governance.employee_recommendations.read':employeeRecommendationInputSchema.describe('CAS 取 governance.read／workspace.version.read／pdm.role_capabilities.read；只回規則建議，不會任用，也不使用公司模型。'),
  'identity.employee_number.assign':withId(z.object({commandId:uuid,employeeNumber:text,expectedRegistryRevision:text.nullable(),expectedWorkspaceRevision:text.nullable()})),
  'identity.candidate.create':withId(z.object({primaryEmail:text,expectedRegistryRevision:text,expectedWorkspaceRevision:text.nullable()})).describe('id 是目標 Employee；primaryEmail 僅 Directory 搜尋條件，不是登入身分。讀 identity.employee.read 取得 registry/workspace revisions；回傳短效 candidateToken。'),
  'identity.candidate.confirm':withId(z.object({commandId:uuid,candidateToken:text,expectedRegistryRevision:text,expectedWorkspaceRevision:text.nullable()})).describe('完整沿用 identity.candidate.create 回傳 candidateToken 與 CAS；token 不可自行拼造。'),
  'identity.refresh':withId(z.object({commandId:uuid})).describe('id 是 Employee；原生排入 manual Directory refresh，並非建立外部帳號。'),
  'administration.preview':administrationCommandSchema.describe('先 administration.read，expected 取 governanceRevision/organizationRevision/administrationVersion，catalogBindings 取同讀回的 exact 安裝版本。grant: target 非null/grantId=null；revoke: target=null/grantId=舊任用ID；replace: 同Principal/Employee/App target + 舊grantId。platform target.applicationId/validTo 均null；App target.applicationId 必填。batch target.applicationId=null、applications 唯一且非空。validFrom/validTo 使用 UTC毫秒格式。preview 可省 previewHash。'),
  'projed.users.command':z.union([
    z.object({commandId:uuid,googleSubject:text.max(255),expectedRevision:z.string().regex(/^[0-9]{1,19}:[0-9]{1,19}$/),action:z.enum(['disable','restore'])}).strict(),
    z.object({commandId:uuid,googleSubject:text.max(255),employeeId:text.max(255),expectedRevision:z.string().regex(/^[0-9]{1,19}:[0-9]{1,19}$/),linkRevision:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),action:z.enum(['link-employee','unlink-employee'])}).strict(),
  ]).describe('取 projed.users.read 的目標 googleSubject、qualification revision 與 employee linkRevision；linkRevision 小於 int64上限。Google subject 是被管理目標，執行者仍是本人 session。link 會重新查核原生 Directory。'),
  'projed.external.command':z.object({commandId:uuid,requestId:uuid,expectedRevision:z.string().regex(/^[1-9][0-9]{0,18}$/),action:z.enum(['approve','reject','disable','restore']),note:z.string().trim().max(2000)}).strict().describe('requestId／expectedRevision 取 projed.external.read；這是原生審核命令，不是 service submit/bind/withdraw 通知。'),
  'grease.qualifications.command':greaseTrapCommandSchema.describe('principalId/employeeId 是資格目標，取 grease.qualifications.read；expectedRevision 取同讀回。validUntil 可null，否則須晚於 validFrom；不建立 provider 帳號。'),
  'pdm.command.resolve':withId(z.object({action:z.literal('cancel_if_absent_or_expired'),requestHash:hash})).describe('id 是原命令ID；先 pdm.command.read，只有原生 absence/lease expiry 條件允許取消，不表示可盲目重送。'),
  'identity.current_link.command':z.object({commandId:uuid,employeeId:text,expectedRevision:text}).describe('expectedRevision 取 governance.read；連結當前 verified Principal，不能指定 issuer/subject/actor 冒名。accountEnrollmentEnabled 時原生拒絕此舊入口。'),
}
// Native administration Zod shares preview/commit payload; only commit requires
// its already-existing previewHash. JSON Schema must expose that relationship.
metadata['administration.command']=z.union([administrationCommandSchema.options[0].safeExtend({previewHash:hash}),administrationCommandSchema.options[1].safeExtend({previewHash:hash})]).describe('先 administration.preview，以同一 commandId/payload/expected/catalogBindings 加上回傳 previewHash 提交；commandId=invoke.operationId，不帶 requestHash。未知結果用原 operationId readback。target 是被任用者，執行者仍由 verified session 決定。'+metadata['administration.preview'].description?.replace('preview 可省 previewHash。','command 必須帶 previewHash。'))
for(const name of ['draft.save','metadata.update','readable.provide','readable.stop','draft.restore']) {
  const key='methods.'+name
  metadata[key]=metadata[key].describe('id、expectedDraftRevision／expectedMethodRevision 取 methods.draft.read 的 method；commandId=invoke.operationId。正文 body 沿原生 editor-json；restore 還原最後公司閱讀版至草稿。')
}
metadata['identity.employee_number.assign']=metadata['identity.employee_number.assign'].describe('id 是 Employee；先 identity.employee_numbers.read 及 workspace.version.read 取得 registry/workspace revision（原生尚無版本時才null）；employeeNumber 沿原生唯一登記規則。commandId=invoke.operationId。')

const financialScope=z.object({kind:z.literal('workspace'),value:text}).describe('workspace key 從正常 read 選取，例如 company-jenfu；原生也接受 key 別名。')
const release=z.object({applicationId:z.literal('financial-management-system'),version:text,contentSha256:hash,artifactSha256:hash,artifactUtf8:text,sourceDraftId:text,sourceDraftRevision:z.number().int().nonnegative(),createdBy:z.object({principalId:text,employeeId:text}),createdAt:instant}).strict().describe('完整 FMS producer 受控 release 產物（非 catalog snapshot）。artifactUtf8 必須是原始結尾 LF 的 JSON bytes，hash/版次/角色定義由原生驗證，createdBy 必須符合已核身 publisher；不可改寫 createdBy 冒名。')
const financial:Record<string,z.ZodObject>={
  assignments:z.object({operation:z.enum(['upsert','revoke']),employeeId:text,stableRoleId:text.optional(),assignmentId:text.optional(),scope:financialScope,validFrom:instant,validUntil:instant.nullable(),reason,...revisions,...catalogExpected}).describe('upsert 必填 stableRoleId；revoke 必填 assignmentId。目標、scope、效期取 financial.assignments.read；catalog CAS 取其 binding。'),
  management_grants:z.object({operations:z.array(z.object({operation:z.enum(['upsert','revoke']),principalId:text,employeeId:text,capabilities:z.array(z.enum([FINANCIAL_ROLE_ASSIGNMENT_MANAGE,FINANCIAL_ROLE_ASSIGNMENT_PUBLISH,...FINANCIAL_PROTECTED_OPERATIONS])).min(1),validFrom:instant,validUntil:instant.nullable(),reason})).min(1),...revisions}),
  initial_authority:z.object({employeeId:text,stableRoleIds:z.array(text).min(1),scope:financialScope,validFrom:instant,validUntil:instant.nullable(),reason,release,...revisions}).describe('僅原生尚未初始化的財務權限可用；不能重做已存在首次任用。'),
  catalog:z.object({release,reason,...revisions,initializationOperationId:uuid.optional()}).describe('release 取 FMS 正常 producer；initializationOperationId 只用正常 owner 初始化流程既有ID，不自行偽造 receipt。'),
}
for(const [key,schema] of Object.entries(financial)) {
  metadata[`financial.${key}.preview`]=schema.describe(`${schema.description??''} ${sources} preview 不需要 commandId/requestHash/previewHash。`)
  const command=schema.extend(publication)
  metadata[`financial.${key}.publish`]=(key==='catalog'?command.extend({fmsCheckpoint:readShape('FMS 正常 owner 初始化/activation checkpoint 回讀').optional()}):command).describe(`${schema.description??''} ${sources} ${workflow}`)
}
const pdmBase={...revisions,...catalogExpected,baseProjectionCursor:z.number().int().nonnegative(),reason:z.string().max(240).optional()}
const pdmVariants=[
  z.object({...pdmBase,operation:z.literal('set_position_adoptions'),adoptedPositionIds:z.array(text)}),
  z.object({...pdmBase,operation:z.literal('set_assignment_sources'),changes:z.array(z.object({employeeId:text,positionId:text,selected:z.boolean()}))}),
] as const
for(const phase of ['preview','publish'] as const) {
  const fields={commandId:phase==='publish'?uuid:uuid.optional(),requestHash:hash.optional()}
  metadata['pdm.role_capability.'+phase]=withId(z.union([pdmVariants[0].extend(fields),pdmVariants[1].extend(fields)])).describe('id=stableRoleId。先 pdm.role_capability.read，baseProjectionCursor 取 changeCursor，expectedGovernanceRevision/expectedOrganizationRevision 取同 projection 的治理／組織版次；expectedCatalogVersion/expectedCatalogPayloadHash 分別取 pdm.role_capabilities.read 的 catalogVersion/catalogPayloadHash。preview/publish 同一 mutation；publish commandId=invoke.operationId。preview 不回 requestHash，也不要求 previewHash；requestHash 可省，只有原命令既存 receipt 的同意圖 hash 才原樣帶入。空 adoptedPositionIds 表示撤除全部選擇；changes.selected=false 撤除該來源。')
}
for(const phase of ['preview','publish'] as const) {
  const base={contractVersion:z.literal('orgmaster.privileged-assignment-operation.v1'),phase:z.literal(phase),applicationId:z.literal('ai-pdm'),stableRoleId:z.literal('role-system-admin'),expected:z.object({catalogVersion:text,catalogPayloadHash:hash,governanceRevision:text,organizationRevision:text}),reason,...(phase==='publish'?{commandId:uuid,requestHash:hash,preview:z.object({previewHash:hash})}:{})}
  metadata['privileged_assignments.'+phase]=z.union([
    z.object({...base,operation:z.literal('grant_system_admin'),payload:z.object({employeeId:text,principalAdmissionId:text})}),
    z.object({...base,operation:z.literal('revoke_system_admin'),payload:z.object({assignmentId:text})}),
  ]).describe('先 privileged_assignments.read 取得目標 admission/assignment 與 expected。舊 role-system-admin 若原生已停止指派仍會拒絕，不藉此替代 administration.command。publish 將 phase 改 publish，帶 preview 回傳 requestHash 與 preview.previewHash。'+workflow)
}

// Full native governance entity documents are returned by governance.read;
// enums and command envelopes remain explicit so callers need no source code.
const validity={validFrom:instant,validTo:instant.nullable()}
const assignment=z.object({id:text,employeeId:text,applicationId:app,roleId:text,roleCodeSnapshot:text,roleNameSnapshot:text,catalogVersion:text.nullable(),scope,status:z.enum(['active','revoked']),...validity,effectState:z.enum(['orgmaster-enforced','not-synchronized'])}).passthrough().describe('完整 value 取 governance.read.document.draft.roleAssignments（v3 包含 basis/subjectKind/targetPrincipalId/sources/metadata/createdByPrincipalId/createdReason）；新普通任用由正常 native adapter 正規化為 manual employee。禁把 targetPrincipalId 或 createdByPrincipalId 當呼叫者身分。')
const entity:Record<string,z.ZodType>={
  IDENTITY_LINK:z.object({id:text,principalId:text,issuer:text,subject:text,employeeId:text,status,...validity}),
  APPLICATION_ROLE:z.object({id:text,applicationId:app,code:text,name:text,status,systemDefined:z.boolean()}),
  PERMISSION:z.object({id:text,applicationId:app,kind:z.enum(['page','action','system']),code:text,name:text,risk:z.enum(['normal','high','critical']),status}),
  ROLE_PERMISSION_GRANT:z.object({id:text,roleId:text,permissionId:text,effect:z.enum(['allow','deny'])}),
  ROLE_ASSIGNMENT:assignment,
  ROLE_DELEGATION:z.object({id:text,sourceAssignmentId:text,fromEmployeeId:text,toEmployeeId:text,applicationId:z.literal('ai-pdm'),roleId:text,catalogVersion:text,scope,status:z.enum(['active','revoked']),validFrom:instant,validTo:instant,reason,effectState:z.literal('not-synchronized')}),
}
const commandBase={commandId:uuid,reason}
const commandVariants:z.ZodType[]=[]
for(const [name,value] of Object.entries(entity))commandVariants.push(z.object({...commandBase,type:z.literal(name==='ROLE_PERMISSION_GRANT'?'SET_ROLE_PERMISSION_GRANT':'UPSERT_'+name),value}))
for(const name of ['IDENTITY_LINK','APPLICATION_ROLE','PERMISSION'])commandVariants.push(z.object({...commandBase,type:z.literal('SET_'+name+'_STATUS'),id:text,status}))
for(const type of ['REVOKE_ROLE_ASSIGNMENT','RESTORE_ROLE_ASSIGNMENT','REMOVE_ROLE_ASSIGNMENT','REVOKE_ROLE_DELEGATION'])commandVariants.push(z.object({...commandBase,type:z.literal(type),id:text}))
commandVariants.push(z.object({...commandBase,type:z.literal('REMOVE_ROLE_PERMISSION_GRANT'),roleId:text,permissionId:text}))
const governanceContext={expectedRevision:text,expectedOrganizationRevision:text.optional(),expectedCatalog:z.object({catalogVersion:text,catalogSha256:hash}).optional()}
const governanceInstructions='expectedRevision 取 governance.read.revision；expectedOrganizationRevision 可帶 workspace.version.read.version.revision 以鎖定組織來源。ADOPT_ROLE_CATALOG 一律帶 expectedCatalog；增加／恢復 PDM 任用或代理時，如 PDM catalog publicationFormat=dynamic-policy-v1/v2 亦須帶 expectedCatalog。catalogVersion/catalogSha256 取 governance.read.catalogs 同一 catalog（無 catalogSha256 才取 payloadHash）。command.commandId=invoke.operationId。value 結構取 governance.read.document.draft 的同名集合；穩定 ID 不用姓名代替。舊通用角色管理已退役的 App/admin 角色，會沿原生拒絕，改用對應 administration/financial/PDM 入口。'
metadata['governance.draft.update']=z.object({...governanceContext,command:z.union(commandVariants as [z.ZodType,z.ZodType,...z.ZodType[]])}).describe(governanceInstructions)
const immediate=commandVariants.filter(schema=>['UPSERT_ROLE_ASSIGNMENT','REVOKE_ROLE_ASSIGNMENT','RESTORE_ROLE_ASSIGNMENT','REMOVE_ROLE_ASSIGNMENT','UPSERT_ROLE_DELEGATION','REVOKE_ROLE_DELEGATION','UPSERT_APPLICATION_ROLE'].includes((schema as z.ZodObject).shape.type.value))
immediate.push(z.object({...commandBase,type:z.literal('ADOPT_ROLE_CATALOG')}))
metadata['governance.changes.apply']=z.object({...governanceContext,command:z.union(immediate as [z.ZodType,z.ZodType,...z.ZodType[]])}).describe('立即發布並沿先撤後發布流程；'+governanceInstructions)
metadata['governance.version.publish']=z.object({...governanceContext,commandId:uuid,reason,organizationVersionId:text}).describe('只供原生尚未存在 activePolicyVersionId 的首次治理發布；已有 activePolicyVersionId 時原生 INVALID_COMMAND，不是一般變更發布入口。'+governanceInstructions)
metadata['governance.assignment.validate']=assignment.partial().describe('不寫入的原生任用候選驗證（分類為 command 沿原路由）；至少提供 employeeId/roleId 與目標 scope，applicationId 預設 ai-pdm；其餘省略時採原生候選預設值，回 valid/invalid/issues。角色有效性與來源仍由原生檢查。')

export const nativeInputDescriptionSchemas=metadata
export function nativeInputJsonSchema(operation:{name:string;input:z.ZodType}) {
  const schema=z.toJSONSchema(metadata[operation.name]??operation.input,{io:'input'})
  // JSON Schema cannot infer Zod superRefine. Preserve the native operation
  // relationships for machine consumers as well as the prose above.
  if(operation.name==='administration.preview'||operation.name==='administration.command') {
    const variants=schema.anyOf as Array<Record<string,any>>
    for(const variant of variants) {
      const properties=variant.properties
      properties.reason={type:'string',minLength:1,maxLength:240,description:'NFC、trimmed，240 Unicode code points 上限'}
      const target=properties.target.anyOf?.[0]??properties.target
      target.properties.validFrom={type:'string',format:'date-time',description:'UTC toISOString()，含毫秒，例如 2026-12-04T00:00:00.000Z'}
      target.properties.validTo={anyOf:[{type:'string',format:'date-time'},{type:'null'}],description:'null 或晚於 validFrom 的 UTC toISOString()'}
      if(properties.applications){properties.applications.uniqueItems=true;target.properties.applicationId={type:'null'}}
      else variant.allOf=[
        {if:{properties:{operation:{enum:['revoke_platform_administrator','revoke_application_administrator']}}},then:{properties:{target:{type:'null'},grantId:{type:'string',format:'uuid'}}},else:{properties:{target:{type:'object'}}}},
        {if:{properties:{operation:{enum:['grant_platform_administrator','grant_application_administrator']}}},then:{properties:{grantId:{type:'null'}}}},
        {if:{properties:{operation:{const:'replace_application_administrator'}}},then:{properties:{grantId:{type:'string',format:'uuid'}}}},
        {if:{properties:{operation:{const:'grant_platform_administrator'}}},then:{properties:{target:{properties:{applicationId:{type:'null'},validTo:{type:'null'}}}}}},
        {if:{properties:{operation:{enum:['grant_application_administrator','replace_application_administrator']}}},then:{properties:{target:{properties:{applicationId:{type:'string'}}}}}},
      ]
    }
  }
  // MCP/common v1 requires an explicit object root, including Zod unions of
  // object variants. Keep anyOf, refs and native conditional constraints intact.
  return {...schema,type:'object' as const}
}
