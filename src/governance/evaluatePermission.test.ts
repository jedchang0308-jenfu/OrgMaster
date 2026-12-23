import { describe, expect, it } from 'vitest'
import { createSeedDocument, actorHasPolicyPermission } from '../../server/orgmasterGovernanceStore'
import { evaluatePermission, evaluateVerifiedPrincipalPermission } from './evaluatePermission'
import { createSeedDocumentV2 } from './migrateGovernanceV1ToV2'
import { migrateGovernanceV2ToV3 } from './migrateGovernanceV2ToV3'
import { administrativeDefinitionBindings, fullAccessDefinitionBindings } from './administrativeDefinitions'
import { administrationFixture } from './administration.fixtures'
import { ORGMASTER_BUSINESS_PERMISSIONS, ORGMASTER_PERMISSIONS } from './aiPdmCatalog'
import type { GovernanceDocumentV3, GovernanceIdentityLinkV1 } from './types'

// evaluatePermission
describe('permission evaluator', () => {
  it('fails closed without an active policy', () => { const result = evaluatePermission(createSeedDocument(), { applicationId: 'orgmaster', issuer: 'urn:test', subject: 'u1', permissionCode: 'orgmaster.governance.manage', scope: { kind: 'global' } }); expect(result.status).toBe('denied'); expect(result.reason).toBe('NO_ACTIVE_POLICY') })
  it('allows an active role grant and denies an unknown identity', () => {
    const document = createSeedDocument(); const base = { ...document.draft, identityLinks: [{ id: 'link', principalId: 'p1', issuer: 'urn:test', subject: 'u1', employeeId: 'e1', status: 'active' as const, validFrom: '2020-01-01T00:00:00.000Z', validTo: null }], roleAssignments: [{ id: 'a', employeeId: 'e1', roleId: 'role-orgmaster-admin', scope: { kind: 'global' as const }, status: 'active' as const, validFrom: '2020-01-01T00:00:00.000Z', validTo: null }] }; const version = { id: 'v1', versionNumber: 1, publishedAt: '2020-01-01T00:00:00.000Z', publishedByPrincipalId: 'p1', publishReason: 'test', snapshotHash: 'hash', policy: base, organizationSnapshot: { workspaceVersionId: 'w', workspaceRevision: 'r', capturedAt: '2020-01-01T00:00:00.000Z', employees: [{ id: 'e1', primaryAssignmentId: null }], departments: [], organizationRoles: [], positions: [], assignments: [] } }; const active = { ...document, activePolicyVersionId: 'v1', publishedVersions: [version] }; expect(evaluatePermission(active, { applicationId: 'orgmaster', issuer: 'urn:test', subject: 'u1', permissionCode: 'orgmaster.governance.manage', scope: { kind: 'global' } }).status).toBe('allowed'); expect(evaluatePermission(active, { applicationId: 'orgmaster', issuer: 'urn:test', subject: 'unknown', permissionCode: 'orgmaster.governance.manage', scope: { kind: 'global' } }).reason).toBe('IDENTITY_NOT_LINKED')
  })
  it('never evaluates AI-PDM permission details from OrgMaster V2', () => {
    const document = createSeedDocumentV2()
    expect(evaluatePermission(document, { applicationId: 'ai-pdm', issuer: 'urn:test', subject: 'u1', permissionCode: 'numbering.publish', scope: { kind: 'global' } }).reason).toBe('EXTERNAL_PERMISSION_EVALUATION_UNSUPPORTED')
  })
})

// evaluateVerifiedPrincipalPermission
const now = '2026-09-02T12:00:00.000Z'
const actor = { principalId: 'principal-1', employeeId: 'employee-1' }
const options = { now }

function link(id: string, principalId: string, employeeId: string): GovernanceIdentityLinkV1 {
  return {
    id, principalId, employeeId, issuer: 'issuer', subject: id,
    status: 'active', validFrom: '2026-01-01T00:00:00.000Z', validTo: null,
  }
}

