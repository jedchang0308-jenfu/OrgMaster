import * as registry from './applicationRoleCatalogRegistry'
import {currentProjection} from './aiPdmCurrentCatalog.fixture'
import vector from '../contracts/ai-pdm-role-policy-catalog/v3/conformance.json'
import {decodeDynamicAiPdmRoleCatalog} from './aiPdmDynamicRoleCatalog'
import {createAiPdmRoleCatalog} from '../src/governance/aiPdmCatalog'
import {readPublishedAiPdmRoleCatalog} from './aiPdmRoleCatalogRepository'
import { bindActiveFixture } from './effectiveGovernance.fixture'
import { legacyExpenses, erpOperations, erpOperationsVersion, erpExpenseCatalogVersion } from '../src/governance/erpExpenses'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import * as erpCatalog from './erpExpenseCatalog'
import { publicationBase, validateAssignmentCandidateWithCatalogs, ensureGovernanceStore, getGovernancePaths, loadOrganizationSource, loadGovernanceWriteSource, publishGovernanceChange, readGovernanceStore, validateAssignmentCandidate, withActorWrite } from './orgmasterGovernanceStore'
import * as persistence from './orgmasterPersistenceRepository'
import * as workspace from './orgmasterWorkspaceStore'
import {applyGovernanceCommandV3} from '../src/governance/commands'
import {ADMINISTRATION_POLICY_CONTRACT} from '../src/governance/administrationContract'
import {AdministrationError} from '../src/governance/administration'
import { writeSyntheticWorkspaceFixture } from './syntheticWorkspaceFixture'
import { readAiPdmRoleCatalog } from '../src/governance/aiPdmCatalog'
import { buildOrganizationSnapshot, validateDocumentV3 } from '../src/governance/validation'
import type { GovernanceActorContext, GovernanceRoleAssignmentV3 } from '../src/governance/types'
import { issuerFingerprintSha256, principalFingerprintSha256 } from '../src/governance/identityAdmission'
import { storedGovernanceCatalogs } from './governanceReduction'
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture(stale = false) {
  const root = await mkdtemp(join(tmpdir(), 'orgmaster-immediate-')); roots.push(root)
  await writeSyntheticWorkspaceFixture(root)
  const seeded = await ensureGovernanceStore(root), source = await loadOrganizationSource(root)
  const [operator, target, other] = source.state.employees.filter(employee => employee.status === 'active')
  const actor: GovernanceActorContext = { principalId:'principal-operator',employeeId:operator.id,issuer:'fixture',subject:'operator',bootstrap:false }
  const draft = seeded.document.draft
  draft.identityLinks = [{id:'operator-link',principalId:actor.principalId,employeeId:operator.id,issuer:actor.issuer,subject:actor.subject,status:'active',validFrom:'2026-01-01T00:00:00.000Z',validTo:null}]
  draft.principalAdmissions = [{id:'operator-admission',identityLinkId:'operator-link',accountType:'human_personal',status:'active',sharedRetirementState:'not_applicable',principalFingerprintSha256:principalFingerprintSha256(actor.issuer,actor.subject),issuerFingerprintSha256:issuerFingerprintSha256(actor.issuer),evidenceRefSha256:'a'.repeat(64),recordedAt:new Date().toISOString()}]
  const catalog = readAiPdmRoleCatalog(), role = catalog.roles.find(role => role.stableRoleId === 'role-rd')!
  const assignment = (id: string, employeeId: string): GovernanceRoleAssignmentV3 => ({id,employeeId,applicationId:'ai-pdm',roleId:role.stableRoleId,roleCodeSnapshot:role.code,roleNameSnapshot:role.displayName,
    catalogVersion:catalog.catalogVersion,scope:{kind:'workspace',value:'current'},status:'active',validFrom:'2026-01-01T00:00:00.000Z',validTo:null,effectState:'not-synchronized',basis:'manual',subjectKind:'employee',targetPrincipalId:null,sources:[],metadata:{sponsorEmployeeId:null,reviewDueAt:null},createdByPrincipalId:actor.principalId,createdReason:'fixture'})
  const internal = draft.applicationRoles.find(role => role.id === 'role-orgmaster-admin')!
  draft.roleAssignments = [{...assignment('operator-admin',operator.id),applicationId:'orgmaster',roleId:internal.id,roleCodeSnapshot:internal.code,roleNameSnapshot:internal.name,catalogVersion:null,scope:{kind:'global'},effectState:'orgmaster-enforced'}]
  const {basePolicyVersionId: _base,updatedAt:_updated,...policy} = structuredClone(draft)
  seeded.document.publishedVersions.push({kind:'assignment-governance-v3',id:'baseline',versionNumber:1,publishedAt:new Date().toISOString(),publishedByPrincipalId:actor.principalId,publishReason:'fixture',snapshotHash:'fixture',effectState:'not-synchronized',policy,externalRoleCatalogs:[catalog],organizationSnapshot:buildOrganizationSnapshot(source)})
  seeded.document.activePolicyVersionId='baseline'
  if (stale) {
    const previous = seeded.document.publishedVersions.at(-1)!
    if (previous.kind !== 'assignment-governance-v3') throw Error('fixture')
    previous.organizationSnapshot!.employees.push({id:'former',primaryAssignmentId:null})
    previous.policy.roleAssignments.push(assignment('old-active','former'),
      {...assignment('old-revoked','former'),status:'revoked'})
  }
  bindActiveFixture(seeded.document)
  draft.roleAssignments.push(assignment('unrelated-draft',other.id))
  expect(validateDocumentV3(seeded.document,source,[catalog])).toEqual([])
  await writeFile(getGovernancePaths(root).current,JSON.stringify(seeded.document))
  const {basis:_basis,subjectKind:_subject,targetPrincipalId:_principal,sources:_sources,metadata:_metadata,createdByPrincipalId:_creator,createdReason:_reason,...value}=assignment('target-assignment',target.id)
  return {root,actor,value,current:await readGovernanceStore(root),source,catalog}
}

