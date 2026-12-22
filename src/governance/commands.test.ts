import { describe, expect, it } from 'vitest'
import { applyGovernanceCommand, applyGovernanceCommandV2, applyGovernanceCommandV3, commandHash } from './commands'
import { createSeedDocument } from '../../server/orgmasterGovernanceStore'
import { createSeedDocumentV2 } from './migrateGovernanceV1ToV2'
import { migrateGovernanceV2ToV3 } from './migrateGovernanceV2ToV3'
import { RELEASE_READER, RELEASE_PERMISSION, readAiPdmRoleCatalog } from './aiPdmCatalog'
import { GovernanceValidationError } from './validation'
describe('governance draft commands', () => {
  it('applies an upsert and produces deterministic command hash', () => {
    const document = createSeedDocument('2026-01-01T00:00:00.000Z')
    const command = { type: 'UPSERT_APPLICATION_ROLE' as const, commandId: 'cmd-1', reason: 'test', value: { id: 'role-test', applicationId: 'orgmaster' as const, code: 'test_role', name: 'Test', status: 'active' as const, systemDefined: false } }
    const result = applyGovernanceCommand(document, command)
    expect(result.status).toBe('applied')
    expect(result.document.draft.applicationRoles.some((role) => role.id === 'role-test')).toBe(true)
    expect(commandHash(command)).toBe(commandHash({ ...command }))
  })
  it('returns noop for an unchanged status command', () => {
    const document = createSeedDocument()
    const result = applyGovernanceCommand(document, { type: 'SET_APPLICATION_ROLE_STATUS', commandId: 'cmd-2', reason: 'test', id: 'role-orgmaster-admin', status: 'active' })
    expect(result.status).toBe('noop')
  })
  it('keeps external role and permission ownership read-only in V2', () => {
    const document = createSeedDocumentV2()
    expect(() => applyGovernanceCommandV2(document, { type: 'UPSERT_APPLICATION_ROLE', commandId: 'external-role', reason: 'test', value: { id: 'external-role', applicationId: 'ai-pdm', code: 'external', name: 'External', status: 'active', systemDefined: false } })).toThrow(GovernanceValidationError)
  })
  it('applies a catalog-backed V2 external assignment without importing permissions', () => {
    const document = createSeedDocumentV2()
    const catalog = readAiPdmRoleCatalog('valid'); const role = catalog.roles.find((entry) => entry.stableRoleId === 'role-rd')!
    const result = applyGovernanceCommandV2(document, { type: 'UPSERT_ROLE_ASSIGNMENT', commandId: 'assignment-1', reason: 'test', value: { id: 'assignment-1', employeeId: 'employee-1', applicationId: 'ai-pdm', roleId: role.stableRoleId, roleCodeSnapshot: role.code, roleNameSnapshot: role.displayName, catalogVersion: catalog.catalogVersion, scope: { kind: 'workspace', value: 'workspace-1' }, status: 'active', validFrom: '2026-08-27T00:00:00.000Z', validTo: null, effectState: 'not-synchronized' } }, undefined, [catalog])
    expect(result.document.draft.roleAssignments[0].applicationId).toBe('ai-pdm')
    expect(result.document.draft.permissions.every((permission) => permission.applicationId === 'orgmaster')).toBe(true)
  })
  it('rejects a newly submitted v3 assignment when the active catalog is v4', () => {
    const catalog = readAiPdmRoleCatalog('valid')
    const document = migrateGovernanceV2ToV3(createSeedDocumentV2(), 'v2-fixture', catalog,
      '2026-09-25T00:00:00.000Z')
    const role = catalog.roles.find((entry) => entry.stableRoleId === 'role-rd')!
    const command = { type: 'UPSERT_ROLE_ASSIGNMENT' as const, commandId: 'stale-new-assignment',
      reason: 'test', value: { id: 'new-rd', employeeId: 'employee-1',
        applicationId: 'ai-pdm' as const, roleId: role.stableRoleId,
        roleCodeSnapshot: role.code, roleNameSnapshot: role.displayName,
        catalogVersion: 'ai-pdm.role-catalog.2026-09-03.v3',
        scope: { kind: 'workspace' as const, value: 'company-jenfu' },
        status: 'active' as const, validFrom: '2026-09-25T00:00:00.000Z',
        validTo: null, effectState: 'not-synchronized' as const } }
    expect(() => applyGovernanceCommandV3(document, command, 'principal-test-actor', undefined, [catalog]))
      .toThrowError(expect.objectContaining({ issues: expect.arrayContaining([
        expect.objectContaining({ code: 'EXTERNAL_CATALOG_STALE' })
      ]) }))
    expect(document.draft.roleAssignments).toEqual([])
  })
  it('fails before mutation when generic V2 command targets system admin', () => {
    const document = createSeedDocumentV2()
    const catalog = readAiPdmRoleCatalog('valid'); const role = catalog.roles.find((entry) => entry.stableRoleId === 'role-system-admin')!
    const command = { type: 'UPSERT_ROLE_ASSIGNMENT' as const, commandId: 'system-admin-v2', reason: 'test', value: { id: 'assignment-system-admin', employeeId: 'employee-1', applicationId: 'ai-pdm' as const, roleId: role.stableRoleId, roleCodeSnapshot: role.code, roleNameSnapshot: role.displayName, catalogVersion: catalog.catalogVersion, scope: { kind: 'global' as const }, status: 'active' as const, validFrom: '2026-09-02T00:00:00.000Z', validTo: null, effectState: 'not-synchronized' as const } }
    expect(() => applyGovernanceCommandV2(document, command, undefined, [catalog])).toThrowError(expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ code: 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' })]) }))
    expect(document.draft.roleAssignments).toEqual([])

    const legacyDocument = { ...document, draft: { ...document.draft, roleAssignments: [command.value] } }
    expect(() => applyGovernanceCommandV2(legacyDocument, { type: 'REVOKE_ROLE_ASSIGNMENT', commandId: 'revoke-system-admin-v2', reason: 'test', id: command.value.id }, undefined, [catalog])).toThrowError(expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ code: 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' })]) }))
    expect(() => applyGovernanceCommandV2(legacyDocument, { type: 'UPSERT_ROLE_DELEGATION', commandId: 'delegate-system-admin-v2', reason: 'test', value: { id: 'delegation-system-admin', sourceAssignmentId: command.value.id, fromEmployeeId: 'employee-1', toEmployeeId: 'employee-2', applicationId: 'ai-pdm', roleId: role.stableRoleId, catalogVersion: catalog.catalogVersion, scope: { kind: 'global' }, status: 'active', validFrom: '2026-09-02T00:00:00.000Z', validTo: '2026-09-03T00:00:00.000Z', reason: 'test', effectState: 'not-synchronized' } }, undefined, [catalog])).toThrowError(expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ code: 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' })]) }))
  })
})

it('creates only the expiring identity reader and rejects collisions, other grants and perpetual assignments', () => {
  const catalog = readAiPdmRoleCatalog()
  const doc = migrateGovernanceV2ToV3(createSeedDocumentV2('2026-12-22T00:00:00Z',catalog),'qa-fixture',catalog)
  const command = { type:'UPSERT_APPLICATION_ROLE' as const, value: RELEASE_READER, commandId:'reader', reason:'test' }
  const created = applyGovernanceCommandV3(doc,command,'fixture',undefined,[catalog]).document
  expect(created.draft.roleAssignments).toEqual(doc.draft.roleAssignments)
  expect(created.draft.rolePermissionGrants).toEqual([...doc.draft.rolePermissionGrants,
    {id:'grant-orgmaster-release-reader-view',roleId:RELEASE_READER.id,permissionId:RELEASE_PERMISSION.id,effect:'allow'}])
  expect(() => applyGovernanceCommandV3(created,{...command,commandId:'collision'},'fixture',undefined,[catalog])).toThrow()
  expect(() => applyGovernanceCommandV3(doc,{...command,value:{...RELEASE_READER,code:'other'}},'fixture',undefined,[catalog])).toThrow()
  const grant = {id:'over',roleId:RELEASE_READER.id,permissionId:'permission-orgmaster-identity-refresh',effect:'allow' as const}
  expect(() => applyGovernanceCommandV3(created,{...command,type:'SET_ROLE_PERMISSION_GRANT',value:grant},'fixture',undefined,[catalog])).toThrow()
  const assignment = {id:'reader-test',employeeId:'test-user',applicationId:'orgmaster' as const,roleId:RELEASE_READER.id,
    roleCodeSnapshot:RELEASE_READER.code,roleNameSnapshot:RELEASE_READER.name,catalogVersion:null,scope:{kind:'global' as const},
    status:'active' as const,validFrom:'2026-12-22T00:00:00Z',validTo:'2027-12-22T16:00:00Z',effectState:'orgmaster-enforced' as const}
  const assign = (validTo:string|null)=>applyGovernanceCommandV3(created,{...command,type:'UPSERT_ROLE_ASSIGNMENT',
    value:{...assignment,validTo}},'fixture',undefined,[catalog])
  expect(assign(assignment.validTo).status).toBe('applied')
  expect(() => assign(null)).toThrow()
})