function publishedFixture(): GovernanceDocumentV3 {
  const v2 = createSeedDocumentV2(now)
  v2.draft.roleAssignments = [{
    id: 'assignment-1', employeeId: actor.employeeId, applicationId: 'orgmaster',
    roleId: 'role-orgmaster-admin', roleCodeSnapshot: 'orgmaster_admin',
    roleNameSnapshot: 'OrgMaster 管理者', catalogVersion: null,
    scope: { kind: 'global' }, status: 'active', validFrom: '2026-01-01T00:00:00.000Z',
    validTo: null, effectState: 'not-synchronized',
  }]
  const document = migrateGovernanceV2ToV3(v2, 'fixture-v2', undefined, now)
  document.draft.identityLinks = [
    link('alias-1', actor.principalId, actor.employeeId),
    link('alias-2', actor.principalId, actor.employeeId),
  ]
  const { basePolicyVersionId: _base, updatedAt: _updated, ...policy } = document.draft
  const version = {
    kind: 'assignment-governance-v3' as const,
    id: 'published-v3', versionNumber: 1, publishedAt: now,
    publishedByPrincipalId: actor.principalId, publishReason: 'fixture',
    snapshotHash: 'fixture-hash', effectState: 'not-synchronized' as const,
    policy, externalRoleCatalogs: [], organizationSnapshot: {
      workspaceVersionId: 'workspace-v1', workspaceRevision: 'revision-1', capturedAt: now,
      employees: [{ id: actor.employeeId, primaryAssignmentId: null }],
      departments: [], organizationRoles: [], positions: [], assignments: [],
    },
  }
  document.activePolicyVersionId = version.id
  document.publishedVersions.push(version)
  return document
}