it('uses the current native principal for a managed-only root when preparing an ERP business assignment',async()=>{
  const f=await fixture(),document=structuredClone(f.current.document)
  document.draft.identityLinks=[];document.draft.principalAdmissions=[]
  document.draft.administration={contractVersion:ADMINISTRATION_POLICY_CONTRACT,version:1,initializedByCommandId:'00000000-0000-4000-8000-000000000102',grants:[{
    id:'00000000-0000-4000-8000-000000000101',principalId:f.actor.principalId,employeeId:f.actor.employeeId!,roleCode:'platform_super_admin',applicationId:null,subjectKind:'principal',basis:'manual',scope:{kind:'platform'},status:'active',validFrom:'2026-01-01T00:00:00.000Z',validTo:null,createdBy:{kind:'principal',id:f.actor.principalId},reason:'fixture root',catalogBinding:null,
  }]}
  const command={type:'UPSERT_ROLE_ASSIGNMENT' as const,commandId:'managed-root-erp-claim',reason:'建立角色指派',value:{...f.value,applicationId:'erp-hcm' as const,roleId:'role-erp-applicant',roleCodeSnapshot:'ERP_APPLICANT',roleNameSnapshot:'員工請款',catalogVersion:'erp-hcm.expenses.v1',scope:{kind:'global' as const}}}
  expect(()=>applyGovernanceCommandV3(document,command,f.actor.principalId,f.source,[f.catalog])).toThrowError(expect.objectContaining({code:'LAST_PLATFORM_ADMIN'}))
  const nativeQuery=vi.fn().mockResolvedValue({rows:[{principalId:f.actor.principalId,employeeId:f.actor.employeeId,accountType:'human_personal',status:'active'}]})
  const spies=[
    vi.spyOn(persistence,'usesCloudSqlPersistence').mockReturnValue(true),
    vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockReturnValue({query:nativeQuery} as never),
    vi.spyOn(workspace,'getWorkspaceIndex').mockResolvedValue({currentVersionId:f.source.workspaceVersionId} as never),
    vi.spyOn(workspace,'getWorkspaceVersion').mockResolvedValue({version:{revision:f.source.workspaceRevision},document:{savedAt:f.source.sourceDataAt,state:f.source.state}} as never),
  ]
  try{
    const source=await loadGovernanceWriteSource(f.root)
    expect(()=>applyGovernanceCommandV3(document,command,f.actor.principalId,{...source,administrativePrincipals:[]},[f.catalog])).toThrowError(expect.objectContaining({code:'LAST_PLATFORM_ADMIN'}))
    expect(()=>applyGovernanceCommandV3(document,command,f.actor.principalId,{...source,administrativePrincipals:[{principalId:'different-principal',employeeId:f.actor.employeeId!,accountType:'human_personal',status:'active'}]},[f.catalog])).toThrowError(expect.objectContaining({code:'LAST_PLATFORM_ADMIN'}))
    const applied=applyGovernanceCommandV3(document,command,f.actor.principalId,source,[f.catalog])
    expect(applied.status).toBe('applied')
    expect(applied.document.draft.administration).toEqual(document.draft.administration)
    expect(applied.document.draft.roleAssignments).toContainEqual(expect.objectContaining({applicationId:'erp-hcm',employeeId:f.value.employeeId}))
    expect(nativeQuery).toHaveBeenCalledTimes(1)
    expect(nativeQuery.mock.calls[0][0]).toContain('orgmaster_contract.v_active_principal_accounts_v1')
  }finally{for(const spy of spies.reverse())spy.mockRestore()}
})

