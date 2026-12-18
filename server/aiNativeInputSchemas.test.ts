import { describe,it,expect,vi } from 'vitest'
import { nativeInputDescriptionSchemas as schemas,nativeInputJsonSchema } from './aiNativeInputSchemas'
import { nativeOperations,operationInput,createNativeCall } from './aiNativeOperations'
import { parseAdministrationCommand } from '../src/governance/administration'
import { parseProjedUserCommand } from './orgmasterProjedUsers'
import { parseProjedEmployeeLinkCommand } from './orgmasterProjedEmployeeLinks'
import { parseProjedExternalDecision } from './orgmasterProjedExternal'
import { employeeRecommendationInputSchema } from './employeeRecommendationService'
import { greaseTrapCommandSchema } from './orgmasterGreaseTrap'
import { aiPdmMutation,privilegedMutation,financialRoleAssignmentRequest,financialManagementGrantRequest,financialInitialAuthorityRequest,financialCatalogReleaseRequest } from './orgmasterGovernanceApi'
import { createOrgmasterManagedIdentityMiddleware } from './orgmasterManagedIdentityApi'
import type { ManagedIdentityServiceV1 } from './orgmasterManagedIdentityService'
import type { OrgmasterSession } from './orgmasterSessionRepository'

const commandId='74000000-0000-4000-8000-000000000090'
const sha='a'.repeat(64),when='2026-12-04T00:00:00.000Z'
const revisions={expectedGovernanceRevision:'gov-1',expectedOrganizationRevision:'org-1'}
const catalog={expectedCatalogVersion:'catalog-1',expectedCatalogPayloadHash:sha}
const publish={commandId,requestHash:sha,previewHash:sha}
const admin={contractVersion:'orgmaster.administration-command.v1',commandId,operation:'grant_application_administrator',target:{principalId:'target-principal',employeeId:'target-employee',applicationId:'projed',validFrom:when,validTo:null},grantId:null,reason:'隔離測試',expected:{governanceRevision:'g',organizationRevision:'o',administrationVersion:1},catalogBindings:{projed:{catalogVersion:'v',contentSha256:sha,stableRoleId:'role',roleDefinitionHash:sha}}}
const financial={employeeId:'employee',scope:{kind:'workspace',value:'company-jenfu'},validFrom:when,validUntil:null,reason:'測試',...revisions}
const release={applicationId:'financial-management-system',version:'v',contentSha256:sha,artifactSha256:sha,artifactUtf8:'{}\n',sourceDraftId:'draft',sourceDraftRevision:1,createdBy:{principalId:'publisher',employeeId:'employee'},createdAt:when}

