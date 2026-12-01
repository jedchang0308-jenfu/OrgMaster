import { ORGMASTER_BUSINESS_PERMISSIONS } from './aiPdmCatalog'
import { randomUUID } from 'node:crypto'
import type { GovernanceAssignmentVersionV2, GovernanceAssignmentVersionV3, GovernanceDocumentV1, GovernanceDocumentV2, GovernanceDocumentV3, GovernanceOrgSource, GovernancePolicyVersionV1, PermissionEvaluationRequestV1, PermissionEvaluationResultV1 } from './types'
import { isActiveAt, scopeMatches } from './validation'
import { hasAdministrativeGrant, hasFullOrgmasterAccess } from './administration'

type Options = { now?: string; receiptId?: string; timeSource?: PermissionEvaluationResultV1['timeSource'] }
type AnyVersion = GovernancePolicyVersionV1 | GovernanceAssignmentVersionV2 | GovernanceAssignmentVersionV3

/** An employee assignment applies to linked principals; a principal assignment applies only to its target. */
export function assignmentMatchesSecuritySubject(
  assignment: { employeeId: string; subjectKind?: 'employee' | 'principal'; targetPrincipalId?: string | null },
  principalId: string,
  employeeId: string,
): boolean {
  return assignment.employeeId === employeeId
    && (assignment.subjectKind === undefined
      || assignment.subjectKind === 'employee'
      || (assignment.subjectKind === 'principal' && assignment.targetPrincipalId === principalId))
}
function base(version: AnyVersion | null, request: PermissionEvaluationRequestV1, now: string, options: Options): PermissionEvaluationResultV1 { return { status: 'denied', reason: 'POLICY_DATA_INVALID', receiptId: options.receiptId ?? `receipt-${randomUUID()}`, policyVersionId: version?.id ?? null, policySnapshotHash: version?.snapshotHash ?? null, organizationVersionId: version?.organizationSnapshot.workspaceVersionId ?? null, organizationRevision: version?.organizationSnapshot.workspaceRevision ?? null, principalId: null, matchedRoleIds: [], delegationId: null, evaluatedAt: now, timeSource: options.timeSource ?? (request.asOf ? 'local-simulator' : 'server') } }
function evaluateV1(document: GovernanceDocumentV1, request: PermissionEvaluationRequestV1, options: Options, now: string, version: GovernancePolicyVersionV1 | null): PermissionEvaluationResultV1 {
  const result = base(version, request, now, options); if (!version) return { ...result, reason: 'NO_ACTIVE_POLICY' }
  const policy = version.policy; const permission = policy.permissions.find((value) => value.applicationId === request.applicationId && value.code === request.permissionCode); if (!permission || permission.status !== 'active') return { ...result, reason: 'PERMISSION_UNKNOWN' }
  const links = policy.identityLinks.filter((value) => value.issuer === request.issuer && value.subject === request.subject); if (links.length > 1) return { ...result, reason: 'PRINCIPAL_CONFLICT' }; const link = links[0]; if (!link) return { ...result, reason: 'IDENTITY_NOT_LINKED' }; if (!isActiveAt(link.status, link.validFrom, link.validTo, now)) return { ...result, reason: 'IDENTITY_INACTIVE', principalId: link.principalId }
  if (!request.scope || request.scope.kind !== 'global' && !request.scope.value.trim()) return { ...result, reason: 'SCOPE_REQUIRED', principalId: link.principalId }
  const activeRoleIds = new Set(policy.applicationRoles.filter((role) => role.applicationId === request.applicationId && role.status === 'active').map((role) => role.id)); const roleIds = new Set(policy.roleAssignments.filter((assignment) => activeRoleIds.has(assignment.roleId) && assignment.employeeId === link.employeeId && assignment.status === 'active' && isActiveAt(assignment.status, assignment.validFrom, assignment.validTo, now) && scopeMatches(assignment.scope, request.scope)).map((assignment) => assignment.roleId)); const grants = policy.rolePermissionGrants.filter((grant) => roleIds.has(grant.roleId) && grant.permissionId === permission.id)
  if (grants.some((grant) => grant.effect === 'deny')) return { ...result, reason: 'EXPLICIT_DENY', principalId: link.principalId, matchedRoleIds: [...roleIds] }
  if (grants.some((grant) => grant.effect === 'allow')) return { ...result, status: 'allowed', reason: 'ALLOWED_ROLE', principalId: link.principalId, matchedRoleIds: [...roleIds] }
  const delegations = policy.delegations.filter((delegation) => delegation.applicationId === request.applicationId && delegation.toEmployeeId === link.employeeId && delegation.permissionIds.includes(permission.id) && delegation.status === 'active' && isActiveAt(delegation.status, delegation.validFrom, delegation.validTo, now) && scopeMatches(delegation.scope, request.scope)); for (const delegation of delegations) { const sourceRoleIds = new Set(policy.roleAssignments.filter((assignment) => activeRoleIds.has(assignment.roleId) && assignment.employeeId === delegation.fromEmployeeId && assignment.status === 'active' && isActiveAt(assignment.status, assignment.validFrom, assignment.validTo, now) && scopeMatches(assignment.scope, request.scope)).map((assignment) => assignment.roleId)); const sourceGrants = policy.rolePermissionGrants.filter((grant) => sourceRoleIds.has(grant.roleId) && grant.permissionId === permission.id); if (sourceGrants.some((grant) => grant.effect === 'allow')) return { ...result, status: 'allowed', reason: 'ALLOWED_DELEGATION', principalId: link.principalId, delegationId: delegation.id, matchedRoleIds: [...sourceRoleIds] } }
  return { ...result, reason: delegations.length ? 'DELEGATION_INVALID' : 'NO_MATCHING_ROLE', principalId: link.principalId }
}
function evaluateCurrentPolicyForPrincipal(
  version: GovernanceAssignmentVersionV2 | GovernanceAssignmentVersionV3 | null,
  request: PermissionEvaluationRequestV1,
  options: Options,
  now: string,
  principalId: string,
  employeeId: string,
): PermissionEvaluationResultV1 {
  const result = base(version, request, now, options)
  if (!version) return { ...result, reason: 'NO_ACTIVE_POLICY' }
  const policy = version.policy
  const permission = policy.permissions.find(value => value.applicationId === 'orgmaster' && value.code === request.permissionCode)
  const ownerBusinessAction = !permission && ORGMASTER_BUSINESS_PERMISSIONS.some(value => value.code === request.permissionCode)
  if (permission?.status !== 'active' && !ownerBusinessAction) return { ...result, reason: 'PERMISSION_UNKNOWN' }
  if (version.kind === 'assignment-governance-v3' && hasFullOrgmasterAccess(version.policy, principalId, employeeId, now)) {
    return { ...result, status: 'allowed', reason: 'ALLOWED_APPLICATION_ADMINISTRATOR', principalId, matchedRoleIds: ['role-orgmaster-admin'] }
  }
  if (!permission) return { ...result, reason: 'PERMISSION_UNKNOWN' }
  const roleIds = effectiveOrgmasterRoleIds(policy, principalId, employeeId, now)
  const grants = policy.rolePermissionGrants.filter((grant) =>
    roleIds.has(grant.roleId) && grant.permissionId === permission.id)
  if (grants.some((grant) => grant.effect === 'deny')) {
    return { ...result, reason: 'EXPLICIT_DENY', principalId, matchedRoleIds: [...roleIds] }
  }
  if (grants.some((grant) => grant.effect === 'allow')) {
    return { ...result, status: 'allowed', reason: 'ALLOWED_ROLE', principalId, matchedRoleIds: [...roleIds] }
  }
  return { ...result, reason: 'NO_MATCHING_ROLE', principalId, matchedRoleIds: [...roleIds] }
}