it('returns the existing continuity refusal when native eligibility really removes the last root',async()=>{
  const f=await fixture()
  await expect(withActorWrite(f.root,f.actor,async()=>{throw new AdministrationError('LAST_PLATFORM_ADMIN')})).rejects.toMatchObject({code:'GOVERNANCE_ADMIN_CONTINUITY_REQUIRED'})
  expect((await readGovernanceStore(f.root)).revision).toBe(f.current.revision)
})

it.each([
  ...legacyExpenses.map(role => ({role,version:erpExpenseCatalogVersion})),
  ...erpOperations.map(role => ({role,version:erpOperationsVersion})),
])('publishes ERP $role.code through native governance',async ({role,version}) => {
  const f = await fixture()
  const ready = vi.spyOn(erpCatalog, 'erpExpenseCatalogReady').mockResolvedValue(true)
  const offline = vi.spyOn(registry,'readActiveAiPdmRoleCatalog').mockRejectedValue(new Error('PDM offline'))
  try {
    const command = {type:'UPSERT_ROLE_ASSIGNMENT' as const,commandId:'erp-applicant-immediate',reason:'建立角色指派',value:{
      id:'erp-applicant-assignment',employeeId:f.value.employeeId,applicationId:'erp-hcm' as const,
      roleId:role.id,roleCodeSnapshot:role.code,roleNameSnapshot:role.name,
      catalogVersion:version,scope:{kind:'global' as const},status:'active' as const,
      validFrom:'2026-01-01T00:00:00.000Z',validTo:null,effectState:'not-synchronized' as const,
    }}
    expect((await validateAssignmentCandidate(f.root, command.value)).status).toBe('valid')
    const result = await publishGovernanceChange(f.root,f.current.revision,command,f.actor,{expectedOrganizationRevision:f.source.workspaceRevision})
    const active = result.document.publishedVersions.find(row=>row.id===result.document.activePolicyVersionId)!
    expect(active.policy.roleAssignments).toContainEqual(expect.objectContaining({id:command.value.id,applicationId:'erp-hcm'}))
    expect((await readGovernanceStore(f.root)).revision).toBe(result.revision)
    expect(offline).not.toHaveBeenCalled()
  } finally {ready.mockRestore();offline.mockRestore()}
})

