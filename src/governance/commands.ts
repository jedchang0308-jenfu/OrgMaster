import { createHash } from 'node:crypto'
import type { GovernanceCommand, GovernanceCommandV2, GovernanceCommandV3, GovernanceDocumentV1, GovernanceDocumentV2, GovernanceDocumentV3, GovernancePolicyDataV1, GovernancePolicyDataV2, GovernancePolicyDataV3, GovernanceRoleAssignmentV2, GovernanceRoleAssignmentV3 } from './types'
import { aiPdmRoleSelectable, genericV2AssignmentSurfaceIssue, isRetiredAssignmentRole } from './assignmentSurface'
import { historicalAiPdmRoleSnapshotMatches, ORGMASTER_BUSINESS_PERMISSIONS, RELEASE_READER, RELEASE_PERMISSION } from './aiPdmCatalog'
import { assertValidDocument, GovernanceValidationError, validatePolicyData, validatePolicyDataV2, validatePolicyDataV3 } from './validation'
import { administrationPolicy, assertAdministrativeContinuity, hasAdministrativeGrant } from './administration'

export function canonicalJson(value: unknown) { return JSON.stringify(value) }
export function sha256(value: string) { return createHash('sha256').update(value).digest('hex') }
export const GOVERNANCE_PUBLICATION_HASH_FORMAT = 'orgmaster.sorted-json.v1' as const
/** Hash the persisted JSON value independently of jsonb object-key ordering.
 * Command/audit hashes keep their existing serialization contract. */
export function publicationSnapshotHash(value: unknown) {
  const sorted = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sorted)
    if (!item || typeof item !== 'object') return item
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, sorted((item as Record<string, unknown>)[key])]))
  }
  return sha256(JSON.stringify(sorted(JSON.parse(JSON.stringify(value)))))
}
export function commandHash(command: unknown) { return sha256(canonicalJson(command)) }
export type CommandApplyResult = { status: 'applied' | 'noop'; document: GovernanceDocumentV1; entityType: string; entityId: string | null; beforeHash: string | null; afterHash: string | null }