function effectiveOrgmasterRoleIds(
  policy: (GovernanceAssignmentVersionV2 | GovernanceAssignmentVersionV3)['policy'],
  principalId: string,
  employeeId: string,
  now: string,
) {
  const activeRoleIds = new Set(policy.applicationRoles.filter((role) =>
    role.applicationId === 'orgmaster' && role.status === 'active').map((role) => role.id))
  const roleIds = new Set(policy.roleAssignments.filter((assignment) =>
    activeRoleIds.has(assignment.roleId)
    && assignment.applicationId === 'orgmaster'
    && assignmentMatchesSecuritySubject(assignment, principalId, employeeId)
    && assignment.status === 'active'
    && assignment.scope.kind === 'global'
    && isActiveAt(assignment.status, assignment.validFrom, assignment.validTo, now))
    .map((assignment) => assignment.roleId))
  if ('managementGrants' in policy && activeRoleIds.has('role-orgmaster-admin')
    && hasAdministrativeGrant(policy as import('./types').GovernancePolicyDataV3, principalId, employeeId, 'orgmaster', now)) roleIds.add('role-orgmaster-admin')
  return roleIds
}

function evaluateV2(document: GovernanceDocumentV2 | GovernanceDocumentV3, request: PermissionEvaluationRequestV1, options: Options, now: string, version: GovernanceAssignmentVersionV2 | GovernanceAssignmentVersionV3 | null): PermissionEvaluationResultV1 {
  const result = base(version, request, now, options)
  if (request.applicationId !== 'orgmaster') return { ...result, reason: 'EXTERNAL_PERMISSION_EVALUATION_UNSUPPORTED' }
  if (!version) return { ...result, reason: 'NO_ACTIVE_POLICY' }
  const links = version.policy.identityLinks.filter((value) =>
    value.issuer === request.issuer && value.subject === request.subject)
  if (links.length > 1) return { ...result, reason: 'PRINCIPAL_CONFLICT' }
  const link = links[0]
  if (!link) return { ...result, reason: 'IDENTITY_NOT_LINKED' }
  if (!isActiveAt(link.status, link.validFrom, link.validTo, now)) {
    return { ...result, reason: 'IDENTITY_INACTIVE', principalId: link.principalId }
  }
  return evaluateCurrentPolicyForPrincipal(version, request, options, now, link.principalId, link.employeeId)
}

