import {describe,expect,it} from 'vitest'
import {administrationPolicy,administrationPolicySchema,administrativeTargetEligible,assertAdministrativeContinuity,assertPlatformAdministrator,assertAdministrativeAuthentication,hasAdministrativeGrant,parseAdministrationCommand,applyAdministrativeGrantBatchCommand,applyAdministrativeGrantCommand} from './administration'
import {administrativeDefinitionBindings} from './administrativeDefinitions'
import type {GovernancePolicyDataV3} from './types'
import {administrationFixture,adminAt} from './administration.fixtures'
import {evaluateVerifiedPrincipalPermission} from './evaluatePermission'
import {ORGMASTER_PERMISSIONS,ORGMASTER_BUSINESS_PERMISSIONS} from './aiPdmCatalog'
import type {GovernanceDocumentV3} from './types'

describe('administration authoritative policy',()=>{
 it('covers a newly registered protected operation for both roots with unchanged appointments',()=>{
  const {policy,grant}=administrationFixture()
  policy.administration!.grants=[policy.administration!.grants[0],grant('p-b','e-b',true,'00000000-0000-4000-8000-000000000004')]
  const before=structuredClone(policy.administration)
  const version={id:'published',kind:'assignment-governance-v3',organizationSnapshot:{},
   policy:{...policy,applications:[{id:'orgmaster',status:'active'}],permissions:[] as {applicationId:string;code:string;status:string}[],
     applicationRoles:[],rolePermissionGrants:[]}}
  const document={schemaVersion:3,activePolicyVersionId:version.id,publishedVersions:[version]} as unknown as GovernanceDocumentV3
  const code='orgmaster.synthetic.dev022'
  const check=(id:string)=>evaluateVerifiedPrincipalPermission(document,{principalId:'p-'+id,employeeId:'e-'+id},code,{now:adminAt})
  expect(check('a').reason).toBe('PERMISSION_UNKNOWN')
  version.policy.permissions.push({applicationId:'orgmaster',code,status:'active'})
  for(const id of ['a','b']) expect(check(id).status).toBe('allowed')
  expect(check('c').status).toBe('denied')
  version.policy.permissions[0].status='inactive'
  for(const id of ['a','b']) expect(check(id).status).toBe('denied')
  const active=[...ORGMASTER_PERMISSIONS,...ORGMASTER_BUSINESS_PERMISSIONS].filter(p=>p.status==='active')
  version.policy.permissions.push(...active)
  const expected=active.map(p=>p.code).sort()
  expect(new Set(expected).size).toBeGreaterThan(10)
  for(const id of ['a','b','c']){
    const actual=active.filter(p=>evaluateVerifiedPrincipalPermission(document,
      {principalId:'p-'+id,employeeId:'e-'+id},p.code,{now:adminAt}).status==='allowed').map(p=>p.code).sort()
    expect(actual).toEqual(id==='c'?[]:expected)
  }
  expect(policy.administration).toEqual(before)
 })
 it('rejects an inactive employee or changed canonical binding even with an unchanged root grant',()=>{
  const {policy,source,actor}=administrationFixture()
  const assertCurrent=()=>assertPlatformAdministrator(policy,source,actor,adminAt)
  expect(assertCurrent).not.toThrow()
  source.state.employees[0].status='inactive'
  expect(assertCurrent).toThrow('PLATFORM_ADMIN_REQUIRED')
  source.state.employees[0].status='active'
  source.administrativePrincipals=[{principalId:'p-a',employeeId:'e-b',status:'active',accountType:'human_personal'}]
  expect(assertCurrent).toThrow('PLATFORM_ADMIN_REQUIRED')
  expect(()=>assertPlatformAdministrator(policy,source,{...actor,employeeId:'e-b'},adminAt)).toThrow('PLATFORM_ADMIN_REQUIRED')
 })
 it('normalizes old snapshots without changing their bytes',()=>{const policy={} as GovernancePolicyDataV3;const before=JSON.stringify(policy);expect(administrationPolicy(policy).version).toBe(0);expect(JSON.stringify(policy)).toBe(before)})
 it('accepts an authenticated AAL1 or AAL2 session beyond five minutes',()=>{const {policy,source,actor}=administrationFixture();expect(administrativeTargetEligible(policy,source,'p-a','e-a',adminAt)).toBe(true);expect(()=>assertAdministrativeAuthentication(actor,adminAt)).not.toThrow();expect(()=>assertAdministrativeAuthentication({...actor,assuranceLevel:'aal2'},adminAt)).not.toThrow();expect(()=>assertAdministrativeAuthentication({...actor,authenticatedAt:'2026-11-04T00:00:00.000Z'},adminAt)).not.toThrow();expect(()=>assertAdministrativeAuthentication({...actor,authenticatedAt:'2026-11-05T01:00:00.001Z'},adminAt)).toThrow('IDENTITY_CONTEXT_REQUIRED')})
 it('keeps the direct seat after removing an overlapping platform appointment',()=>{
  const {policy}=administrationFixture()
  const grants=policy.administration!.grants
  const seat=grants.find(g=>g.applicationId==='orgmaster')!
  const root=grants.find(g=>g.roleCode==='platform_super_admin')!
  expect(root.principalId).toBe(seat.principalId)
  root.status='revoked'
  expect(hasAdministrativeGrant(policy,seat.principalId,seat.employeeId,'orgmaster',adminAt)).toBe(true)
  expect(hasAdministrativeGrant(policy,seat.principalId,seat.employeeId,null,adminAt)).toBe(false)
 })
 it('derives every app for the exact root only, without writing grants',()=>{
  const {policy}=administrationFixture()
  policy.administration!.grants=policy.administration!.grants.slice(0,1)
  for(const app of ['orgmaster','ai-pdm','projed','grease-trap','financial-management-system','erp-hcm'] as const){
   expect(hasAdministrativeGrant(policy,'p-other','e-a',app,adminAt)).toBe(false)
   expect(hasAdministrativeGrant(policy,'p-a','e-other',app,adminAt)).toBe(false)
   expect(hasAdministrativeGrant(policy,'p-a','e-a',app,adminAt)).toBe(true)
  }
  expect(policy.administration!.grants).toHaveLength(1)
  policy.administration!.grants[0].status='revoked'
  expect(hasAdministrativeGrant(policy,'p-a','e-a','ai-pdm',adminAt)).toBe(false)
 })
 it('accepts canonical aliases but rejects service/shared/inactive targets',()=>{const {policy,source}=administrationFixture();policy.identityLinks.push({...policy.identityLinks[0],id:'alias',subject:'alias'});policy.principalAdmissions!.push({...policy.principalAdmissions![0],id:'alias-admission',identityLinkId:'alias'});expect(administrativeTargetEligible(policy,source,'p-a','e-a',adminAt)).toBe(true);policy.principalAdmissions![0].accountType='service';expect(administrativeTargetEligible(policy,source,'p-a','e-a',adminAt)).toBe(false)})
 it('rejects extra fields, mismatched root scope, overlapping grants and expiry roots',()=>{const {policy}=administrationFixture();const value=policy.administration!;expect(administrationPolicySchema.safeParse({...value,bootstrap:true}).success).toBe(false);expect(administrationPolicySchema.safeParse({...value,grants:[{...value.grants[0],scope:{kind:'global'}}]}).success).toBe(false);expect(administrationPolicySchema.safeParse({...value,grants:[{...value.grants[0],validTo:adminAt}]}).success).toBe(false);expect(administrationPolicySchema.safeParse({...value,grants:[...value.grants,{...value.grants[0],id:'00000000-0000-4000-8000-000000000009'}]}).success).toBe(false)})
 it('keeps appointments available with every application seat vacant and protects the last platform administrator',()=>{
  const {policy,source,actor}=administrationFixture()
  const after=structuredClone(policy)
  after.administration!.grants[1].validTo='2026-11-06T01:00:00.000Z'
  expect(()=>assertAdministrativeContinuity(policy,after,source,adminAt)).not.toThrow()
  after.administration!.grants[1].status='revoked'
  expect(()=>assertPlatformAdministrator(after,source,actor,adminAt)).not.toThrow()
  expect(()=>assertPlatformAdministrator(after,source,{...actor,principalId:'another-account'},adminAt)).toThrow('PLATFORM_ADMIN_REQUIRED')
  expect(()=>assertAdministrativeContinuity(policy,after,source,adminAt)).not.toThrow()
  after.administration!.grants[0].status='revoked'
  expect(()=>assertAdministrativeContinuity(policy,after,source,adminAt)).toThrow('LAST_PLATFORM_ADMIN')
  after.administration!.grants[1].status='active'
  expect(()=>assertPlatformAdministrator(after,source,actor,adminAt)).toThrow('PLATFORM_ADMIN_REQUIRED')
 })
 it('rejects old-marker restoration and invalid command operation shapes',()=>{const {policy,source}=administrationFixture();const after=structuredClone(policy);after.administration!.initializedByCommandId=null;expect(()=>assertAdministrativeContinuity(policy,after,source,adminAt)).toThrow('ADMINISTRATION_CONFLICT');expect(()=>parseAdministrationCommand({contractVersion:'orgmaster.administration-command.v1',operation:'initialize_platform_administrator'})).toThrow('ADMIN_TARGET_INVALID')})
 it('replays an existing app grant as no_change and retains its immutable id',()=>{const {policy,source,actor}=administrationFixture();const command=parseAdministrationCommand({contractVersion:'orgmaster.administration-command.v1',commandId:'00000000-0000-4000-8000-000000000005',operation:'grant_application_administrator',target:{principalId:'p-a',employeeId:'e-a',applicationId:'orgmaster',validFrom:'2026-01-01T00:00:00.000Z',validTo:null},grantId:null,reason:'維持管理資格',expected:{governanceRevision:'r1',organizationRevision:'org-r1',administrationVersion:1},catalogBindings:{orgmaster:policy.administration!.grants[1].catalogBinding}});const result=applyAdministrativeGrantCommand(policy,source,command,{kind:'principal',id:actor.principalId},command.catalogBindings,adminAt);expect(result.noChange).toBe(true);expect(result.grantIds).toEqual(['00000000-0000-4000-8000-000000000003'])})
 it('grants all fixed app profiles in one policy version without adding business roles',()=>{const {policy,source,actor}=administrationFixture();policy.administration!.grants[1].catalogBinding=administrativeDefinitionBindings.orgmaster;const command=parseAdministrationCommand({contractVersion:'orgmaster.administration-batch-command.v2',commandId:'00000000-0000-4000-8000-000000000006',operation:'grant_application_administrators_batch',target:{principalId:'p-a',employeeId:'e-a',applicationId:null,validFrom:'2026-11-05T01:00:00.000Z',validTo:null},grantId:null,applications:['orgmaster','ai-pdm','financial-management-system'],reason:'一次授予應用系統管理資格',expected:{governanceRevision:'r1',organizationRevision:'org-r1',administrationVersion:1},catalogBindings:administrativeDefinitionBindings});let index=6;const result=applyAdministrativeGrantBatchCommand(policy,source,command,{kind:'principal',id:actor.principalId},administrativeDefinitionBindings,adminAt,()=>`00000000-0000-4000-8000-00000000000${index++}`);expect(result.administration.version).toBe(2);expect(result.administration.grants.filter(grant=>grant.roleCode==='application_system_admin')).toHaveLength(3);expect(result.administration.grants.some(grant=>grant.applicationId==='financial-management-system'&&grant.catalogBinding?.stableRoleId==='fms-full-catalog-administration')).toBe(true);expect(policy.roleAssignments).toHaveLength(0)})
})