describe('verified principal runtime permission', () => {
  it('uses the verified principal with two active provider aliases for one employee', () => {
    const document = publishedFixture()
    const result = evaluateVerifiedPrincipalPermission(document, actor, 'orgmaster.governance.manage', options)
    expect(result).toMatchObject({ status: 'allowed', reason: 'ALLOWED_ROLE', principalId: actor.principalId })
  })

  it('applies Employee assignments to each verified Principal of that Employee and denies another Employee', () => {
    const document = publishedFixture()
    // Both inputs stand for independently verified canonical pairs. Forged P/E are
    // rejected by native auth/write-actor admission before this pure evaluator.
    expect(evaluateVerifiedPrincipalPermission(document, { principalId: 'principal-other', employeeId: actor.employeeId }, 'orgmaster.governance.manage', options).status).toBe('allowed')
    expect(evaluateVerifiedPrincipalPermission(document, { principalId: actor.principalId, employeeId: 'employee-other' }, 'orgmaster.governance.manage', options).status).toBe('denied')
    expect(evaluateVerifiedPrincipalPermission(document, { principalId: '', employeeId: actor.employeeId }, 'orgmaster.governance.manage', options).status).toBe('denied')
    expect(evaluateVerifiedPrincipalPermission(document, { principalId: actor.principalId, employeeId: null }, 'orgmaster.governance.manage', options).status).toBe('denied')
  })

  it('applies a principal-targeted role only to its target in runtime and publish checks', () => {
    const document = publishedFixture()
    const version = document.publishedVersions.find((candidate) => candidate.id === document.activePolicyVersionId)!
    if (version.kind !== 'assignment-governance-v3') throw new Error('fixture version')
    version.policy.identityLinks.push(link('other-principal', 'principal-2', actor.employeeId))
    const assignment = version.policy.roleAssignments[0]
    assignment.subjectKind = 'principal'
    assignment.targetPrincipalId = 'principal-2'
    const first = evaluateVerifiedPrincipalPermission(document, actor, 'orgmaster.governance.manage', options)
    const second = evaluateVerifiedPrincipalPermission(document, { principalId: 'principal-2', employeeId: actor.employeeId }, 'orgmaster.governance.manage', options)
    expect(first.status).toBe('denied')
    expect(second.status).toBe('allowed')
    expect(evaluateVerifiedPrincipalPermission(document, { principalId: 'principal-2', employeeId: 'employee-other' }, 'orgmaster.governance.manage', options).status).toBe('denied')
    expect(actorHasPolicyPermission(document.draft, {
      ...actor, issuer: 'issuer', subject: 'alias-1', bootstrap: false,
    }, 'orgmaster.governance.manage', now)).toBe(false)
  })

  it('denies revoked assignments and inactive roles without treating JSON aliases as native admission', () => {
    const document = publishedFixture()
    const version = document.publishedVersions.find((candidate) => candidate.id === document.activePolicyVersionId)!
    if (version.kind !== 'assignment-governance-v3') throw new Error('fixture version')
    version.policy.roleAssignments[0].status = 'revoked'
    expect(evaluateVerifiedPrincipalPermission(document, actor, 'orgmaster.governance.manage', options).status).toBe('denied')
    version.policy.roleAssignments[0].status = 'active'
    version.policy.applicationRoles[0].status = 'inactive'
    expect(evaluateVerifiedPrincipalPermission(document, actor, 'orgmaster.governance.manage', options).status).toBe('denied')
    version.policy.applicationRoles[0].status = 'active'
    version.policy.identityLinks.forEach((value) => { value.status = 'inactive' })
    expect(evaluateVerifiedPrincipalPermission(document, actor, 'orgmaster.governance.manage', options).reason).toBe('ALLOWED_ROLE')
    version.policy.identityLinks = []
    expect(evaluateVerifiedPrincipalPermission(document, actor, 'orgmaster.governance.manage', options).status).toBe('allowed')
  })

  it('accepts approved current and legacy App admin appointments for all OrgMaster capabilities', () => {
    const doc = publishedFixture()
    const publication = doc.publishedVersions[0]
    if (publication.kind !== 'assignment-governance-v3') throw new Error('missing v3 fixture')
    const policy = publication.policy
    const { grant, policy: adminFixture } = administrationFixture()
    const appointment = grant(actor.principalId, actor.employeeId, false, 'a0000000-0000-4000-8000-000000000001')
    appointment.catalogBinding = fullAccessDefinitionBindings.orgmaster
    policy.administration = { ...adminFixture.administration!, grants: [appointment] }
    policy.roleAssignments = []
    policy.rolePermissionGrants = []
    const nextPermission = { ...ORGMASTER_BUSINESS_PERMISSIONS[0], id: 'new-action', code: 'orgmaster.new_action' }
    policy.permissions.push(nextPermission)
    const decide = (code: string, who = actor) => evaluateVerifiedPrincipalPermission(doc, who, code, options).status
    for (const permission of [...ORGMASTER_PERMISSIONS, ...ORGMASTER_BUSINESS_PERMISSIONS, nextPermission]) {
      expect(decide(permission.code), permission.code).toBe('allowed')
    }
    expect(decide('orgmaster.unknown')).toBe('denied')
    expect(decide('finance.payment_case.approve')).toBe('denied')
    expect(decide(nextPermission.code, { ...actor, principalId: 'other-principal' })).toBe('denied')
    expect(decide(nextPermission.code, { ...actor, employeeId: 'other-employee' })).toBe('denied')
    appointment.catalogBinding = administrativeDefinitionBindings.orgmaster
    expect(decide(nextPermission.code)).toBe('allowed')
    appointment.catalogBinding = {
      catalogVersion: 'orgmaster.administration.2026-11-08.v1',
      contentSha256: 'aa36accdbe620b9cc8f11db51fa8fde94417b33ac4007c436d2dc7b20201737b',
      stableRoleId: 'role-orgmaster-admin',
      roleDefinitionHash: 'aa36accdbe620b9cc8f11db51fa8fde94417b33ac4007c436d2dc7b20201737b',
    }
    for (const permission of [...ORGMASTER_PERMISSIONS, ...ORGMASTER_BUSINESS_PERMISSIONS, nextPermission]) {
      expect(decide(permission.code), permission.code).toBe('allowed')
    }
    appointment.catalogBinding = { ...fullAccessDefinitionBindings.orgmaster, roleDefinitionHash: '0'.repeat(64) }
    expect(decide(nextPermission.code)).toBe('denied')
    appointment.catalogBinding = fullAccessDefinitionBindings.orgmaster
    appointment.validTo = now
    expect(decide(nextPermission.code)).toBe('denied')
    appointment.validTo = null
    appointment.status = 'revoked'
    expect(decide(nextPermission.code)).toBe('denied')
  })

  it('fails closed on legacy policy documents', () => {
    expect(evaluateVerifiedPrincipalPermission(createSeedDocumentV2(now), actor, 'orgmaster.governance.manage', options).status).toBe('denied')
  })
})