export function currentPublishedPolicyV3(document: GovernanceDocumentV3) {
  const version = document.publishedVersions.find(candidate => candidate.id === document.activePolicyVersionId)
  return version?.kind === 'assignment-governance-v3' ? version.policy : null
}

export function hasEffectiveOrgmasterWorkspaceRole(
  document: GovernanceDocumentV3,
  actor: { principalId: string; employeeId: string | null },
  now: string,
) {
  if (!actor.principalId || !actor.employeeId) return false
  const policy = currentPublishedPolicyV3(document)
  return policy !== null && policy.applications.some(application => application.id === 'orgmaster' && application.status === 'active')
    && (hasFullOrgmasterAccess(policy, actor.principalId, actor.employeeId, now) || effectiveOrgmasterRoleIds(policy, actor.principalId, actor.employeeId, now).size > 0)
}

/** Runtime management authorization starts with the verified session principal.
 * Provider pair is used to bind login, never to re-select the authorization subject. */
export function evaluateVerifiedPrincipalPermission(
  document: GovernanceDocumentV1 | GovernanceDocumentV2 | GovernanceDocumentV3,
  actor: { principalId: string; employeeId: string | null },
  permissionCode: string,
  options: Options = {},
): PermissionEvaluationResultV1 {
  const now = options.now ?? new Date().toISOString()
  const request: PermissionEvaluationRequestV1 = {
    applicationId: 'orgmaster', issuer: 'verified-principal', subject: actor.principalId,
    permissionCode, scope: { kind: 'global' },
  }
  const active = document.activePolicyVersionId
    ? document.publishedVersions.find((candidate) => candidate.id === document.activePolicyVersionId) ?? null
    : null
  const kind = active && 'kind' in active ? active.kind : null
  const version: GovernanceAssignmentVersionV2 | GovernanceAssignmentVersionV3 | null =
    document.schemaVersion === 3 && kind === 'assignment-governance-v3'
      ? active as GovernanceAssignmentVersionV3
      : document.schemaVersion === 2 && kind === 'assignment-governance-v2'
        ? active as GovernanceAssignmentVersionV2
        : null
  const result = base(version, request, now, options)
  if (!version) return { ...result, reason: active ? 'POLICY_DATA_INVALID' : 'NO_ACTIVE_POLICY' }
  if (!actor.principalId || !actor.employeeId || !permissionCode.trim()) {
    return { ...result, reason: 'IDENTITY_NOT_LINKED' }
  }
  // The server verified canonical Principal/Employee eligibility before this decision.
  // Historical JSON aliases cannot be a second admission source for managed Principals.
  return evaluateCurrentPolicyForPrincipal(version, request, options, now, actor.principalId, actor.employeeId)
}
export function evaluatePermission(document: GovernanceDocumentV1 | GovernanceDocumentV2 | GovernanceDocumentV3, request: PermissionEvaluationRequestV1, options: Options = {}): PermissionEvaluationResultV1 {
  const now = options.now ?? request.asOf ?? new Date().toISOString(); const active = document.activePolicyVersionId ? document.publishedVersions.find((version) => version.id === document.activePolicyVersionId) ?? null : null
  if (document.schemaVersion === 2) {
    if ((active as any)?.kind === 'legacy-policy-v1') return evaluateV1(document as unknown as GovernanceDocumentV1, request, options, now, active as GovernancePolicyVersionV1)
    return evaluateV2(document, request, options, now, (active as any)?.kind === 'assignment-governance-v2' ? active as GovernanceAssignmentVersionV2 : null)
  }
  if (document.schemaVersion === 3) return evaluateV2(document, request, options, now, (active as any)?.kind === 'assignment-governance-v3' ? active as GovernanceAssignmentVersionV3 : null)
  return evaluateV1(document, request, options, now, active as GovernancePolicyVersionV1 | null)
}

