import { createHash } from 'node:crypto'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { publishFinancialCatalog, publishedFinancialRoleCatalog, rebaseFinancialCatalogAssignments, validateAndNormalizeFinancialCatalogRelease } from './financialCatalogReleaseStore'

import {administrationFixture} from '../src/governance/administration.fixtures'
import {administrativeDefinitionBindings} from '../src/governance/administrativeDefinitions'
import type {GovernanceDocumentV3} from '../src/governance/types'
const store=vi.hoisted(()=>({read:vi.fn(),commit:vi.fn()}))
vi.mock('./orgmasterGovernanceStore',()=>({readGovernanceStore:store.read,commitGovernanceMutation:store.commit}))
beforeEach(()=>{store.read.mockReset();store.commit.mockReset()})

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`
}
function sha256(value: string) { return createHash('sha256').update(value).digest('hex') }

const roleBase = { stableRoleId: 'role-owner', code: 'owner', displayName: 'Owner', builtIn: true, capabilityIds: ['finance.dashboard.view'], allowedScopeKinds: ['workspace'], assignmentPolicy: 'open' as const }
const role = { ...roleBase, roleDefinitionHash: sha256(canonicalJson(roleBase)) }
const catalog = {
  formatVersion: 'jf.configuration-catalog.v1', applicationId: 'financial-management-system', catalogVersion: 'fms.catalog.2026-10-26.v1', registryVersion: 'fms.registry.v1',
  roles: [role], publishedAt: '2026-10-26T00:00:00.000Z', publishedBy: { principalId: 'verified-operator', employeeId: 'employee-1' },
}
const artifactUtf8 = `${canonicalJson(catalog)}\n`
const release = {
  applicationId: catalog.applicationId, version: catalog.catalogVersion, contentSha256: sha256(canonicalJson(catalog)), artifactSha256: sha256(artifactUtf8), artifactUtf8,
  sourceDraftId: 'draft-1', sourceDraftRevision: 3, createdBy: { principalId: 'verified-operator', employeeId: 'employee-1' }, createdAt: catalog.publishedAt,
}

describe('FMS catalog release owner producer', () => {
  it('retains immutable hashes and binds publisher to verified actor', () => {
    const snapshot = validateAndNormalizeFinancialCatalogRelease(release, { principalId: 'verified-operator', employeeId: 'employee-1', issuer: 'issuer', subject: 'subject', bootstrap: false })
    expect(snapshot.sourceKind).toBe('application-contract')
    expect(snapshot.contentSha256).toBe(release.contentSha256)
    expect(snapshot.artifactSha256).toBe(release.artifactSha256)
    expect(snapshot.publishedByPrincipalId).toBe('verified-operator')
    expect(snapshot.publishedByEmployeeId).toBe('employee-1')
    expect(snapshot.roles[0]).toMatchObject({ stableRoleId: 'role-owner', capabilityIds: ['finance.dashboard.view'], assignmentPolicy: 'open' })
  })

  it('rejects an artifact whose bytes do not match the declared hash', () => {
    expect(() => validateAndNormalizeFinancialCatalogRelease({ ...release, artifactUtf8: `${artifactUtf8} ` }, { principalId: 'verified-operator', employeeId: 'employee-1', issuer: 'issuer', subject: 'subject', bootstrap: false })).toThrow('FINANCIAL_CATALOG_RELEASE_INVALID')
  })

  it('rejects source publisher claims that are not the authenticated import actor', () => {
    const browserClaimed = { ...release, createdBy: { principalId: 'browser-claimed', employeeId: 'employee-1' } }
    expect(() => validateAndNormalizeFinancialCatalogRelease(browserClaimed, { principalId: 'verified-operator', employeeId: 'employee-1', issuer: 'issuer', subject: 'subject', bootstrap: false })).toThrow('FINANCIAL_CATALOG_RELEASE_INVALID')
  })
})


describe('accepted legacy publication catalog history',()=>{
  function document(){
    const {policy}=administrationFixture()
    const grant=policy.administration!.grants[1]
    Object.assign(grant,{principalId:'verified-operator',employeeId:'employee-1',applicationId:'financial-management-system',catalogBinding:administrativeDefinitionBindings['financial-management-system']})
    return {activePolicyVersionId:'current',publishedVersions:[{id:'legacy',kind:'assignment-governance-v3'}, {id:'current',kind:'assignment-governance-v3',policy,externalRoleCatalogs:[]}],draft:{roleAssignments:[]},auditEvents:[]} as unknown as GovernanceDocumentV3
  }
  const actor={principalId:'verified-operator',employeeId:'employee-1',issuer:'issuer',subject:'subject',bootstrap:false}
  it('reaches the original writer after missing historical catalogs and preserves history unchanged',async()=>{
    const doc=document(),before=structuredClone(doc)
    store.read.mockResolvedValue({document:doc,revision:'original'})
    store.commit.mockRejectedValue(new Error('ORIGINAL_WRITER_ENTRY'))
    await expect(publishFinancialCatalog('unused',actor,release,{commandId:'native-release',expectedGovernanceRevision:'original',reason:'Native catalog'})).rejects.toThrow('ORIGINAL_WRITER_ENTRY')
    expect(store.commit).toHaveBeenCalledOnce();expect(doc).toEqual(before)
  })
  it('rebase history lookups skip missing arrays and preserve active catalog lookup semantics',()=>{
    const doc=document()
    doc.draft.roleAssignments=[{id:'fms-draft',applicationId:'financial-management-system',status:'active',roleId:'role-owner',catalogVersion:'old'}] as typeof doc.draft.roleAssignments
    const snapshot=validateAndNormalizeFinancialCatalogRelease(release,actor)
    expect(rebaseFinancialCatalogAssignments(doc,snapshot)[0]).toMatchObject({catalogVersion:release.version,authoringCatalogVersion:'old',authoringCatalogSha256:null})
    doc.activePolicyVersionId='legacy';expect(publishedFinancialRoleCatalog(doc)).toBeUndefined()
    ;(doc.publishedVersions[0] as unknown as {externalRoleCatalogs:null}).externalRoleCatalogs=null
    expect(()=>publishedFinancialRoleCatalog(doc)).toThrow()
  })
  it('still rejects a conflicting actual native catalog before the original writer',async()=>{
    const doc=document(),snapshot=validateAndNormalizeFinancialCatalogRelease(release,actor)
    ;(doc.publishedVersions[1] as unknown as {externalRoleCatalogs:unknown[]}).externalRoleCatalogs=[{...snapshot,contentSha256:'0'.repeat(64)}]
    store.read.mockResolvedValue({document:doc,revision:'original'})
    await expect(publishFinancialCatalog('unused',actor,release,{commandId:'native-release',expectedGovernanceRevision:'original',reason:'Native catalog'})).rejects.toMatchObject({code:'FINANCIAL_CATALOG_RELEASE_CONFLICT'})
    expect(store.commit).not.toHaveBeenCalled()
  })
})