it('publishes only the selected appointment atomically, preserves unrelated drafts, and replays exactly once',async()=>{
  const f=await fixture()
  const command={type:'UPSERT_ROLE_ASSIGNMENT' as const,commandId:'immediate-grant',reason:'指定角色',value:f.value}
  const result=await publishGovernanceChange(f.root,f.current.revision,command,f.actor)
  const published=result.document.publishedVersions.at(-1)!
  expect(result.document.activePolicyVersionId).toBe(published.id)
  expect(published.policy.roleAssignments.map(row=>row.id)).toEqual(['operator-admin','target-assignment'])
  expect(result.document.draft.roleAssignments.map(row=>row.id)).toEqual(['operator-admin','unrelated-draft'])
  expect(result.document.auditEvents.at(-1)?.commandResult).toMatchObject({operation:'UPSERT_ROLE_ASSIGNMENT',outcome:'published',versionId:published.id})
  expect(storedGovernanceCatalogs(result.document)).toEqual(published.externalRoleCatalogs)
  const forged=structuredClone(result.document)
  forged.auditEvents.at(-1)!.commandResult!.versionSnapshotHash='0'.repeat(64)
  expect(storedGovernanceCatalogs(forged)).toBeNull()
  const replay=await publishGovernanceChange(f.root,f.current.revision,command,f.actor)
  expect(replay.status).toBe('replayed'); expect(replay.revision).toBe(result.revision)
  await expect(publishGovernanceChange(f.root,f.current.revision,{...command,reason:'改寫重送'},f.actor)).rejects.toMatchObject({code:'COMMAND_ID_REUSED'})
  await expect(publishGovernanceChange(f.root,f.current.revision,{...command,commandId:'stale'},f.actor)).rejects.toMatchObject({code:'REVISION_CONFLICT'})
  expect((await readGovernanceStore(f.root)).revision).toBe(result.revision)
})

it('publishes expiry changes, revocation and restoration without a second publish command',async()=>{
  const f=await fixture()
  let result=await publishGovernanceChange(f.root,f.current.revision,{type:'UPSERT_ROLE_ASSIGNMENT',commandId:'grant',reason:'指定',value:f.value},f.actor)
  result=await publishGovernanceChange(f.root,result.revision,{type:'UPSERT_ROLE_ASSIGNMENT',commandId:'expiry',reason:'改期限',value:{...f.value,validTo:'2040-01-01T00:00:00.000Z'}},f.actor)
  expect(result.document.publishedVersions.at(-1)!.policy.roleAssignments.find(row=>row.id===f.value.id)?.validTo).toBe('2040-01-01T00:00:00.000Z')
  result=await publishGovernanceChange(f.root,result.revision,{type:'REVOKE_ROLE_ASSIGNMENT',commandId:'revoke',reason:'撤銷',id:f.value.id},f.actor)
  expect(result.document.publishedVersions.at(-1)!.policy.roleAssignments.find(row=>row.id===f.value.id)?.status).toBe('revoked')
  result=await publishGovernanceChange(f.root,result.revision,{type:'RESTORE_ROLE_ASSIGNMENT',commandId:'restore',reason:'啟用',id:f.value.id},f.actor)
  expect(result.document.publishedVersions.at(-1)!.policy.roleAssignments.find(row=>row.id===f.value.id)?.status).toBe('active')
})