function replaceById<T extends { id: string }>(items: T[], value: T) { const index = items.findIndex((item) => item.id === value.id); if (index < 0) return [...items, value]; const next = [...items]; next[index] = value; return next }
function removeGrant(data: GovernancePolicyDataV1, roleId: string, permissionId: string) { return data.rolePermissionGrants.filter((grant) => !(grant.roleId === roleId && grant.permissionId === permissionId)) }
function entityInfo(command: GovernanceCommand) {
  const value = command as any
  if (command.type.includes('IDENTITY_LINK')) return ['identityLink', value.id ?? value.value?.id]
  if (command.type.includes('APPLICATION_ROLE')) return ['applicationRole', value.id ?? value.value?.id]
  if (command.type.includes('PERMISSION')) return ['permission', value.id ?? value.value?.id]
  if (command.type === 'REMOVE_ROLE_PERMISSION_GRANT') return ['rolePermissionGrant', `${value.roleId}:${value.permissionId}`]
  if (command.type === 'SET_ROLE_PERMISSION_GRANT') return ['rolePermissionGrant', value.value.id]
  if (command.type.includes('ROLE_ASSIGNMENT')) return ['roleAssignment', value.id ?? value.value?.id]
  if (command.type.includes('PRINCIPAL_ADMISSION')) return ['principalAdmission', value.id ?? value.value?.id]
  if (command.type.includes('DELEGATION')) return ['delegation', value.id ?? value.value?.id]
  return ['approvalPolicy', value.id ?? value.value?.id]
}
export function applyGovernanceCommand(document: GovernanceDocumentV1, command: GovernanceCommand): CommandApplyResult {
  const before = canonicalJson(document.draft)
  const incoming = (command as any).value
  if (command.type === 'UPSERT_APPLICATION_ROLE' && document.draft.applicationRoles.some((value) => value.id === incoming.id && value.code !== incoming.code)) throw new GovernanceValidationError([{ code: 'CODE_IMMUTABLE', path: 'applicationRoles.code', message: 'application role code 建立後不可修改' }])
  if (command.type === 'UPSERT_PERMISSION' && document.draft.permissions.some((value) => value.id === incoming.id && (value.code !== incoming.code || value.applicationId !== incoming.applicationId || value.kind !== incoming.kind))) throw new GovernanceValidationError([{ code: 'CODE_IMMUTABLE', path: 'permissions.code', message: 'permission code 建立後不可修改' }])
  let data = document.draft as GovernancePolicyDataV1
  switch (command.type) {
    case 'UPSERT_IDENTITY_LINK': data = { ...data, identityLinks: replaceById(data.identityLinks, command.value) }; break
    case 'SET_IDENTITY_LINK_STATUS': data = { ...data, identityLinks: data.identityLinks.map((v) => v.id === command.id ? { ...v, status: command.status } : v) }; break
    case 'UPSERT_APPLICATION_ROLE': data = { ...data, applicationRoles: replaceById(data.applicationRoles, command.value) }; break
    case 'SET_APPLICATION_ROLE_STATUS': data = { ...data, applicationRoles: data.applicationRoles.map((v) => v.id === command.id ? { ...v, status: command.status } : v) }; break
    case 'UPSERT_PERMISSION': data = { ...data, permissions: replaceById(data.permissions, command.value) }; break
    case 'SET_PERMISSION_STATUS': data = { ...data, permissions: data.permissions.map((v) => v.id === command.id ? { ...v, status: command.status } : v) }; break
    case 'SET_ROLE_PERMISSION_GRANT': data = { ...data, rolePermissionGrants: replaceById(data.rolePermissionGrants, command.value) }; break
    case 'REMOVE_ROLE_PERMISSION_GRANT': data = { ...data, rolePermissionGrants: removeGrant(data, command.roleId, command.permissionId) }; break
    case 'UPSERT_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: replaceById(data.roleAssignments, command.value) }; break
    case 'REVOKE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.map((v) => v.id === command.id ? { ...v, status: 'revoked' } : v) }; break
    case 'UPSERT_DELEGATION': data = { ...data, delegations: replaceById(data.delegations, command.value) }; break
    case 'REVOKE_DELEGATION': data = { ...data, delegations: data.delegations.map((v) => v.id === command.id ? { ...v, status: 'revoked' } : v) }; break
    case 'UPSERT_APPROVAL_POLICY': data = { ...data, approvalPolicies: replaceById(data.approvalPolicies, command.value) }; break
    case 'SET_APPROVAL_POLICY_STATUS': data = { ...data, approvalPolicies: data.approvalPolicies.map((v) => v.id === command.id ? { ...v, status: command.status } : v) }; break
  }
  const nextDraftBase = { ...data, basePolicyVersionId: document.draft.basePolicyVersionId }
  const stripTimestamp = (draft: GovernancePolicyDataV1 & { basePolicyVersionId?: string | null; updatedAt?: string }) => {
    const { updatedAt: _updatedAt, ...comparable } = draft
    return comparable
  }
  if (canonicalJson(stripTimestamp(document.draft)) === canonicalJson(stripTimestamp(nextDraftBase))) return { status: 'noop', document, entityType: entityInfo(command)[0], entityId: entityInfo(command)[1], beforeHash: sha256(before), afterHash: sha256(before) }
  const nextDraft = { ...nextDraftBase, updatedAt: new Date().toISOString() }
  const after = canonicalJson(nextDraft)
  const issues = validatePolicyData(nextDraft)
  if (issues.length) throw new GovernanceValidationError(issues)
  return { status: 'applied', document: { ...document, draft: nextDraft }, entityType: entityInfo(command)[0], entityId: entityInfo(command)[1], beforeHash: sha256(before), afterHash: sha256(after) }
}
export function ensureCommandShape(value: unknown): value is GovernanceCommand {
  return !!value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string' && typeof (value as { commandId?: unknown }).commandId === 'string' && typeof (value as { reason?: unknown }).reason === 'string'
}
export { assertValidDocument }