describe('DEV074 describe native inputs',()=>{
  it('distinguishes the media id from its parent method on read and upload',()=>{
    for(const action of ['read','upload']){
      const op=nativeOperations.find(item=>item.name==='methods.attachment.'+action)!
      const fields=nativeInputJsonSchema(op).properties as Record<string,{description?:string}>
      expect(fields.resourceId.description).toContain('method.id')
      if(action==='read')expect(fields.id.description).toContain('附件')
      const input=operationInput(op,action==='read'
        ? {id:'media1',resourceId:'method1',view:'draft',action:'preview'}
        : {resourceId:'method1',mimeType:'image/png',content:'YQ=='})
      const path=op.route!(input).path
      expect(path).toContain('methodId=method1')
      if(action==='read')expect(path).toContain('/media/media1?')
    }
  })
  it('covers all 36 previously generic available inputs without changing runtime parsers',()=>{
    const generic=nativeOperations.filter(o=>!o.pending&&(o.input.type==='record'||('shape' in o.input&&(o.input as any).shape.body?.type==='record')))
    expect(generic).toHaveLength(36)
    expect(generic.filter(o=>o.kind==='command')).toHaveLength(28)
    expect(Object.keys(schemas).sort()).toEqual(generic.map(o=>o.name).sort())
    for(const operation of nativeOperations.filter(o=>!o.pending)){
      const described=nativeInputJsonSchema(operation)
      expect(described.type,operation.name+' MCP v1 root').toBe('object')
      expect(JSON.stringify(described)).not.toContain('"type":"undefined"')
    }
    for(const operation of generic){
      const schema=nativeInputJsonSchema(operation)
      expect(Boolean(schema.properties||schema.anyOf),operation.name).toBe(true)
      expect(JSON.stringify(schema).length,operation.name).toBeGreaterThan(180)
    }
    // Metadata must not become a new permission/validation layer on invocation.
    expect(operationInput(nativeOperations.find(o=>o.name==='administration.command')!,{native:'still validates'})).toEqual({native:'still validates'})
  })
  it('shares native administration unions, exposes commit proof and conditional grant/revoke rules',()=>{
    expect(schemas['administration.preview'].parse(admin)).toEqual(parseAdministrationCommand(admin))
    expect(schemas['administration.command'].safeParse(admin).success).toBe(false)
    expect(schemas['administration.command'].parse({...admin,previewHash:sha})).toEqual(parseAdministrationCommand({...admin,previewHash:sha}))
    const invalid={...admin,target:null}
    expect(()=>parseAdministrationCommand(invalid)).toThrow()
    expect(schemas['administration.preview'].safeParse(invalid).success).toBe(false)
    const batch={...admin,contractVersion:'orgmaster.administration-batch-command.v2',operation:'grant_application_administrators_batch',target:{...admin.target,applicationId:null},applications:['projed']}
    expect(schemas['administration.preview'].parse(batch)).toEqual(parseAdministrationCommand(batch))
    expect(schemas['administration.preview'].safeParse({...batch,applications:['projed','projed']}).success).toBe(false)
    const described=nativeInputJsonSchema({name:'administration.command',input:schemas['administration.command']}) as any
    expect(described.anyOf.every((variant:any)=>variant.required.includes('previewHash'))).toBe(true)
    expect(described.anyOf[0].allOf.length).toBe(5)
    expect(described.anyOf[1].properties.applications.uniqueItems).toBe(true)
    expect(described.description).not.toContain('requestHash／previewHash')
  })
  it('documents native Pro user and external decision variants with required CAS',()=>{
    const target={commandId,googleSubject:'target-provider-subject',expectedRevision:'1:2'}
    expect(schemas['projed.users.command'].parse({...target,action:'disable'})).toEqual(parseProjedUserCommand({...target,action:'disable'}))
    const link={...target,employeeId:'employee',linkRevision:'0',action:'link-employee'}
    expect(schemas['projed.users.command'].parse(link)).toEqual(parseProjedEmployeeLinkCommand(link))
    for(const value of [{...target,action:'link-employee'},{...link,linkRevision:'-1'},{...target,action:'admin'}]){
      expect(schemas['projed.users.command'].safeParse(value).success).toBe(false)
      expect(()=>value.action==='link-employee'?parseProjedEmployeeLinkCommand(value):parseProjedUserCommand(value)).toThrow()
    }
    const decision={commandId,requestId:commandId,expectedRevision:'1',action:'approve',note:''}
    expect(schemas['projed.external.command'].parse(decision)).toEqual(parseProjedExternalDecision(decision))
    expect(()=>parseProjedExternalDecision({...decision,expectedRevision:'0'})).toThrow()
    expect(schemas['projed.external.command'].safeParse({...decision,expectedRevision:'0'}).success).toBe(false)
  })
  it('reuses actual native recommendation and Grease input Zod including refinement/input transforms',()=>{
    const input={applicationId:'ai-pdm',roleId:'role-rd',expectedRevision:'g',expectedOrganizationVersionId:'v',expectedOrganizationRevision:'o',...catalog,scope:{kind:'global'},validFrom:when,validTo:null}
    expect(schemas['governance.employee_recommendations.read'].parse(input)).toEqual(employeeRecommendationInputSchema.parse(input))
    expect(employeeRecommendationInputSchema.safeParse({...input,scope:{kind:'workspace'}}).success).toBe(false)
    const grease={contractVersion:'orgmaster.grease-trap-command.v1',commandId,principalId:'p',employeeId:'e',expectedRevision:'1',status:'active',validFrom:when,validUntil:null}
    expect(schemas['grease.qualifications.command'].parse(grease)).toEqual(greaseTrapCommandSchema.parse(grease))
    expect(schemas['grease.qualifications.command'].safeParse({...grease,validUntil:'2020-01-01T00:00:00.000Z'}).success).toBe(false)
    expect(()=>nativeInputJsonSchema({name:'grease.qualifications.command',input:greaseTrapCommandSchema})).not.toThrow()
  })
  it('maps financial preview/publish required fields directly into existing native parsers',()=>{
    const samples:Record<string,any>={assignments:{...financial,...catalog,operation:'upsert',stableRoleId:'role-procurement'},management_grants:{...revisions,operations:[{operation:'upsert',principalId:'p',employeeId:'e',capabilities:['financial-management-system.role_assignment.manage'],validFrom:when,validUntil:null,reason:'測試'}]},initial_authority:{...financial,stableRoleIds:['role-procurement'],release},catalog:{...revisions,reason:'測試',release}}
    const parsers:Record<string,Function>={assignments:financialRoleAssignmentRequest,management_grants:financialManagementGrantRequest,initial_authority:financialInitialAuthorityRequest,catalog:financialCatalogReleaseRequest}
    for(const [name,input] of Object.entries(samples))for(const phase of ['preview','publish']){
      const value=phase==='publish'?{...input,...publish}:input
      expect(schemas[`financial.${name}.${phase}`].parse(value)).toEqual(value)
      expect(parsers[name](value,phase)).toMatchObject(value)
      expect(schemas[`financial.${name}.${phase}`].safeParse({...value,expectedOrganizationRevision:undefined}).success).toBe(false)
      if(phase==='publish')expect(schemas[`financial.${name}.${phase}`].safeParse({...value,previewHash:undefined}).success).toBe(false)
    }
  })
  it('maps both PDM native variants and privileged phase/payload/preview relationships',()=>{
    for(const payload of [{operation:'set_position_adoptions',adoptedPositionIds:['position']},{operation:'set_assignment_sources',changes:[{employeeId:'e',positionId:'p',selected:false}]}]){
      const body={...payload,...revisions,...catalog,baseProjectionCursor:2,commandId,reason:'測試'}
      expect(schemas['pdm.role_capability.publish'].parse({id:'role-rd',body})).toEqual({id:'role-rd',body})
      expect(aiPdmMutation(body,'role-rd','publish')).toMatchObject(body)
      expect(()=>aiPdmMutation({...body,operation:'unknown'},'role-rd','publish')).toThrow()
      expect(schemas['pdm.role_capability.publish'].safeParse({id:'role-rd',body:{...body,operation:'unknown'}}).success).toBe(false)
    }
    const value={contractVersion:'orgmaster.privileged-assignment-operation.v1',phase:'publish',applicationId:'ai-pdm',stableRoleId:'role-system-admin',operation:'revoke_system_admin',payload:{assignmentId:'a'},expected:{catalogVersion:'v',catalogPayloadHash:sha,governanceRevision:'g',organizationRevision:'o'},reason:'測試',commandId,requestHash:sha,preview:{previewHash:sha}}
    expect(schemas['privileged_assignments.publish'].parse(value)).toEqual(value)
    expect(privilegedMutation(value,'publish')).toMatchObject({commandId,requestHash:sha,previewHash:sha,request:{assignmentId:'a'}})
    expect(()=>privilegedMutation({...value,phase:'preview'},'publish')).toThrow()
    expect(schemas['privileged_assignments.publish'].safeParse({...value,preview:undefined}).success).toBe(false)
  })
  it('exposes method/document CAS, identity candidate handoff and governance command enums',()=>{
    expect(schemas['methods.draft.save'].safeParse({id:'m',body:{commandId,expectedDraftRevision:'d',body:{type:'doc',content:[]}}}).success).toBe(true)
    expect(schemas['methods.draft.save'].safeParse({id:'m',body:{commandId,body:{type:'doc',content:[]}}}).success).toBe(false)
    const save=nativeInputJsonSchema({name:'workspace.version.save',input:schemas['workspace.version.save']}) as any
    expect(save.properties.body.required).toEqual(['document','expectedVersionRevision','mode'])
    expect(save.properties.body.properties.document.description).toContain('workspace.version.read')
    expect(schemas['identity.candidate.confirm'].safeParse({id:'e',body:{commandId,candidateToken:'token',expectedRegistryRevision:'1',expectedWorkspaceRevision:'w'}}).success).toBe(true)
    expect(schemas['identity.candidate.confirm'].safeParse({id:'e',body:{commandId,expectedRegistryRevision:'1',expectedWorkspaceRevision:'w'}}).success).toBe(false)
    expect(schemas['governance.changes.apply'].safeParse({expectedRevision:'g',command:{type:'REMOVE_ROLE_ASSIGNMENT',commandId,reason:'測試',id:'a'}}).success).toBe(true)
    expect(schemas['governance.changes.apply'].safeParse({expectedRevision:'g',command:{type:'ASSUME_CEO',commandId,reason:'測試'}}).success).toBe(false)
  })
  it('calls the existing activation-check native POST with source revision, as a query',async()=>{
    const activationCheck=vi.fn(async()=>({allowed:true,correctionRequired:false}))
    const service={activationCheck} as unknown as ManagedIdentityServiceV1
    const operation=nativeOperations.find(o=>o.name==='identity.activation.read')!
    const input=operationInput(operation,{id:'employee',workspaceRevision:'org-1'})
    const session={id:'session',principalId:'p',issuer:'issuer',subject:'subject',employeeId:'e'} as OrgmasterSession
    const native=createNativeCall([createOrgmasterManagedIdentityMiddleware('.',false,service)],'http://localhost:12123')
    const result=await native(operation.route!(input),session,async()=>session)
    expect(operation.kind).toBe('query')
    expect(result.status).toBe(200)
    expect(result.data).toEqual({allowed:true,correctionRequired:false})
    expect(activationCheck).toHaveBeenCalledWith('employee','org-1')
    expect(()=>operationInput(operation,{id:'employee'})).toThrow()
  })
})