it('rejects an unprivileged actor, invalid appointment, and catalog adoption without publishing unrelated assignments',async()=>{
  const f=await fixture()
  const command={type:'UPSERT_ROLE_ASSIGNMENT' as const,commandId:'grant',reason:'指定',value:f.value}
  await expect(publishGovernanceChange(f.root,f.current.revision,command,{...f.actor,principalId:'other',issuer:'other',subject:'other',employeeId:f.value.employeeId})).rejects.toMatchObject({code:'GOVERNANCE_ADMIN_REQUIRED'})
  await expect(publishGovernanceChange(f.root,f.current.revision,{...command,value:{...f.value,employeeId:'missing'}},f.actor)).rejects.toBeDefined()
  expect((await readGovernanceStore(f.root)).revision).toBe(f.current.revision)
  await expect(publishGovernanceChange(f.root,f.current.revision,{type:'ADOPT_ROLE_CATALOG',commandId:'old',reason:'retired'} as never,f.actor)).rejects.toMatchObject({code:'INVALID_COMMAND'})
  expect((await readGovernanceStore(f.root)).revision).toBe(f.current.revision)
})


it('keeps a corrupt draft opaque during an effective revocation and rejects a stale publish', async () => {
  const f = await fixture()
  const grant = await publishGovernanceChange(f.root, f.current.revision, {
    type:'UPSERT_ROLE_ASSIGNMENT', commandId:'grant-before-damage', reason:'test', value:f.value,
  }, f.actor)
  const { readGovernanceForDisplay, publishGovernance } = await import('./orgmasterGovernanceStore')
  const raw = JSON.stringify({ ...grant.document, draft:null })
  await writeFile(getGovernancePaths(f.root).current, raw)
  const current = await readGovernanceForDisplay(f.root)
  const revoke = await publishGovernanceChange(f.root, current.revision, {
    type:'REVOKE_ROLE_ASSIGNMENT', commandId:'revoke-with-damage', reason:'test', id:f.value.id,
  }, f.actor)
  expect(revoke.document.draft).toBeNull()
  expect(revoke.document.publishedVersions.at(-1)?.policy.roleAssignments.find(a => a.id === f.value.id)?.status).toBe('revoked')
  const stale = { ...revoke.document, draft: { ...grant.document.draft, basePolicyVersionId: grant.document.activePolicyVersionId } }
  await writeFile(getGovernancePaths(f.root).current, JSON.stringify(stale))
  const before = await readGovernanceForDisplay(f.root)
  await expect(publishGovernance(f.root, before.revision, 'stale-publish', 'test', f.source.workspaceVersionId, f.actor))
    .rejects.toMatchObject({ code: 'REVISION_CONFLICT' })
  expect((await readGovernanceForDisplay(f.root)).revision).toBe(before.revision)
})

it('publishes an ERP employee grant after employee removal without reviving historical assignments',async()=>{
  const f=await fixture(true)
  const prior=structuredClone(f.current.document.publishedVersions)
  const ready=vi.spyOn(erpCatalog,'erpExpenseCatalogReady').mockResolvedValue(true)
  try {
    const value={...f.value,applicationId:'erp-hcm' as const,roleId:'role-erp-applicant',
      roleCodeSnapshot:'ERP_APPLICANT',roleNameSnapshot:'員工請款',catalogVersion:erpExpenseCatalogVersion,scope:{kind:'global' as const}}
    const command={type:'UPSERT_ROLE_ASSIGNMENT' as const,commandId:'grant-erp',reason:'employee',value}
    await expect(publishGovernanceChange(f.root,f.current.revision,{...command,value:{...value,employeeId:'former'}},f.actor)).rejects.toBeDefined()
    await expect(publishGovernanceChange(f.root,f.current.revision,{...command,value:{...value,id:'old-active'}},f.actor)).rejects.toBeDefined()
    const preview=publicationBase(f.current.document,f.source,value.id)
    const validate=(employeeId:string)=>validateAssignmentCandidateWithCatalogs(preview,{...value,employeeId},f.catalog,[f.catalog],f.source)
    expect(validate(value.employeeId).status).toBe('valid')
    expect(validate('former').status).toBe('invalid')
    expect(()=>publicationBase(f.current.document,f.source,'old-revoked')).toThrow()
    const result=await publishGovernanceChange(f.root,f.current.revision,command,f.actor)
    expect(result.document.publishedVersions.slice(0,-1)).toEqual(prior)
    expect(result.document.draft).toEqual(f.current.document.draft)
    expect(result.document.publishedVersions.at(-1)!.policy.roleAssignments.map(r=>r.id)).toEqual(['operator-admin',value.id])
    const revoked=await publishGovernanceChange(f.root,result.revision,{type:'REVOKE_ROLE_ASSIGNMENT',commandId:'revoke-erp',reason:'test',id:value.id},f.actor)
    expect(revoked.document.publishedVersions.at(-1)!.policy.roleAssignments.find(r=>r.id===value.id)?.status).toBe('revoked')
  } finally {ready.mockRestore()}
})