export type CommandApplyResultV2 = { status: 'applied' | 'noop'; document: GovernanceDocumentV2; entityType: string; entityId: string | null; beforeHash: string | null; afterHash: string | null }
function entityInfoV2(command: GovernanceCommandV2) {
  const value = command as any
  if (command.type.includes('IDENTITY_LINK')) return ['identityLink', value.id ?? value.value?.id]
  if (command.type.includes('APPLICATION_ROLE')) return ['applicationRole', value.id ?? value.value?.id]
  if (command.type.includes('PERMISSION')) return ['permission', value.id ?? value.value?.id]
  if (command.type === 'REMOVE_ROLE_PERMISSION_GRANT') return ['rolePermissionGrant', `${value.roleId}:${value.permissionId}`]
  if (command.type === 'SET_ROLE_PERMISSION_GRANT') return ['rolePermissionGrant', value.value.id]
  if (command.type.includes('ROLE_ASSIGNMENT')) return ['roleAssignment', value.id ?? value.value?.id]
  if (command.type.includes('PRINCIPAL_ADMISSION')) return ['principalAdmission', value.id ?? value.value?.id]
  return ['roleDelegation', value.id ?? value.value?.id]
}
function replaceByIdV2<T extends { id: string }>(items: T[], value: T) { const index = items.findIndex((item) => item.id === value.id); if (index < 0) return [...items, value]; const next = [...items]; next[index] = value; return next }
function removeGrantV2(data: GovernancePolicyDataV2, roleId: string, permissionId: string) { return data.rolePermissionGrants.filter((grant) => !(grant.roleId === roleId && grant.permissionId === permissionId)) }

