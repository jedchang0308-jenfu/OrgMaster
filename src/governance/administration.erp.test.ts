import { describe, expect, it, vi } from 'vitest'
import { administrationFixture, adminAt } from './administration.fixtures'
import { administrationHash, administrationPolicySchema, applyAdministrativeGrantBatchCommand, applyAdministrativeGrantCommand, parseAdministrationCommand } from './administration'
import { administrativeDefinitionBindings, isEffectiveFullAccessGrant } from './administrativeDefinitions'
import { acceptedAdministrativeCatalogBindings, createAdministrationStore } from '../../server/orgmasterAdministrationStore'
import type { GovernanceDocumentV3 } from './types'
import erpSource from '../../contracts/orgmaster-administration/v5/erp-administrative-definition.json'
import existingSource from '../../contracts/orgmaster-administration/v4/administrative-definitions.json'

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
