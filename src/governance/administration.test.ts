import { describe, expect, it, vi } from 'vitest'
import { administrationPolicy, administrationPolicySchema, administrativeTargetEligible, assertAdministrativeContinuity, assertPlatformAdministrator, assertAdministrativeAuthentication, hasAdministrativeGrant, parseAdministrationCommand, applyAdministrativeGrantBatchCommand, applyAdministrativeGrantCommand, administrationHash } from './administration'
import { administrativeDefinitionBindings, isEffectiveFullAccessGrant } from './administrativeDefinitions'
import type { GovernancePolicyDataV3, GovernanceDocumentV3 } from './types'
import { administrationFixture, adminAt } from './administration.fixtures'
import { evaluateVerifiedPrincipalPermission } from './evaluatePermission'
import { ORGMASTER_PERMISSIONS, ORGMASTER_BUSINESS_PERMISSIONS } from './aiPdmCatalog'
import { acceptedAdministrativeCatalogBindings, createAdministrationStore } from '../../server/orgmasterAdministrationStore'
import erpSource from '../../contracts/orgmaster-administration/v5/erp-administrative-definition.json'
import existingSource from '../../contracts/orgmaster-administration/v4/administrative-definitions.json'

// administration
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

// administration.erp
const binding = administrativeDefinitionBindings['erp-hcm']
function setup() {
  const { policy, source, actor } = administrationFixture()
  const document = { draft: policy, activePolicyVersionId: 'published', publishedVersions: [
    { kind: 'assignment-governance-v3', id: 'published', policy },
  ] } as GovernanceDocumentV3
  const command = () => parseAdministrationCommand({
    contractVersion: 'orgmaster.administration-command.v1', commandId: '00000000-0000-4000-8000-000000000025',
    operation: 'grant_application_administrator', grantId: null,
    target: { principalId: 'p-a', employeeId: 'e-a', applicationId: 'erp-hcm', validFrom: adminAt, validTo: null },
    expected: { governanceRevision: 'r1', organizationRevision: 'org-r1', administrationVersion: 1 },
    catalogBindings: { 'erp-hcm': binding }, reason: '測試環境明示任命 ERP 管理員',
  })
  return { policy, source, actor, document, command }
}