function assertAssignmentLifecycleCommand(document: GovernanceDocumentV2 | GovernanceDocumentV3, command: GovernanceCommandV2 | GovernanceCommandV3, source: Parameters<typeof validatePolicyDataV2>[1], catalogs: NonNullable<Parameters<typeof validatePolicyDataV2>[2]>) {
  if((command.type==='UPSERT_ROLE_ASSIGNMENT'&&command.value.status==='active')||command.type==='UPSERT_ROLE_DELEGATION'){
    if(command.value.applicationId==='ai-pdm'){
      const catalog=catalogs.find(value=>value.applicationId==='ai-pdm'),role=catalog?.roles.find(value=>value.stableRoleId===command.value.roleId)
      if (command.value.roleId === 'role-system-admin') throw new GovernanceValidationError([{ code: 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED', path: 'roleAssignments', message: '舊系統管理員已停止指派。' }])
      if(!role||!aiPdmRoleSelectable(role))throw new GovernanceValidationError([{code:'EXTERNAL_ROLE_UNASSIGNABLE',path:'roleAssignments',message:'只能新增使用中且可選的角色指派或代理。'}])
    }
  }
  if (command.type !== 'RESTORE_ROLE_ASSIGNMENT' && command.type !== 'REMOVE_ROLE_ASSIGNMENT') return
  const assignment = document.draft.roleAssignments.find((value) => value.id === command.id)
  const deny = (code: string, message: string): never => { throw new GovernanceValidationError([{ code, path: 'roleAssignments', message }]) }
  if (!assignment) return deny('ASSIGNMENT_NOT_FOUND', '找不到這筆角色指派，請重新載入。')
  if ('basis' in assignment && (assignment.basis !== 'manual' || !('subjectKind' in assignment) || assignment.subjectKind !== 'employee' || !('targetPrincipalId' in assignment) || assignment.targetPrincipalId !== null)) deny('ASSIGNMENT_OWNER_COMMAND_REQUIRED', '此指派須由所屬系統的專用介面管理。')
  if (command.type === 'REMOVE_ROLE_ASSIGNMENT') {
    if (assignment.status !== 'revoked') deny('ASSIGNMENT_REVOKE_REQUIRED', '請先撤銷指派，再刪除。')
    if (document.draft.roleDelegations.some((value) => value.sourceAssignmentId === assignment.id)) deny('ASSIGNMENT_IN_USE', '這筆指派仍被角色代理引用，無法刪除。')
  } else {
    if (assignment.validTo !== null && Date.parse(assignment.validTo) <= Date.now()) deny('ASSIGNMENT_EXPIRED', '指派已到期，請新增有效期間的指派。')
    if (source && !source.state.employees.some((employee) => employee.id === assignment.employeeId && employee.status === 'active')) deny('EMPLOYEE_NOT_ACTIVE', '停用員工不能啟用角色指派。')
    if (assignment.applicationId === 'orgmaster' && !document.draft.applicationRoles.some((role) => role.id === assignment.roleId && role.status === 'active')) deny('REFERENCE_NOT_FOUND', '角色已停用，無法啟用指派。')
    if(assignment.applicationId==='ai-pdm'){
      const catalog=catalogs.find(value=>value.applicationId==='ai-pdm'),role=catalog?.roles.find(value=>value.stableRoleId===assignment.roleId)
      if(!role||!aiPdmRoleSelectable(role))deny('EXTERNAL_ROLE_UNASSIGNABLE','角色已停用或僅保留舊指派，不能恢復。')
      if(assignment.catalogVersion!==catalog?.catalogVersion&&!historicalAiPdmRoleSnapshotMatches(assignment,role,catalogs))deny('EXTERNAL_CATALOG_STALE','無法驗證原指派的歷史身份。')
    }
  }
}

export function governanceV2CommandSurfaceIssue(document: GovernanceDocumentV2, command: GovernanceCommandV2, catalogs: Parameters<typeof validatePolicyDataV2>[2] = []) {
  let assignment: GovernanceDocumentV2['draft']['roleAssignments'][number] | undefined
  let delegation: GovernanceDocumentV2['draft']['roleDelegations'][number] | undefined
  if (command.type === 'UPSERT_ROLE_ASSIGNMENT') assignment = command.value
  if (command.type === 'REVOKE_ROLE_ASSIGNMENT' || command.type === 'RESTORE_ROLE_ASSIGNMENT' || command.type === 'REMOVE_ROLE_ASSIGNMENT') assignment = document.draft.roleAssignments.find((value) => value.id === command.id)
  if (command.type === 'UPSERT_ROLE_DELEGATION') delegation = command.value
  if (command.type === 'REVOKE_ROLE_DELEGATION') delegation = document.draft.roleDelegations.find((value) => value.id === command.id)
  const applicationId = assignment?.applicationId ?? delegation?.applicationId
  const roleId = assignment?.roleId ?? delegation?.roleId
  if (!applicationId || !roleId) return null
  const catalogRole = applicationId === 'ai-pdm' ? catalogs.find((catalog) => catalog.applicationId === 'ai-pdm')?.roles.find((role) => role.stableRoleId === roleId) : undefined
  const reducing=['REVOKE_ROLE_ASSIGNMENT','REMOVE_ROLE_ASSIGNMENT','REVOKE_ROLE_DELEGATION'].includes(command.type)
  return genericV2AssignmentSurfaceIssue(applicationId, { stableRoleId: roleId, code: assignment?.roleCodeSnapshot ?? catalogRole?.code ?? '' }, reducing&&catalogRole?{...catalogRole,status:'active'}:catalogRole)
}

export function applyGovernanceCommandV2(document: GovernanceDocumentV2, command: GovernanceCommandV2, source?: Parameters<typeof validatePolicyDataV2>[1], catalogs: Parameters<typeof validatePolicyDataV2>[2] = []): CommandApplyResultV2 {
  assertAssignmentLifecycleCommand(document, command, source, catalogs)
  if (['UPSERT_APPLICATION_ROLE', 'SET_APPLICATION_ROLE_STATUS', 'UPSERT_PERMISSION', 'SET_PERMISSION_STATUS', 'SET_ROLE_PERMISSION_GRANT', 'REMOVE_ROLE_PERMISSION_GRANT'].includes(command.type)) {
    const value = (command as any).value; const targetRole = value?.applicationId ? value : document.draft.applicationRoles.find((role) => role.id === (command as any).id); const targetPermission = value?.applicationId ? value : document.draft.permissions.find((permission) => permission.id === (command as any).id)
    if ((targetRole?.applicationId && targetRole.applicationId !== 'orgmaster') || (targetPermission?.applicationId && targetPermission.applicationId !== 'orgmaster')) throw new GovernanceValidationError([{ code: 'EXTERNAL_CATALOG_READ_ONLY', path: '', message: '外部角色／權限只能由外部系統管理' }])
  }
  const surfaceIssue = governanceV2CommandSurfaceIssue(document, command, catalogs)
  if (surfaceIssue) throw new GovernanceValidationError([{ code: surfaceIssue, path: command.type.includes('DELEGATION') ? 'roleDelegations' : 'roleAssignments', message: surfaceIssue === 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' ? '特權角色必須使用專用治理介面' : 'catalog role policy 不完整或矛盾' }])
  const before = canonicalJson(document.draft); let data = document.draft
  switch (command.type) {
    case 'UPSERT_IDENTITY_LINK': data = { ...data, identityLinks: replaceByIdV2(data.identityLinks, command.value) }; break
    case 'SET_IDENTITY_LINK_STATUS': data = { ...data, identityLinks: data.identityLinks.map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
    case 'UPSERT_APPLICATION_ROLE': data = { ...data, applicationRoles: replaceByIdV2(data.applicationRoles, command.value) }; break
    case 'SET_APPLICATION_ROLE_STATUS': data = { ...data, applicationRoles: data.applicationRoles.map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
    case 'UPSERT_PERMISSION': data = { ...data, permissions: replaceByIdV2(data.permissions, command.value) }; break
    case 'SET_PERMISSION_STATUS': data = { ...data, permissions: data.permissions.map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
    case 'SET_ROLE_PERMISSION_GRANT': data = { ...data, rolePermissionGrants: replaceByIdV2(data.rolePermissionGrants, command.value) }; break
    case 'REMOVE_ROLE_PERMISSION_GRANT': data = { ...data, rolePermissionGrants: removeGrantV2(data, command.roleId, command.permissionId) }; break
    case 'UPSERT_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: replaceByIdV2(data.roleAssignments, command.value) }; break
    case 'REVOKE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.map((value) => value.id === command.id ? { ...value, status: 'revoked' as const } : value) }; break
    case 'RESTORE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.map((value) => value.id === command.id ? { ...value, status: 'active' as const } : value) }; break
    case 'REMOVE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.filter((value) => value.id !== command.id) }; break
    case 'UPSERT_ROLE_DELEGATION': data = { ...data, roleDelegations: replaceByIdV2(data.roleDelegations, command.value) }; break
    case 'REVOKE_ROLE_DELEGATION': data = { ...data, roleDelegations: data.roleDelegations.map((value) => value.id === command.id ? { ...value, status: 'revoked' as const } : value) }; break
    case 'UPSERT_PRINCIPAL_ADMISSION': data = { ...data, principalAdmissions: replaceByIdV2(data.principalAdmissions ?? [], command.value) }; break
    case 'SET_PRINCIPAL_ADMISSION_STATUS': data = { ...data, principalAdmissions: (data.principalAdmissions ?? []).map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
  }
  const nextDraftBase = { ...data, basePolicyVersionId: document.draft.basePolicyVersionId }
  const stripTimestamp = (draft: GovernancePolicyDataV2 & { basePolicyVersionId?: string | null; updatedAt?: string }) => { const { updatedAt: _updatedAt, ...comparable } = draft; return comparable }
  if (canonicalJson(stripTimestamp(document.draft)) === canonicalJson(stripTimestamp(nextDraftBase))) return { status: 'noop', document, entityType: entityInfoV2(command)[0], entityId: entityInfoV2(command)[1], beforeHash: sha256(before), afterHash: sha256(before) }
  const nextDraft = { ...nextDraftBase, updatedAt: new Date().toISOString() }; const issues = validatePolicyDataV2(nextDraft, source, catalogs); if (issues.length) throw new GovernanceValidationError(issues)
  return { status: 'applied', document: { ...document, draft: nextDraft }, entityType: entityInfoV2(command)[0], entityId: entityInfoV2(command)[1], beforeHash: sha256(before), afterHash: sha256(canonicalJson(nextDraft)) }
}

export type CommandApplyResultV3 = { status: 'applied' | 'noop'; document: GovernanceDocumentV3; entityType: string; entityId: string | null; beforeHash: string | null; afterHash: string | null }

function normalizeV3Assignment(value: GovernanceRoleAssignmentV2, reason: string, actorPrincipalId: string): GovernanceRoleAssignmentV3 {
  return {
    ...value,
    basis: 'manual',
    subjectKind: 'employee',
    targetPrincipalId: null,
    sources: [],
    metadata: { sponsorEmployeeId: null, reviewDueAt: null },
    createdByPrincipalId: actorPrincipalId,
    createdReason: reason,
  }
}

function v3EntityInfo(command: GovernanceCommandV2 | GovernanceCommandV3) {
  return entityInfoV2(command as GovernanceCommandV2)
}

export function applyGovernanceCommandV3(
  document: GovernanceDocumentV3,
  command: GovernanceCommandV2 | GovernanceCommandV3,
  actorPrincipalId: string,
  source?: Parameters<typeof validatePolicyDataV3>[1],
  catalogs: Parameters<typeof validatePolicyDataV3>[2] = [],
): CommandApplyResultV3 {
  if (!actorPrincipalId.trim()) throw new GovernanceValidationError([{ code: 'IDENTITY_CONTEXT_REQUIRED', path: 'actorPrincipalId', message: '治理命令需要已驗 Principal' }])
  if (command.type === 'UPSERT_PERMISSION') {
    const expected = ORGMASTER_BUSINESS_PERMISSIONS.find(value => value.id === command.value.id
      || value.applicationId === command.value.applicationId && value.code === command.value.code)
    if (expected && Object.entries(expected).some(([key, value]) => command.value[key as keyof typeof command.value] !== value)) {
      throw new GovernanceValidationError([{ code: 'BUSINESS_PERMISSION_CATALOG_CONFLICT', path: 'permissions', message: '業務動作須使用來源目錄的完整定義登錄' }])
    }
  }
  if (command.type === 'SET_ROLE_PERMISSION_GRANT' && command.value.roleId === 'role-orgmaster-admin'
    && ORGMASTER_BUSINESS_PERMISSIONS.some(value => value.id === command.value.permissionId
      || document.draft.permissions.some(permission => permission.id === command.value.permissionId && permission.applicationId === value.applicationId && permission.code === value.code))) {
    throw new GovernanceValidationError([{ code: 'PROTECTED_ADMINISTRATIVE_CAPABILITY', path: 'rolePermissionGrants', message: '業務動作須明示授予普通業務角色，不改管理員能力定義' }])
  }
  if (administrationPolicy(document.draft).initializedByCommandId !== null) {
    const protectedRoleIds = new Set(['role-orgmaster-admin', 'role-application-system-admin', 'role-system-admin'])
    const value = 'value' in command ? command.value as unknown as Record<string, unknown> : null
    const roleId = value?.roleId ?? value?.id ?? ('roleId' in command ? command.roleId : 'id' in command ? command.id : null)
    const touchesDefinition = ['UPSERT_APPLICATION_ROLE','SET_APPLICATION_ROLE_STATUS','SET_ROLE_PERMISSION_GRANT','REMOVE_ROLE_PERMISSION_GRANT'].includes(command.type)
    const protectedPermissionIds=new Set(document.draft.rolePermissionGrants.filter(grant=>grant.roleId==='role-orgmaster-admin').map(grant=>grant.permissionId))
    if(['UPSERT_PERMISSION','SET_PERMISSION_STATUS'].includes(command.type)&&typeof roleId==='string'&&protectedPermissionIds.has(roleId))throw new GovernanceValidationError([{code:'PROTECTED_ADMINISTRATIVE_CAPABILITY',path:'permissions',message:'管理能力定義由系統保護'}])
    if (touchesDefinition && typeof roleId === 'string' && protectedRoleIds.has(roleId)) throw new GovernanceValidationError([{ code: 'PROTECTED_ADMINISTRATIVE_ROLE', path: 'applicationRoles', message: '管理角色定義由系統保護' }])
    if (command.type === 'UPSERT_ROLE_ASSIGNMENT' && protectedRoleIds.has(command.value.roleId)
      || command.type === 'RESTORE_ROLE_ASSIGNMENT' && protectedRoleIds.has(document.draft.roleAssignments.find(value => value.id === command.id)?.roleId ?? '')) throw new GovernanceValidationError([{ code: 'ADMINISTRATION_COMMAND_REQUIRED', path: 'roleAssignments', message: '管理資格請使用平台管理員頁' }])
    // An ordinary role may not acquire the protected administrative permission set.
    if (command.type === 'SET_ROLE_PERMISSION_GRANT' && command.value.effect === 'allow') {
      const protectedPermission = document.draft.permissions.some(permission=>permission.id===command.value.permissionId&&permission.applicationId==='orgmaster'&&['high','critical'].includes(permission.risk))&&document.draft.rolePermissionGrants.some(grant => grant.roleId === 'role-orgmaster-admin' && grant.permissionId === command.value.permissionId && grant.effect === 'allow')
      if (protectedPermission) throw new GovernanceValidationError([{ code: 'PROTECTED_ADMINISTRATIVE_CAPABILITY', path: 'rolePermissionGrants', message: '管理能力不可複製到普通角色' }])
    }
  }
  assertAssignmentLifecycleCommand(document, command, source, catalogs)
  if (command.type === 'UPSERT_ROLE_ASSIGNMENT' && 'basis' in command.value) {
    throw new GovernanceValidationError([{ code: 'ASSIGNMENT_OWNER_COMMAND_REQUIRED', path: 'roleAssignments', message: 'V3 指派只能使用專用 owner 命令' }])
  }
  if (['UPSERT_APPLICATION_ROLE', 'SET_APPLICATION_ROLE_STATUS', 'UPSERT_PERMISSION', 'SET_PERMISSION_STATUS', 'SET_ROLE_PERMISSION_GRANT', 'REMOVE_ROLE_PERMISSION_GRANT'].includes(command.type)) {
    const value = (command as any).value
    const targetRole = value?.applicationId ? value : document.draft.applicationRoles.find((role) => role.id === (command as any).id)
    const targetPermission = value?.applicationId ? value : document.draft.permissions.find((permission) => permission.id === (command as any).id)
    if ((targetRole?.applicationId && targetRole.applicationId !== 'orgmaster') || (targetPermission?.applicationId && targetPermission.applicationId !== 'orgmaster')) {
      throw new GovernanceValidationError([{ code: 'EXTERNAL_CATALOG_READ_ONLY', path: '', message: '外部角色／權限只能由外部系統管理' }])
    }
  }

  const catalog = catalogs.find((value) => value.applicationId === 'ai-pdm')
  // Delegations inherit their source version. The current binding and role are checked separately.
  if (command.type === 'UPSERT_ROLE_ASSIGNMENT' &&
    command.value.applicationId === 'ai-pdm' && command.value.catalogVersion !== catalog?.catalogVersion) {
    throw new GovernanceValidationError([{ code: 'EXTERNAL_CATALOG_STALE', path: 'catalogVersion',
      message: '新指派必須使用目前發布的 catalog version' }])
  }
  const assignment = command.type === 'UPSERT_ROLE_ASSIGNMENT' ? command.value : command.type === 'REVOKE_ROLE_ASSIGNMENT' || command.type === 'RESTORE_ROLE_ASSIGNMENT' || command.type === 'REMOVE_ROLE_ASSIGNMENT' ? document.draft.roleAssignments.find((value) => value.id === command.id) : undefined
  const delegation = command.type === 'UPSERT_ROLE_DELEGATION' ? command.value : command.type === 'REVOKE_ROLE_DELEGATION' ? document.draft.roleDelegations.find((value) => value.id === command.id) : undefined
  const roleId = assignment?.roleId ?? delegation?.roleId
  const applicationId = assignment?.applicationId ?? delegation?.applicationId
  if (roleId && applicationId) {
    const catalogRole = applicationId === 'ai-pdm' ? catalog?.roles.find((role) => role.stableRoleId === roleId) : undefined
    const reducing=['REVOKE_ROLE_ASSIGNMENT','REMOVE_ROLE_ASSIGNMENT','REVOKE_ROLE_DELEGATION'].includes(command.type)
    const surfaceIssue = genericV2AssignmentSurfaceIssue(applicationId, { stableRoleId: roleId, code: assignment?.roleCodeSnapshot ?? catalogRole?.code ?? '' }, reducing&&catalogRole?{...catalogRole,status:'active'}:catalogRole)
    if (surfaceIssue) throw new GovernanceValidationError([{ code: surfaceIssue, path: delegation ? 'roleDelegations' : 'roleAssignments', message: surfaceIssue === 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' ? '特權角色必須使用專用治理介面' : 'catalog role policy不完整或矛盾' }])
  }

  if (assignment && (command.type === 'UPSERT_ROLE_ASSIGNMENT' || command.type === 'RESTORE_ROLE_ASSIGNMENT')
    && isRetiredAssignmentRole(assignment.applicationId, assignment.roleId)) {
    throw new GovernanceValidationError([{ code: 'ADMINISTRATION_COMMAND_REQUIRED', path: 'roleAssignments', message: '此角色已停止指派，請從管理員設定指定人選。' }])
  }

  const before = canonicalJson(document.draft)
  let data: GovernancePolicyDataV3 = document.draft
  switch (command.type) {
    case 'UPSERT_IDENTITY_LINK': data = { ...data, identityLinks: replaceByIdV2(data.identityLinks, command.value) }; break
    case 'SET_IDENTITY_LINK_STATUS': data = { ...data, identityLinks: data.identityLinks.map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
    case 'UPSERT_APPLICATION_ROLE': {
      if (command.value.id === RELEASE_READER.id) {
        const permission = data.permissions.find(item => item.id === RELEASE_PERMISSION.id)
        if (!permission || permission.applicationId !== 'orgmaster' || permission.code !== RELEASE_PERMISSION.code ||
            permission.status !== 'active' || permission.risk !== 'normal' ||
            data.applicationRoles.some(item => item.id === RELEASE_READER.id || (item.applicationId === 'orgmaster' && item.code === RELEASE_READER.code)) ||
            data.roleAssignments.some(item => item.roleId === RELEASE_READER.id) ||
            Object.entries(RELEASE_READER).some(([key, value]) => command.value[key as keyof typeof RELEASE_READER] !== value)) {
          throw new GovernanceValidationError([{code:'RELEASE_READER_CONFLICT', path:'applicationRoles', message:'發布驗證角色或查詢權限與目錄不符'}])
        }
        data = { ...data, rolePermissionGrants: [...data.rolePermissionGrants, {
          id: 'grant-orgmaster-release-reader-view', roleId: RELEASE_READER.id, permissionId: permission.id, effect: 'allow',
        }] }
      }
      data = { ...data, applicationRoles: replaceByIdV2(data.applicationRoles, command.value) }
      break
    }
    case 'SET_APPLICATION_ROLE_STATUS': data = { ...data, applicationRoles: data.applicationRoles.map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
    case 'UPSERT_PERMISSION': data = { ...data, permissions: replaceByIdV2(data.permissions, command.value) }; break
    case 'SET_PERMISSION_STATUS': data = { ...data, permissions: data.permissions.map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
    case 'SET_ROLE_PERMISSION_GRANT': data = { ...data, rolePermissionGrants: replaceByIdV2(data.rolePermissionGrants, command.value) }; break
    case 'REMOVE_ROLE_PERMISSION_GRANT': data = { ...data, rolePermissionGrants: removeGrantV2(data, command.roleId, command.permissionId) }; break
    case 'UPSERT_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: replaceByIdV2(data.roleAssignments, normalizeV3Assignment(command.value, command.reason, actorPrincipalId)) }; break
    case 'REVOKE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.map((value) => value.id === command.id ? { ...value, status: 'revoked' as const } : value) }; break
    case 'RESTORE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.map((value) => value.id === command.id ? { ...value, status: 'active' as const } : value) }; break
    case 'REMOVE_ROLE_ASSIGNMENT': data = { ...data, roleAssignments: data.roleAssignments.filter((value) => value.id !== command.id) }; break
    case 'UPSERT_ROLE_DELEGATION': data = { ...data, roleDelegations: replaceByIdV2(data.roleDelegations, command.value) }; break
    case 'REVOKE_ROLE_DELEGATION': data = { ...data, roleDelegations: data.roleDelegations.map((value) => value.id === command.id ? { ...value, status: 'revoked' as const } : value) }; break
    case 'UPSERT_PRINCIPAL_ADMISSION': data = { ...data, principalAdmissions: replaceByIdV2(data.principalAdmissions ?? [], command.value) }; break
    case 'SET_PRINCIPAL_ADMISSION_STATUS': data = { ...data, principalAdmissions: (data.principalAdmissions ?? []).map((value) => value.id === command.id ? { ...value, status: command.status } : value) }; break
  }
  const nextDraftBase = { ...data, basePolicyVersionId: document.draft.basePolicyVersionId }
  const stripTimestamp = (draft: GovernancePolicyDataV3 & { basePolicyVersionId?: string | null; updatedAt?: string }) => { const { updatedAt: _updatedAt, ...comparable } = draft; return comparable }
  const [entityType, entityId] = v3EntityInfo(command)
  if (canonicalJson(stripTimestamp(document.draft)) === canonicalJson(stripTimestamp(nextDraftBase))) return { status: 'noop', document, entityType, entityId, beforeHash: sha256(before), afterHash: sha256(before) }
  const nextDraft = { ...nextDraftBase, updatedAt: new Date().toISOString() }
  if (source) assertAdministrativeContinuity(document.draft, nextDraft, source, nextDraft.updatedAt)
  const issues = validatePolicyDataV3(nextDraft, source, catalogs)
  if (issues.length) throw new GovernanceValidationError(issues)
  return { status: 'applied', document: { ...document, draft: nextDraft }, entityType, entityId, beforeHash: sha256(before), afterHash: sha256(canonicalJson(nextDraft)) }
}