it('uses the live PDM role without adoption, fences stale screens, and retains grant provenance',async()=>{
  const f=await fixture()
  const prior=await publishGovernanceChange(f.root,f.current.revision,{type:'UPSERT_ROLE_ASSIGNMENT',commandId:'prior',reason:'prior',value:f.value},f.actor)
  const baseline=await readPublishedAiPdmRoleCatalog(process.cwd(),vector.baselineCatalogVersion)
  const artifact=decodeDynamicAiPdmRoleCatalog(currentProjection(vector),[baseline])
  const live=createAiPdmRoleCatalog('valid',artifact.publishedAt,artifact)
  const spy=vi.spyOn(registry,'readActiveAiPdmRoleCatalog').mockResolvedValue(live)
  try {
    const role=live.roles[9]
    const value={...f.value,id:'custom',catalogVersion:live.catalogVersion,roleId:role.stableRoleId,roleCodeSnapshot:role.code,roleNameSnapshot:role.displayName}
    expect((await validateAssignmentCandidate(f.root,value)).issues).toEqual([])
    const unrelated=structuredClone(f.current.document)
    unrelated.draft.roleAssignments[1].roleId='unknown'
    const invalid=validateAssignmentCandidateWithCatalogs(unrelated,value,live,[live,f.catalog],f.source)
    expect(invalid.issues.find(issue=>issue.code==='EXTERNAL_ROLE_UNKNOWN')?.message).toContain('既有任用')
    const command={type:'UPSERT_ROLE_ASSIGNMENT' as const,commandId:'live',reason:'live',value}
    const expectedCatalog={catalogVersion:live.catalogVersion,catalogSha256:live.catalogSha256??live.payloadHash}
    await expect(publishGovernanceChange(f.root,prior.revision,command,f.actor,{expectedCatalog:{...expectedCatalog,catalogSha256:'0'.repeat(64)}})).rejects.toMatchObject({code:'EXTERNAL_CATALOG_VERSION_CONFLICT'})
    const result=await publishGovernanceChange(f.root,prior.revision,command,f.actor,{expectedCatalog})
    const src=f.value
    const delegation={id:'proxy',sourceAssignmentId:src.id,fromEmployeeId:src.employeeId,toEmployeeId:f.actor.employeeId!,applicationId:'ai-pdm' as const,roleId:src.roleId,catalogVersion:src.catalogVersion!,scope:src.scope,status:'active' as const,validFrom:src.validFrom,validTo:'2027-01-01T00:00:00.000Z',reason:'fixture',effectState:'not-synchronized' as const}
    const grant=await publishGovernanceChange(f.root,result.revision,{type:'UPSERT_ROLE_DELEGATION',commandId:'proxy',reason:'proxy',value:delegation},f.actor,{expectedCatalog})
    expect(grant.document.publishedVersions.at(-1)!.policy.roleDelegations[0].catalogVersion).toBe(src.catalogVersion)
    spy.mockRejectedValue(new Error('offline'))
    await expect(publishGovernanceChange(f.root,grant.revision,{type:'REVOKE_ROLE_ASSIGNMENT',commandId:'revoke',reason:'remove',id:value.id},f.actor)).resolves.toMatchObject({status:'applied'})
  } finally {spy.mockRestore()}
})