/** Server-only authorization adapter: the Employee status comes from the same current workspace read as the policy decision. */
export function evaluatePermissionForEmployee(
  document: GovernanceDocumentV1 | GovernanceDocumentV2 | GovernanceDocumentV3,
  organizationSource: GovernanceOrgSource,
  employeeId: string,
  request: PermissionEvaluationRequestV1,
  options: Options = {},
): PermissionEvaluationResultV1 {
  const employee = organizationSource.state.employees.find((candidate) => candidate.id === employeeId)
  if (!employee || employee.status === 'inactive') {
    return { ...base(null, request, options.now ?? request.asOf ?? new Date().toISOString(), options), reason: 'EMPLOYEE_NOT_ACTIVE' }
  }
  const active = document.activePolicyVersionId ? document.publishedVersions.find((version) => version.id === document.activePolicyVersionId) ?? null : null
  const links = active && 'policy' in active ? active.policy.identityLinks.filter((link) => link.employeeId === employeeId && link.issuer === request.issuer && link.subject === request.subject) : []
  if (links.length !== 1) {
    return { ...base(active as AnyVersion | null, request, options.now ?? request.asOf ?? new Date().toISOString(), options), reason: links.length ? 'PRINCIPAL_CONFLICT' : 'IDENTITY_NOT_LINKED' }
  }
  return evaluatePermission(document, { ...request, issuer: links[0].issuer, subject: links[0].subject }, options)
}

/** Login qualification is role-based and intentionally independent of any individual permission grant. */
export function hasEffectiveOrgmasterRoleForEmployee(
  document: GovernanceDocumentV1 | GovernanceDocumentV2 | GovernanceDocumentV3,
  organizationSource: GovernanceOrgSource,
  employeeId: string,
  now = new Date().toISOString(),
) {
  const employee = organizationSource.state.employees.find((candidate) => candidate.id === employeeId)
  if (!employee || employee.status === 'inactive' || !document.activePolicyVersionId) return false
  const version = document.publishedVersions.find((candidate) => candidate.id === document.activePolicyVersionId)
  if (!version || !('policy' in version)) return false
  const policy = version.policy
  const activeRoleIds = new Set(policy.applicationRoles.filter((role) => role.applicationId === 'orgmaster' && role.status === 'active').map((role) => role.id))
  return policy.roleAssignments.some((assignment) => ('applicationId' in assignment ? assignment.applicationId === 'orgmaster' : true) && assignment.employeeId === employeeId && assignment.status === 'active' && activeRoleIds.has(assignment.roleId) && isActiveAt(assignment.status, assignment.validFrom, assignment.validTo, now))
}