describe('staging ERP normal administration', () => {
  it('pins ERP native capabilities and preserves all existing definition hashes', () => {
    expect(administrationHash(erpSource.definition)).toBe(erpSource.definitionSha256)
    expect(binding).toEqual({ catalogVersion: 'erp-hcm.expenses.v1', contentSha256: erpSource.definitionSha256,
      stableRoleId: 'role-erp-administrator', roleDefinitionHash: erpSource.definitionSha256 })
    for (const existing of existingSource.definitions) {
      expect(administrativeDefinitionBindings[existing.applicationId as keyof typeof administrativeDefinitionBindings]).toEqual({
        catalogVersion: existing.definitionVersion, contentSha256: existing.definitionSha256,
        stableRoleId: existing.profileId, roleDefinitionHash: existing.definitionSha256,
      })
    }
  })

  it('offers the ERP binding only on the exact admitted staging and production databases', () => {
    const { document } = setup()
    for (const environment of [undefined, 'jenfu_dev', 'isolated']) {
      expect(acceptedAdministrativeCatalogBindings(document, environment)['erp-hcm']).toBeUndefined()
    }
    expect(acceptedAdministrativeCatalogBindings(document, 'jenfu_stg')['erp-hcm']).toEqual(binding)
    expect(acceptedAdministrativeCatalogBindings(document, 'jenfu_prod')['erp-hcm']).toBeUndefined()
    expect(acceptedAdministrativeCatalogBindings(document, 'jenfu_prod', true)['erp-hcm']).toEqual(binding)
  })

  it('creates one exact Principal global/manual app grant with no business role impersonation', () => {
    const { policy, source, actor, command } = setup()
    const result = applyAdministrativeGrantCommand(policy, source, command(), { kind: 'principal', id: actor.principalId },
      { 'erp-hcm': binding }, adminAt, '00000000-0000-4000-8000-000000000026')
    const grant = result.administration.grants.at(-1)!
    expect(administrationPolicySchema.safeParse(result.administration).success).toBe(true)
    expect(grant).toMatchObject({ principalId: 'p-a', employeeId: 'e-a', applicationId: 'erp-hcm',
      roleCode: 'application_system_admin', subjectKind: 'principal', basis: 'manual', scope: { kind: 'global' },
      validTo: null, catalogBinding: binding })
    expect(isEffectiveFullAccessGrant(grant, 'erp-hcm', 'p-a', 'e-a', adminAt)).toBe(true)
    expect(policy.roleAssignments).toHaveLength(0)
    expect(policy.administration!.grants).toHaveLength(2)
  })

  it('allows an explicit OrgMaster/PDM/ERP batch without appointing other applications', () => {
    const { policy, source, actor, command } = setup()
    const bindings = { orgmaster: administrativeDefinitionBindings.orgmaster,
      'ai-pdm': administrativeDefinitionBindings['ai-pdm'], 'erp-hcm': binding }
    const single = command()
    const batch = parseAdministrationCommand({ ...single, contractVersion: 'orgmaster.administration-batch-command.v2',
      operation: 'grant_application_administrators_batch', target: { ...single.target, applicationId: null },
      applications: ['orgmaster', 'ai-pdm', 'erp-hcm'], catalogBindings: bindings })
    const result = applyAdministrativeGrantBatchCommand(policy, source, batch, { kind: 'principal', id: actor.principalId }, bindings, adminAt)
    expect(result.administration.version).toBe(2)
    expect(result.administration.grants.filter(grant => grant.roleCode === 'application_system_admin').map(grant => grant.applicationId)).toEqual(['orgmaster', 'ai-pdm', 'erp-hcm'])
    expect(policy.roleAssignments).toHaveLength(0)
  })

  it.each(['catalogVersion', 'contentSha256', 'stableRoleId', 'roleDefinitionHash'] as const)('denies a changed %s', key => {
    const { policy, source, actor, command } = setup()
    const input = command()
    input.catalogBindings['erp-hcm'] = { ...binding, [key]: key.endsWith('Sha256') || key.endsWith('Hash') ? '0'.repeat(64) : 'wrong' }
    expect(() => applyAdministrativeGrantCommand(policy, source, input, { kind: 'principal', id: actor.principalId },
      { 'erp-hcm': binding }, adminAt)).toThrow('CATALOG_BINDING_CONFLICT')
  })

  it('denies an ineligible target, wrong scope, revoked or expired grant and another Principal', () => {
    const { policy, source, actor, command } = setup()
    const input = command()
    input.target!.principalId = 'p-other'
    expect(() => applyAdministrativeGrantCommand(policy, source, input, { kind: 'principal', id: actor.principalId },
      { 'erp-hcm': binding }, adminAt)).toThrow('ADMIN_TARGET_INVALID')
    const grant = applyAdministrativeGrantCommand(policy, source, command(), { kind: 'principal', id: actor.principalId },
      { 'erp-hcm': binding }, adminAt).administration.grants.at(-1)!
    expect(administrationPolicySchema.safeParse({ ...policy.administration, grants: [{ ...grant, scope: { kind: 'platform' } }] }).success).toBe(false)
    for (const changed of [{ ...grant, status: 'revoked' as const }, { ...grant, validTo: adminAt },
      { ...grant, catalogBinding: { ...binding, catalogVersion: 'wrong' } }, { ...grant, scope: { kind: 'platform' as const } }]) {
      expect(isEffectiveFullAccessGrant(changed, 'erp-hcm', 'p-a', 'e-a', adminAt)).toBe(false)
    }
    expect(isEffectiveFullAccessGrant(grant, 'erp-hcm', 'p-other', 'e-a', adminAt)).toBe(false)
  })

  it('uses existing preview/CAS and private commit without weakening target or authentication bindings', async () => {
    const { policy, source, actor, document, command } = setup()
    const database = { query: vi.fn().mockResolvedValue({ rows: [{ principalId: 'p-a', employeeId: 'e-a', accountType: 'human_personal', mappingVersion: '1' }] }) }
    const store = createAdministrationStore({ database: database as never, now: () => adminAt,
      readSnapshot: async () => ({ document, source, revision: 'r1', environmentKey: 'jenfu_stg',
        catalogBindings: acceptedAdministrativeCatalogBindings(document, 'jenfu_stg') }) })
    const preview = await store.preview(actor, command())
    expect(preview.diff).toMatchObject({ applicationId: 'erp-hcm', result: 'applied' })
    await expect(store.preview(actor, { ...command(), expected: { ...command().expected, administrationVersion: policy.administration!.version - 1 } })).rejects.toThrow('ADMINISTRATION_CONFLICT')
    database.query.mockResolvedValueOnce({ rows: [{ receipt: { commandId: command().commandId, result: 'applied', grantIds: ['one'] } }] } as never)
    const committed = await store.commit(actor, { ...command(), previewHash: preview.previewHash })
    expect(committed.result).toBe('applied')
    const [query, values] = database.query.mock.calls.at(-1)! as unknown as [string, string[]]
    expect(query).toContain('orgmaster_core.apply_administration_command_v1')
    expect(JSON.parse(values[0]).previewHash).toBe(preview.previewHash)
    expect(JSON.parse(values[1])).toMatchObject({ kind: 'principal', sessionId: actor.sessionId,
      principalAuthEpoch: actor.principalAuthEpoch, authenticatedAt: actor.authenticatedAt, assuranceLevel: actor.assuranceLevel })
  })
})
